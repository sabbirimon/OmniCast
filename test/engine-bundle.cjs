'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

// On macOS the mirror client lives in a bundle of its own.
//
// A bare program has no bundle identifier, and the computer then treats
// every one of them as an application of its own. Each mirror window gets
// its own mark in the dock, and the user sees a row of the same icon
// instead of one icon that holds all of the windows. The bundle carries the
// identifier, and the computer groups the windows because of it.

test('the mirror client is put in a bundle with an identifier', () => {
  const packager = fs.readFileSync(path.join(root, 'scripts', 'package.cjs'), 'utf8');
  assert.ok(packager.includes('OmniCast Mirror.app'), 'the packager makes no bundle.');
  assert.ok(packager.includes('com.omnicast.mirror'), 'the bundle carries no identifier.');
});

test('the engine build makes the same bundle, so the running app looks the same', () => {
  const build = fs.readFileSync(path.join(root, 'scripts', 'build-mirror-engine.sh'), 'utf8');
  assert.ok(build.includes('OmniCast Mirror.app'), 'the engine build makes no bundle.');
  assert.ok(build.includes('com.omnicast.mirror'), 'the bundle carries no identifier.');
  assert.ok(build.includes('CFBundleIdentifier'), 'the bundle carries no identifier.');
});

test('the app finds the client inside the bundle', () => {
  const devices = fs.readFileSync(path.join(root, 'src', 'devices.cjs'), 'utf8');
  assert.ok(
    devices.includes("'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror'"),
    'the app does not look inside the bundle.',
  );
});

test('the marks and the server are found next to the bundle', () => {
  // The client is at "tools/OmniCast Mirror.app/Contents/MacOS/omnicast-mirror",
  // so the folder that holds the marks and the server is the one the bundle
  // sits in, which is two levels above the client.
  const { findTools } = require('../src/devices.cjs');
  const tools = path.join(root, '.cache', 'engines', process.platform + '-' + process.arch, 'tools');
  const bundle = path.join(tools, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror');
  if (!fs.existsSync(bundle)) {
    // The engine has not been built on this machine. The shape is still
    // checked by reading the code.
    const devices = fs.readFileSync(path.join(root, 'src', 'devices.cjs'), 'utf8');
    assert.ok(devices.includes('SCRCPY_ICON_DIR'), 'the marks are not found.');
    assert.ok(devices.includes('SCRCPY_SERVER_PATH'), 'the server is not found.');
    return;
  }
  const found = findTools(path.join(root, '.cache', 'no-such-resources'));
  assert.equal(found.scrcpy, bundle, 'the client inside the bundle is not used.');
  assert.equal(found.env.SCRCPY_ICON_DIR, tools, 'the marks are not found.');
  assert.equal(found.env.SCRCPY_SERVER_PATH, path.join(tools, 'scrcpy-server'), 'the server is not found.');
});

test('the name of the app is not set twice', () => {
  // The library reads the name from the environment when it starts, and a
  // name that is set twice cannot be changed afterwards. The client would
  // then say that it could not set the name it already had.
  const devices = fs.readFileSync(path.join(root, 'src', 'devices.cjs'), 'utf8');
  assert.ok(!devices.includes('SDL_APP_NAME:'), 'the name is set in the environment.');
  assert.ok(!devices.includes('SDL_APP_ID:'), 'the identifier is set in the environment.');
});

test('the client sets the identifier itself, for the systems with no bundle', () => {
  const patch = fs.readFileSync(path.join(root, 'scripts', 'omnicast-mirror.patch'), 'utf8');
  assert.ok(patch.includes('SDL_HINT_APP_ID'), 'the client does not set the identifier.');
  assert.ok(patch.includes('com.omnicast.mirror'), 'the identifier is not the one of the app.');
});

test('the bundle the engine build makes is well formed', () => {
  const build = fs.readFileSync(path.join(root, 'scripts', 'build-mirror-engine.sh'), 'utf8');
  for (const key of ['CFBundleIdentifier', 'CFBundleExecutable', 'CFBundleIconFile', 'CFBundlePackageType']) {
    assert.ok(build.includes(key), key + ' is missing from the bundle.');
  }
  assert.ok(build.includes('<string>omnicast-mirror</string>'), 'the bundle does not say what it runs.');
});
