'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

// The input benchmark measures the two ways a key can reach a phone: the
// relay socket the app uses, and the shell it falls back to.
//
// These tests are about the harness. A harness that measures the wrong thing
// reports a number that means nothing, and the number is the whole point.

test('the harness measures both ways a key reaches a phone', () => {
  const script = fs.readFileSync(path.join(root, 'scripts', 'benchmark-input.cjs'), 'utf8');
  assert.match(script, /net\.createServer/, 'the harness does not open a socket.');
  assert.match(script, /input.*keyevent/s, 'the harness does not measure the shell.');
  assert.match(script, /setNoDelay\(true\)/, 'the socket is not the one the app uses.');
});

test('the shell is measured with a warm call first', () => {
  // The first shell call starts a process and opens the connection to the
  // phone. Counting it would make the shell look slower than it is.
  const script = fs.readFileSync(path.join(root, 'scripts', 'benchmark-input.cjs'), 'utf8');
  assert.match(script, /await shellKey\([^)]*\);\s*\n\s*const shells/, 'the first call is not warmed.');
});

test('the app sends a key of the virtual keyboard through the relay', () => {
  // The relay is the fast path, and the shell is only used when the client
  // has no relay.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.match(main, /if \(relay\?\.connected\)/, 'the relay is not the first path.');
  assert.match(main, /relay\.sendKey\(ACTION\.DOWN/, 'the key does not go through the relay.');
});

test('the relay falls back to the shell', () => {
  // A native client without the relay keeps working, so the shell is still
  // there.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.match(main, /input keyevent/, 'the shell path is gone.');
});
