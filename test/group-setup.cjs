'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { applySetup, readSetup } = require('../src/group-setup.cjs');

test('setup installs each APK then restores only completed backup folders', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicast-setup-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  for (const folder of ['APKs', 'Download', 'Documents']) await fs.mkdir(path.join(root, folder));
  const apks = ['A.apk', 'B.apk'].map(name => path.join(root, 'APKs', name));
  for (const file of apks) await fs.writeFile(file, 'fixture');
  await fs.writeFile(path.join(root, 'omnicast-backup.json'), JSON.stringify({ copied: ['Download'] }));
  const setup = await readSetup(root);
  assert.deepEqual(setup, { apks, folders: [path.join(root, 'Download')] });
  const calls = [];
  const adb = async args => { calls.push(args); return 'Success'; };
  assert.equal(await applySetup(adb, ['-t', '1'], setup), 'A.apk, B.apk, Download');
  assert.deepEqual(calls, [
    ['-t', '1', 'install', '-r', apks[0]], ['-t', '1', 'install', '-r', apks[1]],
    ['-t', '1', 'push', path.join(root, 'Download'), '/sdcard/'],
  ]);
  await assert.rejects(applySetup(async args => args.includes(apks[1]) ? 'Failure [invalid APK]' : 'Success', [], setup),
    /B.apk failed.*invalid APK.*Already applied: A.apk/);
  await fs.symlink(apks[0], path.join(root, 'Download', 'link'));
  await assert.rejects(readSetup(root), /link or special file/);
});
