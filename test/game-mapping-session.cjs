'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { tableDirectory, tableFor, tableForSession } = require('../src/game-mapping-session.cjs');
const { mirrorArgs } = require('../src/devices.cjs');

const PROFILE = {
  package: 'com.example.game',
  mapping: [{ source: 'a', action: 'touch', x: 0.5, y: 0.5 }],
};

function work() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-mapping-session-'));
}

test('the table of a game is written to the user data directory', () => {
  const directory = work();
  try {
    const file = tableFor(PROFILE, directory);
    assert.ok(file, 'the table was not written');
    assert.equal(path.dirname(file), directory);
    assert.ok(fs.existsSync(file), 'the table is missing');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the table only the user can read', () => {
  const directory = work();
  try {
    const file = tableFor(PROFILE, directory);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a game without a mapping leaves the controller alone', () => {
  const directory = work();
  try {
    assert.equal(tableFor({ package: 'com.example.game', mapping: [] }, directory), null);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('a game without a profile leaves the controller alone', () => {
  const directory = work();
  try {
    const profiles = { get: () => null };
    assert.equal(tableForSession({ packageName: 'com.example.game', profiles, directory }), null);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the session of a game with a profile gets its table', () => {
  const directory = work();
  try {
    const profiles = { get: (name) => (name === 'com.example.game' ? PROFILE : null) };
    const file = tableForSession({ packageName: 'com.example.game', profiles, directory });
    assert.ok(file, 'the table was not written');
    assert.match(fs.readFileSync(file, 'utf8'), /^touch a 0\.5 0\.5$/m);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('the tables live beside the profiles, in the user data directory', () => {
  assert.equal(tableDirectory('/tmp/userdata'), path.join('/tmp/userdata', 'game-mappings'));
});

test('the client is given the table when there is one', () => {
  const args = mirrorArgs('phone', 'Window', {
    size: '720', fps: '30', gamepad: 'uhid', mappingTable: '/tmp/tables/gamepad-com.example.game.txt',
  });
  assert.ok(args.includes('--omnicast-mapping=/tmp/tables/gamepad-com.example.game.txt'),
    'the client was not given the table');
});

test('the client is not given a table when there is none', () => {
  const args = mirrorArgs('phone', 'Window', { size: '720', fps: '30', gamepad: 'uhid' });
  assert.equal(args.some(arg => arg.startsWith('--omnicast-mapping=')), false,
    'the client was given a table it cannot read');
});

test('the table holds no identity of the phone', () => {
  const directory = work();
  try {
    const file = tableFor(PROFILE, directory);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!/serial|imei/i.test(text), 'the table names an identifier');
    assert.ok(!/[0-9a-f]{2}(:[0-9a-f]{2}){5}/i.test(text), 'the table holds an address');
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
