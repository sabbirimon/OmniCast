'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const { readCatalog, writeIndex } = require('../src/model-database.cjs');
const { bundledIndex, indexName, readPacked } = require('../src/catalog-resource.cjs');

const rows = [
  'Retail Branding,Marketing Name,Device,Model',
  'Example,"Example 7, International",example,7',
  'Example,Example 7 Lite,examplelite,7',
  'Example,,unknown,unknown',
  'Samsung,Galaxy A52,a52q,SM-A525F',
].join('\r\n');

const list = readCatalog(Buffer.from('\uFEFF' + rows, 'utf16le'));

test('the table and the list give the same answers', () => {
  const table = readCatalog(writeIndex(list));
  assert.equal(table.size, list.size);
  for (const [key, entries] of list) {
    assert.deepEqual(table.get(key), entries, 'the table differs at ' + key + '.');
  }
});

test('the table keeps the order of the list', () => {
  const table = readCatalog(writeIndex(list));
  assert.deepEqual([...table.keys()], [...list.keys()]);
});

test('a table with more than one row for a model keeps all of them', () => {
  const table = readCatalog(writeIndex(list));
  assert.equal(table.get('7').length, 2);
  assert.equal(table.get('7')[0].title, 'Example 7, International');
  assert.equal(table.get('7')[1].title, 'Example 7 Lite');
});

test('a name with a comma in it survives the table', () => {
  const table = readCatalog(writeIndex(list));
  assert.equal(table.get('7')[0].title, 'Example 7, International');
});

test('a row with no name of its own is kept', () => {
  const table = readCatalog(writeIndex(list));
  assert.equal(table.get('unknown').length, 1);
  assert.equal(table.get('unknown')[0].brand, 'Example');
  assert.equal(table.get('unknown')[0].title, '');
});

test('the list is still read when the bytes are a list', () => {
  // The list that comes from the server is a list of rows and not a table,
  // and the two have to give the same answer.
  const again = readCatalog(Buffer.from('\uFEFF' + rows, 'utf16le'));
  assert.equal(again.size, list.size);
});

test('a packed table is unpacked and read', () => {
  const packed = zlib.gzipSync(Buffer.from(writeIndex(list), 'utf8'));
  const table = readCatalog(packed);
  assert.equal(table.size, list.size);
  assert.equal(table.get('7')[0].title, 'Example 7, International');
});

test('bytes that are neither a table nor a list are refused', () => {
  assert.throws(() => readCatalog(Buffer.from('this is not a catalogue', 'utf8')),
    /Unexpected Google Play catalog format/);
});

test('the table that comes with the app is the same as the list that comes with it', () => {
  const fromList = readCatalog(readPacked(root));
  const fromTable = readCatalog(bundledIndex(root));
  assert.ok(fromTable, 'the table that comes with the app is not there.');
  assert.equal(fromTable.size, fromList.size);
  for (const [key, entries] of fromList) {
    assert.deepEqual(fromTable.get(key), entries, 'the table differs at ' + key + '.');
  }
});

test('the table that comes with the app is carried inside the app', () => {
  assert.ok(fs.existsSync(path.join(root, 'assets', indexName)),
    'the app carries no table of the phone models.');
});

test('the packager carries the table into the app', () => {
  const packager = fs.readFileSync(path.join(root, 'scripts', 'package.cjs'), 'utf8');
  assert.match(packager, /google-play-devices\.index\.json\.gz/,
    'the packager does not carry the table into the app.');
});

test('the app reads the table and not the list', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.match(main, /bundledTable\(process\.resourcesPath\)/,
    'the app does not read the table that comes with it.');
});
