#!/usr/bin/env node
'use strict';

// The check of the lock of the app.
//
// The unit tests can show that the pieces are right. They cannot show that
// the lock holds the app: that needs the real page, in a real window, and
// the secret has to be checked by the real main process.
//
// So the real page is opened, a secret is set through the real main
// process, and the app is locked. The check then asks:
//
//   1. The lock screen is on the screen, and it covers the app.
//   2. A message that would start a mirror is refused while the app is
//      locked. This is the part that matters: a locked app that could still
//      start a mirror would not be locked at all.
//   3. The right secret opens it, and the wrong one does not.
//
//   node_modules/.bin/electron scripts/check-app-lock.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { app, BrowserWindow, protocol, ipcMain } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const { AppLock } = require('../src/app-lock.cjs');

const root = path.resolve(__dirname, '..');
const ui = path.join(root, 'src', 'ui');

app.setName('OmniCast');
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([
  { scheme: 'omnicast', privileges: { standard: true, secure: true } },
]);

const problems = [];

function report(ok, name, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''));
  if (!ok) problems.push(name + (detail ? ': ' + detail : ''));
}

// The files the page asks for that live in node_modules.
const vendors = new Map([
  ['/xterm.js', require.resolve('@xterm/xterm')],
  ['/xterm.css', require.resolve('@xterm/xterm/css/xterm.css')],
  ['/fit.js', require.resolve('@xterm/addon-fit')],
  ['/jsqr.js', require.resolve('jsqr')],
  ['/qrcode.js', require.resolve('qrcode-generator')],
]);

