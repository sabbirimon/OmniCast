'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * The single instance lock.
 *
 * Only one copy of the app may run at a time: a second copy steps aside and
 * the first one is brought to the front.
 *
 * The lock is a link whose name carries the process that holds it. When the
 * app is force-quit or the machine loses power, the link is left behind, and
 * every later launch is refused: the app never opens again, and it never says
 * why. **A lock whose process is gone is therefore removed**, so the app
 * starts as it should.
 */
const LOCK_FILES = ['SingletonLock', 'SingletonCookie', 'SingletonSocket'];

/**
 * Whether the process of a lock is still alive.
 *
 * @param {string} userData the directory the lock lives in
 * @return {boolean|null} null when there is no lock to judge
 */
function lockOwner(userData) {
  let link;
  try {
    link = fs.readlinkSync(path.join(userData, 'SingletonLock'));
  } catch {
    return null;
  }
  const pid = Number(link.split('-').at(-1));
  if (!Number.isInteger(pid) || pid <= 0) {
    return null;
  }
  return pid;
}

/**
 * Whether a process is running.
 */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // The process is gone when it cannot be signalled.
    return error.code !== 'ESRCH';
  }
}

/**
 * Remove a lock whose process is gone.
 *
 * @param {string} userData the directory the lock lives in
 * @return {boolean} true when a stale lock was removed
 */
function clearStaleLock(userData) {
  const pid = lockOwner(userData);
  if (pid === null) {
    return false;
  }
  if (isAlive(pid)) {
    // The app really is running: the lock must stay.
    return false;
  }
  try {
    for (const name of LOCK_FILES) {
      fs.rmSync(path.join(userData, name), { force: true });
    }
  } catch { /* The lock is gone either way. */ }
  return true;
}

module.exports = { LOCK_FILES, clearStaleLock, isAlive, lockOwner };
