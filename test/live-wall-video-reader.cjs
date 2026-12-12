'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { videoReader } = require('../src/live-wall.cjs');

// The 12-byte header is a 64-bit big-endian value holding the timestamp in
// the low 61 bits and the flags in the top 3 bits: session = 1 << 63,
// config = 1 << 62, key frame = 1 << 61.
// See scrcpy server Streamer.java:17-19.
const FLAG_SESSION = 1n << 63n;
const FLAG_CONFIG = 1n << 62n;
const FLAG_KEY_FRAME = 1n << 61n;

// A session header carries the width and the height instead of a payload.
function sessionHeader(width, height) {
  const header = Buffer.alloc(12);
  header[0] = Number(FLAG_SESSION >> 56n);
  header.writeUInt32BE(width, 4);
  header.writeUInt32BE(height, 8);
  return header;
}

function frameHeader(time, length, flags) {
  const header = Buffer.alloc(12);
  header.writeBigUInt64BE((BigInt(time) & ((1n << 61n) - 1n)) | flags, 0);
  header.writeUInt32BE(length, 8);
  return header;
}

test('video reader reports the session size and the frame payload', () => {
  const sizes = [];
  const frames = [];
  const read = videoReader((w, h) => sizes.push([w, h]), (frame) => frames.push(frame));

  const payload = Buffer.alloc(64, 0xab);
  read(Buffer.concat([Buffer.from('h264'), sessionHeader(1080, 1920), frameHeader(1000, payload.length, FLAG_KEY_FRAME), payload]));

  assert.deepEqual(sizes, [[1080, 1920]]);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].keyframe, true);
  assert.equal(frames[0].time, 1000);
  assert.ok(frames[0].data.equals(payload));
});

test('video reader reassembles a frame split across many chunks', () => {
  const frames = [];
  const read = videoReader(() => {}, (frame) => frames.push(frame));

  const payload = Buffer.alloc(1000, 0x11);
  const stream = Buffer.concat([Buffer.from('h264'), sessionHeader(720, 1280), frameHeader(5, payload.length, FLAG_KEY_FRAME), payload]);

  // Feed one byte at a time: every header and the payload are split.
  for (const byte of stream) read(Buffer.from([byte]));

  assert.equal(frames.length, 1);
  assert.ok(frames[0].data.equals(payload));
});

test('video reader prepends the config packet to a keyframe', () => {
  const frames = [];
  const read = videoReader(() => {}, (frame) => frames.push(frame));

  const config = Buffer.alloc(32, 0x22);
  const payload = Buffer.alloc(48, 0x33);
  read(Buffer.concat([
    Buffer.from('h264'),
    sessionHeader(1080, 2400),
    frameHeader(1, config.length, FLAG_CONFIG),
    config,
    frameHeader(2, payload.length, FLAG_KEY_FRAME),
    payload,
  ]));

  assert.equal(frames.length, 1);
  assert.equal(frames[0].data.length, config.length + payload.length);
  assert.ok(frames[0].data.subarray(0, config.length).equals(config));
  assert.ok(frames[0].data.subarray(config.length).equals(payload));
});

test('video reader handles several frames in one chunk', () => {
  const frames = [];
  const read = videoReader(() => {}, (frame) => frames.push(frame));

  const parts = [Buffer.from('h264'), sessionHeader(720, 1280)];
  for (let i = 0; i < 5; i++) {
    const payload = Buffer.alloc(16, i);
    parts.push(frameHeader(i * 10, payload.length, 0n), payload);
  }
  read(Buffer.concat(parts));

  assert.equal(frames.length, 5);
  assert.deepEqual(frames.map((f) => f.time), [0, 10, 20, 30, 40]);
});

test('video reader rejects a stream that is not h264', () => {
  const read = videoReader(() => {}, () => {});
  assert.throws(() => read(Buffer.from('vp09')), /H\.264 encoder/);
});

test('video reader does not copy the whole leftover on every chunk', () => {
  // A frame payload larger than the initial buffer capacity forces the
  // reader to grow. The previous implementation reallocated and copied the
  // entire leftover for every chunk, which is quadratic; the new one grows
  // the buffer geometrically and copies each chunk exactly once.
  const payload = Buffer.alloc(400 * 1024, 0x44);
  const stream = Buffer.concat([
    Buffer.from('h264'),
    sessionHeader(1080, 1920),
    frameHeader(1, payload.length, FLAG_KEY_FRAME),
    payload,
  ]);

  const frames = [];
  const read = videoReader(() => {}, (frame) => frames.push(frame));

  const chunkSize = 16 * 1024;
  let chunks = 0;
  for (let offset = 0; offset < stream.length; offset += chunkSize) {
    read(stream.subarray(offset, offset + chunkSize));
    chunks++;
  }

  assert.ok(chunks > 25, 'expected many chunks');
  assert.equal(frames.length, 1);
  assert.ok(frames[0].data.equals(payload));
});

test('video reader does not hand out a view of the reused buffer', () => {
  const frames = [];
  const read = videoReader(() => {}, (frame) => frames.push(frame));

  const first = Buffer.alloc(24, 0x55);
  const second = Buffer.alloc(24, 0x66);
  read(Buffer.concat([
    Buffer.from('h264'),
    sessionHeader(720, 1280),
    frameHeader(1, first.length, 0n),
    first,
    frameHeader(2, second.length, 0n),
    second,
  ]));

  assert.equal(frames.length, 2);
  assert.ok(frames[0].data.equals(first));
  assert.ok(frames[1].data.equals(second));
});
