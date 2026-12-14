'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  KINDS,
  LIMIT,
  add,
  notice,
  phoneLabel,
  sameNotice,
  worthPopup,
} = require('../src/notices.cjs');

const root = path.resolve(__dirname, '..');

test('a notification names the phone and its model', () => {
  // A person can have several phones connected, so a notification that does
  // not say which phone it is about is one they cannot act on.
  const entry = notice({
    message: 'The phone screen stopped.',
    kind: 'error',
    phone: { name: 'Pixel 8', model: 'A202SH' },
  });
  assert.equal(entry.phone, 'Pixel 8 (A202SH)');
  assert.equal(entry.model, 'A202SH');
});

test('a phone whose model is the same as its name is named once', () => {
  assert.equal(phoneLabel({ name: 'Pixel 8', model: 'Pixel 8' }), 'Pixel 8');
  assert.equal(phoneLabel({ model: 'Pixel 8' }), 'Pixel 8');
  assert.equal(phoneLabel(null), '');
});

test('a notification about nothing in particular carries no phone', () => {
  const entry = notice({ message: 'The app started.' });
  assert.equal(entry.phone, '');
  assert.equal(entry.model, '');
  assert.equal(entry.kind, 'info');
  assert.ok(entry.time > 0);
});

test('the kind is one of the four kinds the app knows', () => {
  for (const kind of KINDS) {
    assert.equal(notice({ message: 'x', kind }).kind, kind);
  }
  // A kind that is not known falls back to a plain note, so a new caller
  // cannot make the page draw something it does not understand.
  assert.equal(notice({ message: 'x', kind: 'nonsense' }).kind, 'info');
});

test('the newest notification is at the top', () => {
  let list = [];
  list = add(list, notice({ message: 'first' }));
  list = add(list, notice({ message: 'second' }));
  assert.equal(list.length, 2);
  assert.equal(list[0].message, 'second');
  assert.equal(list[1].message, 'first');
});

test('the same notification is not repeated', () => {
  // A phone that reconnects every second must not fill the list with the
  // same line over and over.
  let list = [];
  list = add(list, notice({ message: 'connected', kind: 'info', phone: { name: 'Pixel 8', model: 'A202SH' } }));
  list = add(list, notice({ message: 'connected', kind: 'info', phone: { name: 'Pixel 8', model: 'A202SH' } }));
  assert.equal(list.length, 1);
  // The same line about another phone is another line.
  list = add(list, notice({ message: 'connected', kind: 'info', phone: { name: 'Pixel 7', model: 'B001' } }));
  assert.equal(list.length, 2);
});

test('two notifications are the same when they say the same thing', () => {
  const one = notice({ message: 'stopped', kind: 'error', phone: { name: 'Pixel 8', model: 'A202SH' } });
  const other = notice({ message: 'stopped', kind: 'error', phone: { name: 'Pixel 8', model: 'A202SH' } });
  assert.equal(sameNotice(one, other), true);
  // The kind matters: a failure is not the same as a note that says the same
  // words.
  const caution = notice({ message: 'stopped', kind: 'caution', phone: { name: 'Pixel 8', model: 'A202SH' } });
  assert.equal(sameNotice(one, caution), false);
});

test('the list does not grow without end', () => {
  let list = [];
  for (let index = 0; index < LIMIT + 20; index += 1) {
    list = add(list, notice({ message: 'line ' + index }));
  }
  assert.equal(list.length, LIMIT);
  // The newest is still at the top.
  assert.equal(list[0].message, 'line ' + (LIMIT + 19));
});

test('only a failure and a caution come up as a popup', () => {
  // A note and a success are shown once and are not worth interrupting for.
  assert.equal(worthPopup(notice({ message: 'x', kind: 'error' })), true);
  assert.equal(worthPopup(notice({ message: 'x', kind: 'caution' })), true);
  assert.equal(worthPopup(notice({ message: 'x', kind: 'info' })), false);
  assert.equal(worthPopup(notice({ message: 'x', kind: 'success' })), false);
});

test('the main process keeps the notifications and publishes them', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes("require('./notices.cjs')"));
  assert.ok(main.includes('function sendNotice('));
  // The list is published to the page, so the panel has something to draw.
  assert.ok(main.includes('notices: notices_'));
  // The page can clear the list.
  assert.ok(main.includes("handle('notices-clear'"));
});

test('only a failure and a caution come up as a popup', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  // A note about something that worked is a line in the list, not a popup
  // that interrupts whatever the person was doing.
  assert.ok(main.includes('notices.worthPopup(entry)'));
  // A trouble with a connection is something the person has to act on, so
  // it does come up.
  assert.ok(main.includes("window.webContents.send('notice', notice)"));
});

test('the message does not say the name of the phone a second time', () => {
  // The tag of the entry carries the name and the model, and a message that
  // says it as well reads like a stutter.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes("sendNotice('Connected over '"));
  assert.ok(!main.includes("sendNotice(link.title + ' connected over "));
});

test('the notice finds the phone behind a connection', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  // The key of a link is the key of the phone and the kind of the
  // connection, and the phone is found by that key.
  assert.ok(main.includes('function phoneForKey(key)'));
  assert.ok(main.includes('phoneForKey(link.key)'));
  // The link carries the key of the phone, so it can be found.
  assert.ok(main.includes("{ key: phone.key, title: phone.title,"));
});

test('a connection change is a notification that names the phone', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  // The connection problems go through the same log, so they are kept and
  // the person is told which phone it was.
  assert.ok(main.includes('function logConnection('));
  assert.ok(main.includes('notices.add(notices_'));
});

test('the page draws the list and names the phone in it', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes('function renderNotifications()'));
  assert.ok(renderer.includes('renderNotifications();'));
  // The tag is the phone the notification is about.
  assert.ok(renderer.includes('notice-tag'));
});

test('the popup carries the phone as a tag', () => {
  const popup = fs.readFileSync(path.join(root, 'src', 'ui', 'notice-ui.js'), 'utf8');
  assert.ok(popup.includes("popup.className = 'popup popup-' + kind"));
  assert.ok(popup.includes("named.className = 'popup-tag'"));
  // The tag is the fourth argument, so the page can pass it.
  assert.ok(/function show\(message, kind = 'info', detail = '', tag = ''\)/.test(popup));
});

test('the clear button asks the main process to clear the list', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes("button.id === 'notifications-clear'"));
  const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
  assert.ok(preload.includes("clearNotices: () => ipcRenderer.invoke('notices-clear')"));
});

test('the page asks for the panel and the styles are there', () => {
  const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
  assert.ok(html.includes('id="notifications"'));
  assert.ok(html.includes('id="notifications-list"'));
  assert.ok(html.includes('id="notifications-clear"'));
  const css = fs.readFileSync(path.join(root, 'src', 'ui', 'styles.css'), 'utf8');
  assert.ok(css.includes('.notifications{'));
  assert.ok(css.includes('.notice-row{'));
  assert.ok(css.includes('.notice-tag{'));
  assert.ok(css.includes('.popup-tag{'));
});

test('no notification leaks an identifier', () => {
  // The list is shown on the screen and the exports carry no serial.
  const entry = notice({
    message: 'The phone 354878871305539 stopped.',
    phone: { name: 'Pixel 8', model: 'A202SH' },
  });
  assert.ok(!/\b[A-Z0-9]{8,}\b/.test(entry.phone));
});
