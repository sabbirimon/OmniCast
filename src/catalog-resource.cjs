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

const packedName = 'google-play-devices.csv.gz';
const limit = 32 * 1024 * 1024;

// The folder the app keeps its own files in.
//
// The folder is not known when the module is loaded, because the path is
// only settled once the app is ready, so the caller passes it in.
function resourceFolder(resourcesPath) {
  return resourcesPath || path.join(__dirname, '..', 'assets');
}

// The packed list that comes with the app.
//
// The list is looked for in the resources of the packaged app first, and in
// the assets of the development tree after that, so the app and the
// development tree read the same list.
function packedPath(resourcesPath) {
  const folders = [resourceFolder(resourcesPath), path.join(__dirname, '..', 'assets')];
  for (const folder of folders) {
    const candidate = path.join(folder, packedName);
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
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

// The name of the file the packed list is kept under.
module.exports = { bundled, packedName, packedPath, readPacked, resourceFolder };
