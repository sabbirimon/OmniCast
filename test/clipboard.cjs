'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const path = require('node:path');

const { createClipboard, MAX_LENGTH } = require('../src/clipboard.cjs');
const { DEVICE_TYPE, TYPE } = require('../src/control-protocol.cjs');

const root = path.resolve(__dirname, '..');

// A relay that records what it was sent and can answer with a device
// message.
function fakeRelay() {
  return {
    connected: true,
    sent: [],
    sendControl(packet) { this.sent.push(packet); return true; },
    sendKey() { return true; },
  };
}

// A relay that is not connected.
const deadRelay = { connected: false, sent: [], sendControl() { return false; } };

// The device message that carries a clipboard reply.
function clipboardReply(text) {
  const utf8 = Buffer.from(text, 'utf8');
  const message = Buffer.alloc(5 + utf8.length);
  message[0] = DEVICE_TYPE.CLIPBOARD;
  message.writeUInt32BE(utf8.length, 1);
  utf8.copy(message, 5);
  return message;
}

test('the clipboard service sends a set message with the paste flag', () => {
  const relay = fakeRelay();
  const clipboard = createClipboard({ relayFor: () => relay });
  clipboard.set('phone', 'usb', 'hello');
  assert.equal(relay.sent.length, 1, 'nothing was sent.');
  const packet = relay.sent[0];
  assert.equal(packet[0], TYPE.SET_CLIPBOARD, 'the wrong message was sent.');
  assert.equal(packet[9], 1, 'the paste flag is missing.');
  assert.equal(packet.readUInt32BE(10), 5, 'the length is in the wrong place.');
  assert.equal(packet.subarray(14).toString('utf8'), 'hello');
});

test('the clipboard service can set without pasting', () => {
  const relay = fakeRelay();
  const clipboard = createClipboard({ relayFor: () => relay });
  clipboard.set('phone', 'usb', 'hello', { paste: false });
  assert.equal(relay.sent[0][9], 0, 'the paste flag is set.');
});

test('the clipboard service sends a get message', () => {
  const relay = fakeRelay();
  const clipboard = createClipboard({ relayFor: () => relay });
  const pending = clipboard.get('phone', 'usb');
  assert.equal(relay.sent.length, 1, 'nothing was sent.');
  assert.equal(relay.sent[0][0], TYPE.GET_CLIPBOARD, 'the wrong message was sent.');
  assert.equal(relay.sent[0].length, 2, 'the get message has the wrong length.');
  // Answer, so the pending read does not time out.
  clipboard.deliver('phone', 'usb', clipboardReply('from the phone'));
  return pending.then((text) => assert.equal(text, 'from the phone'));
});

test('a clipboard read waits for the reply of the device', async () => {
  const relay = fakeRelay();
  const clipboard = createClipboard({ relayFor: () => relay });
  const pending = clipboard.get('phone', 'usb');
  // A message that is not a clipboard reply does not answer the read.
  assert.equal(clipboard.deliver('phone', 'usb', Buffer.from([DEVICE_TYPE.ACK_CLIPBOARD, 0, 0, 0, 0, 0, 0, 0, 0])), false);
  clipboard.deliver('phone', 'usb', clipboardReply('late'));
  assert.equal(await pending, 'late');
});

test('a clipboard read is not answered by another phone', async () => {
  const relay = fakeRelay();
  const clipboard = createClipboard({ relayFor: () => relay });
  const pending = clipboard.get('phone', 'usb');
  clipboard.deliver('other', 'usb', clipboardReply('wrong phone'));
  clipboard.deliver('phone', 'usb', clipboardReply('right phone'));
  assert.equal(await pending, 'right phone');
});

test('a clipboard read fails when the phone has no relay', async () => {
  const clipboard = createClipboard({ relayFor: () => deadRelay });
  await assert.rejects(() => clipboard.get('phone', 'usb'), /not connected with control/);
});

test('a clipboard read fails when the phone has no session at all', async () => {
  const clipboard = createClipboard({ relayFor: () => undefined });
  await assert.rejects(() => clipboard.get('phone', 'usb'), /not connected with control/);
});

test('a clipboard set fails when the phone has no relay', () => {
  const clipboard = createClipboard({ relayFor: () => undefined });
  assert.throws(() => clipboard.set('phone', 'usb', 'hello'), /not connected with control/);
});

test('a clipboard read gives up when the phone never answers', async () => {
  const relay = fakeRelay();
  const clipboard = createClipboard({ relayFor: () => relay, timeout: 20 });
  await assert.rejects(() => clipboard.get('phone', 'usb'), /did not answer/);
});

test('a closing session ends a pending clipboard read', async () => {
  const relay = fakeRelay();
  const clipboard = createClipboard({ relayFor: () => relay });
  const pending = clipboard.get('phone', 'usb');
  clipboard.forget('phone', 'usb');
  await assert.rejects(() => pending, /ended before the phone answered/);
});

test('the clipboard refuses text that is not text', () => {
  const clipboard = createClipboard({ relayFor: () => fakeRelay() });
  assert.throws(() => clipboard.set('phone', 'usb', 42), /needs text/);
  assert.throws(() => clipboard.set('phone', 'usb', 'x'.repeat(MAX_LENGTH + 1)), /too long/);
});

test('the clipboard text is never written to the log', () => {
  // The clipboard content is user data. It must not reach a log file or the
  // event log, so the service itself must not log anything.
  const source = fs.readFileSync(path.join(root, 'src', 'clipboard.cjs'), 'utf8');
  assert.equal(/console\./.test(source), false, 'the clipboard service writes to the console.');
  assert.equal(/\blog\(/.test(source), false, 'the clipboard service writes to the log.');
});

test('the clipboard channels are registered in the main process', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  for (const channel of ['clipboard-set', 'clipboard-push', 'clipboard-get']) {
    assert.ok(main.includes("handle('" + channel + "'"), 'the channel ' + channel + ' is missing.');
  }
  // The device -> host path must be wired: without it the reply never
  // arrives and the clipboard silently never works.
  assert.ok(main.includes('relay.onDeviceBytes'), 'the device messages are dropped.');
  assert.ok(main.includes('clipboardService.deliver'), 'the clipboard reply is not delivered.');
});

test('the clipboard channels are exposed to the page', () => {
  const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
  for (const name of ['clipboardSet', 'clipboardPush', 'clipboardGet']) {
    assert.ok(preload.includes(name + ':'), 'the page cannot call ' + name + '.');
  }
});
