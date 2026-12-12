#!/usr/bin/env node
'use strict';

// The check that the phone companion has not fallen behind the desktop.
//
// The companion is a separate app with its own version and its own
// manifest, and it was last brought up to date several features ago. The
// tests in the tree can show that each piece of it is right. They cannot
// show that the companion as a whole still says what it should.
//
// So this check reads the companion's own files and compares them with
// the desktop's:
//
//   1. The version of the companion is written down and is newer than the
//      last one.
//   2. The Activities of the manifest are the ones the code declares.
//      A screen that is launched but not declared cannot be run.
//   3. The app lock of the phone has the same rules as the desktop's: the
//      same number of tries, the same wait, the same stretch, the same
//      idle choices and the same pattern rules.
//   4. The desktop sizes of the phone are the ones the desktop offers.
//
//   node scripts/check-android-companion.cjs

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const androidDir = path.join(root, 'android');
const appDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'tech', 'devline', 'scropy_ui');

const problems = [];

function report(ok, name, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''));
  if (!ok) problems.push(name + (detail ? ': ' + detail : ''));
}

function fail(message) {
  console.log('FAIL  ' + message);
  problems.push(message);
}

/**
 * Read a file, and stop with a clear message when it is not there.
 *
 * A check that quietly passes because a file has moved would be worse
 * than no check at all.
 */
function read(file) {
  if (!fs.existsSync(file)) {
    console.log('FAIL  the file is not there: ' + path.relative(root, file));
    process.exit(1);
  }
  return fs.readFileSync(file, 'utf8');
}

/**
 * A number out of a Kotlin file, by the name of the member that holds it.
 *
 * @param {string} source the Kotlin source
 * @param {string} name the name of the member
 * @return {number|null} the number, or nothing when it is not there
 */
function kotlinNumber(source, name) {
  const found = new RegExp('\\b(?:const\\s+)?val\\s+' + name + '\\s*(?::\\s*\\w+)?\\s*=\\s*([0-9_]+)').exec(source);
  if (!found) return null;
  return Number(found[1].replace(/_/g, ''));
}

/**
 * A list of numbers out of a Kotlin file.
 */
function kotlinNumberList(source, name) {
  const found = new RegExp('\\bval\\s+' + name + '\\s*(?::\\s*[^=]+)?=\\s*listOf\\(([^)]*)\\)').exec(source);
  if (!found) return null;
  return found[1].split(',').map((part) => part.trim()).filter(Boolean).map(Number);
}

/**
 * A string out of a Kotlin file.
 */
function kotlinString(source, name) {
  const found = new RegExp('\\b(?:const\\s+)?val\\s+' + name + '\\s*(?::\\s*\\w+)?\\s*=\\s*"([^"]*)"').exec(source);
  return found ? found[1] : null;
}

// ── 1. The version of the companion ─────────────────────────────────────────

const gradle = read(path.join(androidDir, 'app', 'build.gradle.kts'));
const versionCode = Number((/versionCode\s*=\s*(\d+)/.exec(gradle) || [])[1]);
const versionName = (/versionName\s*=\s*"([^"]+)"/.exec(gradle) || [])[1];

report(Number.isInteger(versionCode) && versionCode >= 3, 'the companion carries a version of its own',
  'versionCode ' + versionCode + ', versionName ' + versionName);
report(versionName === '1.2', 'the companion says which version it is', 'versionName ' + versionName);

// ── 2. The Activities of the manifest ───────────────────────────────────────

