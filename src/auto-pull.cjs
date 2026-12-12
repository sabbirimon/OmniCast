'use strict';

const path = require('node:path');

// The folders on the phone that are watched for arriving files.
//
// The camera folder is not in the list on purpose: it holds a lot of files
// and they are usually wanted as a backup, not one by one.
const WATCHED_FOLDERS = ['Download', 'Documents', 'Movies', 'Music', 'Pictures'];

// How often the phone may be checked, in seconds.
//
// The list is the one the page offers. The last entry is not a time but the
// choice not to check at all, so the feature can be turned off without
// clearing the other settings.
const INTERVALS = [10, 20, 30, 60, 120, 1800, 3600];

// The value that means the phone is not checked at all.
const INTERVAL_DISABLED = 0;

// The words for an interval, for the page.
function intervalLabel(seconds) {
  if (Number(seconds) === INTERVAL_DISABLED) return 'Never';
  if (Number(seconds) < 60) return Number(seconds) + ' seconds';
  if (Number(seconds) < 3600) return Number(seconds) / 60 + ' minutes';
  return Number(seconds) / 3600 + ' hour' + (Number(seconds) === 3600 ? '' : 's');
}

// The default settings of the auto pull.
//
// The settings are made fresh every time, so that whoever holds them cannot
// change the defaults of everybody else.
function defaults() {
  return {
    // Whether the files that arrive on the phone are pulled to the computer.
    enabled: false,
    // The folder on the phone that is watched. Only one folder is watched, so
    // that the arrivals are easy to reason about.
    folder: 'Download',
    // The folder on the computer the files are pulled into. An empty value
    // means the folder of the system.
    destination: '',
    // How often the phone is checked, in seconds. Zero means it is not
    // checked at all.
    intervalSeconds: 20,
  };
}

function normalizeAutoPull(options = {}) {
  const base = defaults();
  const enabled = typeof options.enabled === 'boolean' ? options.enabled : base.enabled;
  const folder = WATCHED_FOLDERS.includes(String(options.folder))
    ? String(options.folder)
    : base.folder;
  const destination = typeof options.destination === 'string'
    ? options.destination.trim()
    : base.destination;
  const interval = Number(options.intervalSeconds);
  // The interval has to be one the page offers, so that what the user chose
  // is what the phone is checked at. Zero is the choice not to check.
  const intervalSeconds = INTERVALS.includes(interval) || interval === INTERVAL_DISABLED
    ? interval
    : base.intervalSeconds;
  return { enabled, folder, destination, intervalSeconds };
}

// The remote path of the watched folder on the phone.
function remoteFolder(folder) {
  return '/sdcard/' + folder;
}

// The name of the file on the phone, without its folder.
//
// The listing of the phone holds the full path, and the name is what the
// file is called on the computer as well. A path that ends in a slash is a
// folder, and has no name.
function fileName(remotePath) {
  const remote = String(remotePath || '');
  if (!remote || remote.endsWith('/')) return '';
  return path.posix.basename(remote);
}

// Whether the listing of the phone holds a file that can be pulled.
//
// The listing holds the folders as well, and it holds the partial files that
// a transfer that is still running leaves behind. Those are not files yet.
function isPullable(entry) {
  const remote = String(entry || '');
  if (!remote || remote.endsWith('/')) return false;
  const name = fileName(remote);
  if (!name || name === '.' || name === '..') return false;
  // A partial file is still being written.
  if (name.endsWith('.partial') || name.endsWith('.tmp')) return false;
  return true;
}

// The files of the listing that have not been pulled yet.
//
// The listing is either the raw output of the "ls" of the phone, one path per
// line, or the list of those paths. The seen set holds the paths that were
// pulled already, so a file that stays on the phone is not pulled over and
// over.
function newArrivals(listing, seen) {
  const known = seen instanceof Set ? seen : new Set();
  const lines = Array.isArray(listing) ? listing : String(listing || '').split('\n');
  const arrivals = [];
  for (const line of lines) {
    const remote = String(line || '').trim();
    if (!isPullable(remote)) continue;
    if (known.has(remote)) continue;
    arrivals.push(remote);
  }
  return arrivals;
}

// The name the file gets on the computer.
//
// Two files of the phone can have the same name, so a name that is already
// taken gets a number before its extension.
function uniqueName(name, taken) {
  const used = taken instanceof Set ? taken : new Set();
  const safe = fileName(name) || 'file';
  if (!used.has(safe)) return safe;
  const extension = path.extname(safe);
  const stem = extension ? safe.slice(0, -extension.length) : safe;
  for (let index = 2; ; index++) {
    const candidate = stem + '-' + index + extension;
    if (!used.has(candidate)) return candidate;
  }
}

// The folder the files are pulled into.
//
// The name of the batch keeps the files of one arrival together, so that a
// file that arrives on its own does not mix with the others.
function batchFolder() {
  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  return 'OmniCast-pulled-' + stamp;
}

// Whether a path of the phone is inside the watched folder.
//
// The listing of the phone may hold files of other folders, and only the
// ones of the watched folder are pulled.
function isInFolder(remotePath, folder) {
  const prefix = remoteFolder(folder).replace(/\/+$/, '') + '/';
  return String(remotePath || '').startsWith(prefix);
}

module.exports = {
  INTERVALS,
  INTERVAL_DISABLED,
  WATCHED_FOLDERS,
  defaults,
  intervalLabel,
  normalizeAutoPull,
  remoteFolder,
  fileName,
  isPullable,
  newArrivals,
  uniqueName,
  batchFolder,
  isInFolder,
};
