'use strict';

// The version of the app, in every place it is written down.
//
// The version is written down four times: in the package file, in the page's
// own description of itself, and twice in the bundle of the mirror client.
// When they disagree, the person cannot tell which build they are running:
// two builds that say the same version are two different builds.
//
// So this check reads the version from the package file and makes sure the
// other three say the same thing.
//
// Run it with: node scripts/check-version.cjs

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = manifest.version;

const problems = [];

// The version in the package file.
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  problems.push('The version in package.json is not "number.number.number": ' + version);
}

// The version in the page's own description of itself.
//
// The page is a static file, so it cannot read the package file at runtime.
// It has to be written down, and the check is what makes sure it is right.
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const described = html.match(/"softwareVersion"\s*:\s*"([^"]+)"/);
if (!described) {
  problems.push('The page does not say what version it is.');
} else if (described[1] !== version) {
  problems.push('The page says it is version ' + described[1]
    + ', but the package file says ' + version + '.');
}

// The version in the bundle of the mirror client.
//
// The bundle of the mirror is made twice: once by the packager, and once when
// the engine is built. The packager reads the version from the package file,
// so it cannot be wrong. The other two read it too, so the check is that
// they read it rather than writing it down.
//
// A version written down by hand is a version that is one release behind the
// rest of the app, and the person cannot tell which build they are running.
const dockIcon = fs.readFileSync(path.join(root, 'src', 'dock-icon.cjs'), 'utf8');
for (const key of ['CFBundleShortVersionString', 'CFBundleVersion']) {
  const written = dockIcon.match(new RegExp('<key>' + key + '</key><string>([^<]*)</string>'));
  if (!written) {
    problems.push('The bundle of the mirror does not say ' + key + '.');
  } else if (written[1] !== "' + appVersion + '") {
    problems.push('The bundle of the mirror writes its version down by hand instead of reading it: ' + key + '.');
  }
}

const engineScript = fs.readFileSync(path.join(root, 'scripts', 'build-mirror-engine.sh'), 'utf8');
if (!engineScript.includes('app_version=$(node -e')) {
  problems.push('The engine build does not read the version from the package file.');
}
if (!engineScript.includes('<key>CFBundleShortVersionString</key><string>$app_version</string>')) {
  problems.push('The engine build writes its version down by hand instead of reading it.');
}
if (!engineScript.includes('<key>CFBundleVersion</key><string>$app_version</string>')) {
  problems.push('The engine build writes its version down by hand instead of reading it.');
}

if (problems.length) {
  console.log('The version is not the same everywhere:');
  for (const problem of problems) console.log('  - ' + problem);
  process.exitCode = 1;
} else {
  console.log('The app is version ' + version + ' in every place it is written down.');
}
