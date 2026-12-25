'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

const {
  remoteFolder,
  fileName,
  newArrivals,
  uniqueName,
  batchFolder,
  isInFolder,
} = require('./auto-pull.cjs');

const transferTimeout = 60 * 60 * 1000;

// The listing of the phone.
//
// The command is the one Android understands everywhere: it prints one path
// per line, and it does not fail when the folder is not there.
//
// The -p marks a folder with a slash at the end of its name, which is what
// lets a folder be told from a file. Without it a folder in the watched
// folder was listed like a file, and a pull of it copied everything inside it
// into a folder of the computer, which for a folder of photos is thousands of
// files nobody asked for. isPullable already refuses a name that ends in a
// slash, and with -p that refusal is now given something to refuse.
async function listRemote(adb, target, folder) {
  const remote = remoteFolder(folder);
  const output = await adb([...target, 'shell', 'ls -1p ' + remote + ' 2>/dev/null']);
  const lines = String(output || '').split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    // The listing holds the names of the files, and the full path is added
    // back, so that the paths of the phone are the ones that are compared.
    // A name that is already a full path keeps the slash that marks it a
    // folder, so that the refusal below still sees it.
    .map(name => (name.startsWith('/') ? name : remote + '/' + name));
  return lines;
}

// Pull the files that arrived on the phone.
//
// The listing is read, the files that were pulled already are left alone,
// and the new ones are pulled into a folder of their own, so that the files
// of one arrival stay together.
//
// Returns the folder the files landed in, or null when nothing arrived.
async function pullArrivals(adb, target, folder, destination, seen, options = {}) {
  const listing = await listRemote(adb, target, folder);
  const arrivals = newArrivals(listing, seen).filter(remote => isInFolder(remote, folder));
  if (!arrivals.length) return null;

  const batch = batchFolder();
  const output = path.join(destination, batch);
  await fs.mkdir(output, { recursive: true, mode: 0o700 });

  const taken = new Set();
  const pulled = [];
  const failed = [];
  for (const remote of arrivals) {
    const name = uniqueName(fileName(remote), taken);
    // The file is pulled under a name that says it is not finished, and it is
    // given its real name only once the whole of it is on the computer.
    //
    // A pull writes straight to where it is told, so one that is cut off left
    // a file that looked finished and was not. It was not removed, so the
    // person kept a broken copy, and because a file that failed is not
    // remembered the same one was tried again every check, each time leaving
    // another broken copy in a folder of its own.
    const partial = path.join(output, '.' + name + '.partial');
    try {
      await adb([...target, 'pull', '-a', remote, partial], { timeout: transferTimeout });
      await fs.rename(partial, path.join(output, name));
      taken.add(name);
      pulled.push(name);
      seen.add(remote);
    } catch {
      await fs.rm(partial, { force: true }).catch(() => {});
      // A file that cannot be pulled is not remembered, so it is tried again
      // at the next check.
      failed.push(name);
    }
  }

  if (!pulled.length) {
    // Nothing arrived after all, so the empty folder is taken away again.
    await fs.rmdir(output).catch(() => {});
    return { folder: output, pulled, failed };
  }
  return { folder: output, pulled, failed };
}

module.exports = { listRemote, pullArrivals };
