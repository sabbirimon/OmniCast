'use strict';

const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const backupFolders = ['DCIM', 'Pictures', 'Download', 'Movies', 'Music', 'Documents'];
const transferTimeout = 60 * 60 * 1000;
const batchName = () => new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomBytes(3).toString('hex');

// How many bytes a folder holds, after it has been copied.
//
// The size is walked rather than added up by the transfer, because the
// transfer tool does not report it. A folder that cannot be walked counts as
// nothing, because nothing is known about it.
async function folderBytes(directory) {
  let total = 0;
  const walk = async (current) => {
    let entries;
    try { entries = await fs.readdir(current, { withFileTypes: true }); }
    catch { return; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else {
        try { total += (await fs.stat(full)).size; } catch { /* it went away */ }
      }
    }
  };
  await walk(directory);
  return total;
}

async function backupFiles(adb, target, parent, requested) {
  const folders = backupFolders.filter((name) => Array.isArray(requested) && requested.includes(name));
  if (!folders.length) throw new Error('Choose at least one folder to copy.');
  const destination = path.join(parent, 'OmniCast-backup-' + batchName());
  const staging = destination + '.partial';
  await fs.mkdir(staging, { mode: 0o700 });
  const copied = [];
  const unavailable = [];
  const failed = [];
  const startedAt = Date.now();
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
  // What the backup cost, so a slow backup can be told from a fast one.
  const bytes = await folderBytes(failed.length ? staging : destination);
  return {
    path: failed.length ? staging : destination,
    copied,
    unavailable,
    failed,
    bytes,
    ms: Date.now() - startedAt,
    direction: 'pull',
    count: copied.length,
  };
}

async function sendFiles(adb, target, files, folder) {
  const names = files.map((file) => path.basename(file).normalize('NFC').toLowerCase());
  if (new Set(names).size !== names.length) throw new Error('Choose one file per filename to avoid an overwrite.');
  const batch = batchName();
  const destination = (folder || '/sdcard/Download/OmniCast') + '/' + batch;
  const label = folder ? destination : 'Downloads/OmniCast/' + batch;
  const quoted = "'" + destination.replaceAll("'", "'\\''") + "'";
  try { await adb([...target, 'shell', folder ? 'mkdir -- ' + quoted : 'mkdir -p /sdcard/Download/OmniCast && mkdir ' + destination]); }
  catch { throw new Error('Could not create the transfer folder. Unlock the phone and check the selected connection.'); }
  // The size is known before the transfer, because the files are on this
  // computer. It is the number of bytes the phone will have to take.
  let bytes = 0;
  for (const file of files) {
    try { bytes += (await fs.stat(file)).size; } catch { /* it went away */ }
  }
  const startedAt = Date.now();
  try { await adb([...target, 'push', ...files, destination + '/'], { timeout: transferTimeout }); }
  catch { throw new Error('Transfer was interrupted. Check ' + label + ' on the phone for any files already copied.'); }
  return {
    count: files.length,
    destination: label,
    bytes,
    ms: Date.now() - startedAt,
    direction: 'push',
  };
}

module.exports = { backupFiles, backupFolders, sendFiles };
