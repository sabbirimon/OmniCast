'use strict';

// The gate that says whether the native patch still fits upstream.
//
// The engine is upstream scrcpy with our patch on it. When upstream publishes
// a new release, our patch may no longer apply: the file it edits may have
// moved, or the lines it expects may have changed. That is discovered when
// somebody tries to build the engine on the machine that packages the app,
// which is the worst possible moment to find out.
//
// So the newest upstream is checked here, and the check is a test.
//
// The gate has two halves. The first is local and always runs: the patch is
// applied to the pinned revision, and it must fit exactly. The second half
// needs the network, and it checks the newest upstream that upstream
// publishes. When there is no network the second half is skipped, and the
// test says so rather than pretending it passed.
//
// The rule for a new upstream is deliberately narrow. A new release is not a
// reason to rebase by hand, because the app does not depend on anything
// upstream has not already been given. It is a reason to check that the
// patch still fits. So the newest upstream that does not break the patch is
// still acceptable; the newest upstream that does break it is a failure that
// has to be looked at.

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PROBE_TIMEOUT = 60_000;

// The version that the app needs from upstream, and nothing else. These are
// the capabilities the app relies on, and they are announced by the engine
// itself, so they are checked rather than assumed.
const REQUIRED_CAPABILITIES = ['relay-v1', 'stream-v1', 'group-gestures-v1'];

// The upstream remote. The official one, so that "the newest upstream" means
// the same thing on every machine.
const UPSTREAM_URL = 'https://github.com/Genymobile/scrcpy.git';

// A version is a run of numbers separated by dots. The tag names upstream
// uses are "v5.1", "v5.0.1" and so on.
const VERSION = /^v(\d+(?:\.\d+)*)$/;

// The newest version is the one with the most numbers, and between two
// versions with the same count the larger number at the first difference
// wins. So 5.1 beats 5.0.1 because "1" is more than "0" at the second
// position, and 5.0.1 beats 5.0 because the longer one has more parts.
function compareVersions(left, right) {
  const a = String(left || '').split('.').map(Number);
  const b = String(right || '').split('.').map(Number);
  const count = Math.max(a.length, b.length);
  for (let i = 0; i < count; i += 1) {
    const one = a[i] || 0;
    const two = b[i] || 0;
    if (one !== two) return one < two ? -1 : 1;
  }
  return 0;
}

// The versions in a list of upstream tags, newest first.
function sortVersions(versions) {
  return [...versions].sort((a, b) => compareVersions(b, a));
}

// The version of a tag name, or "" when the tag is not a release. The tags
// upstream carries include "v5.1" and also the release candidates, which are
// not releases and must not be treated as one.
function versionOfTag(tag) {
  const match = VERSION.exec(String(tag || '').trim());
  return match ? match[1] : '';
}

// The tags upstream publishes, read over the network.
//
// The result says whether the network was reachable. A machine without a
// network is a normal thing, and it is not a failure of the code, so the
// caller is told so it can say that the newest upstream was not checked.
function fetchRemoteTags(upstream) {
  const result = spawnSync('git', ['ls-remote', '--tags', '--refs', UPSTREAM_URL], {
    encoding: 'utf8', timeout: PROBE_TIMEOUT, windowsHide: true,
  });
  if (result.error) {
    const timed = result.error.code === 'ETIMEDOUT' || /timed out/i.test(result.error.message);
    return { ok: false, tags: [], error: timed
      ? 'The upstream repository could not be reached in time.'
      : (result.error.message || 'The upstream repository could not be reached.') };
  }
  if (result.status !== 0) {
    return { ok: false, tags: [], error: (String(result.stderr || '').trim()
      || 'The upstream repository could not be read.').slice(-300) };
  }
  const tags = [];
  for (const line of String(result.stdout || '').split(/\r?\n/)) {
    const name = line.split(/\s+/)[1] || '';
    const tag = name.replace(/^refs\/tags\//, '');
    if (tag) tags.push(tag);
  }
  return { ok: true, tags, error: '' };
}

// The newest release upstream publishes.
function newestRemoteVersion() {
  const remote = fetchRemoteTags();
  if (!remote.ok) return { ok: false, version: '', error: remote.error };
  const versions = remote.tags.map(versionOfTag).filter(Boolean);
  if (!versions.length) {
    return { ok: false, version: '', error: 'Upstream publishes no release that can be read.' };
  }
  return { ok: true, version: sortVersions(versions)[0], error: '' };
}

// The revision that the app is pinned to.
//
// The revision is read from the git index rather than from HEAD, because the
// index is what the next commit records. The submodule is checked out at a
// detached HEAD, and HEAD moves when somebody checks out a different
// revision, so the index is the honest answer.
function pinnedRevision(root) {
  const result = spawnSync('git', ['-C', root, 'ls-files', '-s', 'third_party/scrcpy'], {
    encoding: 'utf8', timeout: PROBE_TIMEOUT, windowsHide: true,
  });
  const rev = (result.stdout || '').trim().split(/\s+/)[1] || '';
  return rev;
}

// The version of the pinned revision, read from its own tag when it has one.
function pinnedVersion(upstream, rev) {
  const result = spawnSync('git', ['-C', upstream, 'describe', '--tags', '--exact-match', rev], {
    encoding: 'utf8', timeout: PROBE_TIMEOUT, windowsHide: true,
  });
  return result.status === 0 ? versionOfTag(String(result.stdout || '').trim()) : '';
}

// A revision is unpacked into a fresh folder, so that the patch can be tried
// against it without touching the working tree.
function unpack(upstream, rev) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-upstream.'));
  const archive = spawnSync('git', ['-C', upstream, 'archive', rev], { maxBuffer: 1024 * 1024 * 256 });
  if (archive.status !== 0) {
    fs.rmSync(work, { recursive: true, force: true });
    return { work: '', error: 'The revision ' + rev + ' could not be unpacked.' };
  }
  const tar = spawnSync('tar', ['-xf', '-', '-C', work], {
    input: archive.stdout, maxBuffer: 1024 * 1024 * 256,
  });
  if (tar.status !== 0) {
    fs.rmSync(work, { recursive: true, force: true });
    return { work: '', error: 'The revision ' + rev + ' could not be unpacked.' };
  }
  return { work, error: '' };
}

