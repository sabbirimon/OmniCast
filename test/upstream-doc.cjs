'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const doc = fs.readFileSync(path.join(root, 'UPSTREAM.md'), 'utf8');
const build = fs.readFileSync(path.join(root, 'scripts', 'build-mirror-engine.sh'), 'utf8');
const upstream = path.join(root, 'third_party', 'scrcpy');

// The document records facts. A fact that has changed makes the document a
// lie, and a lie that is read by somebody trying to rebase costs them an
// afternoon. So each fact is checked against the tree it is about.

test('the document names the upstream and the pin', () => {
  assert.ok(doc.includes('https://github.com/Genymobile/scrcpy.git'),
    'The upstream is not named.');
  assert.ok(doc.includes('third_party/scrcpy'), 'The submodule is not named.');
});

test('the revision in the document is the revision that is pinned', () => {
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-s', 'third_party/scrcpy'], { encoding: 'utf8' });
  const rev = (listed.stdout || '').trim().split(/\s+/)[1];
  assert.ok(doc.includes(rev),
    'The document does not carry the pinned revision ' + rev + '.');
});

test('the version in the document is the version that is pinned', () => {
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-s', 'third_party/scrcpy'], { encoding: 'utf8' });
  const rev = (listed.stdout || '').trim().split(/\s+/)[1];
  const described = spawnSync('git', ['-C', upstream, 'describe', '--tags', '--exact-match', rev], {
    encoding: 'utf8',
  });
  const tag = (described.stdout || '').trim();
  assert.ok(tag, 'The pinned revision has no tag, so the document cannot name a version.');
  assert.ok(doc.includes(tag), 'The document does not carry the pinned version ' + tag + '.');
});

test('the document names both places the native code lives', () => {
  assert.ok(doc.includes('native/'), 'The tree of files we wrote is not named.');
  assert.ok(doc.includes('scripts/omnicast-mirror.patch'), 'The patch is not named.');
});

test('the number of files we wrote in the document is the number there are', () => {
  const nativeDir = path.join(root, 'native');
  const files = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(path.relative(nativeDir, full));
    }
  };
  walk(nativeDir);
  const patch = fs.readFileSync(path.join(root, 'scripts', 'omnicast-mirror.patch'), 'utf8');
  const edited = (patch.match(/^diff --git /gm) || []).length;
  assert.ok(doc.includes('files (' + files.length + ')'), 'The document does not say how many files we wrote.');
  assert.ok(doc.includes(String(files.length)),
    'The document does not carry the number of files in native/.');
  assert.ok(doc.includes('edits ' + edited + ' upstream files'), 'Update the upstream patch file count in UPSTREAM.md.');
});

test('the document names the release gate, and the gate exists', () => {
  assert.ok(doc.includes('scripts/check-upstream.cjs'), 'The gate is not named.');
  assert.ok(fs.existsSync(path.join(root, 'scripts', 'check-upstream.cjs')), 'The gate does not exist.');
  assert.ok(doc.includes('--lenient'), 'The offline way is not written down.');
});

test('the build calls the gate', () => {
  assert.ok(build.includes('check-upstream.cjs'), 'The build does not call the gate.');
  assert.ok(build.includes('OMNICAST_SKIP_RELEASE_GATE'),
    'The way to build without the gate is not in the build script.');
});

test('the document names the capabilities the engine announces', () => {
  // These are what the app needs from the engine. If they change, the
  // document and the fallback check change together.
  for (const want of ['relay-v1', 'stream-v1', 'group-gestures-v1']) {
    assert.ok(doc.includes(want), want + ' is not in the document.');
  }
});

test('the capabilities in the document are the ones the real engine announces', () => {
  const tools = path.join(root, '.cache', 'engines', process.platform + '-' + process.arch, 'tools');
  const candidates = [
    path.join(tools, 'omnicast-mirror'),
    path.join(tools, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror'),
  ];
  const binary = candidates.find((file) => {
    try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; }
  });
  if (!binary) return; // The engine is not built on this machine.
  const result = spawnSync(binary, ['--omnicast-capabilities'], {
    encoding: 'utf8', timeout: 60000,
  });
  const said = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim());
  for (const line of said) {
    if (!line || line.startsWith('version:')) continue;
    const documented = line.replace(/^stream-mux:.+$/, 'stream-mux:<format>').replace(/^stream-protocol:.+$/, 'stream-protocol:<protocol>');
    assert.ok(doc.includes(documented),
      'The engine announces ' + line + ', which the document does not mention.');
  }
});

test('the document says where the fallback engine is kept', () => {
  assert.ok(doc.includes('omnicast-mirror-'), 'The fallback engine is not named.');
  assert.ok(doc.includes('scrcpy-server-'), 'The fallback server is not named.');
});

test('the document points at the rebase steps', () => {
  for (const step of ['Rebasing onto a new upstream release', 'server pin', 'split-mirror-patch.py']) {
    assert.ok(doc.includes(step), 'The document does not mention ' + step + '.');
  }
});

test('the document does not name a fork', () => {
  // The decision was recorded: a patch, not a fork. The document says why.
  assert.ok(doc.includes('Why not a fork?'), 'The reason for not forking is not written down.');
});
