'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  FORMAT_VERSION,
  GAMEPAD_MODES,
  createGameProfiles,
  defaultProfile,
  exportProfile,
  importProfile,
  validateProfile,
} = require('../src/game-profiles.cjs');

function store() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-profiles.'));
  const file = path.join(dir, 'game-profiles.json');
  return { dir, file, profiles: createGameProfiles({ file }) };
}

test('the gamepad modes are the three that exist', () => {
  assert.deepEqual(GAMEPAD_MODES, ['uhid', 'aoa', 'off']);
});

test('a profile is created empty for a game that has none', () => {
  const { profiles } = store();
  const profile = profiles.ensure('com.example.game');
  assert.equal(profile.package, 'com.example.game');
  assert.equal(profile.gamepad, 'off');
  assert.deepEqual(profile.mapping, []);
});

test('the profile of a game is found again', () => {
  const { profiles } = store();
  profiles.ensure('com.example.game');
  assert.ok(profiles.get('com.example.game'));
  assert.equal(profiles.get('com.other.game'), null);
});

test('a profile needs a real Android package name', () => {
  assert.throws(() => validateProfile({ package: 'nope', gamepad: 'off', mapping: [], macros: [] }));
  assert.throws(() => validateProfile({ package: 'com example game', gamepad: 'off', mapping: [], macros: [] }));
  assert.throws(() => validateProfile({ package: '', gamepad: 'off', mapping: [], macros: [] }));
  assert.ok(validateProfile({ package: 'com.example.game', gamepad: 'off', mapping: [], macros: [] }));
});

test('the gamepad mode is one of the three', () => {
  assert.throws(() => validateProfile({ package: 'com.a.b', gamepad: 'xbox', mapping: [], macros: [] }));
  for (const mode of GAMEPAD_MODES) {
    assert.ok(validateProfile({ package: 'com.a.b', gamepad: mode, mapping: [], macros: [] }));
  }
});

test('a touch mapping needs a normalised position', () => {
  const base = { action: 'touch', source: 'button.a' };
  assert.throws(() => validateProfile({ package: 'com.a.b', gamepad: 'off', macros: [], mapping: [{ ...base, x: 1.5, y: 0.5 }] }));
  assert.throws(() => validateProfile({ package: 'com.a.b', gamepad: 'off', macros: [], mapping: [{ ...base, x: 0.5 }] }));
  assert.ok(validateProfile({ package: 'com.a.b', gamepad: 'off', macros: [], mapping: [{ ...base, x: 0.5, y: 0.5 }] }));
});

test('a swipe mapping needs both ends and a duration', () => {
  const base = { action: 'swipe', source: 'axis.left.y' };
  assert.throws(() => validateProfile({ package: 'com.a.b', gamepad: 'off', macros: [], mapping: [{ ...base, x: 0.5, y: 0.5, toX: 0.5, toY: 0.5 }] }));
  assert.ok(validateProfile({ package: 'com.a.b', gamepad: 'off', macros: [], mapping: [{ ...base, x: 0.5, y: 0.5, toX: 0.9, toY: 0.5, duration: 200 }] }));
});

test('a macro is bounded and its steps are checked', () => {
  assert.throws(() => validateProfile({ package: 'com.a.b', gamepad: 'off', mapping: [], macros: [{ steps: [] }] }));
  assert.throws(() => validateProfile({ package: 'com.a.b', gamepad: 'off', mapping: [], macros: [{ steps: [{ action: 'jump', waitMs: 10 }] }] }));
  assert.throws(() => validateProfile({ package: 'com.a.b', gamepad: 'off', mapping: [], macros: [{ steps: [{ action: 'touch', waitMs: 99999 }] }] }));
  assert.ok(validateProfile({ package: 'com.a.b', gamepad: 'off', mapping: [], macros: [{ steps: [{ action: 'touch', waitMs: 10 }] }] }));
});

test('the profiles are stored and read back', () => {
  const { file, profiles } = store();
  profiles.ensure('com.example.game');
  profiles.update('com.example.game', { gamepad: 'uhid' });
  const reopened = createGameProfiles({ file });
  assert.equal(reopened.get('com.example.game').gamepad, 'uhid');
});

test('the stored file is written atomically and holds the version', () => {
  const { file, profiles } = store();
  profiles.ensure('com.example.game');
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(stored.version, FORMAT_VERSION);
  assert.equal(stored.profiles.length, 1);
  assert.ok(!fs.existsSync(file + '.tmp'));
});

test('an update replaces the profile of that game only', () => {
  const { profiles } = store();
  profiles.ensure('com.a.game');
  profiles.ensure('com.b.game');
  profiles.update('com.a.game', { gamepad: 'aoa' });
  assert.equal(profiles.get('com.a.game').gamepad, 'aoa');
  assert.equal(profiles.get('com.b.game').gamepad, 'off');
});

test('the export carries the version and the game settings', () => {
  const profile = { ...defaultProfile('com.example.game'), gamepad: 'uhid' };
  const exported = exportProfile(profile);
  assert.equal(exported.format, 'omnicast.game-profile');
  assert.equal(exported.version, FORMAT_VERSION);
  assert.equal(exported.gamepad, 'uhid');
});

test('the export never carries the identity of the phone', () => {
  const profile = {
    ...defaultProfile('com.example.game'),
    name: 'Racing game',
    mapping: [{ action: 'touch', source: 'button.a', x: 0.5, y: 0.5 }],
  };
  const exported = exportProfile(profile);
  const text = JSON.stringify(exported);
  assert.ok(!/serial|imei/i.test(text), 'The export holds an identifier.');
  assert.ok(!/[0-9a-f]{2}(?::[0-9a-f]{2}){5}/i.test(text), 'The export holds a MAC address.');
  assert.ok(!/(?:home|users|var|etc)\//i.test(text), 'The export holds a path.');
});

test('an export that would leak the identity is refused', () => {
  const profile = { ...defaultProfile('com.example.game'), name: 'Serial A202SH' };
  assert.throws(() => exportProfile(profile));
});

test('an exported profile is imported again', () => {
  const profile = { ...defaultProfile('com.example.game'), gamepad: 'uhid' };
  const imported = importProfile(exportProfile(profile));
  assert.equal(imported.package, 'com.example.game');
  assert.equal(imported.gamepad, 'uhid');
  assert.notEqual(imported.id, profile.id);
});

test('a file that is not a game profile is refused', () => {
  assert.throws(() => importProfile({ format: 'something.else' }));
  assert.throws(() => importProfile({ format: 'omnicast.game-profile', version: 99 }));
});

test('an imported profile joins the store', () => {
  const { profiles } = store();
  const exported = exportProfile({ ...defaultProfile('com.example.game'), gamepad: 'aoa' });
  profiles.adopt(exported);
  assert.equal(profiles.get('com.example.game').gamepad, 'aoa');
});

test('a profile can be removed', () => {
  const { profiles } = store();
  profiles.ensure('com.example.game');
  profiles.remove('com.example.game');
  assert.equal(profiles.get('com.example.game'), null);
});
