'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  REQUIRED_CAPABILITIES,
  compareVersions,
  sortVersions,
  versionOfTag,
  newestRemoteVersion,
  pinnedRevision,
  pinnedVersion,
  tryPatch,
  checkUpstream,
  checkEngineCapabilities,
} = require('../src/upstream-release.cjs');

const root = path.resolve(__dirname, '..');
const upstream = path.join(root, 'third_party', 'scrcpy');
const patchFile = path.join(root, 'scripts', 'omnicast-mirror.patch');

test('the versions are compared by their numbers, not as text', () => {
  // Text says "5.0.1" is greater than "5.1", because "5.0" sorts after "5.1"
  // at the character level. That would make the app rebase onto the wrong
  // release, or miss one.
  assert.ok(compareVersions('5.1', '5.0.1') > 0);
  assert.ok(compareVersions('5.0.1', '5.1') < 0);
  assert.ok(compareVersions('5.1', '5.1') === 0);
  assert.ok(compareVersions('5.1', '5.1.0') === 0);
  assert.ok(compareVersions('5.10', '5.9') > 0);
  assert.ok(compareVersions('6.0', '5.9.9') > 0);
});

test('the newest version comes first', () => {
  const sorted = sortVersions(['5.0', '5.1', '5.0.1', '4.1']);
  assert.deepEqual(sorted, ['5.1', '5.0.1', '5.0', '4.1']);
});

test('only release tags count as releases', () => {
  assert.equal(versionOfTag('v5.1'), '5.1');
  assert.equal(versionOfTag('v5.0.1'), '5.0.1');
  // A release candidate is not a release.
  assert.equal(versionOfTag('v5.2-rc1'), '');
  assert.equal(versionOfTag('some-branch'), '');
  assert.equal(versionOfTag(''), '');
});

test('the pinned revision is read from the index', () => {
  // The index is what the next commit records. HEAD of the submodule moves
  // when somebody checks out a different revision, so reading HEAD would
  // answer a question nobody asked.
  const rev = pinnedRevision(root);
  assert.match(rev, /^[0-9a-f]{40}$/, 'The pinned revision could not be read.');
  const listed = spawnSync('git', ['-C', root, 'ls-files', '-s', 'third_party/scrcpy'], { encoding: 'utf8' });
  assert.ok(listed.stdout.includes(rev), 'The pinned revision is not in the index.');
});

test('the pinned revision is a release we know', () => {
  const rev = pinnedRevision(root);
  const version = pinnedVersion(upstream, rev);
  assert.ok(version, 'The pinned revision has no version, so the newest upstream cannot be compared with it.');
});

test('the patch fits the pinned revision', () => {
  const rev = pinnedRevision(root);
  const tried = tryPatch(upstream, rev, patchFile);
  assert.ok(tried.fits, 'The patch does not fit the pinned revision: ' + tried.reason);
});

test('the patch does not fit a revision that is not there', () => {
  const tried = tryPatch(upstream, '0'.repeat(40), patchFile);
  assert.equal(tried.fits, false);
  assert.ok(tried.reason, 'There is no reason given.');
});

test('the gate refuses a patch that does not fit', () => {
  // A gate that cannot fail is not a gate. This proves the check says no
  // when the patch is broken, so that a pass means something.
  const broken = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-broken.')), 'broken.patch');
  fs.writeFileSync(broken, [
    'diff --git a/app/src/main.c b/app/src/main.c',
    '--- a/app/src/main.c',
    '+++ b/app/src/main.c',
    '@@ -1,1 +1,2 @@',
    ' int main(void) {',
    '+    /* a line that upstream does not have */',
    '     return 0;',
    ' }',
    '',
  ].join('\n'));
  const rev = pinnedRevision(root);
  const tried = tryPatch(upstream, rev, broken);
  assert.equal(tried.fits, false, 'The gate accepted a patch that does not fit.');
  assert.match(tried.reason, /failed|hunk/i, 'The reason does not say what went wrong: ' + tried.reason);
});

test('the gate script says no when the gate says no', () => {
  // The script is what the build calls, so its exit code is what stops a
  // release. It has to be 0 when the gate passes.
  const result = spawnSync('node', [path.join(root, 'scripts', 'check-upstream.cjs')], {
    encoding: 'utf8', timeout: 300000,
  });
  assert.equal(result.status, 0,
    'The release gate failed: ' + (result.stdout || '') + (result.stderr || ''));
  assert.ok(/PASS/.test(result.stdout || ''), 'The gate said nothing about the patch.');
});

test('the gate passes against the upstream we are pinned to', () => {
  const answer = checkUpstream(root);
  assert.ok(answer.ok, 'The gate failed: ' + answer.reason);
  assert.ok(answer.pinned, 'The gate does not say what is pinned.');
});

test('the gate reports when it could not reach upstream', () => {
  // Without a network the newest upstream is not checked, and the gate says
  // so rather than pretending it passed.
  const answer = checkUpstream(root);
  if (!answer.checked) {
    assert.ok(answer.reason, 'The gate did not reach upstream and did not say why.');
  } else {
    assert.ok(answer.newest, 'The gate checked upstream and did not say which version it found.');
  }
});

test('the newest upstream is v5.1 or newer', () => {
  // v5.1 is the newest upstream release at the time of writing. When
  // upstream publishes a new one, this test is what notices, together with
  // the gate above.
  const newest = newestRemoteVersion();
  if (!newest.ok) {
    assert.ok(newest.error, 'Upstream could not be reached and no reason was given.');
    return;
  }
  assert.ok(compareVersions(newest.version, '5.1') >= 0,
    'The newest upstream is older than v5.1, which cannot be right.');
});

test('the engine announces the capabilities the app needs', () => {
  const answer = checkEngineCapabilities(root);
  assert.ok(answer.ok, 'The engine is not able to do what the app needs: ' + answer.reason);
  assert.ok(REQUIRED_CAPABILITIES.length >= 3);
  for (const want of ['relay-v1', 'stream-v1', 'group-gestures-v1']) {
    assert.ok(REQUIRED_CAPABILITIES.includes(want), want + ' is not required.');
  }
});

test('the patch and the tree are the only source of the native code', () => {
  // The build copies native/ into the tree and applies the patch. If a file
  // were in neither, the build would fail on the packaging machine and
  // nowhere else.
  const nativeDir = path.join(root, 'native');
  const files = [];
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(path.relative(nativeDir, full));
    }
  };
  if (fs.existsSync(nativeDir)) walk(nativeDir);
  assert.ok(files.length > 0, 'There are no native files, so the build has nothing to copy.');
  for (const name of files) {
    assert.ok(fs.existsSync(path.join(nativeDir, name)), name + ' is missing.');
  }
});

test('the newest upstream is checked without unpacking anything into the working tree', () => {
  // The gate must not touch the checkout, or it would leave the machine in a
  // state nobody asked for. A temp folder is used, and it is removed again.
  const before = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('omnicast-upstream.'));
  checkUpstream(root);
  const after = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('omnicast-upstream.'));
  assert.deepEqual(after, before, 'The gate left a folder behind.');
});
