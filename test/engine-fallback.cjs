'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  REQUIRED_CAPABILITIES,
  probeEngine,
  engineList,
  chooseEngine,
  knownEngines,
  compareVersions,
} = require('../src/engine-fallback.cjs');

// A script that pretends to be the engine.
//
// It prints the capabilities it was given and stops, so the test does not
// need a real engine to be built.
function fakeEngine(body, name = 'engine') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-engine-test.'));
  const file = path.join(directory, name);
  fs.writeFileSync(file, '#!/bin/sh\n' + body + '\n', { mode: 0o755 });
  return file;
}

const HEALTHY = [
  'group-gestures-v1',
  'relay-v1',
  'stream-v1',
  'gamepad-rumble-v1',
  'uhid-permission-v1',
  'version:5.1',
].join('\n');

test('an engine that announces what the app needs is healthy', () => {
  const file = fakeEngine('cat <<\'EOF\'\n' + HEALTHY + '\nEOF');
  const answer = probeEngine(file);
  assert.equal(answer.ok, true, answer.error);
  assert.equal(answer.version, '5.1');
  for (const want of REQUIRED_CAPABILITIES) {
    assert.ok(answer.capabilities.includes(want), want + ' was not announced.');
  }
});

test('an engine that cannot start is not healthy', () => {
  const file = fakeEngine('echo "the engine is broken" >&2\nexit 3');
  const answer = probeEngine(file);
  assert.equal(answer.ok, false);
  assert.ok(answer.error.includes('the engine is broken'), answer.error);
});

test('an engine that hangs is not healthy', () => {
  // A client that never answers cannot be trusted to open a mirror either.
  const file = fakeEngine('sleep 30');
  const answer = probeEngine(file);
  assert.equal(answer.ok, false);
  assert.ok(/did not answer|time/i.test(answer.error), answer.error);
});

test('an engine that cannot do the relay is not healthy', () => {
  // The relay is what carries the input, so an engine without it cannot run
  // a group mirror and is not a usable engine.
  const file = fakeEngine('echo "stream-v1"\necho "group-gestures-v1"\necho "version:5.1"');
  const answer = probeEngine(file);
  assert.equal(answer.ok, false);
  assert.ok(/relay-v1/.test(answer.error), answer.error);
});

test('an engine that is not there is not healthy', () => {
  const answer = probeEngine('');
  assert.equal(answer.ok, false);
  assert.ok(answer.error.length > 0);
});

test('the new engine is used when it works', () => {
  const good = fakeEngine('cat <<\'EOF\'\n' + HEALTHY + '\nEOF', 'new');
  const older = fakeEngine('cat <<\'EOF\'\n' + HEALTHY + '\nEOF', 'old');
  const choice = chooseEngine(good, older);
  assert.equal(choice.binary, good);
  assert.equal(choice.fellBack, false);
  assert.equal(choice.reason, '');
});

test('the old engine is used when the new one is broken', () => {
  const broken = fakeEngine('exit 1', 'new');
  const older = fakeEngine('cat <<\'EOF\'\n' + HEALTHY + '\nEOF', 'old');
  const choice = chooseEngine(broken, older);
  assert.equal(choice.binary, older, 'The old engine was not used.');
  assert.equal(choice.fellBack, true);
  assert.ok(choice.reason.length > 0, 'The fallback has no reason, so the user is not told.');
});

test('the old engine is used when the new one hangs', () => {
  const broken = fakeEngine('sleep 30', 'new');
  const older = fakeEngine('cat <<\'EOF\'\n' + HEALTHY + '\nEOF', 'old');
  const choice = chooseEngine(broken, older);
  assert.equal(choice.binary, older);
  assert.equal(choice.fellBack, true);
});

test('the new engine is kept when there is no old one', () => {
  const broken = fakeEngine('exit 1');
  const choice = chooseEngine(broken, '');
  assert.equal(choice.binary, broken);
  assert.equal(choice.fellBack, false);
  assert.ok(choice.reason.length > 0);
});

test('neither engine is used when both are broken', () => {
  const first = fakeEngine('exit 1', 'new');
  const second = fakeEngine('exit 2', 'old');
  const choice = chooseEngine(first, second);
  assert.equal(choice.binary, first);
  assert.equal(choice.fellBack, false);
  assert.ok(/Neither engine works/.test(choice.reason), choice.reason);
});

test('the list of engines holds no repeats', () => {
  const one = fakeEngine('exit 0');
  assert.deepEqual(engineList(one, one), [one]);
  assert.deepEqual(engineList(one, ''), [one]);
  assert.deepEqual(engineList('', ''), []);
});

test('the engines on the disk are found by their version', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-engines-test.'));
  fs.writeFileSync(path.join(directory, 'omnicast-mirror-5.0.1'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(directory, 'omnicast-mirror-5.1'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(directory, 'scrcpy-server'), 'not an engine');
  const found = knownEngines(directory);
  assert.equal(found.length, 2);
  assert.ok(found.every((file) => file.includes('omnicast-mirror-')));
});

test('the newest old engine is the best fallback', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-engines-test.'));
  fs.writeFileSync(path.join(directory, 'omnicast-mirror-5.0.1'), '#!/bin/sh\n', { mode: 0o755 });
  fs.writeFileSync(path.join(directory, 'omnicast-mirror-5.1'), '#!/bin/sh\n', { mode: 0o755 });
  const found = knownEngines(directory);
  assert.ok(found[0].includes('5.1'), 'The newer engine was not chosen first.');
});

test('a folder that does not exist holds no engines', () => {
  assert.deepEqual(knownEngines('/tmp/omnicast-no-such-folder'), []);
  assert.deepEqual(knownEngines(''), []);
});

test('versions are compared by their numbers', () => {
  assert.ok(compareVersions('5.1', '5.0.1') > 0);
  assert.ok(compareVersions('5.0.1', '5.1') < 0);
  assert.equal(compareVersions('5.1', '5.1'), 0);
  assert.ok(compareVersions('6.0', '5.9.9') > 0);
});
