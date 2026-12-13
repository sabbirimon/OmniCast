'use strict';

// What this build of OmniCast is.
//
// The version is what the user reads when they report a problem, so it has
// to be the real one and it has to be in the corner of the window where it
// can be seen without opening anything.
//
// Nothing here is secret. The numbers are the version of the app, the
// version of Electron it runs on, the system it runs on and the chip of the
// computer. They are read from the running program, so they cannot drift
// away from what is actually running.

const { appInfo } = require('./app-info.cjs');

/**
 * The commit this build was made from.
 *
 * The version alone cannot say which build a person is running: several
 * builds can carry the same version, because a version is only moved when
 * there is a release. The commit is the thing that tells them apart, so it
 * is read from the repository when there is one.
 *
 * It is read at the moment the app starts, and it is a few milliseconds of
 * work that is paid for once. When there is no repository — the shipped app
 * has no .git folder — there is no commit, and the app says so rather than
 * showing nothing.
 *
 * @param {string} root the folder of the app
 * @return {string} the short form of the commit, or an empty string
 */
function commitOf(root) {
  try {
    const fs = require('node:fs');
    const path = require('node:path');
    const { execFileSync } = require('node:child_process');
    const head = path.join(root, '.git', 'HEAD');
    if (!fs.existsSync(head)) return '';
    const text = fs.readFileSync(head, 'utf8').trim();
    // A detached head names the commit itself. A branch names a ref, and
    // the commit that ref points at is the one that was built.
    if (/^[0-9a-f]{40}$/.test(text)) return text.slice(0, 7);
    const ref = text.match(/^ref:\s*(.+)$/);
    if (!ref) return '';
    const file = path.join(root, '.git', ref[1]);
    if (!fs.existsSync(file)) return '';
    const commit = fs.readFileSync(file, 'utf8').trim();
    return /^[0-9a-f]{40}$/.test(commit) ? commit.slice(0, 7) : '';
  } catch {
    return '';
  }
}

/**
 * The build information of the running app.
 *
 * @param {object} options what is known about the running program
 * @return {object} the build information
 */
function buildInfo(options = {}) {
  const version = String(options.version || '').trim();
  const electron = String(options.electron || '').trim();
  const chrome = String(options.chrome || '').trim();
  const node = String(options.node || '').trim();
  const platform = String(options.platform || '').trim();
  const arch = String(options.arch || '').trim();
  const engine = String(options.engine || '').trim();
  const commit = String(options.commit || '').trim();
  const about = appInfo();
  return {
    version,
    electron,
    chrome,
    node,
    platform,
    arch,
    // The version of the native client, when it is known.
    engine,
    // The commit this build was made from, when it is known.
    commit,
    // The one line the corner shows.
    label: version ? 'OmniCast ' + version : 'OmniCast',
    // The name of the app, and the words that say what it is for. These are
    // what a search engine and a person both read.
    name: about.name,
    description: about.short,
    // The lines the About card shows.
    lines: [
      ['Version', version || 'unknown'],
      ['Commit', commit || 'not a development build'],
      ['Native client', engine || 'not loaded'],
      ['Electron', electron || 'unknown'],
      ['Chromium', chrome || 'unknown'],
      ['Node', node || 'unknown'],
      ['Platform', [platform, arch].filter(Boolean).join(' · ') || 'unknown'],
    ].filter(([, value]) => value),
  };
}

/**
 * The one line that names the build, with the engine when it is known.
 *
 * @param {object} info the build information
 * @return {string} the line
 */
function buildLabel(info = {}) {
  const label = info.label || 'OmniCast';
  return info.engine ? label + ' · ' + info.engine : label;
}

module.exports = {
  buildInfo,
  buildLabel,
  commitOf,
};
