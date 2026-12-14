#!/usr/bin/env node
'use strict';

// The release gate, run from the command line.
//
// The build script calls this before it builds anything, and the test suite
// calls the same code. The gate answers one question: does the native patch
// still fit upstream?
//
// It exits 0 when the patch fits and 1 when it does not, or when the newest
// upstream could not be reached and the check could not be made. A gate that
// cannot be run must not let a release through silently, so "could not
// check" is a failure unless it is told to be lenient.
//
//   node scripts/check-upstream.cjs          the gate
//   node scripts/check-upstream.cjs --lenient  offline: warn, do not stop

const path = require('node:path');
const { checkUpstream, checkEngineCapabilities } = require('../src/upstream-release.cjs');

const root = path.resolve(__dirname, '..');
const lenient = process.argv.includes('--lenient');

const upstream = checkUpstream(root);
const engine = checkEngineCapabilities(root);

const say = (line) => process.stdout.write(line + '\n');

if (!upstream.checked) {
  const line = 'The newest upstream could not be checked: ' + upstream.reason;
  if (lenient) {
    say('WARN  ' + line);
    say('      The patch fits the pinned upstream v' + upstream.pinned + '.');
    process.exit(0);
  }
  say('FAIL  ' + line);
  say('      The patch fits the pinned upstream v' + upstream.pinned
    + ', but a release must not be built against a pin nobody has compared with upstream.');
  say('      Run again with --lenient to build anyway.');
  process.exit(1);
}

if (!upstream.ok) {
  say('FAIL  ' + upstream.reason);
  process.exit(1);
}

say('PASS  The patch fits upstream v' + upstream.pinned
  + (upstream.newest && upstream.newest !== upstream.pinned
    ? ', and the newest upstream is v' + upstream.newest + ', which the patch also fits.'
    : '.'));

if (!engine.checked) {
  say('NOTE  ' + engine.reason + ' The engine was not checked.');
} else if (!engine.ok) {
  say('FAIL  ' + engine.reason);
  process.exit(1);
} else {
  say('PASS  The engine announces the capabilities the app needs.');
}

process.exit(0);
