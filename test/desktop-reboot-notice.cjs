'use strict';

// The notice that says the phone has to restart for the desktop mode.
//
// The phone reads the desktop mode setting when it starts, so the phone has
// to restart before the desktop mode shows. That is a step the person has to
// take, and it is not a failure of the app. It was reported as an error,
// which showed a red popup that read as "the app broke", and it said to
// "restart the phone and open it again" without saying that the mode had
// already been switched on.
//
// The kinds of notice are in src/notices.cjs:
//   info    — something happened.
//   caution — something did not work; the phone cannot do what was asked.
//   error   — something broke outright.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

test('the restart of the phone is reported as a caution, not an error', () => {
  const line = main.split('\n').find(text => text.includes('Restart the phone'));
  assert.ok(line, 'the notice about the restart of the phone is gone');
  assert.ok(line.includes("'caution'"),
    'the restart of the phone is reported as something that broke');
  assert.ok(!line.includes("'error'"),
    'the restart of the phone is reported as an error');
});

test('the notice says that the mode is already switched on', () => {
  const line = main.split('\n').find(text => text.includes('Restart the phone'));
  assert.ok(/switched on|now switched on/i.test(line),
    'the notice does not say that the desktop mode is already on');
});

test('the notice says what to do next', () => {
  const line = main.split('\n').find(text => text.includes('Restart the phone'));
  assert.ok(/restart the phone/i.test(line), 'the notice does not ask for the restart');
  assert.ok(/open the desktop mode again|open it again/i.test(line),
    'the notice does not say to open the desktop mode again');
});
