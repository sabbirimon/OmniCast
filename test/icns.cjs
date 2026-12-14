'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { ICON_SIZES, entryType, icnsFile, readIcns } = require('../src/icns.cjs');

// The .icns file of the mark that the mirror wears in the dock.
//
// The file is made by hand, because the tool that the computer provides
// ("iconutil") is not on every machine. The format is a list of pictures,
// each with its own size, so the tests read the file the way the computer
// reads it.

// A picture of a given size, in the form the file holds.
function picture(size) {
  // The bytes are not a real picture; the writer does not look at them, and
  // the reader gives them back as they were written.
  return Buffer.alloc(size, size % 256);
}

// The entries a mark of the app is made of.
function entries() {
  return ICON_SIZES.map((size) => ({ size, data: picture(size) }));
}

test('the file begins with the mark of the format', () => {
  const file = icnsFile(entries());
  assert.equal(file.slice(0, 4).toString('ascii'), 'icns');
});

test('the file says how long it is', () => {
  const file = icnsFile(entries());
  assert.equal(file.readUInt32BE(4), file.length);
});

test('the file holds a picture for every size the computer asks for', () => {
  const file = icnsFile(entries());
  const read = readIcns(file);
  assert.equal(read.length, ICON_SIZES.length);
  assert.deepEqual(read.map((entry) => entry.type), ['ic07', 'ic07', 'ic07', 'ic07', 'ic07', 'ic10']);
});

test('the pictures in the file are the pictures that were given', () => {
  const given = entries();
  const read = readIcns(icnsFile(given));
  for (const [index, entry] of read.entries()) {
    assert.deepEqual(entry.data, given[index].data, 'the picture at ' + index + ' is not the one that was given.');
    assert.equal(entry.length, given[index].data.length + 8);
  }
});

test('the type of an entry says the size of the picture it holds', () => {
  assert.equal(entryType(16), 'ic07');
  assert.equal(entryType(256), 'ic07');
  assert.equal(entryType(512), 'ic10');
});

test('a file of no picture is not a file of a mark', () => {
  // The writer is given nothing, and says so, rather than making a file
  // that the computer reads as a broken mark.
  assert.throws(() => icnsFile([]), /at least one picture/);
  assert.throws(() => icnsFile(null), /at least one picture/);
});

test('an entry of no picture is refused', () => {
  assert.throws(() => icnsFile([{ size: 16, data: Buffer.alloc(0) }]), /holds no picture/);
  assert.throws(() => icnsFile([{ size: 16 }]), /holds no picture/);
});

test('a file that is not an icon file is not read as one', () => {
  assert.throws(() => readIcns(Buffer.alloc(4)), /too short/);
  assert.throws(() => readIcns(Buffer.from('not an icon file at all, really')), /not an icon file/);
});

test('a file that says a wrong length is not read', () => {
  // The length of the file is in the file. A file whose own length is
  // wrong is a file that was cut short or made by something else.
  const file = icnsFile(entries());
  file.writeUInt32BE(file.length + 10, 4);
  assert.throws(() => readIcns(file), /length of its own/);
});

test('an entry that points outside the file is refused', () => {
  const file = icnsFile(entries());
  // The length of the first entry is made too long, so it reaches past the
  // end of the file.
  file.writeUInt32BE(file.length * 4, 12);
  assert.throws(() => readIcns(file), /points outside/);
});

test('a file that was written can be read back whole', () => {
  const file = icnsFile(entries());
  const read = readIcns(file);
  let at = 0;
  for (const entry of read) {
    at += entry.length;
  }
  assert.equal(at, file.length - 8, 'the entries do not fill the file.');
});
