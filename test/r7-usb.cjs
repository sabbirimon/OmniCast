'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');
const { profile } = require('../src/catalog.cjs');
const { findTools, mirrorArgs, readDevices, run } = require('../src/devices.cjs');

const resources = process.env.OMNICAST_R7_RESOURCES;
test('the packaged mirror renders video from the USB AQUOS R7', { skip: !resources }, async () => {
  const { adb, scrcpy, env } = findTools(path.resolve(resources));
  const devices = readDevices(await run(adb, ['devices', '-l'], { env }));
  const targets = devices.filter(d => d.kind === 'usb' && d.state === 'device' && d.model === 'A202SH');
  assert.equal(targets.length, 1, 'Connect exactly one USB-authorized A202SH.');
  const { serial, model } = targets[0];
  assert.equal(profile(model).title, 'AQUOS R7');
  assert.ok(path.relative(path.resolve(resources), scrcpy).split(path.sep)[0] !== '..',
    'The packaged mirror must be used for this hardware check.');
  const args = mirrorArgs(serial, 'OmniCast R7 test', {
    audio: 'off', viewOnly: true, size: '640', decoder: 'software'
  });
  const output = await run(scrcpy, [...args, '--time-limit=5'], { env, timeout: 30000 });
  assert.ok(/Texture: [1-9]\d*x[1-9]\d*/.test(output), 'No decoded frame reached the renderer.');
});
