'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { darkWallSample, createWallHandoff } = require('../src/ui/wall-handoff.js');

function fixture() {
  let time = 0;
  const checks = [], hints = [];
  const changed = new Map();
  const monitor = createWallHandoff({
    now: () => time,
    check: key => new Promise(resolve => checks.push({ key, resolve })),
    sampleLatest(key) {
      if (changed.has(key)) monitor.observe(key, changed.get(key));
    },
    show: (key, hint) => hints.push([key, hint]),
  });
  return {
    monitor, checks, hints, changed,
    advance(ms) { time += ms; monitor.tick(); },
    async answer(index, status) {
      checks[index].resolve({ ok: true, result: { status } });
      await new Promise(setImmediate);
    },
  };
}

test('wall sample tolerates isolated bright pixels in otherwise black video', () => {
  const pixels = new Uint8ClampedArray(16 * 16 * 4);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  pixels[0] = 200;
  assert.equal(darkWallSample(pixels), true);
  for (let i = 0; i < 16; i++) pixels[i * 4 + 2] = 80;
  assert.equal(darkWallSample(pixels), false);
});

test('a static public dark screen suggests speech and only confirmed protection changes the message', async () => {
  const f = fixture();
  f.monitor.observe('normal', false);
  f.monitor.observe('app', true);
  f.advance(1000);
  assert.deepEqual(f.checks.map(c => c.key), ['app']);
  assert.deepEqual(f.hints, [['app', 'dark']]);
  await f.answer(0, 'awake');
  assert.deepEqual(f.hints, [['app', 'dark']]);
  f.advance(15000);
  await f.answer(1, 'protected');
  assert.deepEqual(f.hints, [['app', 'dark'], ['app', 'protected']]);
  f.advance(4000);
  await f.answer(2, 'awake');
  assert.deepEqual(f.hints, [['app', 'dark'], ['app', 'protected'], ['app', 'dark']]);
  f.monitor.observe('app', false);
  assert.deepEqual(f.hints.at(-1), ['app', '']);
});

test('a brief black transition neither suggests speech nor inspects the window', () => {
  const f = fixture();
  f.monitor.observe('app', true);
  f.advance(400);
  f.monitor.observe('app', false);
  f.advance(1000);
  assert.deepEqual(f.hints, []);
  assert.deepEqual(f.checks, []);
});

test('public video clears handoff and a late confirmation cannot redisplay it', async () => {
  const f = fixture();
  f.monitor.observe('app', true);
  f.advance(1000);
  await f.answer(0, 'protected');
  f.advance(4000);
  f.changed.set('app', false);
  await f.answer(1, 'protected');
  assert.deepEqual(f.hints, [['app', 'dark'], ['app', 'protected'], ['app', '']]);
  f.advance(60000);
  assert.equal(f.checks.length, 2);
});

test('dark fleet probes are bounded, ordered by time due, and discarded across wall restarts', async () => {
  const f = fixture();
  for (const key of ['a', 'b', 'c', 'd']) f.monitor.observe(key, true);
  f.advance(1000);
  f.advance(1000);
  assert.deepEqual(f.checks.map(c => c.key), ['a', 'b']);
  assert.deepEqual(f.hints, ['a','b','c','d'].map(key => [key, 'dark']));
  await f.answer(0, 'awake');
  await f.answer(1, 'unknown');
  f.advance(1000);
  assert.deepEqual(f.checks.map(c => c.key), ['a', 'b', 'c', 'd']);
  f.monitor.reset();
  assert.deepEqual(f.hints.slice(-4), ['a','b','c','d'].map(key => [key, '']));
  f.monitor.observe('c', true);
  f.advance(1000);
  const afterRestart = [...f.hints];
  assert.equal(f.checks.length, 4);
  await f.answer(2, 'protected');
  await f.answer(3, 'protected');
  assert.deepEqual(f.hints, afterRestart);
  f.advance(1000);
  await f.answer(4, 'asleep');
  assert.deepEqual(f.hints, afterRestart);
});
