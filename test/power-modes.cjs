'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { powerArgs, fastbootSerials, usbMode } = require('../src/power.cjs');
const { partnerId } = require('../src/rustdesk.cjs');

test('power commands are limited to the selected mode', () => {
  assert.deepEqual(powerArgs('device','off'), ['shell','reboot','-p']);
  assert.deepEqual(powerArgs('fastboot','normal'), ['reboot']);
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

test('fastboot discovery withholds controls on ambiguous serials and failed mode probes', async () => {
  const { listFastboot } = require('../src/power.cjs');
  const run = async (_file, args) => {
    if (args[0] === 'devices') return 'dup fastboot\ndup fastboot\nuser fastboot\nold fastboot\nlost fastboot';
    if (args[1] === 'user') return 'is-userspace: yes';
    if (args[1] === 'old') throw Object.assign(new Error(), {output:"FAILED (remote: 'unknown variable')"});
    assert.equal(args[1], 'lost');
    throw new Error('disconnected');
  };
  const rows = await listFastboot(run, 'fastboot');
  assert.deepEqual(rows.map(r => r.mode), ['Duplicate fastboot serial','fastbootd','fastboot','Fastboot mode unconfirmed']);
  assert.deepEqual(rows[0].actions, []);
  assert.deepEqual(rows[3].actions, []);
});

test('return to normal boot sends a plain reboot in every supported rescue mode', () => {
  for (const mode of ['recovery','sideload','bootloader','fastboot','fastbootd']) {
    assert.deepEqual(powerArgs(mode, 'normal'), ['reboot']);
    assert.throws(() => powerArgs(mode, 'safeMenu'));
  }
  assert.equal(powerArgs('device','safeMenu').includes('reboot'), false);
});

test('wireless names prefer saved aliases, match legacy serials and preserve unknown advertisements', () => {
  const {describeServices} = require('../src/wireless.cjs');
  const service = {name:'adb-AB123', address:'10.0.2.16:5555', kind:'adb'};
  const route = {key:'serial:AB123',hardwareSerial:'AB123',kind:'usb',serial:'AB123',title:'AQUOS R7'};
  function identify(name, routes, saved = [], status = []) {
    return describeServices([{...service,name}],routes,saved,status)[0];
  }
  assert.equal(identify(service.name,[route]).title,'AQUOS R7');
  assert.equal(identify(service.name,[route],[{key:route.key,name:'My R7'}]).title,'My R7');
  assert.equal(identify('opaque',[route],[],[{key:route.key,guid:'opaque'}]).title,'AQUOS R7');
  assert.equal(identify('unidentified',[route]).title,'unidentified');
  assert.equal(identify(service.name,[route]).connected,false);
});
