'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  desktopSession,
  phoneScreenIsRunning,
  phoneScreenSession,
  selection,
  sessionsOf,
} = require('../src/ui/session-view.js');

const root = path.resolve(__dirname, '..');

// The two sessions of one phone: the phone screen, and the desktop mode.
const both = [
  { key: 'usb', kind: 'usb', desktop: false, state: 'running' },
  { key: 'usb', kind: 'usb', desktop: true, state: 'running' },
];

test('the sessions of one phone are found by the key and the kind', () => {
  assert.equal(sessionsOf(both, 'usb', 'usb').length, 2);
  // A different connection of the same phone is a different set of sessions.
  assert.equal(sessionsOf(both, 'usb', 'wifi').length, 0);
  // Another phone is not in this set either.
  assert.equal(sessionsOf(both, 'other', 'usb').length, 0);
});

test('the phone screen and the desktop mode are told apart', () => {
  assert.equal(phoneScreenSession(both, 'usb', 'usb').desktop, false);
  assert.equal(desktopSession(both, 'usb', 'usb').desktop, true);
});

test('the desktop mode is not the phone screen', () => {
  // The case that made the button grey: the desktop mode is the only session
  // that is open, so there is no phone screen.
  const desktopOnly = [{ key: 'usb', kind: 'usb', desktop: true, state: 'running' }];
  assert.equal(phoneScreenSession(desktopOnly, 'usb', 'usb'), undefined);
  assert.equal(phoneScreenIsRunning(desktopOnly, 'usb', 'usb'), false);
  // The desktop is still there, and it is still a session of its own.
  assert.equal(desktopSession(desktopOnly, 'usb', 'usb').desktop, true);
});

test('the phone screen is running when it is open', () => {
  assert.equal(phoneScreenIsRunning(both, 'usb', 'usb'), true);
  // With the desktop only, the phone screen is not running.
  assert.equal(phoneScreenIsRunning([{ key: 'usb', kind: 'usb', desktop: true }], 'usb', 'usb'), false);
});

test('the page knows which session it is talking about', () => {
  const state = {
    phones: [{ key: 'usb', connections: [{ kind: 'usb', state: 'device' }] }],
    sessions: both,
  };
  const view = selection(state, 'usb', 'usb');
  assert.equal(view.phone.key, 'usb');
  assert.equal(view.route.kind, 'usb');
  assert.equal(view.active.desktop, false);
  assert.equal(view.desktop.desktop, true);
});

test('the phone screen can be opened while the desktop mode is on', () => {
  // The state that used to grey the button out: the desktop mode is open and
  // the phone screen is not.
  const state = {
    phones: [{ key: 'usb', connections: [{ kind: 'usb', state: 'device' }] }],
    sessions: [{ key: 'usb', kind: 'usb', desktop: true, state: 'running' }],
  };
  const view = selection(state, 'usb', 'usb');
  // There is no phone screen to stop, so the button that starts one is
  // ready to be pressed.
  assert.equal(view.active, undefined);
  assert.equal(view.desktop.state, 'running');
});

test('the page has no session and no phone when nothing is chosen', () => {
  const view = selection({ phones: [], sessions: [] }, 'usb', 'usb');
  assert.equal(view.phone, undefined);
  assert.equal(view.route, undefined);
  assert.equal(view.active, undefined);
  assert.equal(view.desktop, undefined);
});

test('the rule is read from a file of its own, and the page loads it', () => {
  // The rule has to be proved, and the page scripts are plain browser
  // scripts with no bundler, so it lives in a file of its own.
  const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
  assert.ok(html.includes('session-view.js'));
  // It must be loaded before the renderer, which uses it.
  assert.ok(html.indexOf('session-view.js') < html.indexOf('renderer.js'));

  const view = fs.readFileSync(path.join(root, 'src', 'ui', 'session-view.js'), 'utf8');
  // The browser has no bundler, so the rule is also put on the window.
  assert.ok(view.includes('window.omniSessionView'));

  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes("require('./session-view.js')"));
  assert.ok(renderer.includes('window.omniSessionView'));
});

test('the renderer does not fall back to the desktop mode for the phone screen', () => {
  // The old line fell back to the first session, which was the desktop mode
  // when the desktop mode was the only session that was open. That greyed
  // the "Mirror & Control" button for good.
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(!/sessions\.find\(\(item\) => !item\.desktop\) \|\| sessions\[0\]/.test(renderer));
  assert.ok(renderer.includes('sessionView.selection(state, selected, transport)'));
});
