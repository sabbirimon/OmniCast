'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { createStorageBrowser } = require('../src/storage-browser.cjs');

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

function browser(adb) {
  return createStorageBrowser({
    adb,
    adbTarget: () => ['-t', '1'],
    targetFor: () => ({ sdk: 34 }),
    getTools: () => { throw new Error('Cancelled scan attempted to spawn a helper.'); },
  });
}

test('a cancelled storage scan cannot continue after its device query', async () => {
  const query = deferred();
  const calls = [];
  const storage = browser(async args => {
    calls.push(args);
    if (args.includes('getprop')) return query.promise;
    return '';
  });
  const scan = storage.scan('serial:QA', '/sdcard');
  const cancelled = assert.rejects(scan, /Scan cancelled/);
  await assert.rejects(storage.scan('serial:QA', '/sdcard'), /already running/);
  await storage.cancel('serial:QA');
  query.resolve('arm64-v8a');
  await cancelled;
  assert.equal(calls.length, 1);
});

test('cancelling during bundled daemon transfer prevents chmod, token writes and process startup', async () => {
  const transferred = deferred();
  const release = deferred();
  const calls = [];
  const storage = browser(async (args, options) => {
    calls.push(args);
    if (args.includes('getprop')) return 'arm64-v8a';
    if (args.some(arg => arg.startsWith('umask 077; cat > ') && arg.endsWith('/daemon'))) {
      assert.ok(Buffer.isBuffer(options.input));
      assert.equal(options.input.subarray(0, 4).toString('hex'), '7f454c46');
      transferred.resolve();
      return release.promise;
    }
    return '';
  });
  const scan = storage.scan('serial:QA', '/sdcard/Download');
  const cancelled = assert.rejects(scan, /Scan cancelled/);
  await transferred.promise;
  await storage.cancel('serial:QA');
  release.resolve('');
  await cancelled;
  assert.ok(calls.some(args => args.includes('rm')));
  assert.ok(!calls.some(args => args.includes('chmod')));
  assert.ok(!calls.some(args => args.includes('forward')));
});