// The patch is tried against a revision, and the answer is whether it fits
// and, when it does not, why.
//
// The patch is applied with --dry-run, so nothing is written. The reason it
// does not fit is taken from what patch says, because that is the message
// the person doing the rebase needs to see.
function tryPatch(upstream, rev, patchFile) {
  const { work, error } = unpack(upstream, rev);
  if (!work) return { fits: false, reason: error };
  try {
    const result = spawnSync('patch', ['-s', '-d', work, '-p1', '--dry-run'], {
      input: fs.readFileSync(patchFile), encoding: 'utf8', timeout: PROBE_TIMEOUT,
    });
    if (result.status === 0) return { fits: true, reason: '' };
    const said = (String(result.stdout || '') + String(result.stderr || '')).trim();
    return { fits: false, reason: said || 'The patch does not apply.' };
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

// A revision is brought into the local clone, so that it can be tried. The
// fetch is by revision, so that nothing else about the clone changes.
function fetchRevision(upstream, rev) {
  const result = spawnSync('git', ['-C', upstream, 'fetch', '--quiet', '--no-tags', 'origin', rev], {
    encoding: 'utf8', timeout: PROBE_TIMEOUT * 5, windowsHide: true,
  });
  return result.status === 0;
}

// The whole gate, as one answer.
//
// The answer says whether the patch still fits the newest upstream, whether
// the newest upstream was reached at all, and what to do about it when it
// does not fit.
function checkUpstream(root) {
  const upstream = path.join(root, 'third_party', 'scrcpy');
  const patchFile = path.join(root, 'scripts', 'omnicast-mirror.patch');
  const rev = pinnedRevision(root);
  if (!rev) {
    return { ok: false, checked: false, pinned: '', newest: '', reason: 'The pinned revision could not be read.' };
  }
  const pinned = pinnedVersion(upstream, rev);

  // The pinned revision must fit. This is the check that always runs.
  const local = tryPatch(upstream, rev, patchFile);
  if (!local.fits) {
    return { ok: false, checked: true, pinned, newest: pinned, reason: local.reason };
  }

  // The newest upstream is looked for. When there is no network the answer
  // says so, and the local check stands on its own.
  const remote = newestRemoteVersion();
  if (!remote.ok) {
    return { ok: true, checked: false, pinned, newest: pinned, reason: remote.error };
  }
  if (!pinned || compareVersions(remote.version, pinned) <= 0) {
    // The app is already on the newest upstream. Nothing to do.
    return { ok: true, checked: true, pinned, newest: remote.version, reason: '' };
  }

  // There is a newer upstream. The patch has to fit it, or somebody has to
  // rebase it. The newer revision is brought into the clone and tried.
  const newer = fetchRevision(upstream, 'v' + remote.version);
  const tried = newer
    ? tryPatch(upstream, 'v' + remote.version, patchFile)
    : { fits: false, reason: 'The newer upstream could not be brought into the local clone.' };
  if (tried.fits) {
    return { ok: true, checked: true, pinned, newest: remote.version, reason: '' };
  }
  return {
    ok: false, checked: true, pinned, newest: remote.version,
    reason: 'The patch does not fit upstream v' + remote.version + ', which is newer than the pinned v'
      + pinned + '. Rebase the patch onto it before packaging a release.\n' + tried.reason,
  };
}

// The engine has to announce the capabilities the app needs, or the app
// cannot do what it was built to do. This is checked against the real engine
// when it has been built, and skipped when it has not.
function checkEngineCapabilities(root) {
  const tools = path.join(root, '.cache', 'engines', process.platform + '-' + process.arch, 'tools');
  const candidates = [
    path.join(tools, 'omnicast-mirror'),
    path.join(tools, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror'),
  ];
  const binary = candidates.find((file) => {
    try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; }
  });
  if (!binary) return { ok: true, checked: false, reason: 'The engine has not been built.' };
  const result = spawnSync(binary, ['--omnicast-capabilities'], {
    encoding: 'utf8', timeout: PROBE_TIMEOUT, windowsHide: true,
  });
  if (result.error || result.status !== 0) {
    return { ok: false, checked: true, reason: 'The engine does not answer about itself.' };
  }
  const lines = String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const missing = REQUIRED_CAPABILITIES.filter((want) => !lines.includes(want));
  if (missing.length) {
    return { ok: false, checked: true, reason: 'The engine does not support ' + missing.join(', ') + '.' };
  }
  return { ok: true, checked: true, reason: '' };
}

module.exports = {
  REQUIRED_CAPABILITIES,
  UPSTREAM_URL,
  compareVersions,
  sortVersions,
  versionOfTag,
  fetchRemoteTags,
  newestRemoteVersion,
  pinnedRevision,
  pinnedVersion,
  tryPatch,
  checkUpstream,
  checkEngineCapabilities,
};
