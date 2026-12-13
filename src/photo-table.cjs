'use strict';

// The table of pictures of phones.
//
// The app shows a phone with a picture of itself. The picture is looked for
// when the phone is connected, and the search that finds it is a search of
// the internet: the maker's own site first, then Wikidata, then the files of
// Wikimedia Commons. That works, but it needs a network, and it takes a
// moment, so a phone that is connected while offline wears no picture.
//
// This table is the answer to that. It is built once, ahead of time, and it
// comes with the app: for a few hundred of the commonest phones it says
// which file on Commons is the picture of that phone, and what the licence
// of that file is. The app then fetches the picture once and keeps it, and
// the person sees the phone they plugged in.
//
// What the table holds is not the pictures but the *addresses* of the
// pictures and the *licence* of each one. A picture whose licence cannot be
// named is never put in the table, so the credit the app shows is always
// backed by the licence that allows it.
//
// Each row also carries the *categories* of the file on Commons — the things
// the file is filed under, which say what the picture shows. The rule that
// reads them is what kept the pictures of other things out of the table, and
// keeping the categories with the row means the check can prove that the
// rule still holds, offline and without asking the server for anything.
//
// The table is read from a packed file beside the packed catalogue of the
// names, so it is read the same way and it is packed the same way.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const packedName = 'phone-photos.json.gz';
const limit = 8 * 1024 * 1024;

// The folder the app keeps its own files in.
//
// The folder is not known when the module is loaded, because the path is
// only settled once the app is ready, so the caller passes it in.
function resourceFolder(resourcesPath = process.resourcesPath) {
  return resourcesPath || path.join(__dirname, '..', 'assets');
}

// The packed table that comes with the app.
//
// The table is looked for in the resources of the packaged app first, and in
// the assets of the development tree after that, so the app and the
// development tree read the same table.
function packedPath(resourcesPath) {
  const folders = [resourceFolder(resourcesPath), path.join(__dirname, '..', 'assets')];
  for (const folder of folders) {
    const candidate = path.join(folder, packedName);
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

// The table, once it has been read.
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
    // A packed table that cannot be unpacked is no use, but it must never
    // stop the app from starting.
    return undefined;
  }
  if (plain.length > limit) return undefined;
  return plain;
}

// The table that comes with the app.
//
// The table is read once and kept, because the app asks for it every time a
// phone is looked at.
function bundled(resourcesPath) {
  if (cached === undefined) {
    const raw = readPacked(resourcesPath);
    cached = raw ? raw : null;
  }
  return cached || undefined;
}

// The name a phone is sold under, as a key of the table.
//
// The spaces, the dots and the dashes are all the same to the table, because
// the name of a phone is written differently by different people: "Honor
// Magic 7 Pro", "HONOR Magic7 Pro" and "honor-magic-7-pro" are one phone.
const tight = (value) => String(value ?? '').trim().toLowerCase().replace(/[\s._-]+/g, '');

// The keys of the table, once it has been read.
//
// The table is looked up by the name of the phone, so the keys are prepared
// once and the search is a plain map lookup.
let keys = undefined;

function keyIndex() {
  if (keys === undefined) {
    keys = new Map();
    const raw = bundled();
    if (raw) {
      let table;
      try {
        table = JSON.parse(raw.toString('utf8'));
      } catch {
        table = undefined;
      }
      for (const [name, photo] of Object.entries(table || {})) {
        if (!photo || typeof photo !== 'object') continue;
        // A row without a file or without a licence is not a picture the app
        // may show, so it is left out.
        if (!photo.file || !photo.license) continue;
        // The name is kept as it is written, because the rule that reads the
        // categories compares the name of the row with the name of the file
        // as they are written: "Galaxy Watch6 Classic" and not
        // "galaxywatch6classic".
        keys.set(tight(name), { ...photo, name });
      }
    }
  }
  return keys;
}

// The picture of a phone, when the table knows one.
//
// The name is looked for as it is given. When the table has nothing under
// that name, the name with the maker in front of it is looked for too,
// because the catalogue says "Galaxy S24" and the file is called "Samsung
// Galaxy S24".
//
// @param {string} title the name the phone is sold under
// @param {string} brand the name of the maker
// @return {{file: string, url: string, source: string, license: string, licenseUrl: string, author: string}|undefined}
//   the picture, or nothing when the table has none for this phone
function lookup(title, brand = '') {
  const table = keyIndex();
  if (!table.size) return undefined;
  const clean = String(title || '').trim();
  if (!clean) return undefined;
  const maker = String(brand || '').trim();
  const names = [clean];
  if (maker && !tight(clean).startsWith(tight(maker))) names.push(maker + ' ' + clean);
  for (const name of names) {
    const photo = table.get(tight(name));
    // The name the row is written under is the table's own business, and
    // the app is given the picture and its credit and nothing else.
    if (photo) {
      const { name: written, ...shown } = photo;
      return shown;
    }
  }
  return undefined;
}

// Match the bundled thumbnail to its Commons file page so the matching
// author and licence always travel with the image.
function localArtwork(photo) {
  const filename = /^https:\/\/commons\.wikimedia\.org\/wiki\/File:([a-z0-9_,().%-]+\.(?:png|jpe?g))$/i.exec(photo?.source)?.[1];
  if (!filename) return undefined;
  const file = path.join(__dirname, 'phone-art', filename);
  if (fs.existsSync(file)) return { file, url: '/phone-art/' + filename };
}

// The rows of the table, for the builder and for the check.
//
// The row carries the key it is found under and the name as it is written,
// because the two are not the same: the key has the spaces and the marks
// taken out.
function rows() {
  return [...keyIndex().entries()].map(([key, photo]) => ({ key, ...photo }));
}

module.exports = { bundled, localArtwork, lookup, packedName, packedPath, readPacked, resourceFolder, rows, tight };
