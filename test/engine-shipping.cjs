'use strict';

// The engine that is shipped has to be ours.
//
// The app is built against features the stock client from upstream does not
// have: the live stream, the gesture groups, the relay. A build that ships
// the stock client looks fine — it starts, it finds the phone — and then
// fails on the first mirror, with the client refusing the whole command
// line because of an option it has never heard of.
//
// So the engine is checked before it is shipped, and a build that cannot find
// our engine is an error rather than a quiet fallback to the stock one.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const packager = fs.readFileSync(path.join(root, 'scripts', 'package.cjs'), 'utf8');

test('the packager asks the engine what it can do before it ships it', () => {
  assert.ok(packager.includes('verifyEngine'), 'the engine is never checked.');
  assert.ok(packager.includes('--omnicast-capabilities'), 'the engine is never asked.');
});

test('the stock engine is refused', () => {
  // The stock client refuses the question, so the check fails and the build
  // stops rather than shipping it.
  assert.ok(packager.includes('group-gestures-v1'), 'the answer of our client is not looked for.');
  assert.ok(/not the OmniCast client/.test(packager), 'the build does not say what is wrong.');
});

test('the engine that was built is found where the build puts it', () => {
  // On macOS the engine lives inside a bundle, so the path the packager
  // looks in is not the path the engine build writes to. When the two
  // disagree, the packager falls back to the stock client without saying so.
  assert.ok(packager.includes("'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror'"),
    'the packager does not look inside the bundle for the engine.');
});

test('a missing engine stops the build', () => {
  // A quiet fallback to the stock client is what let the bug through.
  assert.ok(/The OmniCast engine for/.test(packager), 'a missing engine is not an error.');
  // The engine is never taken from the downloaded stock one. That is the
  // one that was shipped by mistake, and it is the one without the features.
  assert.ok(!/original\s*;\s*\n\s*\}\s*;\s*\n\s*fs\.copyFileSync\(build, original\)/.test(packager),
    'the packager copies the stock engine when there is no engine of ours.');
  assert.ok(!/\|\| original\b/.test(packager), 'the packager falls back to the stock engine.');
});

test('a stream needs a key before the mirror is told to stream', () => {
  // A destination URL on its own is not a stream. The key is the credential
  // the destination asks for, and a client that is told to stream without one
  // refuses the whole command line, so the mirror never opens at all.
  const streaming = fs.readFileSync(path.join(root, 'src', 'streaming.cjs'), 'utf8');
  const body = streaming.slice(streaming.indexOf('function canStream'));
  assert.ok(body.includes('normalized.key.trim()'), 'the key is not looked at.');
});
