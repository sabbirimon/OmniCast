'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const tls = require('node:tls');
const { once } = require('node:events');
const { videoReader, touchPacket } = require('../src/live-wall.cjs');
const { tileBounds } = require('../src/group-control.cjs');
const { createReceiver } = require('../src/ios-receiver.cjs');

test('wall demuxes fragmented video, prepends codec configuration and tracks rotation', () => {
  const sizes = [],
    frames = [];
  const read = videoReader(
    (w, h) => sizes.push([w, h]),
    (f) => frames.push(f),
  );
  function meta(flags, a, b) {
    const header = Buffer.alloc(12);
    header.writeUInt32BE(flags);
    header.writeUInt32BE(a, 4);
    header.writeUInt32BE(b, 8);
    return header;
  }
  const wire = Buffer.concat([
    Buffer.from('h264'),
    meta(0x80000000, 332, 720),
    meta(0x40000000, 0, 2),
    Buffer.from([7, 8]),
    meta(0x20000000, 123, 1),
    Buffer.from([5]),
    meta(0x80000000, 720, 332),
  ]);
  for (const b of wire) read(Buffer.from([b]));
  assert.deepEqual(sizes, [
    [332, 720],
    [720, 332],
  ]);
  assert.deepEqual(frames, [{ time: 123, keyframe: true, data: Buffer.from([7, 8, 5]) }]);
  const touch = touchPacket('move', 1, 0.5, 720, 332);
  assert.equal(touch.readUInt32BE(10), 719);
  assert.equal(touch.readUInt32BE(14), 166);
  assert.equal(touch.readUInt16BE(18), 720);
  assert.equal(touch.readUInt16BE(20), 332);
});
test('native group tiles stay inside a second monitor and do not overlap', () => {
  const tiles = tileBounds({ x: -1280, y: 40, width: 1280, height: 800 }, 5, 3);
  assert.equal(tiles.length, 5);
  for (const [i, t] of tiles.entries()) {
    assert.ok(t.x >= -1280 && t.x + t.width <= 0 && t.y >= 40 && t.y + t.height <= 840);
    for (const u of tiles.slice(i + 1))
      assert.ok(
        t.x + t.width <= u.x || u.x + u.width <= t.x || t.y + t.height <= u.y || u.y + u.height <= t.y,
      );
  }
});
test('the size of a group tile is given in the pixels of the screen', () => {
  const area = { x: 0, y: 0, width: 1000, height: 800 };
  const plain = tileBounds(area, 2, 2, 1);
  const retina = tileBounds(area, 2, 2, 2);
  // The position stays in the logical points of the desktop.
  assert.deepEqual(
    retina.map((tile) => [tile.x, tile.y]),
    plain.map((tile) => [tile.x, tile.y]),
  );
  // The size is scaled to the pixels of the screen.
  assert.equal(retina[0].width, plain[0].width * 2);
  assert.equal(retina[0].height, plain[0].height * 2);
});
test('a group tile keeps its size when the scale of the screen is not usable', () => {
  const area = { x: 0, y: 0, width: 1000, height: 800 };
  const plain = tileBounds(area, 2, 2, 1);
  for (const scale of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.deepEqual(tileBounds(area, 2, 2, scale), plain);
  }
});
test('Apple listener rejects a wrong pairing token then accepts one valid, fragmented screen frame', async (t) => {
  let completed;
  const result = new Promise((resolve) => {
    completed = resolve;
  });
  const receiver = await createReceiver({
    address: '127.0.0.1',
    onStatus: () => {},
    onFrame: (_id, bytes) => completed(bytes),
  });
  t.after(() => receiver.close());
  const url = new URL(receiver.url);
  async function connect(key) {
    const socket = tls.connect({
      host: '127.0.0.1',
      port: Number(url.searchParams.get('port')),
      rejectUnauthorized: false,
    });
    await once(socket, 'secureConnect');
    const pin = socket.getPeerCertificate().fingerprint256.replaceAll(':', '').toLowerCase();
    assert.equal(pin, url.searchParams.get('cert'));
    socket.write(key);
    return socket;
  }
  const wrong = await connect(Buffer.alloc(32));
  await once(wrong, 'close');
  const client = await connect(Buffer.from(url.searchParams.get('key'), 'hex'));
  t.after(() => client.destroy());
  client.write(Buffer.from([0, 0]));
  client.write(Buffer.from([0, 4, 255, 216, 255, 217]));
  assert.deepEqual(await result, Buffer.from([255, 216, 255, 217]));
});

test('secondary clicks use the Android mouse pointer and release the secondary button', () => {
  const down = touchPacket('down', 0.5, 1, 300, 600, true);
  const up = touchPacket('up', 0.5, 1, 300, 600, true);
  const finger = touchPacket('down', 0.5, 1, 300, 600);
  assert.equal(down.readBigInt64BE(2), -1n);
  assert.equal(finger.readBigInt64BE(2), 0n);
  assert.equal(down.readUInt32BE(14), 599);
  assert.equal(down.readUInt32BE(24), 2);
  assert.equal(up.readUInt32BE(24), 2);
  assert.equal(down.readUInt32BE(28), 2);
  assert.equal(up.readUInt32BE(28), 0);
  assert.equal(up.readUInt16BE(22), 0);
});
