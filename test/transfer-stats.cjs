'use strict';

// What a transfer cost.
//
// The numbers are the ones that tell a slow transfer apart: was it the
// phone, the cable or the app?

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  seconds,
  size,
  transferRate,
  transferRow,
  transferRows,
  transferTotals,
} = require('../src/transfer-stats.cjs');

test('a size is read in the units a person uses', () => {
  assert.equal(size(0), '0 B');
  assert.equal(size(999), '999 B');
  assert.equal(size(1000), '1.0 kB');
  assert.equal(size(1_500_000), '1.5 MB');
  assert.equal(size(2_000_000_000), '2.0 GB');
});

test('a size that is not a number is nothing', () => {
  assert.equal(size(NaN), '0 B');
  assert.equal(size(-5), '0 B');
  assert.equal(size(undefined), '0 B');
});

test('a time is read in the unit that fits it', () => {
  assert.equal(seconds(0), '0 ms');
  assert.equal(seconds(12.4), '12 ms');
  assert.equal(seconds(1500), '1.5 s');
  assert.equal(seconds(90_000), '1 min 30 s');
});

test('a time never reads sixty seconds', () => {
  // The seconds were rounded from what was left after the minutes were taken
  // off, and that could reach sixty, so a transfer of a little under two
  // minutes read "1 min 60 s".
  assert.equal(seconds(119_600), '2 min 0 s');
  assert.equal(seconds(179_500), '3 min 0 s');
  assert.equal(seconds(3_599_600), '60 min 0 s');
  assert.equal(seconds(60_000), '1 min 0 s');
  assert.equal(seconds(3_600_000), '60 min 0 s');
  for (let ms = 60_000; ms < 7_200_000; ms += 137) {
    assert.ok(!/60 s$/.test(seconds(ms)), seconds(ms) + ' reads sixty seconds');
  }
});

test('the rate says how fast the bytes moved', () => {
  // A megabyte in a second is one megabyte per second.
  assert.equal(transferRate(1_000_000, 1000), '1.00 MB/s');
  assert.equal(transferRate(20_000_000, 1000), '20.0 MB/s');
});

test('a rate that cannot be worked out is nothing', () => {
  assert.equal(transferRate(0, 1000), '');
  assert.equal(transferRate(1000, 0), '');
  assert.equal(transferRate(NaN, NaN), '');
});

test('one transfer is shown as one line', () => {
  const row = transferRow({ direction: 'push', bytes: 1_500_000, ms: 3000, count: 2 });
  assert.equal(row.direction, 'To the phone');
  assert.equal(row.text, '1.5 MB · 3.0 s · 0.50 MB/s');
  assert.equal(row.count, 2);
});

test('a transfer from the phone says which way it went', () => {
  const row = transferRow({ direction: 'pull', bytes: 1000, ms: 1000 });
  assert.equal(row.direction, 'From the phone');
});

test('a transfer that moved nothing says so', () => {
  assert.equal(transferRow({ ms: 0 }).text, 'nothing moved');
});

test('the transfers keep the order they were given in', () => {
  // The history is kept newest first by the caller, so the rows keep the
  // order they arrive in.
  const rows = transferRows([
    { direction: 'pull', bytes: 2000, ms: 2000 },
    { direction: 'push', bytes: 1000, ms: 1000 },
  ]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].direction, 'From the phone');
  assert.equal(rows[1].direction, 'To the phone');
});

test('the list of transfers is short', () => {
  const many = Array.from({ length: 40 }, () => ({ bytes: 1, ms: 1 }));
  assert.equal(transferRows(many).length, 20);
  assert.equal(transferRows(many, 5).length, 5);
});

test('a transfer with no time in it is not shown', () => {
  assert.deepEqual(transferRows([{ bytes: 1000 }]), []);
  assert.deepEqual(transferRows(null), []);
});

test('the totals add up every transfer', () => {
  const totals = transferTotals([
    { bytes: 1_000_000, ms: 1000 },
    { bytes: 1_000_000, ms: 1000 },
  ]);
  assert.equal(totals.count, 2);
  assert.equal(totals.bytes, 2_000_000);
  assert.equal(totals.size, '2.0 MB');
  assert.equal(totals.time, '2.0 s');
  assert.equal(totals.rate, '1.00 MB/s');
});

test('the totals of nothing are nothing', () => {
  const totals = transferTotals([]);
  assert.equal(totals.count, 0);
  assert.equal(totals.size, '0 B');
  assert.equal(totals.rate, '');
});

test('a transfer carries no name and no path', () => {
  // What is published can never point at one file on one computer.
  const row = transferRow({ direction: 'push', bytes: 1000, ms: 1000, path: '/Users/someone/secret.txt', name: 'secret.txt' });
  assert.ok(!JSON.stringify(row).includes('secret'));
  assert.ok(!JSON.stringify(row).includes('/Users/'));
});
