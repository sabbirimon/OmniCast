'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  FREEFORM_MIN_SDK,
  activityName,
  disableCommands,
  enableCommands,
  freeformStartCommand,
  parseDesktopState,
  parseResolvedActivities,
  supportsDesktopMode,
  supportsFreeformWindows,
} = require('../src/desktop-mode.cjs');
const { mirrorArgs } = require('../src/devices.cjs');

const root = path.resolve(__dirname, '..');

test('only a phone of Android 10 or later has the desktop mode', () => {
  assert.equal(FREEFORM_MIN_SDK, 29);
  assert.equal(supportsDesktopMode(29), true);
  assert.equal(supportsDesktopMode(34), true);
  assert.equal(supportsDesktopMode(28), false);
  assert.equal(supportsDesktopMode(0), false);
  assert.equal(supportsDesktopMode(undefined), false);
});

test('the freeform windows need Android 11', () => {
  assert.equal(supportsFreeformWindows(30), true);
  assert.equal(supportsFreeformWindows(29), false);
});

test('the setting of the desktop mode is read from the phone', () => {
  // The phone answers with the value of the setting, and with "null" when
  // the phone does not know the setting at all.
  assert.deepEqual(parseDesktopState('1\nnull'), { supported: true, enabled: true });
  assert.deepEqual(parseDesktopState('0\nnull'), { supported: true, enabled: false });
  assert.deepEqual(parseDesktopState('null\nnull'), { supported: false, enabled: false });
  assert.deepEqual(parseDesktopState(''), { supported: false, enabled: false });
});

test('the desktop mode is turned on with the settings of the developer options', () => {
  const commands = enableCommands().map(command => command.join(' '));
  assert.ok(commands.includes('settings put global enable_freeform_support 1'));
  assert.ok(commands.includes('settings put global force_resizable_activities 1'));
  // The phone is told the same way the developer options screen tells it.
  assert.ok(commands.includes('settings put global development_enable_freeform_support 1'));
  // The multi window is what lets an app be in a window of its own.
  assert.ok(commands.includes('settings put global enable_multi_window 1'));
});

test('the desktop mode is turned off the same way', () => {
  const commands = disableCommands().map(command => command.join(' '));
  assert.ok(commands.includes('settings put global enable_freeform_support 0'));
  assert.ok(commands.includes('settings put global development_enable_freeform_support 0'));
});

test('an app is started in a floating window on the second screen', () => {
  // The windowing mode 5 is the freeform one. It was measured on a real
  // phone: the window manager then reports the windowing mode as freeform,
  // and the frame of the window is smaller than the screen.
  const command = freeformStartCommand('com.android.chrome/com.google.android.apps.chrome.Main', 16);
  assert.deepEqual(command, ['am', 'start', '--windowingMode', '5', '--display', '16',
    '-n', 'com.android.chrome/com.google.android.apps.chrome.Main']);
});

test('the screen of the desktop mode is named when it is known', () => {
  const command = freeformStartCommand('com.android.settings/.Settings', 3);
  assert.ok(command.includes('--display'));
  assert.ok(command.includes('3'));
});

test('an activity that is written short is named in full', () => {
  assert.equal(activityName('com.android.settings', '.Settings'), 'com.android.settings/.Settings');
  assert.equal(activityName('com.android.chrome', 'com.google.android.apps.chrome.Main'),
    'com.android.chrome/com.google.android.apps.chrome.Main');
});

test('the apps of the phone are read from the listing', () => {
  // The listing holds the launchers, one per line, and it may hold the
  // same one twice.
  const listing = [
    'com.android.chrome/com.google.android.apps.chrome.Main',
    'com.android.settings/.Settings',
    'com.android.chrome/com.google.android.apps.chrome.Main',
  ].join('\n');
  assert.deepEqual(parseResolvedActivities(listing), [
    { package: 'com.android.chrome', activity: 'com.google.android.apps.chrome.Main' },
    { package: 'com.android.settings', activity: '.Settings' },
  ]);
});

test('the desktop mode is mirrored in a window of its own', () => {
  // The desktop mode is a virtual display, so the client creates a second
  // screen and shows it in its own window.
  const args = mirrorArgs('device', 'OmniCast · Desktop mode', {
    virtualDisplay: '1280x800', startApp: 'com.android.settings',
  });
  assert.ok(args.includes('--new-display=1280x800'));
  assert.ok(args.includes('--start-app=com.android.settings'));
  // The window is named, so the user can tell the two windows apart.
  assert.ok(args.includes('--window-title=OmniCast · Desktop mode'));
});

test('the desktop mode keeps its own control, so the windows are used apart', () => {
  // The phone screen and the desktop are two sessions of the same phone, and
  // both of them have to take the mouse and the keyboard.
  const desktop = mirrorArgs('device', 'Desktop', { virtualDisplay: '1280x800' });
  assert.ok(!desktop.includes('--no-control'), 'the desktop mode cannot be used');
});

test('the page offers the desktop mode', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes('data-action="desktopMode"'));
  // The button says what it does next, so the user can tell whether the
  // desktop mode is already open.
  assert.ok(renderer.includes("'Close desktop mode'"));
});

test('the page has a window for the desktop mode', () => {
  const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
  assert.ok(html.includes('id="desktop-mode"'));
  assert.ok(html.includes('id="desktop-mode-open"'));
  assert.ok(html.includes('id="desktop-mode-toggle"'));
  assert.ok(html.includes('desktop-mode-ui.js'));
});

test('the main process answers the desktop mode channels', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes("handle('desktop-mode-state'"));
  assert.ok(main.includes("handle('desktop-mode-apps'"));
  assert.ok(main.includes("handle('desktop-mode-toggle'"));
  // The page cannot reach the module directly, so the file is loaded.
  assert.ok(main.includes("'/desktop-mode-ui.js'"));
});

test('the preload offers the desktop mode channels', () => {
  const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
  assert.ok(preload.includes('desktopModeState'));
  assert.ok(preload.includes('desktopModeApps'));
  assert.ok(preload.includes('desktopModeToggle'));
});

test('the phone screen and the desktop mode are two sessions of one phone', () => {
  // The session name carries the slot, so the desktop mode does not take
  // the place of the phone screen: both can be open at the same time, and
  // each of them is closed on its own.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(/function sessionID\(key, kind, slot\)/.test(main));
  assert.ok(main.includes("const slot = desktop ? 'desktop' : ''"));
  // The stop channel carries the slot, so one window can be closed while
  // the other keeps running.
  assert.ok(main.includes("handle('stop', (key, kind, slot)"));
});

test('the app is put in a window once the second screen exists', () => {
  // The number of the second screen is only known once the client has
  // created it, so the app is started after that.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes('onDisplay: desktop ?'));
  assert.ok(main.includes('launchDesktopApp'));
  assert.ok(main.includes('/New display: .*\\(id=(\\d+)\\)/'));
});
