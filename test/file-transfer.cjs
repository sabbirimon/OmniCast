'use strict';

const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs/promises');
const test = require('node:test');
const { backupFiles, sendFiles } = require('../src/file-transfer.cjs');

test('backup retains complete folders after a transfer failure and records the missing folders', async (t) => {
  const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicast-test-'));
  t.after(() => fs.rm(temporary, { recursive: true, force: true }));
  const adb = async ([, , command, arg, remote, local]) => {
    if (command === 'shell') return arg.includes('Pictures') ? '' : 'exists';
    await fs.mkdir(local);
    await fs.writeFile(path.join(local, 'photo'), 'fixture');
    if (remote.endsWith('Documents')) throw new Error('Disconnected');
  };
  const result = await backupFiles(adb, ['-t', '17'], temporary, ['DCIM', 'Documents', 'Pictures', '../injected']);
  assert.match(result.path, /\.partial$/);
  assert.deepEqual(result.copied, ['DCIM']);
  assert.deepEqual(result.unavailable, ['Pictures']);
  assert.deepEqual(result.failed, ['Documents']);
  assert.equal(result.bytes, 7);
  assert.equal(await fs.readFile(path.join(result.path, 'DCIM', 'photo'), 'utf8'), 'fixture');
  const manifest = JSON.parse(await fs.readFile(path.join(result.path, 'omnicast-backup.json'), 'utf8'));
  assert.deepEqual(manifest.failed, ['Documents']);
  assert.deepEqual(manifest.inventory, { DCIM: { files: 1, bytes: 7 } });
  const { readSetup } = require('../src/group-setup.cjs');
  assert.deepEqual((await readSetup(result.path)).folders, [path.join(result.path, 'DCIM')]);
  await fs.truncate(path.join(result.path, 'DCIM', 'photo'), 2);
  await assert.rejects(readSetup(result.path), /changed since backup/);
  await fs.unlink(path.join(result.path, 'omnicast-backup.json'));
  await assert.rejects(readSetup(result.path), /Missing backup manifest/);
});

test('sending rejects duplicate filenames before touching the target and uses a unique folder', async () => {
  const invocations = [];
  const adb = async (args) => { invocations.push(args); };
  await assert.rejects(sendFiles(adb, ['-t', '17'], ['a/same.JPG', 'b/same.jpg']), /overwrite/);
  assert.equal(invocations.length, 0);
  const result = await sendFiles(adb, ['-t', '17'], ['/desktop/with spaces.png']);
  assert.equal(result.count, 1);
  assert.deepEqual(invocations[1].slice(0, 4), ['-t', '17', 'push', '/desktop/with spaces.png']);
  assert.match(invocations[1][4], /^\/sdcard\/Download\/OmniCast\/[\dTZ-]+[0-9a-f]+\/$/);
});
