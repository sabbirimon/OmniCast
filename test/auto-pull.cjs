'use strict';

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const {
  WATCHED_FOLDERS,
  defaults,
  normalizeAutoPull,
  remoteFolder,
  fileName,
  isPullable,
  newArrivals,
  uniqueName,
  batchFolder,
  isInFolder,
} = require('../src/auto-pull.cjs');

test('the watched folders are the ones the phone keeps its files in', () => {
  assert.deepStrictEqual(WATCHED_FOLDERS, ['Download', 'Documents', 'Movies', 'Music', 'Pictures']);
  assert.ok(!WATCHED_FOLDERS.includes('DCIM'));
});

test('the defaults are off, on the download folder and on the system folder', () => {
  const base = defaults();
  assert.strictEqual(base.enabled, false);
  assert.strictEqual(base.folder, 'Download');
  assert.strictEqual(base.destination, '');
  assert.strictEqual(base.intervalSeconds, 20);
});

test('the defaults are made fresh every time', () => {
  const first = defaults();
  first.folder = 'Music';
  assert.strictEqual(defaults().folder, 'Download');
});

test('the settings are read as they are when they are good', () => {
  const value = normalizeAutoPull({
    enabled: true,
    folder: 'Movies',
    destination: '/tmp/pulled',
    intervalSeconds: 1800,
  });
  assert.strictEqual(value.enabled, true);
  assert.strictEqual(value.folder, 'Movies');
  assert.strictEqual(value.destination, '/tmp/pulled');
  assert.strictEqual(value.intervalSeconds, 1800);
});

test('a folder the phone does not have falls back to the download folder', () => {
  assert.strictEqual(normalizeAutoPull({ folder: 'System' }).folder, 'Download');
  assert.strictEqual(normalizeAutoPull({ folder: '' }).folder, 'Download');
  assert.strictEqual(normalizeAutoPull({ folder: '../etc' }).folder, 'Download');
});

test('an interval that is too small or too big falls back', () => {
  assert.strictEqual(normalizeAutoPull({ intervalSeconds: 1 }).intervalSeconds, 20);
  assert.strictEqual(normalizeAutoPull({ intervalSeconds: 100000 }).intervalSeconds, 20);
  assert.strictEqual(normalizeAutoPull({ intervalSeconds: 'soon' }).intervalSeconds, 20);
  // The page offers a fixed set of intervals, so a number that is not one of
  // them is a choice the user cannot see and cannot undo.
  assert.strictEqual(normalizeAutoPull({ intervalSeconds: 5 }).intervalSeconds, 20);
});

test('the enabled flag is a boolean and not a truthy value', () => {
  assert.strictEqual(normalizeAutoPull({ enabled: 'yes' }).enabled, false);
  assert.strictEqual(normalizeAutoPull({ enabled: true }).enabled, true);
});

test('the watched folder of the phone is under the sdcard', () => {
  assert.strictEqual(remoteFolder('Download'), '/sdcard/Download');
  assert.strictEqual(remoteFolder('Movies'), '/sdcard/Movies');
});

test('the name of a file is the last part of its path', () => {
  assert.strictEqual(fileName('/sdcard/Download/report.pdf'), 'report.pdf');
  assert.strictEqual(fileName('/sdcard/Download/'), '');
  assert.strictEqual(fileName(''), '');
});

test('a folder of the listing is not a file to pull', () => {
  assert.strictEqual(isPullable('/sdcard/Download/'), false);
  assert.strictEqual(isPullable(''), false);
  assert.strictEqual(isPullable('/sdcard/Download/.'), false);
});

test('a file that is still being written is not pulled', () => {
  assert.strictEqual(isPullable('/sdcard/Download/movie.mp4.partial'), false);
  assert.strictEqual(isPullable('/sdcard/Download/movie.mp4.tmp'), false);
  assert.strictEqual(isPullable('/sdcard/Download/movie.mp4'), true);
});

test('the files that were not pulled yet are the new arrivals', () => {
  const listing = ['/sdcard/Download/a.txt', '/sdcard/Download/b.txt', '/sdcard/Download/c.txt'].join('\n');
  const seen = new Set(['/sdcard/Download/b.txt']);
  assert.deepStrictEqual(newArrivals(listing, seen), ['/sdcard/Download/a.txt', '/sdcard/Download/c.txt']);
});

test('a file that was pulled is not pulled again', () => {
  const listing = '/sdcard/Download/a.txt';
  const seen = new Set([listing]);
  assert.deepStrictEqual(newArrivals(listing, seen), []);
});

test('a listing without a seen set pulls everything that is a file', () => {
  const listing = '/sdcard/Download/a.txt\n/sdcard/Download/folder/';
  assert.deepStrictEqual(newArrivals(listing), ['/sdcard/Download/a.txt']);
});

test('the name of a file on the computer is the name on the phone', () => {
  assert.strictEqual(uniqueName('report.pdf', new Set()), 'report.pdf');
});

test('a name that is taken gets a number before the extension', () => {
  const taken = new Set(['report.pdf']);
  assert.strictEqual(uniqueName('report.pdf', taken), 'report-2.pdf');
  assert.strictEqual(uniqueName('report.pdf', new Set(['report.pdf', 'report-2.pdf'])), 'report-3.pdf');
});

test('a name without an extension gets the number at the end', () => {
  assert.strictEqual(uniqueName('README', new Set(['README'])), 'README-2');
});

test('the batch folder names the files of one arrival', () => {
  const name = batchFolder();
  assert.ok(name.startsWith('OmniCast-pulled-'));
  assert.ok(!name.includes(':'));
  assert.notStrictEqual(name, batchFolder === undefined ? name : batchFolder());
});

test('only the files of the watched folder are pulled', () => {
  assert.strictEqual(isInFolder('/sdcard/Download/a.txt', 'Download'), true);
  assert.strictEqual(isInFolder('/sdcard/Movies/a.mp4', 'Download'), false);
  assert.strictEqual(isInFolder('/sdcard/Download/old/a.txt', 'Download'), true);
});
