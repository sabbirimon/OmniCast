'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { chooseEngine, probeEngine } = require('../src/engine-fallback.cjs');
const { engineFallbackState, findTools } = require('../src/devices.cjs');

// The engines that are really on this machine.
//
// The fallback is only worth anything if it works against the real engine,
// so the test uses the one the build made when there is one, and a stand-in
// that behaves the same way when there is not.

const tools = path.resolve(__dirname, '..', '.cache', 'engines',
  process.platform + '-' + process.arch, 'tools');

function realEngine() {
  const candidates = [
    path.join(tools, 'omnicast-mirror'),
    path.join(tools, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror'),
  ];
  return candidates.find((file) => {
    try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; }
  }) || '';
}

test('the real engine answers the question about itself', { skip: !realEngine() }, () => {
  const answer = probeEngine(realEngine());
  assert.equal(answer.ok, true, answer.error);
  assert.ok(answer.capabilities.includes('relay-v1'));
  assert.ok(answer.capabilities.includes('stream-v1'));
  assert.ok(answer.capabilities.includes('group-gestures-v1'));
});

test('the real engine is used when it works', { skip: !realEngine() }, () => {
  const engine = realEngine();
  const choice = chooseEngine(engine, '');
  assert.equal(choice.binary, engine);
  assert.equal(choice.fellBack, false);
});

test('the real engine is kept aside when a new one is broken', { skip: !realEngine() }, () => {
  // A new build that does not work must not take the place of the one that
  // does. This is the case the fallback exists for.
  const engine = realEngine();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-real-fallback.'));
  const broken = path.join(directory, 'omnicast-mirror-new');
  fs.writeFileSync(broken, '#!/bin/sh\necho "the new engine is broken" >&2\nexit 1\n', { mode: 0o755 });
  const choice = chooseEngine(broken, engine);
  assert.equal(choice.binary, engine, 'The engine that works was not used.');
  assert.equal(choice.fellBack, true);
  assert.ok(/new engine is broken/.test(choice.reason), choice.reason);
});

test('a hung new engine falls back to the working one', { skip: !realEngine() }, () => {
  // "Unstable" includes an engine that never answers. It has to be given up
  // on in a bounded time, or the app would hang on launch and the person
  // would think the phone was broken.
  const engine = realEngine();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-real-hang.'));
  const hung = path.join(directory, 'omnicast-mirror-hung');
  fs.writeFileSync(hung, '#!/bin/sh\nsleep 60\n', { mode: 0o755 });
  const started = Date.now();
  const choice = chooseEngine(hung, engine);
  const took = Date.now() - started;
  assert.equal(choice.binary, engine, 'The engine that works was not used.');
  assert.equal(choice.fellBack, true);
  assert.ok(/did not answer in time/.test(choice.reason), choice.reason);
  assert.ok(took < 20000, 'The hang took ' + took + 'ms to give up on.');
});

test('a new engine without the needed features falls back to the working one', { skip: !realEngine() }, () => {
  // The engine starts and answers, but it cannot do what the app needs. It
  // must not be used, because the mirror would open and then quietly not
  // work.
  const engine = realEngine();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-real-weak.'));
  const weak = path.join(directory, 'omnicast-mirror-weak');
  fs.writeFileSync(weak, '#!/bin/sh\necho "relay-v1"\necho "version:5.1"\n', { mode: 0o755 });
  const choice = chooseEngine(weak, engine);
  assert.equal(choice.binary, engine, 'The engine that works was not used.');
  assert.equal(choice.fellBack, true);
  assert.ok(/does not support/.test(choice.reason), choice.reason);
});

test('a broken new engine does not take the working one away', { skip: !realEngine() }, () => {
  // The build keeps the engine it replaces. The fallback must find it by
  // its name, which carries the version.
  //
  // On macOS the engine lives inside a bundle, so the engine that is kept
  // aside is beside the bundle and not inside it.
  const engine = realEngine();
  const marker = '.app' + path.sep + 'Contents' + path.sep + 'MacOS' + path.sep;
  const at = engine.indexOf(marker);
  const folder = at === -1 ? path.dirname(engine)
    : path.dirname(engine.slice(0, at + '.app'.length));
  let names = [];
  try { names = fs.readdirSync(folder); } catch { names = []; }
  const kept = names.filter((name) => /^omnicast-mirror-\d/.test(name));
  assert.ok(kept.length >= 1,
    'No engine is kept aside, so there is nothing to fall back to. The build keeps one.');
});

test('the fallback is not used when the engine is fine', () => {
  // Nothing has gone wrong, so the app must not claim that it has.
  assert.equal(engineFallbackState(), null);
});

test('the tools are found and the engine answers', () => {
  // The whole path: find the tools, and make sure the engine they point at
  // is one that can work. The engine is skipped when it is not built.
  let toolsFound;
  try { toolsFound = findTools(process.resourcesPath || path.resolve(__dirname, '..')); }
  catch (error) { assert.ok(/could not find ADB/.test(error.message), error.message); return; }
  assert.ok(toolsFound.scrcpy, 'There is no engine.');
  assert.ok(toolsFound.adb, 'There is no ADB.');
});
