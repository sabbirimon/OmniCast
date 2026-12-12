'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { listRemote, pullArrivals } = require('../src/auto-pull-service.cjs');

// A fake ADB that answers the listing and records the pulls.
function fakeAdb(listing, options = {}) {
  const pulls = [];
  const adb = async (args) => {
    if (args.includes('shell') && args.some(arg => arg.startsWith('ls -1'))) {
      if (options.listingFails) throw new Error('the folder is not there');
      return listing;
    }
    if (args.includes('pull')) {
      // The command is "pull -a <source> <destination>".
      const after = args.slice(args.indexOf('pull') + 1);
      const flag = after.indexOf('-a') === 0 ? 1 : 0;
      const source = after[flag];
      const destination = after[flag + 1];
      pulls.push({ source, destination });
      if (options.pullFails?.(source)) throw new Error('could not pull');
      await fs.writeFile(destination, 'content of ' + source);
      return '';
    }
    throw new Error('unexpected adb call: ' + args.join(' '));
  };
  adb.pulls = pulls;
  return adb;
}

async function tempFolder() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'omnicast-auto-pull.'));
}

test('the listing of the phone holds the full path of every file', async () => {
  const adb = fakeAdb('a.txt\nb.txt\n');
  const listing = await listRemote(adb, ['-s', 'abc'], 'Download');
  assert.deepStrictEqual(listing, ['/sdcard/Download/a.txt', '/sdcard/Download/b.txt']);
});

test('a listing that already holds a full path is left alone', async () => {
  const adb = fakeAdb('/sdcard/Download/a.txt\n');
  const listing = await listRemote(adb, ['-s', 'abc'], 'Download');
  assert.deepStrictEqual(listing, ['/sdcard/Download/a.txt']);
});

test('an empty listing holds no file', async () => {
  const adb = fakeAdb('');
  assert.deepStrictEqual(await listRemote(adb, [], 'Download'), []);
});

test('the files that arrived are pulled into a folder of their own', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('a.txt\nb.txt\n');
  const seen = new Set();
  const result = await pullArrivals(adb, ['-s', 'abc'], 'Download', destination, seen);
  assert.strictEqual(result.pulled.length, 2);
  assert.strictEqual(result.failed.length, 0);
  assert.ok(result.folder.startsWith(destination));
  assert.ok(path.basename(result.folder).startsWith('OmniCast-pulled-'));
  assert.strictEqual(adb.pulls.length, 2);
});

test('the pulled files are in the folder of the batch', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('a.txt\n');
  const result = await pullArrivals(adb, [], 'Download', destination, new Set());
  const names = await fs.readdir(result.folder);
  assert.deepStrictEqual(names, ['a.txt']);
  assert.strictEqual(await fs.readFile(path.join(result.folder, 'a.txt'), 'utf8'), 'content of /sdcard/Download/a.txt');
});

test('a file that was pulled before is not pulled again', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('a.txt\n');
  const seen = new Set(['/sdcard/Download/a.txt']);
  const result = await pullArrivals(adb, [], 'Download', destination, seen);
  assert.strictEqual(result, null);
  assert.strictEqual(adb.pulls.length, 0);
});

test('the files that were pulled are remembered', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('a.txt\n');
  const seen = new Set();
  await pullArrivals(adb, [], 'Download', destination, seen);
  assert.ok(seen.has('/sdcard/Download/a.txt'));
});

test('a file that cannot be pulled is not remembered', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('a.txt\n', { pullFails: () => true });
  const seen = new Set();
  const result = await pullArrivals(adb, [], 'Download', destination, seen);
  assert.strictEqual(result.pulled.length, 0);
  assert.strictEqual(result.failed.length, 1);
  assert.strictEqual(seen.size, 0);
});

test('an empty folder is taken away when nothing arrived', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('a.txt\n', { pullFails: () => true });
  const result = await pullArrivals(adb, [], 'Download', destination, new Set());
  assert.strictEqual(result.pulled.length, 0);
  const entries = await fs.readdir(destination);
  assert.deepStrictEqual(entries, []);
});

test('a file of another folder is not pulled', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('/sdcard/Movies/a.mp4\n');
  const result = await pullArrivals(adb, [], 'Download', destination, new Set());
  assert.strictEqual(result, null);
  assert.strictEqual(adb.pulls.length, 0);
});

test('a folder of the listing is not pulled', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb('subfolder/\n');
  const result = await pullArrivals(adb, [], 'Download', destination, new Set());
  assert.strictEqual(result, null);
});

test('two files of the same name both land on the computer', async () => {
  const destination = await tempFolder();
  // The same name arrives twice, from two different folders of the phone.
  const adb = fakeAdb('report.pdf\n/sdcard/Download/sub/report.pdf\n');
  const seen = new Set();
  const result = await pullArrivals(adb, [], 'Download', destination, seen);
  assert.deepStrictEqual(result.pulled, ['report.pdf', 'report-2.pdf']);
  const names = await fs.readdir(result.folder);
  assert.deepStrictEqual(names.sort(), ['report-2.pdf', 'report.pdf']);
});
