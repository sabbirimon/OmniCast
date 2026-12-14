'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { canRaise, frontmostScript, mirrorPid } = require('../src/mirror-focus.cjs');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');

test('only a Mac can raise the window of another program', () => {
  assert.equal(canRaise('darwin'), true);
  // Linux and Windows have no way of saying this to another program, and
  // asking the desktop environment to do it is a thing that differs from one
  // to the next.
  assert.equal(canRaise('linux'), false);
  assert.equal(canRaise('win32'), false);
});

test('the script raises the window of the program with the given number', () => {
  const script = frontmostScript(4321);
  assert.ok(script.includes('System Events'));
  assert.ok(script.includes('frontmost'));
  assert.ok(script.includes('4321'));
  // The number is a number, so it is checked before it is put in the script:
  // the script is not a place where a text can hide.
  assert.throws(() => frontmostScript('1; rm -rf /'), /not a number/);
  assert.throws(() => frontmostScript(0), /not a number/);
  assert.throws(() => frontmostScript(-1), /not a number/);
  assert.throws(() => frontmostScript(1.5), /not a number/);
});

test('the number of the process of a mirror is read from the session', () => {
  assert.equal(mirrorPid({ mirror: { pid: 4321 } }), 4321);
  assert.equal(mirrorPid({}), undefined);
  assert.equal(mirrorPid({ mirror: {} }), undefined);
  assert.equal(mirrorPid(null), undefined);
});

test('the client tells the app the number of its process', () => {
  // The phone screen and the desktop mode run the very same client, so the
  // process is the only thing that tells the two windows apart.
  assert.ok(main.includes('pid: child.pid'));
});

test('the page offers a mobile view button', () => {
  assert.ok(renderer.includes('data-action="mobileView"'));
  assert.ok(renderer.includes('Mobile view'));
});

test('the mobile view button is only there when the desktop mode is on', () => {
  // The button is only there when the desktop mode is on. That is the whole
  // reason for the button: the desktop mode is a window of its own, and the
  // phone screen is another one.
  assert.ok(/desktopSession\s*\n?\s*\?\s*'<button type="button" class="button secondary" data-action="mobileView"/.test(renderer),
    'The mobile view button is not tied to the desktop mode.');
});

test('the main process answers the mobile view channel', () => {
  assert.ok(main.includes("handle('mobile-view'"));
  // The phone screen is the session without the desktop slot, so the
  // desktop mode is never mistaken for it.
  assert.ok(main.includes("const id = sessionID(key, kind, '');"));
});

test('the preload offers the mobile view channel', () => {
  assert.ok(preload.includes('mobileView'));
});

test('the mobile view does not close the desktop mode', () => {
  // The two are open at the same time, so the mobile view does not stop the
  // desktop session.
  const handler = main.slice(main.indexOf("handle('mobile-view'"), main.indexOf("handle('stop'"));
  assert.ok(!/stop\(/.test(handler), 'The mobile view stops something.');
  assert.ok(!/sessions\.delete/.test(handler), 'The mobile view deletes a session.');
});

test('the mobile view opens the phone screen when it is not mirrored', () => {
  // The phone screen is not mirrored yet, so the button opens it, as a
  // window of its own, and the desktop mode keeps running.
  const handler = main.slice(main.indexOf("handle('mobile-view'"), main.indexOf("handle('stop'"));
  assert.ok(handler.includes("startSession(key, kind, {"));
  assert.ok(handler.includes("source: 'screen'"));
  assert.ok(!handler.includes('window.focus()'));
});

test('the mobile view brings the window to the front when it is already open', () => {
  const handler = main.slice(main.indexOf("handle('mobile-view'"), main.indexOf("handle('stop'"));
  assert.ok(handler.includes('raiseMirror(session)'));
});

test('the mobile view says so when the window could not be raised', () => {
  // A computer that cannot raise the window says so rather than pretending
  // it worked.
  assert.ok(renderer.includes("raised === false"));
});

test('the mobile view button is never greyed out', () => {
  // The button does the right thing in both states: it opens the phone
  // screen when it is not mirrored, and brings it to the front when it is.
  // So it is never greyed out, because a grey button says "no" without
  // saying why, and the answer is never "no".
  const button = renderer.match(/data-action="mobileView"[^>]*>/);
  assert.ok(button, 'the mobile view button is not there.');
  assert.ok(!button[0].includes('disabled'), 'the mobile view button is greyed out.');
  assert.ok(!button[0].includes('data-start'), 'the mobile view button carries a mark that is read by nobody.');
});
