'use strict';

// The input delay of a running mirror.
//
// The number in the panel has to be this session's own, so it is measured
// while the mirror runs and not taken from a bench.

const test = require('node:test');
const assert = require('node:assert/strict');
const { LatencyMeter, rows } = require('../src/input-latency.cjs');

test('a meter with no samples reads nothing', () => {
  const meter = new LatencyMeter();
  const reading = meter.reading();
  assert.equal(reading.count, 0);
  assert.equal(reading.text, '');
  assert.deepEqual(rows(meter), []);
});

test('a sample is counted', () => {
  const meter = new LatencyMeter();
  meter.add(3.5);
  const reading = meter.reading();
  assert.equal(reading.count, 1);
  assert.equal(reading.median, 3.5);
});

test('the reading is the middle of the samples, not their sum', () => {
  // One slow sample must not move the number a person feels.
  const meter = new LatencyMeter();
  for (const ms of [2, 2, 2, 2, 200]) meter.add(ms);
  const reading = meter.reading();
  assert.equal(reading.median, 2);
  assert.equal(reading.average, 41.6);
});

test('the spread shows how far the worst sample was', () => {
  const meter = new LatencyMeter();
  for (const ms of [2, 2, 2, 2, 10]) meter.add(ms);
  const reading = meter.reading();
  assert.equal(reading.spread, 8);
});

test('the oldest sample falls off the end', () => {
  const meter = new LatencyMeter(5);
  for (const ms of [10, 10, 10, 10, 10, 10]) meter.add(ms);
  assert.equal(meter.reading().count, 5);
});

test('a sample that is not a number is not counted', () => {
  const meter = new LatencyMeter();
  meter.add(NaN);
  meter.add(-1);
  meter.add(undefined);
  assert.equal(meter.reading().count, 0);
});

test('the reading is not shown until there are enough samples', () => {
  // One sample is not a reading, it is a coincidence.
  const meter = new LatencyMeter();
  for (let i = 0; i < 4; i++) meter.add(2);
  assert.equal(meter.reading().text, '');
  meter.add(2);
  assert.equal(meter.reading().text, '2 ms');
});

test('the panel shows the delay and the spread', () => {
  const meter = new LatencyMeter();
  for (const ms of [2, 2, 2, 2, 2, 9]) meter.add(ms);
  const shown = rows(meter);
  assert.equal(shown[0].label, 'Input delay');
  assert.equal(shown[0].value, '2 ms');
  assert.equal(shown[1].label, 'Slowest key');
  assert.equal(shown[1].value, '7 ms above the usual');
});

test('the meter can be emptied', () => {
  const meter = new LatencyMeter();
  meter.add(5);
  meter.reset();
  assert.equal(meter.reading().count, 0);
});

test('the reading carries no path and no serial', () => {
  const meter = new LatencyMeter();
  meter.add(4);
  assert.ok(!/\/Users\/|\/home\/|[A-Z0-9]{10,}/.test(JSON.stringify(meter.reading())));
});
