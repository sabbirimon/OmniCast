'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { createHdmiRecorder } = require('../src/hdmi-recorder.cjs');

test('HDMI recordings replace the chosen file only after finalization', async t => {
  const directory = await fs.mkdtemp(path.join(tmpdir(), 'hdmi-recording-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const target = path.join(directory, 'card.webm');
  await fs.writeFile(target, 'old');
  const recorder = createHdmiRecorder(async () => target);
  const first = await recorder.start();
  await assert.rejects(recorder.start());
  await recorder.append(first, Buffer.from('discard'));
  await recorder.finish(first, false);
  assert.equal(await fs.readFile(target, 'utf8'), 'old');
  const second = await recorder.start();
  await assert.rejects(recorder.append(first, Buffer.from('stale')));
  await assert.rejects(recorder.append(second, Buffer.alloc(1024 * 1024 + 1)));
  await recorder.append(second, Buffer.from('one'));
  await recorder.append(second, Buffer.from('two'));
  assert.equal(await fs.readFile(target, 'utf8'), 'old');
  assert.equal(await recorder.finish(second, true), 'card.webm');
  assert.equal(await fs.readFile(target, 'utf8'), 'onetwo');
  assert.deepEqual(await fs.readdir(directory), ['card.webm']);
});

test('closing a pending HDMI save dialog cannot create a capture', async () => {
  let resolve;
  const recorder = createHdmiRecorder(() => new Promise(done => { resolve = done; }));
  const waiting = recorder.start();
  recorder.discard();
  resolve('/never-created.webm');
  assert.equal(await waiting, null);
});
