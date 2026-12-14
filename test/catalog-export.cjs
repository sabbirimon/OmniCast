'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const { build, cell, header, line, rows, stamp, write } = require('../src/catalog-export.cjs');
const { readCatalog } = require('../src/model-database.cjs');
const { bundled } = require('../src/catalog-resource.cjs');

const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const page = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');

test('the export names OmniCast in its head', () => {
  // A file that has travelled away from the app must still say where it
  // came from, so the mark of the app is in the head of the file.
  const lines = header({ version: '2.1.4', models: 12 });
  const head = lines.join('\n');
  assert.match(head, /OmniCast/, 'the head does not name OmniCast.');
  assert.match(head, /2\.1\.4/, 'the head does not name the version.');
});

test('the head says where the list of models came from', () => {
  const head = header({ version: '2.1.4' }).join('\n');
  assert.match(head, /storage\.googleapis\.com/, 'the head does not say where the list came from.');
});

test('the head says that the file holds nothing about any phone', () => {
  const head = header({}).join('\n');
  assert.match(head, /serial/i, 'the head does not mention the serial number.');
  assert.match(head, /IMEI/i, 'the head does not mention the IMEI.');
  assert.match(head, /MAC address/i, 'the head does not mention the MAC address.');
});

test('every line of the head is a comment', () => {
  // A spreadsheet reads the file as a table, so the head must be lines that
  // the table skips.
  for (const value of header({ version: '2.1.4', models: 3 })) {
    assert.ok(value.startsWith('#'), 'a line of the head is not a comment: ' + value);
  }
});

test('the date of the file is written in one form', () => {
  assert.equal(stamp(new Date('2026-12-13T09:30:00Z')), '2026-12-13');
  assert.equal(stamp(new Date('nonsense')), stamp(new Date()), 'a bad date gives today.');
});

test('a cell that holds a comma is put in quotes', () => {
  assert.equal(cell('OnePlus, Ltd'), '"OnePlus, Ltd"');
  assert.equal(cell('plain'), 'plain');
  assert.equal(cell(''), '');
  assert.equal(cell(undefined), '');
});

test('a cell that holds a quote is put in quotes and the quote is doubled', () => {
  assert.equal(cell('The "Big" Phone'), '"The ""Big"" Phone"');
});

test('a line is the cells joined by commas', () => {
  assert.equal(line(['Samsung', 'Galaxy S24', 'SM-S921B']), 'Samsung,Galaxy S24,SM-S921B');
});

test('the table has a row for every model', () => {
  const index = new Map([
    ['sm-s921b', [{ brand: 'Samsung', title: 'Galaxy S24', device: 'sm-s921b', model: 'SM-S921B' }]],
    ['pixel 8', [{ brand: 'Google', title: 'Pixel 8', device: 'pixel 8', model: 'Pixel 8' }]],
  ]);
  const table = rows(index);
  assert.equal(table.length, 2);
  assert.ok(table.includes('Samsung,SM-S921B,sm-s921b,Galaxy S24'),
    'the row of the phone is wrong: ' + table.join(' | '));
});

test('the model is written as it is written, not as the key', () => {
  // The key of the table is the name of the model in lower case, and a
  // person must not have to read it in lower case.
  const index = new Map([['sm-s921b', [{ brand: 'Samsung', title: 'Galaxy S24', device: 'sm-s921b', model: 'SM-S921B' }]]]);
  const table = rows(index);
  assert.ok(table[0].includes('SM-S921B'), 'the model is not written as it is: ' + table[0]);
  assert.ok(!table[0].includes('sm-s921b,sm-s921b'), 'the key is written twice: ' + table[0]);
});

test('the marketing name is left out when it says the same as the model', () => {
  // Two columns that hold the same text are noise.
  const index = new Map([['pixel 8', [{ brand: 'Google', title: 'Pixel 8', device: 'pixel 8', model: 'Pixel 8' }]]]);
  assert.equal(rows(index)[0], 'Google,Pixel 8,pixel 8,');
});

