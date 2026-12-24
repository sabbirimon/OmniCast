'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { canRecover, retryPlan, resumeMirror, shouldAutoOpen, videoReady } = require('../src/mirror-recovery.cjs');
const { diagnostic, usbReplaced } = require('../src/connection-context.cjs');

const phone = { key: 'serial:first', kind: 'usb', model: 'R7', state: 'device', transport: '15', usbPath: '1-3' };
const other = { ...phone, key: 'serial:second', transport: '16' };
const wifi = { ...phone, kind: 'wifi', serial: 'first._adb-tls-connect._tcp', transport: '17' };
const mirror = { key: phone.key, kind: 'usb', options: { retry: true, fallback: true } };

async function simulate({ session = mirror, links = () => [], occupied = () => false, launch = async () => true,
  active = () => true, wireless = async () => {} } = {}) {
  const opened = [], steps = [];
  let elapsed = 0, scans = 0;
  const outcome = await resumeMirror(session, {
    active, occupied, progress: (i, total) => steps.push([i, total]),
    wait: async ms => { elapsed += ms; }, discover: async () => links(elapsed),
    wireless: async () => { scans++; await wireless(); },
    launch: (route, attempt) => { opened.push([route, attempt]); return launch(); },
  });
  return { elapsed, scans, opened, outcome, steps };
}

test('USB returns after the old retry deadline while an identical second phone remains connected', async () => {
  const back = { ...phone, transport: '22', usbPath: '1-6' };
  const result = await simulate({ links: ms => [other, ms > 6100 ? back : { ...back, state: 'unauthorized' }],
    wireless: () => new Promise(() => {}) });
  assert.equal(result.outcome, 'opening');
  assert.deepEqual(result.opened, [[back, 1]]);
  assert.equal(result.scans, 1);
  assert.ok(result.elapsed >= 6100 && result.elapsed < 10000);
});

test('missing routes cannot spend restart attempts or retry forever', async () => {
  const result = await simulate({ links: () => [other, { ...wifi, state: 'offline' }] });
  assert.equal(result.outcome, 'exhausted');
  assert.deepEqual(result.opened, []);
  assert.ok(result.elapsed >= 29000 && result.elapsed <= 31000);
  assert.equal(result.steps.at(-1)[0], result.steps.length);
  assert.equal(result.steps.at(-1)[1], result.steps.length);
});

test('consecutive engine failures are bounded and ten seconds of decoded video restores the budget', async () => {
  const failed = await simulate({ links: () => [phone], launch: async () => { throw Error('failed to spawn'); } });
  assert.deepEqual(failed.opened.map(row => row[1]), [1, 2, 3]);
  const used = { ...mirror, options: { ...mirror.options, retryCount: 3 }, endedAt: 610000 };
  assert.equal(retryPlan(used).used, 3);
  assert.equal(retryPlan({ ...used, videoReadyAt: 600001 }).used, 3);
  const stable = { ...used, videoReadyAt: 10000 };
  assert.deepEqual((await simulate({ session: stable, links: () => [phone] })).opened, [[phone, 1]]);
  assert.equal(retryPlan({ ...stable, kind: 'wifi' }).used, 0);
  for (const suffix of ['', ' (VideoToolbox)', ' (D3D11VA)', ' (VA-API)'])
    assert.ok(videoReady('INFO: Texture' + suffix + ': 720x1280'));
  for (const output of ['INFO: Renderer: metal', 'ERROR: Texture: 0x0', 'Texture: 720x']) assert.ok(!videoReady(output));
});

test('prefer USB, use only authorized fallback and let a failed Wi-Fi handoff return to USB', async () => {
  assert.deepEqual((await simulate({ links: () => [wifi, phone] })).opened, [[phone, 1]]);
  assert.deepEqual((await simulate({ links: () => [other, wifi] })).opened, [[wifi, 1]]);
  const strict = { ...mirror, options: { retry: true, fallback: false } };
  const usbOnly = await simulate({ session: strict, links: () => [wifi] });
  assert.equal(usbOnly.scans, 0);
  assert.deepEqual(usbOnly.opened, []);
  const wireless = { ...mirror, kind: 'wifi' };
  assert.deepEqual((await simulate({ session: wireless, links: () => [phone] })).opened, []);
  assert.deepEqual((await simulate({ session: { ...wireless, usbOrigin: true }, links: () => [phone] })).opened, [[phone, 1]]);
});

test('cancellation during discovery and existing mirrors prevent competing launches', async () => {
  let active = true;
  const cancelled = await simulate({ active: () => active, links: () => { active = false; return [phone]; } });
  assert.equal(cancelled.outcome, 'cancelled');
  assert.equal(cancelled.opened.length, 0);
  for (const route of [phone, wifi]) {
    const result = await simulate({ occupied: kind => kind === route.kind, links: () => [route] });
    assert.equal(result.outcome, 'occupied');
    assert.equal(result.opened.length, 0);
  }
});

test('aborting an actual wait promptly releases the timer', async () => {
  const controller = new AbortController();
  const task = resumeMirror(mirror, { signal: controller.signal, progress: () => {}, active: assert.fail });
  controller.abort();
  await assert.rejects(task, { name: 'AbortError' });
});

test('USB auto-open does not replace pending mirrors or duplicate Wi-Fi handoffs', () => {
  assert.ok(shouldAutoOpen(phone.key, [other], []));
  assert.ok(!shouldAutoOpen(phone.key, [], [mirror]));
  assert.ok(!shouldAutoOpen(phone.key, [{ ...wifi, usbOrigin: true }], []));
  assert.ok(shouldAutoOpen(phone.key, [{ ...phone, desktop: true }], []));
});

test('Stop, manual capture, disabled retry and unidentified network endpoints stay closed', () => {
  assert.ok(canRecover(mirror));
  assert.ok(!canRecover({ ...mirror, stopping: true }));
  assert.ok(!canRecover({ ...mirror, key: 'connection:192.0.2.1:5555' }));
  for (const options of [{ retry: false }, { record: 'local.mp4' }, { camera: 'back' }, { audio: 'mic' }, { callCapture: true }])
    assert.ok(!canRecover({ ...mirror, options: { ...mirror.options, ...options } }));
});

test('USB transport replacement is visible even when the device never vanishes from a poll', () => {
  assert.ok(usbReplaced(phone, { ...phone, transport: '99' }));
  assert.ok(usbReplaced(phone, { ...phone, usbPath: '1-4' }));
  assert.ok(!usbReplaced(phone, phone));
  assert.ok(!usbReplaced(wifi, { ...wifi, transport: '99' }));
  assert.ok(!usbReplaced(phone, { ...phone, state: 'offline' }));
});

test('connection and native diagnostics strip identifiers from all phone rows', () => {
  const raw = "INFO: --> (usb) THIRDPRIVATE device R7\nINFO: (tcpip) 192.0.2.1:5555 device R7\nadb: device 'GONE' not found\nERROR: DEVICEPRIVATE first._adb-tls-connect._tcp\nWARN: Device disconnected";
  const log = diagnostic(raw, [{ serial: 'DEVICEPRIVATE' }]);
  assert.doesNotMatch(log, /PRIVATE|192\.0|GONE|first/);
  assert.match(log, /Device disconnected/);
});
