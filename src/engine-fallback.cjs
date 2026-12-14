'use strict';

// Which engine to use, and when to fall back to the old one.
//
// The native engine is rebuilt from the upstream sources, so a new build can
// be worse than the one it replaced: it can fail to start, it can crash the
// moment a mirror opens, or it can refuse a phone the old build accepted.
//
// A mirror that does not open at all is worse than a mirror that opens with
// an older engine, so the app keeps the last engine that worked and uses it
// when the new one is judged broken.
//
// The engine is judged at launch, because that is the only moment where a
// broken engine can be told apart from a phone that has gone away. Once a
// mirror is running, an engine that dies is an engine that was working.
//
// The judgement is made from what the engine says about itself. The client
// prints its capabilities and its version when it is asked, and it prints
// them in under a second. An engine that cannot answer that question cannot
// be trusted to open a mirror either.

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// How long the engine has to answer the question. A healthy engine answers
// in well under a second; the limit is generous so that a slow machine does
// not condemn a good engine.
const PROBE_TIMEOUT = 6_000;

// The capabilities an engine must announce to be considered working. An
// engine that starts but cannot do the relay cannot run a group mirror, and
// one that cannot do the gamepad cannot run a game, so the list is the set
// of things the app actually needs.
const REQUIRED_CAPABILITIES = [
  'relay-v1',
  'stream-v1',
  'group-gestures-v1',
];

// The engine that is in use, and the one to fall back to.
//
// The chosen engine is remembered for the run, so a broken engine is not
// probed again for every mirror that opens.
const chosen = { current: null, previous: null };

/**
 * Read the capabilities an engine announces about itself.
 *
 * The client prints one capability per line and then the version, so the
 * answer is read from the lines the client printed.
 *
 * @param {string} binary The engine to ask.
 * @returns {{ok: boolean, capabilities: string[], version: string, error: string}}
 */
function probeEngine(binary) {
  if (!binary) return { ok: false, capabilities: [], version: '', error: 'There is no engine to ask.' };
  let result;
  try {
    result = spawnSync(binary, ['--omnicast-capabilities'], {
      encoding: 'utf8',
      timeout: PROBE_TIMEOUT,
      windowsHide: true,
    });
  } catch (error) {
    return { ok: false, capabilities: [], version: '', error: error.message };
  }
  if (result.error) {
    // A timeout is a timeout, and the message says so, because an engine
    // that hangs is broken in exactly the way that matters.
    const timed = result.error.code === 'ETIMEDOUT' || /timed out/i.test(result.error.message);
    return {
      ok: false,
      capabilities: [],
      version: '',
      error: timed ? 'The engine did not answer in time.' : (result.error.message || 'The engine could not be started.'),
    };
  }
  const output = String(result.stdout || '');
  const capabilities = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const version = (capabilities.find((line) => line.startsWith('version:')) || '').split(':')[1] || '';
  if (result.status !== 0) {
    return {
      ok: false,
      capabilities,
      version,
      error: (String(result.stderr || '').trim() || 'The engine failed to start.').slice(-200),
    };
  }
  const missing = REQUIRED_CAPABILITIES.filter((want) => !capabilities.includes(want));
  if (missing.length) {
    return {
      ok: false,
      capabilities,
      version,
      error: 'The engine does not support ' + missing.join(', ') + '.',
    };
  }
  return { ok: true, capabilities, version, error: '' };
}

/**
 * The engines that could be used, best first.
 *
 * The engine that is being replaced is the fallback, so it is listed after
 * the new one. The list is built from what is on the disk, so an engine that
 * was never built is simply not there.
 *
 * @param {string} current The engine the app would use.
 * @param {string} previous The engine to fall back to.
 * @returns {string[]} The engines, best first.
 */
function engineList(current, previous) {
  return [...new Set([current, previous].filter(Boolean))];
}

/**
 * Choose the engine to use.
 *
 * The new engine is asked first. If it answers, it is used and the old one
 * is remembered as the fallback. If it does not answer, the old one is
 * asked, and it is used when it does.
 *
 * @param {string} current The engine the app would use.
 * @param {string} previous The engine to fall back to.
 * @returns {{binary: string, fellBack: boolean, reason: string, version: string}}
 */
function chooseEngine(current, previous) {
  const list = engineList(current, previous);
  if (!list.length) {
    return { binary: '', fellBack: false, reason: 'There is no engine to run.', version: '' };
  }
  const first = probeEngine(list[0]);
  if (first.ok) {
    chosen.current = list[0];
    chosen.previous = list[1] || null;
    return { binary: list[0], fellBack: false, reason: '', version: first.version };
  }
  if (list.length > 1) {
    const second = probeEngine(list[1]);
    if (second.ok) {
      chosen.current = list[1];
      chosen.previous = null;
      return {
        binary: list[1],
        fellBack: true,
        reason: 'The new engine did not work (' + first.error + ') The engine that worked before is being used instead.',
        version: second.version,
      };
    }
    return {
      binary: list[0],
      fellBack: false,
      reason: 'Neither engine works. The new one says: ' + first.error,
      version: '',
    };
  }
  return { binary: list[0], fellBack: false, reason: first.error, version: first.version };
}

/**
 * The engines that are on the disk, next to the one in use.
 *
 * The fallback is found by name, because the build writes the engines it
 * keeps aside with their version in the name.
 *
 * @param {string} directory The folder the engine lives in.
 * @returns {string[]} The engines that could be used, best first.
 */
function knownEngines(directory) {
  if (!directory || !fs.existsSync(directory)) return [];
  const found = [];
  let names = [];
  try {
    names = fs.readdirSync(directory);
  } catch {
    return [];
  }
  for (const name of names) {
    // The old engines are kept beside the current one, under a name that
    // carries their version, so they are told apart by it. The version may
    // have two parts or three, so both "5.1" and "5.0.1" are taken.
    const match = /^omnicast-mirror-(\d+(?:\.\d+)*)$/.exec(name);
    if (!match) continue;
    const file = path.join(directory, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      found.push({ file, version: match[1] });
    } catch { /* The file is not there, or cannot be run. */ }
  }
  // The newest old engine is the best fallback, because it is the closest
  // to the engine that failed.
  found.sort((a, b) => compareVersions(b.version, a.version));
  return found.map((item) => item.file);
}

/**
 * Compare two version strings.
 *
 * @param {string} a The first version.
 * @param {string} b The second version.
 * @returns {number} A negative number when a is older than b.
 */
function compareVersions(a, b) {
  const left = String(a || '').split('.').map((part) => Number(part) || 0);
  const right = String(b || '').split('.').map((part) => Number(part) || 0);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference) return difference;
  }
  return 0;
}

module.exports = {
  PROBE_TIMEOUT,
  REQUIRED_CAPABILITIES,
  probeEngine,
  engineList,
  chooseEngine,
  knownEngines,
  compareVersions,
};
