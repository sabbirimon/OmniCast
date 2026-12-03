'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { powerArgs, fastbootSerials, usbMode } = require('../src/power.cjs');
const { partnerId } = require('../src/rustdesk.cjs');

test('power commands are limited to the selected mode', () => {
  assert.deepEqual(powerArgs('device','off'), ['shell','reboot','-p']);
  assert.deepEqual(powerArgs('fastboot','restart'), ['reboot']);
  assert.deepEqual(powerArgs('recovery','loader'), ['reboot','bootloader']);
  for (const mode of ['offline','unauthorized','sideload','fastboot']) {
    assert.throws(() => powerArgs(mode,'off'));
  }
  assert.throws(() => powerArgs('fastboot','flash'));
});

test('boot mode discovery distinguishes fastboot, DFU and emergency download', () => {
  assert.deepEqual(fastbootSerials('abc123 fastboot usb:1-2\nother offline\n'), ['abc123']);
  assert.equal(usbMode(0x05ac,0x1227), 'Apple DFU');
  assert.equal(usbMode(0x05c6,0x9008), 'Qualcomm emergency download (9008)');
  assert.equal(usbMode(0x05ac,0x1234), undefined);
});

test('remote ID launcher accepts only numeric partner IDs', () => {
  assert.equal(partnerId('123 456 789'), '123456789');
  assert.throws(() => partnerId('--password'));
});
