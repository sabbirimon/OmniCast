'use strict';

// The build keeps the engine it replaces, so the app can fall back to it.
//
// The engine lives in a bundle of its own on macOS, at
// "OmniCast Mirror.app/Contents/MacOS/omnicast-mirror", so after the first
// build there is no bare "omnicast-mirror" in the tools folder. The build
// used to look for that bare file only, so it never kept an engine aside on
// macOS and the fallback had nothing to fall back to.
//
// The build script is read here rather than run, because running it would
// rebuild the engine from the upstream sources, which takes a long time and
// needs the native toolchain.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const script = fs.readFileSync(path.join(root, 'scripts', 'build-mirror-engine.sh'), 'utf8');

test('the build looks for the engine inside the bundle as well', () => {
  // The engine that is working now is put aside before the new one takes its
  // place, so the build has to find it where it actually is.
  assert.ok(script.includes('OmniCast Mirror.app/Contents/MacOS/omnicast-mirror'),
    'the build does not look for the engine inside the bundle');
});

test('the build keeps the engine it replaces beside the new one', () => {
  // The kept engine is named after its own version, and the app finds it by
  // that name.
  assert.ok(/cp "\$current_engine" "\$tools\/omnicast-mirror-\$version"/.test(script),
    'the build does not keep the engine it replaces');
  assert.ok(/cp "\$tools\/scrcpy-server" "\$tools\/scrcpy-server-\$version"/.test(script),
    'the build does not keep the server that matches the engine');
});

test('the build reads the version from the engine it is keeping', () => {
  // The name of the kept engine carries the version of the engine it holds,
  // so the version is read from the engine itself.
  assert.ok(script.includes('"$current_engine" --omnicast-capabilities'),
    'the version is not read from the engine that is being kept');
});

test('the app finds the kept engine in the folder the bundle sits in', () => {
  // The app looks for the engine it can fall back to in the folder that
  // holds the bundle, and the build writes it there.
  const { knownEngines } = require('../src/engine-fallback.cjs');
  assert.equal(typeof knownEngines, 'function');

  // A folder with a kept engine in it is found by name.
  const os = require('node:os');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-kept.'));
  const kept = path.join(folder, 'omnicast-mirror-5.1');
  fs.writeFileSync(kept, '#!/bin/sh\n', { mode: 0o755 });
  try {
    assert.deepEqual(knownEngines(folder), [kept]);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
