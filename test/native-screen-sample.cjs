'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createNativeScreenSampler, sampleScreenshot } = require('../src/native-screen-sample.cjs');
const { createNativeDarkHint } = require('../src/ui/wall-handoff.js');

function backend() {
  let time = 10000, captures = 0, visible = true, release;
  let target = { transport: '1' };
  let active = { key: 'phone', kind: 'usb', screenSampleId: 'one', target, mirror: {} };
  const read = createNativeScreenSampler({
    sessionFor: (key, kind) => key === 'phone' && kind === 'usb' ? active : undefined,
    visible: () => visible, routeFor: () => target, now: () => time,
    sample: () => { captures++; return new Promise(resolve => { release = resolve; }); },
  });
  return {
    read, count: () => captures, finish: value => release(value), setVisible: value => { visible = value; },
    reroute: () => { target = { transport: '2' }; }, replace: () => { active = { ...active, screenSampleId: 'two' }; },
    advance: ms => { time += ms; }, stop: () => { active.stopping = true; },
  };
}

test('bounded native sensor samples only a matching active screen session and transport', async () => {
  const b = backend();
  const request = () => b.read('phone', 'usb', '1', 'one');
  for (const args of [['other', 'usb', '1', 'one'], ['phone', 'wifi', '1', 'one'], ['phone', 'usb', '2', 'one'], ['phone', 'usb', '1', 'two']]) {
    assert.equal(await b.read(...args), null);
  }
  b.setVisible(false);
  assert.equal(await request(), null);
  assert.equal(b.count(), 0);
  b.setVisible(true);
  const pending = request();
  assert.equal(await request(), null);
  b.finish(true);
  assert.equal(await pending, true);
  assert.equal(await request(), null);
  assert.equal(b.count(), 1);
  b.advance(4100);
  b.stop();
  assert.equal(await request(), null);
});

test('native sensor drops in-flight samples on reconnect, restart and dashboard hide', async () => {
  for (const change of [b => b.reroute(), b => b.replace(), b => b.setVisible(false)]) {
    const b = backend();
    const pending = b.read('phone', 'usb', '1', 'one');
    change(b);
    b.finish(true);
    assert.equal(await pending, null);
  }
});

test('a native dashboard hint requires consecutive dark snapshots and clears after app or device changes', async () => {
  let active = { screenSampleId: 'one' }, value = true, time = 10, samples = 0;
  const monitor = createNativeDarkHint({
    session: () => active, sample: async () => { samples++; return { ok: true, result: value }; },
    now: () => time, changed() {},
  });
  await monitor.refresh();
  time += 1000;
  await monitor.refresh();
  assert.equal(monitor.dark('one'), false);
  time += 4000;
  await monitor.refresh();
  assert.equal(monitor.dark('one'), true);
  value = false;
  time += 10000;
  await monitor.refresh();
  assert.equal(monitor.dark('one'), false);
  active = { screenSampleId: 'two', protectedScreen: true };
  await monitor.refresh();
  time += 20000;
  await monitor.refresh();
  active = { screenSampleId: 'three', panelOffAtStart: true };
  await monitor.refresh();
  active = undefined;
  await monitor.refresh();
  assert.equal(samples, 3);
});

test('a native screenshot returns only an aggregate dark result and rejects unreasonable image sizes', () => {
  const png = Buffer.alloc(24);
  png.write('IHDR', 12);
  png.writeUInt32BE(1080,16); png.writeUInt32BE(2400,20);
  let pixels = Buffer.alloc(16 * 16 * 4);
  const nativeImage = { createFromBuffer: () => ({
    isEmpty: () => false,
    resize({ width, height }) {
      assert.equal(width, 20); assert.equal(height, 20);
      return { crop(bounds) {
        assert.deepEqual(bounds, { x: 2, y: 2, width: 16, height: 16 });
        return { toBitmap: () => pixels };
      } };
    },
  }) };
  assert.equal(sampleScreenshot(png, nativeImage), true);
  pixels = Buffer.alloc(16 * 16 * 4, 255);
  assert.equal(sampleScreenshot(png, nativeImage), false);
  png.writeUInt32BE(1000000,16);
  assert.equal(sampleScreenshot(png, nativeImage), null);
});
