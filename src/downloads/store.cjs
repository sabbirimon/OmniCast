'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * OmniCast download store.
 *
 * The state of the downloads is written in a JSON file in the user data
 * directory, following the same idiom as the task queue: the file is written
 * to a temporary name and then renamed, so a crash never leaves a half
 * written file behind.
 *
 * The parts of an unfinished download live in a directory of their own, next
 * to the store, so a download can be resumed even after the app is closed.
 */

/**
 * The states a download goes through.
 */
const STATES = ['queued', 'running', 'paused', 'merging', 'done', 'error', 'cancelled', 'interrupted'];

/**
 * The states from which a download can be resumed.
 */
const RESUMABLE = ['paused', 'interrupted', 'error'];

/**
 * Read the store, ignoring a corrupted file.
 */
function readStore(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || !Array.isArray(data.jobs)) {
      return { jobs: [] };
    }
    return { jobs: data.jobs, parallel: data.parallel };
  } catch {
    return { jobs: [] };
  }
}

/**
 * Write the store atomically.
 */
function writeStore(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

/**
 * The record of a download, as it is written in the store.
 */
function makeJob({ id, url, title, output, videoFormat, audioFormat, merge, size }) {
  return {
    id,
    url,
    title: title || url,
    output,
    videoFormat: videoFormat || null,
    audioFormat: audioFormat || null,
    merge: Boolean(merge),
    // The total size, when the server told it.
    size: Number.isFinite(size) ? size : 0,
    // The number of bytes received so far.
    received: 0,
    // The status of the download.
    status: 'queued',
    // The message shown when the download failed.
    error: '',
    // When the download was created.
    created: Date.now(),
    // When the download last changed.
    updated: Date.now(),
  };
}

/**
 * Whether a job can be resumed.
 */
function isResumable(job) {
  return RESUMABLE.includes(job?.status);
}

/**
 * The path of the parts of a download.
 */
function partsDirectory(root, id) {
  return path.join(root, 'parts', id);
}

module.exports = {
  RESUMABLE,
  STATES,
  isResumable,
  makeJob,
  partsDirectory,
  readStore,
  writeStore,
};
