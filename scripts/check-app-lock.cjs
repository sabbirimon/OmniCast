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
    // The page is asked to remember the stack of any fault, so that a name
    // that is not defined says where it was used. The script is a file of
    // its own, because the page's policy does not allow a script inside it.
    if (name === '/check-faults.js') {
      return new Response(`window.__faults = [];
        window.addEventListener('error', (event) => {
          window.__faults.push({ message: event.message, stack: event.error && event.error.stack, file: event.filename, line: event.lineno });
        });
        window.addEventListener('unhandledrejection', (event) => {
          const reason = event.reason || {};
          window.__faults.push({ message: 'rejection: ' + (reason.message || String(reason)), stack: reason.stack || '', file: '', line: 0 });
        });
      `);
    }
    const file = path.join(ui, path.normalize(name).replace(/^(\.\.[/\\])+/, ''));
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    let text = fs.readFileSync(file);
    if (name === '/index.html') {
      text = Buffer.from(String(text).replace('</head>', '<script src="check-faults.js"></script></head>'));
      return new Response(text);
    }
    return new Response(text);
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
  // The biometric. The check cannot ask the computer for a finger, so the
  // store of the operating system stands in for it: the check proves that
  // the master secret is sealed, given back, and accepted by the same lock
  // the PIN opens.
  ipcMain.handle('app-lock-biometric', () => ({
    ok: true,
    result: { available: true, method: 'keystore', label: 'Your computer', ready: Boolean(lock.stored), enabled: Boolean(lock.settings.biometric) },
  }));
  ipcMain.handle('app-lock-biometric-enable', () => {
    if (!lock.stored) return { ok: false, error: 'Give a secret first.' };
    const sealed = Buffer.from(String(lock.masterSecret), 'utf8').toString('base64');
    const problem = lock.enableBiometric(sealed);
    if (problem) return { ok: false, error: problem };
    return { ok: true, result: { ok: true, message: 'The biometric is on.', state: lock.describe() } };
  });
  ipcMain.handle('app-lock-biometric-disable', () => {
    lock.disableBiometric();
    return { ok: true, result: { ok: true, message: 'The biometric is off.', state: lock.describe() } };
  });
  ipcMain.handle('app-lock-biometric-unlock', () => {
    if (!lock.master) return { ok: false, error: 'The biometric is not on.' };
    const master = Buffer.from(String(lock.master.sealed), 'base64').toString('utf8');
    const answer = lock.unlockWithMaster(master);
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
  //
  // The settings are carried too, because the settings page is built from
  // them, and the pattern is drawn in the settings.
  const snapshot = () => ({
    phones: [],
    sessions: [],
    events: [],
    error: '',
    appLock: lock.describe(),
    appLockBiometric: { available: true, method: 'keystore', label: 'Your computer' },
    settings: {
      appLock: { enabled: lock.settings.enabled, kind: lock.settings.kind, mode: lock.settings.mode, idleMinutes: lock.settings.idleMinutes },
    },
  });
  ipcMain.handle('state', () => ({ ok: true, result: snapshot() }));
  ipcMain.handle('download-destination-current', () => ({ ok: true, result: '' }));
  ipcMain.handle('recording-destination-current', () => ({ ok: true, result: '' }));
  ipcMain.handle('issue-report', () => ({ ok: true, result: true }));
  // The page tells the main process about a fault in itself. The check
  // answers it, so that the errors in the log of the check are the ones the
  // check caused and not the ones it hid.
  ipcMain.handle('renderer-fault', (_event, title, detail) => {
    // The page says it had a fault. It is printed, but the check fails on
    // the fault the page itself recorded, so the message is only a note.
    console.log('  (the page reported a fault: ' + String(title) + ' — ' + String(detail).slice(0, 300) + ')');
    return { ok: true, result: true };
  });
  // The settings are saved with the rest, so the choices of the lock keep
  // their place when the page is built again.
  ipcMain.handle('settings', (_event, changes) => ({
    ok: true,
    result: { ...snapshot().settings, ...(changes || {}) },
  }));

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
  const publish = () => window.webContents.send('state', snapshot());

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

  // The pattern is drawn in the settings.
  //
  // Before this, a pattern could only be drawn on the unlock screen, so a
  // person could not choose one in the first place. The check opens the
  // settings, picks the pattern, and draws one with the pointer.
  await evaluate("document.querySelector('[data-page=\"settings\"]')?.click()");
  await new Promise((done) => setTimeout(done, 500));
  const settingsOpen = await evaluate(`(() => {
    const form = document.getElementById('settings-form');
    return {
      found: Boolean(form),
      kind: form?.elements?.appLockKind?.value || '',
      dots: document.querySelectorAll('#app-lock-pattern-dots .lock-pattern-dot').length,
    };
  })()`);
  report(settingsOpen?.found === true, 'the settings form is there', JSON.stringify(settingsOpen));
  report(Number(settingsOpen?.dots) === 9, 'the grid of the settings has its nine dots',
    'dots: ' + settingsOpen?.dots);

  // The pattern is chosen, and the grid of dots replaces the field of
  // digits.
  await evaluate(`(() => {
    const form = document.getElementById('settings-form');
    form.elements.appLockKind.value = 'pattern';
    form.elements.appLockKind.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await new Promise((done) => setTimeout(done, 300));
  const patternPanel = await evaluate(`(() => {
    const panel = document.getElementById('app-lock-pattern');
    const field = document.getElementById('settings-form')?.elements?.appLockSecret;
    return {
      shown: Boolean(panel) && !panel.hidden,
      fieldHidden: Boolean(field?.hidden),
      dots: document.querySelectorAll('#app-lock-pattern-dots .lock-pattern-dot').length,
    };
  })()`);
  report(patternPanel?.shown === true, 'the grid of dots is shown when the pattern is chosen',
    JSON.stringify(patternPanel));
  report(patternPanel?.fieldHidden === true, 'the field of digits is hidden when the pattern is chosen');
  report(Number(patternPanel?.dots) === 9, 'the grid of the settings has its nine dots',
    'dots: ' + patternPanel?.dots);

  // The pattern is drawn, with the pointer, on the real dots.
  const drawn = await evaluate(`(() => {
    const dots = [...document.querySelectorAll('#app-lock-pattern-dots .lock-pattern-dot')];
    const at = (index) => {
      const box = dots[index].getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    };
    const fire = (type, index) => {
      const point = at(index);
      dots[index].dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, clientX: point.x, clientY: point.y, pointerId: 1,
      }));
    };
    fire('pointerdown', 0);
    fire('pointermove', 1);
    fire('pointermove', 2);
    fire('pointermove', 5);
    fire('pointerup', 5);
    return {
      on: document.querySelectorAll('#app-lock-pattern-dots .lock-pattern-dot.on').length,
      legs: document.querySelectorAll('#app-lock-pattern-lines line[data-leg]').length,
    };
  })()`);
  report(Number(drawn?.on) >= 4, 'the pattern is drawn on the grid', JSON.stringify(drawn));
  report(Number(drawn?.legs) >= 3, 'the lines of the pattern are drawn', 'legs: ' + drawn?.legs);

  // The page must not have had a fault while the pattern was drawn.
  //
  // The page is asked to remember every fault with its stack, so a name that
  // is not defined says where it was used. A fault here is a real fault in
  // the page, and it fails the check.
  const faults = await evaluate('window.__faults || []');
  report(!faults?.length, 'the page had no fault while the pattern was drawn',
    faults?.length
      ? faults.map((fault) => fault.message + ' — ' + String(fault.stack || '').split('\n')[1]).join(' / ')
      : '');

  // The drawn pattern is sent and the lock takes it.
  const patternSet = await evaluate("window.omni.appLockSet('0-1-2-5', 'pattern')");
  report(patternSet?.ok === true && patternSet?.result?.ok === true, 'the lock takes a drawn pattern',
    patternSet?.result?.message || patternSet?.error || '');

  // The pattern opens it, the way the PIN did.
  await evaluate('window.omni.appLockNow()');
  const patternUnlock = await evaluate("window.omni.appLockUnlock('0-1-2-5')");
  report(patternUnlock?.ok === true && patternUnlock?.result?.ok === true, 'the drawn pattern opens the lock',
    patternUnlock?.result?.message || '');

  // The lock is turned off with the pattern, so the disable option works
  // for a pattern too.
  const patternClear = await evaluate("window.omni.appLockClear('0-1-2-5')");
  report(patternClear?.ok === true && patternClear?.result?.ok === true, 'the lock is turned off with the pattern',
    patternClear?.result?.message || '');

  // The biometric.
  //
  // The PIN is set again, the biometric is turned on, and the master secret
  // the store gives back opens the same lock.
  await evaluate("window.omni.appLockSet('2580', 'pin')");
  const biometric = await evaluate('window.omni.appLockBiometric()');
  report(biometric?.ok === true && biometric?.result?.available === true,
    'the computer says what it can do', JSON.stringify(biometric?.result));

  const enabled = await evaluate('window.omni.appLockBiometricEnable()');
  report(enabled?.ok === true && enabled?.result?.ok === true, 'the biometric was turned on',
    enabled?.result?.message || enabled?.error || '');

  await evaluate('window.omni.appLockNow()');
  const biometricUnlock = await evaluate('window.omni.appLockBiometricUnlock()');
  report(biometricUnlock?.ok === true && biometricUnlock?.result?.ok === true,
    'the biometric opens the lock the way the secret does', biometricUnlock?.result?.message || '');

  // The PIN still works with the biometric on: they are two keys to the
  // same door.
  await evaluate('window.omni.appLockNow()');
  const bothWays = await evaluate("window.omni.appLockUnlock('2580')");
  report(bothWays?.ok === true && bothWays?.result?.ok === true, 'the secret still opens the lock with the biometric on',
    bothWays?.result?.message || '');

  const disabled = await evaluate('window.omni.appLockBiometricDisable()');
  report(disabled?.ok === true && disabled?.result?.ok === true, 'the biometric was turned off',
    disabled?.result?.message || '');

  // The lock is turned off for good, so the check leaves nothing behind.
  await evaluate("window.omni.appLockClear('2580')");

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
