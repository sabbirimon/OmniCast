'use strict';

// The .icns file of a mark.
//
// This is the file the computer reads for the dock of an application. The
// format is a list of entries, each of them a picture with its own size,
// and it is simple enough to write by hand: the tool the computer provides
// ("iconutil") is not on every machine, and the file is made where the mark
// is drawn.
//
// The file begins with four bytes that say what it is and four bytes that
// say how long the whole file is. After that come the entries, one after
// the other: four bytes that name the type of the entry, four bytes that
// say how long the entry is — the head of the entry included — and then the
// picture. The type of the entry says the size of the picture it holds, so
// the computer can pick the one that fits the place the mark is drawn in.
//
// The module has no dependency on the program it runs in, so the file can
// be made and read by a plain test.

// The sizes an .icns file holds.
const ICON_SIZES = [16, 32, 64, 128, 256, 512];

/**
 * The type of the entry that holds a picture of a given size.
 *
 * The computer reads the type to know the size of the picture, so the
 * types are fixed: "ic07" for the pictures under 512, "ic10" for the one
 * at 512.
 *
 * @param {number} size the size of the picture
 * @return {string} the type of the entry
 */
function entryType(size) {
  return size === 512 ? 'ic10' : 'ic07';
}

/**
 * The .icns file of some pictures.
 *
 * @param {{size: number, data: Buffer}[]} entries the pictures, each with
 *   its own size
 * @return {Buffer} the file
 */
function icnsFile(entries) {
  if (!Array.isArray(entries) || !entries.length) {
    throw new Error('An icon file needs at least one picture.');
  }
  for (const entry of entries) {
    if (!entry || !Buffer.isBuffer(entry.data) || !entry.data.length) {
      throw new Error('An icon file entry holds no picture.');
    }
  }
  const parts = [];
  for (const entry of entries) {
    const chunk = Buffer.alloc(8 + entry.data.length);
    chunk.write(entryType(entry.size), 0, 'ascii');
    chunk.writeUInt32BE(entry.data.length + 8, 4);
    entry.data.copy(chunk, 8);
    parts.push(chunk);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  // The length in the head is the length of the whole file, not the length
  // of the head. The computer reads the file to its end either way, but a
  // file that says a length of its own that is not its own is refused.
  head.writeUInt32BE(8 + body.length, 4);
  return Buffer.concat([head, body]);
}

/**
 * The entries of an .icns file.
 *
 * The file is read the way the computer reads it, so a file that is
 * written by this module can be read by it again.
 *
 * @param {Buffer} file the file
 * @return {{type: string, length: number, data: Buffer}[]} the entries
 */
function readIcns(file) {
  if (!Buffer.isBuffer(file) || file.length < 8) {
    throw new Error('The file is too short to be an icon file.');
  }
  if (file.slice(0, 4).toString('ascii') !== 'icns') {
    throw new Error('The file is not an icon file.');
  }
  if (file.readUInt32BE(4) !== file.length) {
    throw new Error('The icon file says a length of its own that is not its own.');
  }
  const entries = [];
  let at = 8;
  while (at < file.length) {
    if (at + 8 > file.length) {
      throw new Error('An entry of the icon file points outside the file.');
    }
    const type = file.slice(at, at + 4).toString('ascii');
    const length = file.readUInt32BE(at + 4);
    if (length < 8 || at + length > file.length) {
      throw new Error('An entry of the icon file points outside the file.');
    }
    entries.push({ type, length, data: file.slice(at + 8, at + length) });
    at += length;
  }
  return entries;
}

module.exports = { ICON_SIZES, entryType, icnsFile, readIcns };
