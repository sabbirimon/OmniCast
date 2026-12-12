'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { ACTION, PRESSURE_DOWN, PRESSURE_UP, touchPacket } = require('../src/touch-packet.cjs');

// A touch is 32 bytes, and the device reads them in order, so every offset
// matters. The layout is the one the upstream client writes, in
// app/src/control_msg.c, in sc_control_msg_serialize.
test('a touch packet is 32 bytes and starts with the touch type', () => {
  const packet = touchPacket('down', 0.5, 0.5, 1080, 1920);
  assert.equal(packet.length, 32);
  assert.equal(packet[0], 2);
  assert.equal(packet[1], ACTION.down);
});

test('the four touch actions have the numbers the device expects', () => {
  assert.equal(ACTION.down, 0);
  assert.equal(ACTION.up, 1);
  assert.equal(ACTION.move, 2);
  assert.equal(ACTION.cancel, 3);
});

test('the coordinates are the share of the screen', () => {
  const packet = touchPacket('down', 0.5, 0.25, 1080, 1920);
  // The share of 0.5 of 1080 is the middle of the last pixel.
  assert.equal(packet.readUInt32BE(10), 540);
  assert.equal(packet.readUInt32BE(14), 480);
  assert.equal(packet.readUInt16BE(18), 1080);
  assert.equal(packet.readUInt16BE(20), 1920);
});

test('the edge of the screen is the last pixel', () => {
  const packet = touchPacket('down', 1, 1, 1080, 1920);
  assert.equal(packet.readUInt32BE(10), 1079);
  assert.equal(packet.readUInt32BE(14), 1919);
});

test('the pressure is full while the finger is down and none when it lifts', () => {
  assert.equal(touchPacket('down', 0.5, 0.5, 100, 100).readUInt16BE(22), PRESSURE_DOWN);
  assert.equal(touchPacket('move', 0.5, 0.5, 100, 100).readUInt16BE(22), PRESSURE_DOWN);
  assert.equal(touchPacket('up', 0.5, 0.5, 100, 100).readUInt16BE(22), PRESSURE_UP);
  assert.equal(touchPacket('cancel', 0.5, 0.5, 100, 100).readUInt16BE(22), PRESSURE_UP);
});

test('the first finger is the pointer zero and the second is minus one', () => {
  assert.equal(touchPacket('down', 0.5, 0.5, 100, 100).readBigInt64BE(2), 0n);
  assert.equal(touchPacket('down', 0.5, 0.5, 100, 100, true).readBigInt64BE(2), -1n);
});

test('the second finger carries the button that is held', () => {
  const down = touchPacket('down', 0.5, 0.5, 100, 100, true);
  const up = touchPacket('up', 0.5, 0.5, 100, 100, true);
  // The device compares the action button with the buttons that are held, so
  // the two carry the same value while the pointer is down.
  assert.equal(down.readUInt32BE(24), 2);
  assert.equal(down.readUInt32BE(28), 2);
  assert.equal(up.readUInt32BE(24), 2);
  assert.equal(up.readUInt32BE(28), 0);
});

test('the first finger holds no button', () => {
  const packet = touchPacket('down', 0.5, 0.5, 100, 100);
  assert.equal(packet.readUInt32BE(24), 0);
  assert.equal(packet.readUInt32BE(28), 0);
});

test('a share outside the screen is kept on the screen', () => {
  const packet = touchPacket('down', 2, -1, 100, 100);
  assert.equal(packet.readUInt32BE(10), 99);
  assert.equal(packet.readUInt32BE(14), 0);
});

test('an unknown action and an unusable size are refused', () => {
  assert.throws(() => touchPacket('press', 0.5, 0.5, 100, 100), /Unknown touch type/);
  assert.throws(() => touchPacket('down', 0.5, 0.5, 0, 100), /screen size is not usable/);
  assert.throws(() => touchPacket('down', 0.5, 0.5, 100, -1), /screen size is not usable/);
});
