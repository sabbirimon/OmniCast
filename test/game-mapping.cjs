'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  BUTTONS,
  describe,
  formatRule,
  mappingPath,
  mappingText,
  writeMapping,
} = require('../src/game-mapping.cjs');

test('a touch rule names the button and the position', () => {
  assert.equal(
    formatRule({ source: 'a', action: 'touch', x: 0.25, y: 0.75 }),
    'touch a 0.25 0.75',
  );
});

test('a swipe rule carries the end position and the duration', () => {
  assert.equal(
    formatRule({ source: 'x', action: 'swipe', x: 0.1, y: 0.2, toX: 0.9, toY: 0.8, duration: 250 }),
    'swipe x 0.1 0.2 0.9 0.8 250',
  );
});

test('a key rule names the key', () => {
  assert.equal(formatRule({ source: 'b', action: 'key', key: 'back' }), 'key b back');
});

test('a macro rule lists its steps in order', () => {
  assert.equal(
    formatRule({
      source: 'y',
      action: 'macro',
      macro: [
        { action: 'touch', x: 0.1, y: 0.1 },
        { action: 'wait', waitMs: 100 },
        { action: 'key', key: 'enter' },
      ],
    }),
    'macro y touch:0.1 0.1,wait:100,key:enter',
  );
});

test('the wait of a step is written as a step of its own', () => {
  // A step of a profile carries the wait that comes before it, so a macro
  // that waits before a tap plays the wait and then the tap.
  assert.equal(
    formatRule({
      source: 'y',
      action: 'macro',
      macro: [
        { action: 'touch', x: 0.1, y: 0.2, waitMs: 250 },
        { action: 'key', key: 'enter' },
      ],
    }),
    'macro y wait:250,touch:0.1 0.2,key:enter',
  );
});

test('a step without a wait does not add one', () => {
  assert.equal(
    formatRule({
      source: 'y',
      action: 'macro',
      macro: [{ action: 'touch', x: 0.1, y: 0.2, waitMs: 0 }],
    }),
    'macro y touch:0.1 0.2',
  );
});

test('a position outside the screen is refused', () => {
  assert.throws(
    () => formatRule({ source: 'a', action: 'touch', x: 1.5, y: 0 }),
    /between 0 and 1/,
  );
  assert.throws(
    () => formatRule({ source: 'a', action: 'touch', x: -0.1, y: 0 }),
    /between 0 and 1/,
  );
  assert.throws(
    () => formatRule({ source: 'a', action: 'touch', x: Number.NaN, y: 0 }),
    /between 0 and 1/,
  );
});

test('a rule without a button is refused', () => {
  assert.throws(() => formatRule({ action: 'touch', x: 0, y: 0 }), /controller button/);
  assert.throws(() => formatRule({ source: '  ', action: 'touch', x: 0, y: 0 }), /controller button/);
});

test('an axis mapping is not written to the table', () => {
  assert.throws(
    () => formatRule({ source: 'left_stick', action: 'axis', axis: 'lx', invert: false }),
    /cannot be written/,
  );
});

test('a macro step that cannot be written is refused', () => {
  assert.throws(
    () => formatRule({ source: 'y', action: 'macro', macro: [{ action: 'wait', waitMs: 60000 }] }),
    /at most 30 seconds/,
  );
});

test('the table of a profile lists every rule it can write', () => {
  const text = mappingText({
    mapping: [
      { source: 'a', action: 'touch', x: 0.5, y: 0.5 },
      { source: 'b', action: 'key', key: 'back' },
      // An axis entry cannot be written, so it is left out and the rest of
      // the table still works.
      { source: 'left_stick', action: 'axis', axis: 'lx', invert: false },
    ],
  });
  const rules = text.split('\n').filter(line => line && !line.startsWith('#'));
  assert.deepEqual(rules, ['touch a 0.5 0.5', 'key b back']);
});

test('the table holds no identity of the phone', () => {
  const text = mappingText({
    mapping: [{ source: 'a', action: 'touch', x: 0.5, y: 0.5 }],
  });
  // A serial number, a MAC address or a path would have to come from
  // somewhere, and nothing in a mapping carries one.
  assert.ok(!/serial|imei/i.test(text), 'the table names an identifier');
  assert.ok(!/[0-9a-f]{2}(:[0-9a-f]{2}){5}/i.test(text), 'the table holds an address');
  assert.ok(!/(users|home|var|tmp)\//i.test(text), 'the table holds a path');
});

test('the table is written to a file that only the user can read', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-mapping-'));
  const file = path.join(directory, 'table.txt');
  writeMapping(file, { mapping: [{ source: 'a', action: 'touch', x: 0.5, y: 0.5 }] });
  assert.ok(fs.existsSync(file), 'the table was not written');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'the table is not private');
  fs.rmSync(directory, { recursive: true, force: true });
});

test('the table of a profile is written next to the other tables', () => {
  const file = mappingPath('/tmp/tables', 'com.example.game');
  assert.equal(file, path.join('/tmp/tables', 'gamepad-com.example.game.txt'));
});

test('a package name cannot escape the directory of the tables', () => {
  const file = mappingPath('/tmp/tables', '../../etc/passwd');
  assert.equal(path.dirname(file), '/tmp/tables', 'the table left the directory');
});

test('the rules of a profile carry the label of the button', () => {
  const described = describe({
    mapping: [{ source: 'left_shoulder', action: 'touch', x: 0, y: 0 }],
  });
  assert.equal(described[0].label, 'LB');
  assert.equal(described[0].action, 'touch');
});

test('every button the editor offers has a label', () => {
  for (const button of BUTTONS) {
    const described = describe({ mapping: [{ source: button, action: 'touch', x: 0, y: 0 }] });
    assert.ok(described[0].label, 'the ' + button + ' button has no label');
  }
});