test('the file is the head and then the table', () => {
  const index = new Map([['sm-s921b', [{ brand: 'Samsung', title: 'Galaxy S24', device: 'sm-s921b', model: 'SM-S921B' }]]]);
  const text = build(index, { version: '2.1.4' });
  const lines = text.split('\n');
  assert.ok(lines[0].startsWith('#'), 'the file does not begin with the head.');
  assert.ok(lines.some(line => line.startsWith('Brand,Model,Device,Marketing name')),
    'the file has no column names.');
  assert.ok(lines.includes('Samsung,SM-S921B,sm-s921b,Galaxy S24'), 'the row is not in the file.');
  assert.ok(text.endsWith('\n'), 'the file does not end with a line break.');
});

test('the export of the real catalogue is big and names OmniCast', () => {
  // The whole point is that the catalogue is worth having: the export of the
  // list that comes with the app must be the whole of it, and not a sample.
  const index = readCatalog(bundled(root));
  const text = build(index, { version: '2.1.4' });
  const lines = text.split('\n');
  assert.ok(lines.length > 40_000, 'the export holds only ' + lines.length + ' lines.');
  assert.match(lines[0], /OmniCast/, 'the export does not name OmniCast.');
  // The name a person knows the phone by is in the file.
  assert.ok(lines.some(line => line.includes('Galaxy S24')), 'the export has no Galaxy S24 in it.');
  // And the code the phone answers to is in it too.
  assert.ok(lines.some(line => line.includes('SM-S921')), 'the export has no Samsung S24 code in it.');
});

test('the export holds nothing about any phone', () => {
  // The export is of the catalogue and of nothing else. The identifiers of a
  // phone must not reach it.
  //
  // The words are looked for as whole words, because "CHIMEI" and "TP
  // Serials" are the names of makers in the list and are nothing to do with
  // the phone of the person who made the export.
  const index = readCatalog(bundled(root));
  const table = build(index, { version: '2.1.4' }).replace(/^#.*$/gm, '');
  const forbidden = /\b(?:serial(?: number)?|imei|mac address|session id)\b/i;
  const hits = table.split('\n').filter((line) => forbidden.test(line));
  assert.equal(hits.length, 0, 'the table of the export names an identifier: ' + hits.slice(0, 3).join(' | '));
});

test('the app offers the export', () => {
  assert.match(preload, /catalogExport/, 'the page cannot ask for the export.');
  assert.match(main, /handle\('catalog-export'/, 'the app does not write the export.');
  assert.match(page, /id="catalog-export"/, 'there is no button for the export.');
  assert.match(renderer, /catalogExport/, 'the button does nothing.');
});

test('the app names the file it writes', () => {
  assert.match(main, /omnicast-phone-catalog\.csv/, 'the file has no name of its own.');
});

test('the export is written where the person chooses', () => {
  // The file goes where the person says, and the app does not decide for
  // them where their own files live.
  assert.match(main, /showSaveDialog/, 'the export does not ask where to put the file.');
});

test('the export of the catalogue carries no serial of the app', () => {
  // The rule the app keeps for everything it writes: no serial, no IMEI, no
  // MAC address, no path, no session id.
  const index = readCatalog(bundled(root));
  const text = build(index, { version: '2.1.4' });
  assert.ok(!/userData|home\/|Library\/|C:\\/i.test(text), 'the export carries a path.');
});

test('the export is written whole to the file the person names', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-export-'));
  const file = path.join(folder, 'catalogue.csv');
  try {
    const index = readCatalog(bundled(root));
    const written = await write(file, index, { version: '2.1.4' });
    assert.ok(written.models > 40_000, 'the file holds only ' + written.models + ' models.');
    const text = fs.readFileSync(file, 'utf8');
    assert.match(text, /^# OmniCast/m, 'the file on the disk does not name OmniCast.');
    // The file on the disk is the whole of the export, and not a part of it.
    assert.equal(text, build(index, { version: '2.1.4' }),
      'the file on the disk is not the whole of the export.');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the file is readable by the person alone', async () => {
  // The catalogue is nobody else's business, so the file is not given to
  // the world.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-export-'));
  const file = path.join(folder, 'catalogue.csv');
  try {
    await write(file, readCatalog(bundled(root)), { version: '2.1.4' });
    const mode = fs.statSync(file).mode & 0o777;
    assert.equal(mode & 0o077, 0, 'the file can be read by others: ' + mode.toString(8));
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});
