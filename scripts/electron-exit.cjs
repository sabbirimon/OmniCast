'use strict';

// Leaving nothing behind.
//
// Every Electron script in this folder — the smoke tests, the screenshots,
// the benchmark probe — runs the real Electron, so it starts the GPU
// process, the renderer and the utility services. Those are separate
// programs.
//
// app.exit() ends the app but does not wait for them. They keep running, and
// each one keeps its own icon in the dock. The person is left looking at an
// Electron icon that belongs to a test that finished an hour ago, and they
// cannot tell it apart from the app.
//
// So the helpers are closed down properly before the process ends.
//
// The helpers are told to die by their process group. The group is the group
// this process was started in, which the background task wrapper sets up, so
// the helpers that belong to this test go and nothing else does. When the
// process is not in its own group — which happens when somebody runs the
// script from a terminal — the helpers are found by their command line
// instead, and only the ones that point at this script are touched.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { BrowserWindow } = require('electron');

let cleaned = false;

// The helpers of this script, found by their command line.
//
// Electron's helpers all carry the path of the script that started them, so
// a helper that does not carry this script's path belongs to another
// Electron program and is left alone.
function helpersOf(script) {
  const listing = spawnSync('ps', ['-Ao', 'pid=,command='], { encoding: 'utf8' });
  const lines = String(listing.stdout || '').split('\r\n');
  const found = [];
  for (const line of lines) {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    if (!match) continue;
    const pid = Number(match[1]);
    const command = match[2];
    if (pid === process.pid) continue;
    if (!command.includes('Electron Helper')) continue;
    if (!command.includes(script)) continue;
    found.push(pid);
  }
  return found;
}

// Close the windows, end the helpers and let the process go.
function leaveNothingBehind(script) {
  if (cleaned) return;
  cleaned = true;

  // The windows are closed first, so the renderer is asked to go rather than
  // killed where it stands.
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      try { win.destroy(); } catch { /* It is already gone. */ }
    }
  } catch { /* There is no window. */ }

  const file = path.basename(script || process.argv[1] || '');
  const helpers = helpersOf(file);

  // The helpers are given a moment to go on their own, and then they are
  // asked to go whether they have gone or not.
  setTimeout(() => {
    for (const pid of helpers) {
      try { process.kill(pid, 'SIGTERM'); } catch { /* It is already gone. */ }
    }
    // The group is signalled too, which is what ends the helpers that were
    // started after the list was made.
    try { process.kill(-process.pid, 'SIGTERM'); } catch { /* Not in its own group. */ }
  }, 150);
}

// End the process with a code, leaving nothing behind.
//
// This is what every script in this folder calls instead of app.exit(). The
// exit code is the one the script decided on, and the process really ends.
function exitWith(code) {
  leaveNothingBehind();
  // The helpers need their moment. The process is ended straight away
  // afterwards, because the helpers are already told to go.
  setTimeout(() => process.exit(code), 250);
}

module.exports = { leaveNothingBehind, exitWith, helpersOf };