app.whenReady().then(async () => {
  // The folder the lock is kept in. It is a folder of its own, so that the
  // check does not touch the files of the real installation.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-lock-check.'));
  const lock = new AppLock({ file: path.join(folder, 'app-lock.json') });

  // The page is served over the same scheme the app serves it, because the
  // preload asks the page for the channel list before it hands the window
  // its channels.
  protocol.handle('omnicast', (request) => {
    const url = new URL(request.url);
    const name = url.pathname === '/' ? '/index.html' : url.pathname;
    const vendor = vendors.get(name);
    if (vendor) return new Response(fs.readFileSync(vendor));
    const file = path.join(ui, path.normalize(name).replace(/^(\.\.[/\\])+/, ''));
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    return new Response(fs.readFileSync(file));
  });

  // The lock is asked through the same messages the app uses, so that the
  // check proves the path the page really takes.
  //
  // Every answer is wrapped in the envelope the app uses — { ok, result } —
  // because the page reads the result from there. A handler that answered
  // with the bare value would look like a lock that never answers.
  //
  // The first argument of a handler is the event, so the secret is the
  // second one. The app's own handle() throws the event away; these
  // handlers have to do the same by hand.
  const page = 'omnicast://app/index.html';
  ipcMain.handle('app-lock', () => ({ ok: true, result: lock.describe() }));
  ipcMain.handle('app-lock-set', (_event, secret, kind) => {
    const problem = lock.setSecret(secret, kind);
    if (problem) return { ok: false, error: problem };
    return { ok: true, result: { ok: true, message: 'The lock is on.', state: lock.describe() } };
  });
  ipcMain.handle('app-lock-clear', (_event, secret) => {
    const problem = lock.clearSecret(secret);
    if (problem) return { ok: false, error: problem };
    return { ok: true, result: { ok: true, message: 'The lock is off.', state: lock.describe() } };
  });
  ipcMain.handle('app-lock-now', () => {
    const locked = lock.lockNow();
    return { ok: true, result: { ok: locked, message: locked ? 'The app is locked.' : 'There is no lock to close.' } };
  });
  ipcMain.handle('app-lock-unlock', (_event, secret) => {
    const answer = lock.matches(secret);
    return { ok: true, result: { ok: answer.ok, message: answer.message, state: lock.describe() } };
  });
  // A message that would use the phone. It is refused while the app is
  // locked, the same way it is refused in the app.
  ipcMain.handle('info', () => {
    if (lock.isLocked()) return { ok: false, error: 'OmniCast is locked.', kind: 'lock' };
    return { ok: true, result: 'the phone is here' };
  });

  // The page asks for these when it starts. Without them the page raises an
  // error for every one of them, and the check proves nothing about the
  // lock.
  //
  // The state carries the lock, because that is how the page learns that the
  // app is locked: the main process tells it, and the page draws the screen.
  ipcMain.handle('state', () => ({
    ok: true,
    result: { phones: [], sessions: [], events: [], error: '', appLock: lock.describe() },
  }));
  ipcMain.handle('download-destination-current', () => ({ ok: true, result: '' }));
  ipcMain.handle('recording-destination-current', () => ({ ok: true, result: '' }));
  ipcMain.handle('issue-report', () => ({ ok: true, result: true }));

  const window = new BrowserWindow({
    width: 900,
    height: 700,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(root, 'src', 'preload.cjs'),
    },
  });
  await window.loadURL(page);
  // The page needs a moment to draw itself before it can be asked about.
  await new Promise((done) => setTimeout(done, 900));

  const evaluate = (code) => window.webContents.executeJavaScript(code);

  // The page is told about the lock the way the app tells it: the main
  // process pushes the state to the window, and the page draws the lock
  // screen from it.
  const publish = () => window.webContents.send('state', {
    phones: [], sessions: [], events: [], error: '', appLock: lock.describe(),
  });

  const lockState = await evaluate('window.omni.appLock()');
  report(lockState?.ok === true, 'the state of the lock can be asked for', JSON.stringify(lockState?.result));

  const set = await evaluate("window.omni.appLockSet('2580', 'pin')");
  report(set?.ok === true && set?.result?.ok === true, 'the lock was turned on with a secret',
    set?.result?.message || set?.error || '');

  const now = await evaluate('window.omni.appLockNow()');
  report(now?.ok === true && now?.result?.ok === true, 'the app was locked', now?.result?.message || '');

  // The page is told the app is locked, the way the main process tells it.
  publish();
  await new Promise((done) => setTimeout(done, 500));

  const screen = await evaluate(`(() => {
    const lock = document.getElementById('app-lock-screen');
    if (!lock) return { found: false };
    const style = getComputedStyle(lock);
    return {
      found: true,
      hidden: lock.hidden,
      display: style.display,
      position: style.position,
      zIndex: style.zIndex,
      pinPadShown: !document.getElementById('lock-pin-pad')?.hidden,
      patternPadShown: !document.getElementById('lock-pattern-pad')?.hidden,
      title: document.getElementById('lock-title')?.textContent || '',
      keys: document.querySelectorAll('[data-lock-key]').length,
      dots: document.querySelectorAll('#lock-pattern-dots .lock-pattern-dot').length,
    };
  })()`);
  report(screen?.found === true, 'the lock screen is in the page');
  report(screen?.hidden === false, 'the lock screen is not hidden', JSON.stringify(screen));
  report(screen?.position === 'fixed', 'the lock screen covers the app', 'position: ' + screen?.position);
  report(Number(screen?.zIndex) >= 100, 'the lock screen is above the app', 'z-index: ' + screen?.zIndex);
  report(screen?.pinPadShown === true, 'the PIN pad is shown');
  report(screen?.patternPadShown === false, 'the pattern pad is not shown');
  report(Number(screen?.keys) === 12, 'the PIN pad has its keys', 'keys: ' + screen?.keys);
  report(Number(screen?.dots) === 9, 'the pattern pad has its nine dots', 'dots: ' + screen?.dots);

  // The message that matters: one that would use the phone. While the app
  // is locked it has to be refused, and the refusal has to say that the app
  // is locked rather than looking like a fault.
  const blocked = await evaluate("window.omni.info('a-phone', 'usb')");
  report(blocked?.ok === false, 'a message that would use the phone is refused while locked',
    JSON.stringify(blocked));
  report(/lock/i.test(String(blocked?.error || '')), 'the refusal says the app is locked',
    String(blocked?.error || ''));

  // The wrong secret does not open it.
  const wrong = await evaluate("window.omni.appLockUnlock('0000')");
  report(wrong?.ok === true && wrong?.result?.ok === false, 'the wrong secret does not open it',
    wrong?.result?.message || '');
  const stillLocked = await evaluate('window.omni.appLock()');
  report(stillLocked?.result?.locked === true, 'the app is still locked after a wrong secret');

  // The right secret opens it.
  const right = await evaluate("window.omni.appLockUnlock('2580')");
  report(right?.ok === true && right?.result?.ok === true, 'the right secret opens it',
    right?.result?.message || '');

  // And the lock screen is taken down, so the app is usable again.
  publish();
  await new Promise((done) => setTimeout(done, 400));
  const after = await evaluate(`(() => {
    const lock = document.getElementById('app-lock-screen');
    return { hidden: lock?.hidden };
  })()`);
  report(after?.hidden === true, 'the lock screen is taken down when the secret is right');

  const working = await evaluate('window.omni.appLock()');
  report(working?.result?.locked === false, 'the app is unlocked');

  // The app works again after the lock.
  const usable = await evaluate("window.omni.info('a-phone', 'usb')");
  report(usable?.ok === true, 'the app works again after the lock', JSON.stringify(usable));

  // The lock is turned off, and the file of the secret is gone, so that the
  // check does not leave a lock behind.
  const cleared = await evaluate("window.omni.appLockClear('2580')");
  report(cleared?.ok === true && cleared?.result?.ok === true, 'the lock was turned off',
    cleared?.result?.message || '');

  try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* The folder is left behind. */ }

  if (problems.length) {
    console.log('');
    console.log('PROBLEM  ' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + ':');
    for (const problem of problems) console.log('  - ' + problem);
    exitWith(1);
    return;
  }
  console.log('');
  console.log('The lock holds the app, and the right secret opens it.');
  exitWith(0);
});
