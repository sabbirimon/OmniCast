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
      // The names are what the phone holds. A real phone answers a listing
      // that does not ask for the folder marker with names that carry no
      // marker, so a folder is named the same way a file is, and only the
      // flag in the command can tell them apart.
      const command = args.find(arg => arg.startsWith('ls -1'));
      const names = Array.isArray(listing) ? listing : String(listing).split('\n').filter(Boolean);
      const marked = command.includes('-1p');
      return names.map(name => {
        if (!options.folders?.includes(name)) return name;
        return marked ? name + '/' : name;
      }).join('\n') + (names.length ? '\n' : '');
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

test('the listing keeps the slash that marks a folder', async () => {
  const adb = fakeAdb(['a.txt', 'Photos-001'], { folders: ['Photos-001'] });
  const listing = await listRemote(adb, ['-s', 'abc'], 'Download');
  assert.deepStrictEqual(listing, ['/sdcard/Download/a.txt', '/sdcard/Download/Photos-001/']);
});

test('a folder in the watched folder is not pulled', async () => {
  // A folder was listed like a file, and a pull of it copied everything
  // inside it to the computer, which for a folder of photos is thousands of
  // files nobody asked for.
  const destination = await tempFolder();
  const adb = fakeAdb(['a.txt', 'Photos-001', 'IMO'], { folders: ['Photos-001', 'IMO'] });
  const seen = new Set();
  const result = await pullArrivals(adb, ['-s', 'abc'], 'Download', destination, seen);
  assert.deepStrictEqual(result.pulled, ['a.txt']);
  assert.deepStrictEqual(adb.pulls.map(pull => pull.source), ['/sdcard/Download/a.txt']);
  assert.strictEqual(seen.has('/sdcard/Download/Photos-001/'), false);
  assert.strictEqual(seen.has('/sdcard/Download/IMO/'), false);
});

test('a folder alone in the watched folder leaves nothing behind', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb(['Photos-001'], { folders: ['Photos-001'] });
  const seen = new Set();
  const result = await pullArrivals(adb, ['-s', 'abc'], 'Download', destination, seen);
  assert.strictEqual(result, null);
  assert.strictEqual(adb.pulls.length, 0);
  assert.deepStrictEqual(await fs.readdir(destination), []);
});

test('a pull that is cut off leaves nothing behind', async () => {
  // A pull writes straight to where it is told, so one that failed used to
  // leave a file that looked finished and was not, and the same file was
  // tried again at every check, each time leaving another broken copy.
  const destination = await tempFolder();
  const adb = fakeAdb(['a.txt'], { pullFails: () => true });
  const seen = new Set();
  const result = await pullArrivals(adb, ['-s', 'abc'], 'Download', destination, seen);
  assert.deepStrictEqual(result.failed, ['a.txt']);
  assert.strictEqual(seen.has('/sdcard/Download/a.txt'), false);
  // The empty batch folder is taken away, and no .partial is left in it.
  assert.deepStrictEqual(await fs.readdir(destination), []);
});

test('a file is only given its name once all of it has arrived', async () => {
  const destination = await tempFolder();
  const adb = fakeAdb(['a.txt']);
  const seen = new Set();
  const result = await pullArrivals(adb, ['-s', 'abc'], 'Download', destination, seen);
  const folder = path.join(destination, path.basename(result.folder));
  assert.deepStrictEqual(await fs.readdir(folder), ['a.txt']);
  assert.strictEqual(adb.pulls[0].destination.endsWith('.partial'), true);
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
