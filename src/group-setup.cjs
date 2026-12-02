'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { backupFolders } = require('./file-transfer.cjs');

async function checkContents(folder) {
  for (const item of await fs.readdir(folder, { withFileTypes: true })) {
    const child = path.join(folder, item.name);
    if (item.isDirectory()) await checkContents(child);
    else if (!item.isFile()) throw new Error('Remove the link or special file before restoring: ' + child);
  }
}

async function readSetup(root) {
  const entries = await fs.readdir(root, { withFileTypes: true });
  let allowed = backupFolders;
  if (entries.some(e => e.name === 'omnicast-backup.json')) {
    const manifestEntry = entries.find(e => e.name === 'omnicast-backup.json');
    if (!manifestEntry.isFile()) throw new Error('The backup manifest must be a regular file.');
    const manifest = JSON.parse(await fs.readFile(path.join(root, manifestEntry.name), 'utf8'));
    if (!Array.isArray(manifest.copied)) throw new Error('This backup has no list of completed folders.');
    allowed = backupFolders.filter(name => manifest.copied.includes(name));
  }
  const folders = [];
  const apks = [];
  for (const item of entries) {
    if (item.name !== 'APKs' && !allowed.includes(item.name)) continue;
    const folder = path.join(root, item.name);
    if (!item.isDirectory()) throw new Error(item.name + ' must be a regular folder.');
    if (item.name === 'APKs') {
      for (const file of await fs.readdir(folder, { withFileTypes: true })) {
        if (!file.name.toLowerCase().endsWith('.apk')) continue;
        if (!file.isFile()) throw new Error(file.name + ' must be a regular APK file.');
        apks.push(path.join(folder, file.name));
      }
    } else {
      await checkContents(folder);
      folders.push(folder);
    }
  }
  if (!apks.length && !folders.length)
    throw new Error('Choose an OmniCast backup or a setup folder containing APKs or shared folders such as Download.');
  return { apks: apks.sort(), folders };
}

async function applySetup(adb, route, { apks, folders }) {
  const completed = [];
  for (const file of apks) {
    try {
      const reply = await adb([...route, 'install', '-r', file], { timeout: 180000 });
      if (!/^Success\s*$/m.test(reply)) throw new Error(reply.trim() || 'Installation failed.');
      completed.push(path.basename(file));
    } catch (e) {
      throw new Error(path.basename(file) + ' failed. ' + e.message.slice(-300) +
        (completed.length ? ' Already applied: ' + completed.join(', ') : ''));
    }
  }
  for (const folder of folders) {
    try {
      await adb([...route, 'push', folder, '/sdcard/'], { timeout: 60 * 60 * 1000 });
      completed.push(path.basename(folder));
    } catch (e) {
      throw new Error(path.basename(folder) + ' was interrupted and may be partially copied. ' + e.message.slice(-200) +
        (completed.length ? ' Already applied: ' + completed.join(', ') : ''));
    }
  }
  return completed.join(', ');
}

module.exports = { readSetup, applySetup };
