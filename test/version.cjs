'use strict';

// The version of the app, in every place it is written down.
//
// The version was written down four times, and the three that were not the
// package file drifted a release behind it. Two builds that carry the same
// version are two different builds, and the person cannot tell which one they
// are running.
//
// So the places that write the version down have to read it from the package
// file instead, and the check is what makes sure they do.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const dockIcon = fs.readFileSync(path.join(root, 'src', 'dock-icon.cjs'), 'utf8');
const engineScript = fs.readFileSync(path.join(root, 'scripts', 'build-mirror-engine.sh'), 'utf8');

test('the version is a number', () => {
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
});

test('the page says the version the package file says', () => {
  const described = html.match(/"softwareVersion"\s*:\s*"([^"]+)"/);
  assert.ok(described, 'the page does not say what version it is');
  assert.equal(described[1], pkg.version);
});

test('the bundle of the mirror reads the version instead of writing it down', () => {
  // A version written down by hand is a version that is a release behind.
  for (const key of ['CFBundleShortVersionString', 'CFBundleVersion']) {
    const written = dockIcon.match(new RegExp('<key>' + key + '</key><string>([^<]*)</string>'));
    assert.ok(written, 'the bundle of the mirror does not say ' + key);
    assert.equal(written[1], "' + appVersion + '",
      'the bundle of the mirror writes its version down by hand');
  }
});

test('the engine build reads the version instead of writing it down', () => {
  assert.ok(engineScript.includes('app_version=$(node -e'),
    'the engine build does not read the version from the package file');
  assert.ok(engineScript.includes('<key>CFBundleShortVersionString</key><string>$app_version</string>'),
    'the engine build writes its version down by hand');
  assert.ok(engineScript.includes('<key>CFBundleVersion</key><string>$app_version</string>'),
    'the engine build writes its version down by hand');
});

test('the check of the version passes on this tree', () => {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'check-version.cjs')], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the check of the version fails when the version drifts', () => {
  // A check that cannot fail is not a check. The page is made to say a
  // different version, and the check has to notice.
  const file = path.join(root, 'src', 'ui', 'index.html');
  const original = fs.readFileSync(file, 'utf8');
  try {
    fs.writeFileSync(file, original.replace(/"softwareVersion":\s*"[^"]+"/, '"softwareVersion": "9.9.9"'));
    const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'check-version.cjs')], {
      encoding: 'utf8',
    });
    assert.notEqual(result.status, 0, 'the check passed a version that had drifted');
    assert.match(result.stdout, /9\.9\.9/);
  } finally {
    fs.writeFileSync(file, original);
  }
});
