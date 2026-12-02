'use strict';

const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const backupFolders = ['DCIM', 'Pictures', 'Download', 'Movies', 'Music', 'Documents'];
const transferTimeout = 60 * 60 * 1000;
const batchName = () => new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomBytes(3).toString('hex');

async function backupFiles(adb, target, parent, requested) {
  const folders = backupFolders.filter((name) => Array.isArray(requested) && requested.includes(name));
  if (!folders.length) throw new Error('Choose at least one folder to copy.');
  const destination = path.join(parent, 'OmniCast-backup-' + batchName());
  const staging = destination + '.partial';
  await fs.mkdir(staging, { mode: 0o700 });
  const copied = [];
  const unavailable = [];
  const failed = [];
  for (const name of folders) {
    const remote = '/sdcard/' + name;
    try {
      const present = await adb([...target, 'shell', 'if test -d ' + remote + '; then echo exists; fi']);
      if (present !== 'exists') { unavailable.push(name); continue; }
      await adb([...target, 'pull', '-a', remote, path.join(staging, name)], { timeout: transferTimeout });
      copied.push(name);
    } catch { failed.push(name); }
  }
  if (!copied.length && !failed.length) {
    await fs.rmdir(staging);
    throw new Error('None of the selected folders are available through Android debugging. Unlock the phone and try again.');
  }
  await fs.writeFile(path.join(staging, 'omnicast-backup.json'), JSON.stringify({ copied, unavailable, failed }, null, 2) + '\n', { mode: 0o600 });
  if (!failed.length) await fs.rename(staging, destination);
  return { path: failed.length ? staging : destination, copied, unavailable, failed };
}

async function sendFiles(adb, target, files) {
  const names = files.map((file) => path.basename(file).normalize('NFC').toLowerCase());
  if (new Set(names).size !== names.length) throw new Error('Choose one file per filename to avoid an overwrite.');
  const batch = batchName();
  const destination = '/sdcard/Download/OmniCast/' + batch;
  try { await adb([...target, 'shell', 'mkdir -p /sdcard/Download/OmniCast && mkdir ' + destination]); }
  catch { throw new Error('Could not create the transfer folder. Unlock the phone and check the selected connection.'); }
  try { await adb([...target, 'push', ...files, destination + '/'], { timeout: transferTimeout }); }
  catch { throw new Error('Transfer was interrupted. Check Downloads/OmniCast/' + batch + ' on the phone for any files already copied.'); }
  return { count: files.length, destination: 'Downloads/OmniCast/' + batch };
}

module.exports = { backupFiles, backupFolders, sendFiles };
