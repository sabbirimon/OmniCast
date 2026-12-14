'use strict';

// The OmniCast control relay, host side.
//
// The framing and the key extension are asserted here so a change in the
// native side (app/src/omnicast_relay.c) that breaks the protocol fails the
// tests instead of silently dropping input.

const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');

const { MAX_FRAME, OMNICAST_TYPE, RelayServer, frame, keyEventPacket } = require('../src/relay.cjs');
const { TYPE } = require('../src/control-protocol.cjs');
const { keycodePacket } = require('../src/control-protocol.cjs');

// Wait until the relay has accepted the client.
//
// The client's own 'connect' event fires before the server has accepted the
// connection, so waiting only for 'connect' leaves a window in which the
// relay has no socket. Waiting for the relay to report the client removes
// the race from the test.
function connected(relay, client) {
  return new Promise((resolve, reject) => {
    client.once('error', reject);
    const check = () => {
      if (relay.connected) {
        resolve();
        return;
      }
      setTimeout(check, 2);
    };
    check();
  });
}

test('a frame carries a 4-byte big-endian length', () => {
  const payload = Buffer.from([1, 2, 3]);
  const framed = frame(payload);
  assert.equal(framed.length, 7);
  assert.equal(framed.readUInt32BE(0), 3);
  assert.deepEqual(framed.subarray(4), payload);
});

test('an empty frame is rejected, like the native side does', () => {
  // The native relay treats a zero length as an invalid frame
  // (app/src/omnicast_relay.c: "Invalid relay frame length"), so the framer
  // must not produce one either.
  assert.throws(() => frame(Buffer.alloc(0)), /empty/);
});

test('the key extension uses the OmniCast type range', () => {
  const packet = keyEventPacket(false, 'a');
  assert.equal(packet[0], OMNICAST_TYPE.KEY);
  assert.ok(packet[0] >= 0x80, 'the extension must not collide with a scrcpy type');
  // The scrcpy control types must stay below the extension range.
  for (const value of Object.values(TYPE)) {
    assert.ok(value < 0x80, 'scrcpy control type ' + value + ' collides with the extension range');
  }
});

test('a key event carries the action, the id and the modifiers', () => {
  const packet = keyEventPacket(true, 'enter', 0x03);
  assert.equal(packet[0], OMNICAST_TYPE.KEY);
  assert.equal(packet[1], 1, 'a release is 1');
  assert.equal(packet[2], 5, 'the id length');
  assert.equal(packet[3], 0x03, 'the modifier bitmask');
  assert.equal(packet.subarray(4).toString('utf8'), 'enter');
});

test('a key press is action zero', () => {
  const packet = keyEventPacket(false, 'f5');
  assert.equal(packet[1], 0);
});

test('a key event rejects an empty or oversized id', () => {
  assert.throws(() => keyEventPacket(false, ''), /key id is required/);
  assert.throws(() => keyEventPacket(false, 'x'.repeat(256)), /too long/);
});

test('the relay server hands the port to the native client', async () => {
  const relay = new RelayServer();
  const port = await relay.listen();
  assert.ok(port > 0 && port <= 65535);
  relay.close();
});

test('the relay server receives framed device bytes', async () => {
  const relay = new RelayServer();
  await relay.listen();

  const received = [];
  const done = new Promise(resolve => {
    relay.onDeviceBytes = payload => {
      received.push(payload);
      if (received.length === 2) resolve();
    };
  });

  const client = net.connect(relay.port, '127.0.0.1');
  await connected(relay, client);

  // Two frames, the first split across two writes so the reader has to
  // reassemble it.
  const first = frame(Buffer.from([9, 9]));
  const second = frame(Buffer.from([1, 2, 3]));
  client.write(first.subarray(0, 3));
  client.write(Buffer.concat([first.subarray(3), second]));

  await done;
  client.destroy();
  relay.close();

  assert.deepEqual(received[0], Buffer.from([9, 9]));
  assert.deepEqual(received[1], Buffer.from([1, 2, 3]));
});

test('the relay server forwards a control message to the native client', async () => {
  const relay = new RelayServer();
  await relay.listen();

  const client = net.connect(relay.port, '127.0.0.1');
  await connected(relay, client);

  const chunks = [];
  client.on('data', chunk => chunks.push(chunk));

  const packet = keycodePacket({ keycode: 29 });
  assert.equal(relay.sendControl(packet), true);

  await new Promise(resolve => setTimeout(resolve, 50));
  client.destroy();
  relay.close();

  const received = Buffer.concat(chunks);
  assert.equal(received.readUInt32BE(0), packet.length);
  assert.deepEqual(received.subarray(4), packet);
});

test('the relay server sends a key event', async () => {
  const relay = new RelayServer();
  await relay.listen();

  const client = net.connect(relay.port, '127.0.0.1');
  await connected(relay, client);

  const chunks = [];
  client.on('data', chunk => chunks.push(chunk));

  assert.equal(relay.sendKey(false, 'a', 0x01), true);

  await new Promise(resolve => setTimeout(resolve, 50));
  client.destroy();
  relay.close();

  const received = Buffer.concat(chunks);
  assert.equal(received.readUInt32BE(0), 5);
  assert.equal(received[4], OMNICAST_TYPE.KEY);
});

test('a key event sent before the client connects is not lost', async () => {
  // The native client connects out to us, so the desktop can already have
  // input to send in the moment before the client arrives. That first key
  // press used to be dropped, which showed up as a keyboard that swallowed
  // the first key the person pressed.
  const relay = new RelayServer();
  await relay.listen();

  assert.equal(relay.sendKey(false, 'a', 0x01), true);

  const client = net.connect(relay.port, '127.0.0.1');
  await connected(relay, client);

  const chunks = [];
  client.on('data', chunk => chunks.push(chunk));

  await new Promise(resolve => setTimeout(resolve, 50));
  client.destroy();
  relay.close();

  const received = Buffer.concat(chunks);
  assert.equal(received.length, 9, 'the held key event was not written');
  assert.equal(received.readUInt32BE(0), 5);
  assert.equal(received[4], OMNICAST_TYPE.KEY);
});

test('held frames are dropped when the client never arrives', async () => {
  // A queue that is never flushed must not grow without bound.
  const relay = new RelayServer();
  await relay.listen();

  for (let i = 0; i < 200; i += 1) relay.sendControl(keycodePacket({ keycode: 29 }));

  relay.close();
  assert.equal(relay.outbound.length, 0, 'the held frames were not cleared');
});

test('sending without a client holds the frame instead of losing it', async () => {
  const relay = new RelayServer();
  await relay.listen();
  assert.equal(relay.sendControl(keycodePacket({ keycode: 29 })), true);
  assert.equal(relay.outbound.length, 1, 'the frame was not held for the client');
  relay.close();
});

test('the maximum frame size matches the native limit', () => {
  // SC_OMNICAST_RELAY_MAX_FRAME in app/src/omnicast_relay.c.
  assert.equal(MAX_FRAME, 256 * 1024);
});
