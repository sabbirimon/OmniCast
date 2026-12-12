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
    // The one line the corner shows.
    label: version ? 'OmniCast ' + version : 'OmniCast',
    // The name of the app, and the words that say what it is for. These are
    // what a search engine and a person both read.
    name: about.name,
    description: about.short,
    // The lines the About card shows.
    lines: [
      ['Version', version || 'unknown'],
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
};
