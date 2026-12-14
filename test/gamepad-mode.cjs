'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { GAMEPAD_MODES, defaults, normalizePreferences } = require('../src/preferences.cjs');
const { mirrorArgs } = require('../src/devices.cjs');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');

test('the gamepad is off by default', () => {
  assert.equal(defaults.gamepad, 'off');
  assert.equal(normalizePreferences({}).gamepad, 'off');
});

test('the three gamepad modes are offered', () => {
  assert.deepEqual(GAMEPAD_MODES, ['off', 'uhid', 'aoa']);
});

test('a gamepad mode is stored', () => {
  assert.equal(normalizePreferences({ gamepad: 'uhid' }).gamepad, 'uhid');
  assert.equal(normalizePreferences({ gamepad: 'aoa' }).gamepad, 'aoa');
});

test('an unknown gamepad mode falls back to off', () => {
  assert.equal(normalizePreferences({ gamepad: 'xbox' }).gamepad, 'off');
  assert.equal(normalizePreferences({ gamepad: '' }).gamepad, 'off');
});

test('an older preferences file holds a boolean and is read as uhid', () => {
  assert.equal(normalizePreferences({ gamepad: true }).gamepad, 'uhid');
  assert.equal(normalizePreferences({ gamepad: false }).gamepad, 'off');
});

test('the mirror forwards the gamepad in the chosen mode', () => {
  const base = { size: '1440', fps: '0', bitRate: '8', codec: 'h264', keyboard: 'default',
    mouse: 'default', rightClick: 'auto', decoder: 'auto', clipboard: true, keepActive: false,
    screenOff: false, showTouches: false, fullscreen: false, gamepad: 'off' };
  const uhid = mirrorArgs('serial:1', 'Phone', { ...base, gamepad: 'uhid' });
  assert.ok(uhid.includes('--gamepad=uhid'), 'The UHID gamepad mode is not passed.');
  const aoa = mirrorArgs('serial:1', 'Phone', { ...base, gamepad: 'aoa' });
  assert.ok(aoa.includes('--gamepad=aoa'), 'The AOA gamepad mode is not passed.');
  const off = mirrorArgs('serial:1', 'Phone', { ...base, gamepad: 'off' });
  assert.ok(!off.some((arg) => arg.startsWith('--gamepad')), 'The gamepad is forwarded in the off mode.');
});

test('the settings form offers the gamepad modes', () => {
  assert.ok(renderer.includes("'Gamepad', 'gamepad'"), 'There is no gamepad selector.');
  assert.ok(renderer.includes("['off', 'Do not forward the gamepad']"));
  assert.ok(renderer.includes("['uhid', 'Forward it as a USB gamepad']"));
});

test('the game profile channels are exposed and handled', () => {
  for (const channel of ['gameProfiles', 'gameProfile', 'gameProfileChange', 'gameProfileRemove',
    'gameProfileExport', 'gameProfileImport']) {
    assert.ok(preload.includes(channel + ':'), channel + ' is not exposed.');
  }
  for (const channel of ['game-profiles', 'game-profile', 'game-profile-change',
    'game-profile-remove', 'game-profile-export', 'game-profile-import']) {
    assert.ok(main.includes("'" + channel + "'"), 'The ' + channel + ' channel is not handled.');
  }
});

test('the game profiles are stored in the user data directory', () => {
  assert.ok(main.includes("'game-profiles.json'"), 'The profiles file is not in the user data directory.');
});
