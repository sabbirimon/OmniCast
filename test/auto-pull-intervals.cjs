'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  INTERVALS,
  INTERVAL_DISABLED,
  intervalLabel,
  normalizeAutoPull,
} = require('../src/auto-pull.cjs');

const root = path.resolve(__dirname, '..');

test('the phone is checked every thirty minutes and every hour too', () => {
  assert.ok(INTERVALS.includes(1800), 'half an hour is not offered');
  assert.ok(INTERVALS.includes(3600), 'an hour is not offered');
});

test('the check can be turned off without losing the other settings', () => {
  assert.equal(INTERVAL_DISABLED, 0);
  const settings = normalizeAutoPull({
    enabled: true, folder: 'Movies', destination: '/tmp/pulled', intervalSeconds: 0,
  });
  assert.equal(settings.intervalSeconds, 0);
  assert.equal(settings.enabled, true);
  assert.equal(settings.folder, 'Movies');
  assert.equal(settings.destination, '/tmp/pulled');
});

test('an interval the page does not offer is not kept', () => {
  // The page lists the intervals, so a number that is not one of them would
  // be a choice the user cannot see and cannot undo.
  assert.equal(normalizeAutoPull({ intervalSeconds: 45 }).intervalSeconds, 20);
  assert.equal(normalizeAutoPull({ intervalSeconds: -1 }).intervalSeconds, 20);
  assert.equal(normalizeAutoPull({ intervalSeconds: 'soon' }).intervalSeconds, 20);
});

test('every offered interval is kept as it was chosen', () => {
  for (const seconds of INTERVALS) {
    assert.equal(normalizeAutoPull({ intervalSeconds: seconds }).intervalSeconds, seconds);
  }
});

test('the intervals are named the way the page shows them', () => {
  assert.equal(intervalLabel(30), '30 seconds');
  assert.equal(intervalLabel(60), '1 minutes');
  assert.equal(intervalLabel(120), '2 minutes');
  assert.equal(intervalLabel(1800), '30 minutes');
  assert.equal(intervalLabel(3600), '1 hour');
  assert.equal(intervalLabel(0), 'Never');
});

test('the page offers the timed check and the turned off one', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  // The "Never" choice is a value of zero, and it must survive the save.
  assert.ok(renderer.includes('intervalSeconds: Number(values.autoPullInterval) || 0'));
  // The list of intervals comes from the main process, so the page and the
  // module cannot disagree about what the phone is checked at.
  assert.ok(renderer.includes('state.autoPull?.intervals'));
});

test('the main process publishes the intervals and reschedules the check', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'ui', '..', 'main.cjs'), 'utf8');
  assert.ok(main.includes('intervals: AUTO_PULL_INTERVALS'));
  assert.ok(main.includes('intervalLabels:'));
  // The timer is rescheduled when the settings change, so a new interval
  // takes effect at once instead of at the end of the old waiting period.
  assert.ok(/if \(changes && 'autoPull' in changes\) scheduleAutoPull\(\)/.test(main));
});
