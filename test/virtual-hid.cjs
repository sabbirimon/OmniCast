'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { attach, detach, report, validateShortcuts } = require('../src/virtual-hid.cjs');
const { exportProfile, importProfile, defaultProfile } = require('../src/game-profiles.cjs');

test('both virtual HID devices use length-prefixed names and complete descriptors', () => {
  const packets = attach('Test panel');
  for (const [i, packet] of packets.entries()) {
    const length = packet[7], desc = 8 + length;
    assert.equal(packet[0], 12);
    assert.equal(packet.subarray(8, desc).toString(), i ? 'Test panel Mouse' : 'Test panel Keys');
    assert.equal(packet.readUInt16BE(desc), packet.length - desc - 2);
    assert.equal(packet.at(-1), 0xc0);
  }
});
test('held keys, modifiers and signed relative mouse movement have the advertised report lengths', () => {
  const keys = report({ type: 'keys', mods: 3, keys: [4, 22] });
  assert.deepEqual([...keys.subarray(5)], [3,0,4,22,0,0,0,0]);
  const mouse = report({ type: 'mouse', buttons: 3, dx: -3, dy: 6, wheel: -1 });
  assert.deepEqual([...mouse.subarray(5)], [3,253,6,255]);
  assert.deepEqual(detach().map(packet => packet[0]), [13,13,14,14]);
  assert.throws(() => report({ type: 'keys', keys: Array(7).fill(4), mods: 0 }));
});
test('programmable HID shortcuts survive profile export and import', () => {
  const profile=defaultProfile('example.game');
  profile.hidShortcuts=[{ name:'Jump', type:'keys', mods:2, keys:[44] },{name:'Aim',type:'mouse',buttons:2}];
  assert.deepEqual(importProfile(exportProfile(profile)).hidShortcuts, profile.hidShortcuts);
  assert.throws(()=>validateShortcuts([{name:'Bad',type:'mouse',buttons:128}]));
});