const manifest = read(path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml'));
const declared = [...manifest.matchAll(/android:name="\.([A-Za-z0-9_]+)"/g)].map((m) => m[1]);

const expected = [
  'MainActivity', 'StreamActivity', 'ShareScreenActivity', 'ExternalDisplayActivity',
  'ExternalDisplayHostActivity',
];
const missing = expected.filter((name) => !declared.includes(name));
report(missing.length === 0, 'every Activity of the companion is declared',
  missing.length ? 'missing: ' + missing.join(', ') : expected.join(', '));

// The Activity that runs on the external display is launched by the
// companion itself, so it must not be exported.
const hostBlock = /<activity\s[^>]*android:name="\.ExternalDisplayHostActivity"[^>]*>/.exec(manifest);
report(Boolean(hostBlock) && !/android:exported="true"/.test(hostBlock[0]),
  'the Activity on the external display is not exported',
  hostBlock ? 'declared as not exported' : 'not declared');

// ── 3. The app lock of the phone ────────────────────────────────────────────

const appLock = require('../src/app-lock.cjs');
const kotlinLock = read(path.join(appDir, 'lock', 'AppLock.kt'));

report(kotlinNumber(kotlinLock, 'ROUNDS') === appLock.ROUNDS, 'the stretch of the lock is the same on both sides',
  appLock.ROUNDS + ' rounds');
report(kotlinNumber(kotlinLock, 'ATTEMPTS_BEFORE_WAIT') === appLock.ATTEMPTS_BEFORE_WAIT,
  'the number of wrong tries is the same on both sides', appLock.ATTEMPTS_BEFORE_WAIT + ' tries');
report(kotlinNumber(kotlinLock, 'WAIT_AFTER_TRIES') === appLock.WAIT_AFTER_TRIES,
  'the wait after too many tries is the same on both sides', appLock.WAIT_AFTER_TRIES + ' ms');
report(kotlinNumber(kotlinLock, 'MASTER_STRETCH_ROUNDS') === appLock.MASTER_STRETCH_ROUNDS,
  'the stretch of the master secret is the same on both sides', appLock.MASTER_STRETCH_ROUNDS + ' rounds');
report(kotlinString(kotlinLock, 'MASTER_STRETCH_SALT') === 'omnicast-app-lock-master-v1',
  'the salt of the master secret is the same on both sides', 'omnicast-app-lock-master-v1');

const idle = kotlinNumberList(kotlinLock, 'IDLE_MINUTES');
report(Array.isArray(idle) && idle.join(' ') === appLock.IDLE_MINUTES.join(' '),
  'the idle choices are the same on both sides', appLock.IDLE_MINUTES.join(', '));

report(kotlinNumber(kotlinLock, 'PATTERN_DOTS') === appLock.PATTERN_DOTS, 'the pattern has the same dots on both sides',
  appLock.PATTERN_DOTS + ' dots');
report(kotlinNumber(kotlinLock, 'PATTERN_MINIMUM') === appLock.PATTERN_MINIMUM,
  'the pattern has the same fewest dots on both sides', appLock.PATTERN_MINIMUM + ' dots');
report(kotlinNumber(kotlinLock, 'PATTERN_MAXIMUM') === appLock.PATTERN_MAXIMUM,
  'the pattern has the same most dots on both sides', appLock.PATTERN_MAXIMUM + ' dots');

// ── 4. The desktop sizes of the phone ───────────────────────────────────────

const wiredDisplays = read(path.join(appDir, 'WiredDisplays.kt'));
const sizes = [...wiredDisplays.matchAll(/\(\s*"(\d+x\d+)\/(\d+)"\s*,\s*"([^"]+)"\s*\)/g)]
  .map((m) => ({ size: m[1], dpi: m[2], label: m[3] }));

const wanted = [
  { size: '1280x720', dpi: '160', label: '720p' },
  { size: '1920x1080', dpi: '200', label: '1080p' },
  { size: '2560x1440', dpi: '240', label: '1440p' },
  { size: '3840x2160', dpi: '320', label: '2160p' },
];
const sizeProblems = [];
for (const want of wanted) {
  const found = sizes.find((s) => s.label === want.label);
  if (!found) { sizeProblems.push(want.label + ' is missing'); continue; }
  if (found.size !== want.size) sizeProblems.push(want.label + ' is ' + found.size);
  // The number after the slash is the density, not a refresh rate.
  if (found.dpi !== want.dpi) sizeProblems.push(want.label + ' has the density ' + found.dpi);
}
report(sizeProblems.length === 0, 'the phone offers the four desktop sizes',
  sizeProblems.length ? sizeProblems.join('; ') : wanted.map((w) => w.label).join(', '));

// ── The result ──────────────────────────────────────────────────────────────

if (problems.length) {
  console.log('');
  console.log(problems.length + ' problem' + (problems.length === 1 ? '' : 's') + '.');
  process.exit(1);
}
console.log('');
console.log('The phone companion is up to date with the desktop.');
