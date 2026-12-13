'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  FEATURES,
  detailFor,
  minSdkOf,
  missing,
  missingMap,
  reasonFor,
  supports,
  warning,
} = require('../src/feature-support.cjs');

const root = path.resolve(__dirname, '..');

test('the desktop mode needs Android 10', () => {
  assert.equal(minSdkOf('desktopMode'), 29);
  assert.equal(supports(29, 'desktopMode'), true);
  assert.equal(supports(34, 'desktopMode'), true);
  assert.equal(supports(28, 'desktopMode'), false);
});

test('the sound of the phone needs Android 11', () => {
  assert.equal(minSdkOf('audioForwarding'), 30);
  assert.equal(supports(30, 'audioForwarding'), true);
  assert.equal(supports(29, 'audioForwarding'), false);
});

test('a camera needs Android 12', () => {
  assert.equal(minSdkOf('cameraMirror'), 31);
  assert.equal(supports(31, 'cameraMirror'), true);
  assert.equal(supports(30, 'cameraMirror'), false);
});

test('the sound of an app call needs Android 14', () => {
  assert.equal(minSdkOf('appCallAudio'), 34);
  assert.equal(supports(34, 'appCallAudio'), true);
  assert.equal(supports(33, 'appCallAudio'), false);
});

test('a phone whose version is not known is not refused every function', () => {
  // The app does not know that the function is missing, so it lets the
  // person try, and the phone itself is the one that says no.
  assert.equal(supports(0, 'desktopMode'), true);
  assert.equal(supports(undefined, 'desktopMode'), true);
  assert.equal(supports(0, 'audioForwarding'), true);
  assert.equal(supports(0, 'cameraMirror'), true);
});

test('the sound of an app call is refused even when the version is not known', () => {
  // The sound of an app call cannot be captured blind: the capture has to
  // know what it is attaching to.
  assert.equal(supports(0, 'appCallAudio'), false);
  assert.equal(supports(undefined, 'appCallAudio'), false);
});

test('a function that needs nothing is always there', () => {
  assert.equal(supports(21, 'somethingElse'), true);
  assert.equal(reasonFor(21, 'somethingElse'), '');
  assert.equal(detailFor(21, 'somethingElse'), '');
  assert.equal(minSdkOf('somethingElse'), 0);
});

test('the reason says what the phone cannot do and what it can do instead', () => {
  const reason = reasonFor(28, 'desktopMode');
  assert.ok(reason.includes('Android 10'));
  assert.ok(reason.includes('no desktop mode'));
  // The person is told what still works, so they are not left without a
  // next step.
  assert.ok(reason.includes('phone screen'));
  // A phone that has the function has no reason.
  assert.equal(reasonFor(34, 'desktopMode'), '');
});

test('the detail is the technical line under the reason', () => {
  assert.ok(detailFor(28, 'desktopMode').includes('freeform'));
  assert.equal(detailFor(34, 'desktopMode'), '');
});

test('the warning carries the reason and the detail', () => {
  const answer = warning(28, 'desktopMode');
  assert.ok(answer.reason.includes('Android 10'));
  assert.ok(answer.detail.includes('freeform'));
  assert.equal(warning(34, 'desktopMode'), null);
});

test('the functions a phone does not have are listed', () => {
  const list = missing(28);
  const ids = list.map((item) => item.id);
  assert.ok(ids.includes('desktopMode'));
  assert.ok(ids.includes('audioForwarding'));
  assert.ok(ids.includes('cameraMirror'));
  // Android 14 is needed for the app call, and a phone of Android 10 does
  // not have it either.
  assert.ok(ids.includes('appCallAudio'));
  // Every entry carries what the popup shows.
  for (const item of list) {
    assert.ok(item.reason.length > 10);
    assert.ok(item.label.length > 0);
  }
});

test('a phone of Android 14 has every function', () => {
  assert.deepEqual(missing(34), []);
  assert.deepEqual(missingMap(34), {});
});

test('the list is a map, so the page can look a function up by its id', () => {
  const map = missingMap(28);
  assert.ok(map.desktopMode);
  assert.equal(map.desktopMode.id, 'desktopMode');
  assert.ok(map.desktopMode.reason.includes('Android 10'));
});

test('every function has a label, a reason and a detail', () => {
  for (const feature of FEATURES) {
    assert.ok(feature.id.length > 0);
    assert.ok(feature.label.length > 0);
    assert.ok(feature.reason.length > 10, feature.id + ' has no reason');
    assert.ok(feature.detail.length > 10, feature.id + ' has no detail');
    // The reason names the version, so the person knows what is needed.
    assert.ok(/\d/.test(feature.reason), feature.id + ' names no version');
  }
});

test('the main process publishes what each phone cannot do', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes("require('./feature-support.cjs')"));
  assert.ok(main.includes('missing,'));
  // The version of the phone is found from its connections.
  assert.ok(main.includes('function phoneSdk(phone)'));
});

test('the page keeps the button enabled and says why when it is pressed', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  // The button carries the function it belongs to.
  assert.ok(renderer.includes('data-feature="desktopMode"'));
  // The press is caught before the action runs, and it shows the warning.
  assert.ok(renderer.includes('button.dataset.feature && phone && warnUnsupported(phone, button.dataset.feature)'));
  // The warning is a caution, which is the sign of a function the phone
  // lacks and not of something that broke.
  assert.ok(renderer.includes("showUnsupported(feature.reason, feature.detail || '')"));
});

test('the desktop mode dialog says why instead of doing nothing', () => {
  const desktop = fs.readFileSync(path.join(root, 'src', 'ui', 'desktop-mode-ui.js'), 'utf8');
  // The button is not disabled for a phone that is too old.
  assert.ok(desktop.includes('openButton.disabled = busy || !online || Boolean(open);'));
  assert.ok(!desktop.includes('|| !mode.supported ||'));
  // The press says why.
  assert.ok(desktop.includes("window.omniPopup?.show(feature.reason, 'caution', feature.detail || '')"));
});

test('the call capture says why instead of doing nothing', () => {
  const call = fs.readFileSync(path.join(root, 'src', 'ui', 'call-ui.js'), 'utf8');
  // The button is not greyed out for a phone that is too old.
  assert.ok(!/\$call-start'\)\.disabled = unsupportedVoip/.test(call));
  // The press says why.
  assert.ok(call.includes("showNotice(feature?.reason"));
});

test('the main process raises a caution and not a failure for these', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  // The reason comes from the shared module, so the two cannot disagree.
  assert.ok(main.includes("throw unsupported(featureSupport.reasonFor(target.sdk, 'desktopMode'))"));
  assert.ok(main.includes("throw unsupported(featureSupport.reasonFor(target.sdk, 'audioForwarding'))"));
  assert.ok(main.includes("throw unsupported(featureSupport.reasonFor(target.sdk, 'cameraMirror'))"));
  assert.ok(main.includes("throw unsupported(featureSupport.reasonFor(target.sdk, 'appCallAudio'))"));
});

test('no module leaks an identifier into a warning', () => {
  // The warning is shown to the person, and the exports carry no serial.
  for (const feature of FEATURES) {
    assert.ok(!/\b[A-Z0-9]{8,}\b/.test(feature.reason), feature.id + ' names something that looks like an identifier');
    assert.ok(!/\b[A-Z0-9]{8,}\b/.test(feature.detail), feature.id + ' names something that looks like an identifier');
  }
});
