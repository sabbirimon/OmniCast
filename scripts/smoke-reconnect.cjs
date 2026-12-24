'use strict';

// Run with node_modules/.bin/electron scripts/smoke-reconnect.cjs [path/to/app.asar].
// The real main process, preload and renderer use a fresh profile and simulated
// POSIX tools. Both phones report the same model. No ADB server is needed.
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');

if (process.platform === 'win32') throw Error('The tool fixtures require POSIX shell.');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-reconnect-'));
const root = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..');
app.setPath('userData', dir);
app.setPath('sessionData', dir);
app.disableHardwareAcceleration();
process.env.OMNI_TEST = dir;
function executable(name, code) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, '#!/bin/sh\nset -eu\ncd "$OMNI_TEST"\n' + code, { mode: 0o700 });
  return file;
}
process.env.FASTBOOT = executable('fastboot', 'exit 0');
process.env.ADB = executable('adb', `
case "$*" in
  "devices -l")
    echo 'List of devices attached'
    echo 'SECOND device usb:1-3 model:Fixture transport_id:2'
    if test -f usb; then echo "FIRST device usb:1-5 model:Fixture transport_id:$(cat usb)"; fi
    if test -f wifi; then echo '192.0.2.1:12345 device model:Fixture transport_id:9'; fi ;;
  *"echo OMNICAST;"*)
    echo OMNICAST
    if test "$2" = 2; then echo SECOND; else echo FIRST; fi
    printf 'Fixture\\n28\\nphone\\nFixture\\n' ;;
  *kill-server*|*reboot*|*disconnect*) touch forbidden; exit 1 ;;
esac
`);
process.env.OMNICAST_MIRROR_BINARY = executable('mirror', `
if test "$1" = --omnicast-capabilities; then echo version:5.1; exit 0; fi
echo "$2" >> opened
echo 'INFO: Texture (VideoToolbox): 720x1280'
trap 'exit 0' INT TERM
case "$2" in
  FIRST) while test -f usb; do sleep .1; done ;;
  SECOND) while ! test -f finish; do sleep .1; done ;;
  192.0.2.1:12345) while test -f wifi; do sleep .1; done ;;
esac
echo 'WARN: Device disconnected'
exit 2
`);
function set(name, value) {
  if (value === null) fs.unlinkSync(path.join(dir, name));
  else fs.writeFileSync(path.join(dir, name), value);
}
set('usb', '1');
set('settings.json', JSON.stringify({ retry: true, fallback: true, autoWirelessOnUsb: false }));
set('devices.json', JSON.stringify(['FIRST','SECOND'].map(id => ({ key: 'serial:' + id, model: 'Fixture', name: id === 'FIRST' ? 'Left' : 'Right', auto: true }))));
const timer = setTimeout(() => finish(Error('Reconnect check timed out')), 48000);
function finish(error) {
  clearTimeout(timer);
  if (error) { console.error(error); process.exitCode = 1; }
  set('finish', '');
  for (const file of ['usb', 'wifi']) if (fs.existsSync(path.join(dir, file))) set(file, null);
  app.quit();
}
app.on('quit', () => fs.rmSync(dir, { force: true, recursive: true }));
app.once('browser-window-created', (_event, win) => {
  win.once('ready-to-show', () => win.hide());
  win.webContents.once('did-finish-load', () => check(win).then(() => finish(), finish));
});
async function check(win) {
  const evaluate = expr => win.webContents.executeJavaScript(expr);
  const until = async (expr, message) => {
    for (let i = 0; i < 70; i++) {
      if (await evaluate(expr)) return;
      await wait(180);
    }
    throw Error(message);
  };
  const two = "state.sessions.length === 2 && state.sessions.every(s => s.state === 'running')";
  await until(two, 'Both phones must start');
  set('usb', null);
  await until("document.querySelector('[data-cancel-recovery]') && state.sessions.length === 1", 'No progress');
  await wait(6100);
  set('usb', '3');
  await until(two, 'USB did not return after six seconds');
  console.log('PASS  Late USB reattachment with both mirrors live');
  set('wifi', 'on');
  set('usb', null);
  await until(two + " && state.sessions.some(s => s.kind === 'wifi')", 'No wireless handoff');
  set('usb', '4');
  await evaluate('window.omni.state().then(() => true)');
  assert.ok(await evaluate(two));
  set('wifi', null);
  await until(two + " && state.sessions.every(s => s.kind === 'usb')", 'No return from failed Wi-Fi to USB');
  console.log('PASS  Wi-Fi handoff and USB return without duplicate sessions');
  // Three immediate relaunches have used the USB budget. A fresh drop
  // after ten seconds with video must have its own Cancel button.
  await wait(10500);
  set('usb', null);
  await until("!!document.querySelector('[data-cancel-recovery]')", 'Cancel missing');
  await evaluate("document.querySelector('[data-cancel-recovery]').click()");
  await until("state.pendingMirrors.length === 0", 'Cancel ignored');
  await wait(1500);
  assert.ok(await evaluate("state.sessions.length === 1 && state.sessions[0].key === 'serial:SECOND'"));
  const opened = fs.readFileSync(path.join(dir, 'opened'), 'utf8').trim().split('\n');
  assert.deepEqual(opened.sort(), ['FIRST','FIRST','FIRST','SECOND','192.0.2.1:12345'].sort());
  assert.ok(!fs.existsSync(path.join(dir, 'forbidden')));
  assert.ok(await evaluate("!/(FIRST|SECOND|192\\.0\\.2)/.test(JSON.stringify([state.events, state.connectionProblems]))"));
  console.log('PASS  Cancel leaves second mirror running, logs omit serials and no reset occurred');
}
require(path.join(root, 'src/main.cjs'));
