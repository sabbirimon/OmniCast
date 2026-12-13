'use strict';

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

// The catalogue of phone models.
//
// The names of the phones are in a list that Google publishes for the Play
// Store. It holds the name every phone is sold under, the code the phone
// answers to, and the name of the maker, and it holds more than fifty
// thousand of them.
//
// The list is four and a half megabytes as it comes, and half a megabyte
// when it is packed, so it is carried inside the app. That is what makes the
// app name a phone correctly when there is no network: the name of a phone
// comes from this list and from nothing else.
//
// The list that comes with the app is the one that was current when the app
// was made. A newer one is fetched when the network is there, and it is
// written beside the packed one in the user's own folder, so the app keeps
// its copy and never fights with the user over it.
//
// The table of models that comes out of the list does not change between two
// runs of the app, so it is built once, when the app is made, and carried
// inside the app as well. The table is read in a third of the time the list
// is read in, because it is read by the engine itself and not by a walk over
// the characters of forty-five thousand rows.
//
// Both are carried: the list, because it is the list Google publishes and
// because the table is built from it, and the table, because the app reads
// the table every time it starts.

const packedName = 'google-play-devices.csv.gz';
const indexName = 'google-play-devices.index.json.gz';
const limit = 32 * 1024 * 1024;

// The folder the app keeps its own files in.
//
// The folder is not known when the module is loaded, because the path is
// only settled once the app is ready, so the caller passes it in.
function resourceFolder(resourcesPath) {
  return resourcesPath || path.join(__dirname, '..', 'assets');
}

// A file of the resources, looked for in the resources of the packaged app
// first and in the assets of the development tree after that, so the app and
// the development tree read the same file.
//
// @param {string} name the name of the file
// @param {string} resourcesPath the resources of the packaged app
// @return {string|undefined} where the file is, when it is there
function resourceFile(name, resourcesPath) {
  const folders = [resourceFolder(resourcesPath), path.join(__dirname, '..', 'assets')];
  for (const folder of folders) {
    const candidate = path.join(folder, name);
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

// The packed list that comes with the app.
function packedPath(resourcesPath) {
  return resourceFile(packedName, resourcesPath);
}

// The packed table that comes with the app.
function indexPath(resourcesPath) {
  return resourceFile(indexName, resourcesPath);
}

// The list of models that comes with the app, as the rows of the table.
//
// The list is read and unpacked in one go, and the result is kept, because
// the app asks for it every time a phone is looked at.
let cached = undefined;

function readPacked(resourcesPath) {
  const file = packedPath(resourcesPath);
  if (!file) return undefined;
  let raw;
  try {
    raw = fs.readFileSync(file);
  } catch {
    return undefined;
  }
  let plain;
  try {
    plain = zlib.gunzipSync(raw);
  } catch {
    // A packed list that cannot be unpacked is no use, but it must never
    // stop the app from starting.
    return undefined;
  }
  if (plain.length > limit) return undefined;
  // The bytes are handed over as they come, because the list that Google
  // publishes is in UTF-16 and the reader reads it that way. Writing the
  // text out again would lose the mark at the head of the list, and the
  // reader would then read the whole list as if it were plain text.
  return plain;
}

// The list that comes with the app.
//
// The list is given as the bytes of the file, so that the same reader is
// used for the list that comes with the app and for the one that is
// fetched.
function bundled(resourcesPath) {
  if (cached === undefined) {
    const raw = readPacked(resourcesPath);
    cached = raw ? raw : null;
  }
  return cached || undefined;
}

// The table of models that comes with the app.
//
// The table is the answer, and it is read in one step. The list is the
// source of it, and it is read only when the table is not there.
//
// The table is kept, because the app asks for it every time it starts.
let cachedIndex = undefined;

function readIndexFile(resourcesPath) {
  const file = indexPath(resourcesPath);
  if (!file) return undefined;
  let raw;
  try {
    raw = fs.readFileSync(file);
  } catch {
    return undefined;
  }
  let plain;
  try {
    plain = zlib.gunzipSync(raw);
  } catch {
    return undefined;
  }
  if (plain.length > limit) return undefined;
  return plain;
}

// The table of models that comes with the app, as JSON.
//
// @param {string} resourcesPath the resources of the packaged app
// @return {string|undefined} the table, when it comes with the app
function bundledIndex(resourcesPath) {
  if (cachedIndex === undefined) {
    const plain = readIndexFile(resourcesPath);
    cachedIndex = plain ? plain.toString('utf8') : null;
  }
  return cachedIndex || undefined;
}

// The name of the file the packed list is kept under.
module.exports = { bundled, bundledIndex, indexName, indexPath, packedName, packedPath, readPacked, resourceFile, resourceFolder };
