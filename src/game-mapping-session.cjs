'use strict';

const path = require('node:path');

const { mappingPath, writeMapping } = require('./game-mapping.cjs');

// The controller mapping of a running mirror.
//
// The native client is the only place that sees a controller button before
// Android does, so the mapping has to reach it as a file it reads at startup.
// This module turns the profile of the game that is running into that file.
//
// The file lives in the user data directory, next to the profiles, and it
// holds no identity of the phone: it says what a button does on the screen,
// and nothing else.

// The table of a game, ready to be given to the native client.
//
// Nothing is returned when the game has no mapping: a client without a table
// lets every button reach the game, which is the same as a table with no
// rule in it, and it is the safer default.
function tableFor(profile, directory) {
  if (!profile || !Array.isArray(profile.mapping) || !profile.mapping.length) {
    return null;
  }

  const file = mappingPath(directory, profile.package);
  writeMapping(file, profile);
  return file;
}

// The mapping table of a session.
//
// The package is the game that is running on the phone. When there is no
// package, or no profile for it, the client is left alone.
function tableForSession({ packageName, profiles, directory }) {
  if (!packageName || !profiles) return null;

  const profile = profiles.get(packageName);
  if (!profile) return null;

  return tableFor(profile, directory);
}

// The directory the tables are written to.
//
// The tables sit next to the profiles, in the user data directory, so they
// never travel with the app and are removed with it.
function tableDirectory(userData) {
  return path.join(userData, 'game-mappings');
}

module.exports = { tableDirectory, tableFor, tableForSession };
