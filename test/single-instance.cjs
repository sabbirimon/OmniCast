'use strict';

// The single instance lock.
//
// Only one copy of the app may run at a time. The lock is a link whose name
// carries the process that holds it, so a lock left behind by a crash can be
// told apart from a lock that is really held.

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { LOCK_FILES, clearStaleLock, isAlive, lockOwner } = require('../src/single-instance.cjs');

/**
 * A temporary directory, removed at the end of the test.
 */
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-lock-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Gone. */ } });
  return dir;
}

/**
 * Write a lock that names a process.
 */
function writeLock(dir, pid) {
  const lock = path.join(dir, 'SingletonLock');
  fs.symlinkSync('host-' + pid, lock);
  for (const name of LOCK_FILES) {
    if (name === 'SingletonLock') continue;
    fs.writeFileSync(path.join(dir, name), 'x');
  }
}

/**
 * Whether a path is there, whether or not it points at anything.
 *
 * The lock is a link to a socket that only exists while the app runs, so it
 * dangles the moment the app stops.
 */
function isThere(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

test('a lock names the process that holds it', (t) => {
  const dir = temporary(t);
  writeLock(dir, 4242);
  assert.equal(lockOwner(dir), 4242);
});

test('there is no owner when there is no lock', (t) => {
  const dir = temporary(t);
  assert.equal(lockOwner(dir), null);
});

test('a process that is running is alive', () => {
  assert.equal(isAlive(process.pid), true);
});

test('a process that is gone is not alive', () => {
  // A process that cannot exist has no signal to send.
  assert.equal(isAlive(2 ** 30), false);
});

test('a lock whose process is gone is removed', (t) => {
  const dir = temporary(t);
  // A process that cannot exist.
  writeLock(dir, 2 ** 30);

  assert.equal(clearStaleLock(dir), true, 'The stale lock was not cleared.');
  for (const name of LOCK_FILES) {
    assert.equal(isThere(path.join(dir, name)), false,
      'The ' + name + ' was left behind.');
  }
});

test('a lock held by a running process is kept', (t) => {
  const dir = temporary(t);
  writeLock(dir, process.pid);

  assert.equal(clearStaleLock(dir), false, 'A live lock was cleared.');
  assert.equal(isThere(path.join(dir, 'SingletonLock')), true,
    'The lock of the running app was removed.');
});

test('there is nothing to clear when there is no lock', (t) => {
  const dir = temporary(t);
  assert.equal(clearStaleLock(dir), false);
});
