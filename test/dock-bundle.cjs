'use strict';

// The bundle of the mirror that wears the picture of the phone.
//
// The computer groups the mirror windows by the bundle they run out of. A
// bundle that is at a new path every time is a new application to the
// computer until it is told otherwise, and the user then sees a row of the
// same mark in the dock instead of one mark that holds all of the windows.
//
// So the folder of the bundle is named after the phone, and the phone screen
// and the desktop mode of one phone share it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dockIcon = fs.readFileSync(path.join(root, 'src', 'dock-icon.cjs'), 'utf8');

test('the folder of the bundle is named after the phone', () => {
  assert.ok(dockIcon.includes('omnicast-dock'), 'the bundles do not live in a folder of their own.');
  assert.ok(dockIcon.includes("path.join(os.tmpdir(), 'omnicast-dock', name)"),
    'the folder is not named after the phone.');
});

test('a new temporary folder is not made for every window', () => {
  // A fresh temporary folder for every window is what made the computer show
  // a mark for each of them.
  assert.ok(!dockIcon.includes('mkdtempSync(path.join(os.tmpdir(), \'omnicast-dock-\'))'),
    'a fresh temporary folder is made for every window.');
});

test('the name of the folder cannot be a path', () => {
  // The key of a phone is the name of a thing, but it is used to make a
  // folder, so it cannot be allowed to hold a slash or a dot-dot.
  const line = dockIcon.split('\n').find(item => item.includes("replace(/[^A-Za-z0-9._-]+/g"));
  assert.ok(line, 'the name of the folder is not made safe.');
  assert.ok(line.includes('-'), 'the name of the folder is not made safe.');
});

test('the bundles of the phones are cleared when the app ends', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes('clearDockBundles()'), 'the bundles are not cleared when the app ends.');
  assert.ok(main.includes("require('./dock-icon.cjs')"), 'the clearing is not wired in.');
});

test('a bundle is not removed while another window of the same phone is using it', () => {
  // The phone screen and the desktop mode of one phone share the bundle, so
  // ending one of them must not take the bundle away from the other.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes('removeDockBundle(bundle, deviceKey)'),
    'the bundle is removed without knowing whether another window is using it.');
  assert.ok(main.includes('--bundle.users > 0'), 'the other window of the phone is not looked for.');
});

test('the bundle of a phone is the same for its phone screen and its desktop mode', () => {
  // The bundle is made from the key of the phone, and not from the slot of
  // the session, so the two windows of one phone run out of one bundle.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes('dockBundle(scrcpy, appMark, photo, deviceKey)'),
    'the bundle is not made from the key of the phone.');
  assert.ok(!main.includes('dockBundle(scrcpy, appMark, photo, slot)'),
    'the bundle is made from the slot of the session.');
});

test('the folder of the bundle of a phone can be told apart from another', () => {
  // The clearing of the bundles keeps the ones of the phones that are still
  // mirrored, so the names have to be the names of the phones.
  const { clearDockBundles } = require('../src/dock-icon.cjs');
  const folder = path.join(os.tmpdir(), 'omnicast-dock');
  const one = path.join(folder, 'phone-one');
  const two = path.join(folder, 'phone-two');
  fs.mkdirSync(one, { recursive: true });
  fs.mkdirSync(two, { recursive: true });
  try {
    clearDockBundles(new Set(['phone-one']));
    assert.ok(fs.existsSync(one), 'the bundle of a phone that is still mirrored was removed.');
    assert.ok(!fs.existsSync(two), 'the bundle of a phone that is gone was left behind.');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
