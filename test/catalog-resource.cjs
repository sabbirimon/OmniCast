'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const { bundled, packedName, packedPath, readPacked } = require('../src/catalog-resource.cjs');
const { readCatalog, findModel } = require('../src/model-database.cjs');
const { profile } = require('../src/catalog.cjs');

test('the list of the phone models comes with the app', () => {
  // The list is what names a phone, and it must be there before the network
  // is, so it travels inside the app.
  const packed = path.join(root, 'assets', packedName);
  assert.ok(fs.existsSync(packed), 'the app carries no list of the phone models.');
});

test('the list that comes with the app is a packed copy of the list', () => {
  const packed = path.join(root, 'assets', packedName);
  const raw = zlib.gunzipSync(fs.readFileSync(packed));
  // The list that Google publishes is in UTF-16, and the bytes must be kept
  // as they come, because the reader expects them.
  assert.equal(raw[0], 0xff, 'the list is not in UTF-16.');
  assert.equal(raw[1], 0xfe, 'the list is not in UTF-16.');
  assert.ok(raw.length > 1000, 'the list is too short to be the list of the phones.');
});

test('the list that comes with the app is read without a network', () => {
  const data = bundled(root);
  assert.ok(data, 'the list that comes with the app cannot be read.');
  const index = readCatalog(data);
  // The list holds a row for every model, and more than one row for the
  // models that are sold under more than one name. The table is keyed by
  // the code the phone answers to.
  assert.ok(index.size > 40_000, 'the list holds only ' + index.size + ' models.');
});

test('the list names the phone it is asked about', () => {
  const index = readCatalog(bundled(root));
  const model = profile('Pixel 8', { manufacturer: 'Google' }, index);
  assert.equal(model.title, 'Pixel 8');
  assert.equal(model.brand, 'Google');
  assert.ok(model.catalogPhoto, 'the phone is not known well enough for a photo.');
});

test('a phone is named from the list that comes with the app', () => {
  // The list is read on its own, with nothing fetched, and a phone that is
  // in it is still named.
  const index = readCatalog(bundled(root));
  const match = findModel(index, 'SM-S921B', { retailBrand: 'Samsung' });
  assert.ok(match, 'the phone is not in the list that comes with the app.');
  assert.equal(match.title, 'Galaxy S24');
});

test('the list is found beside the tools of the packaged app', () => {
  // The packaged app keeps the list in its resources, and the tools are in
  // a folder of their own. The list is read from the resources.
  const resources = path.join(root, '.cache', 'no-such-resources');
  assert.equal(packedPath(resources), path.join(root, 'assets', packedName),
    'the list that comes with the app is not found.');
});

test('a list that cannot be unpacked is not fatal', () => {
  // The list is a nice thing to have, and the app must start without it.
  //
  // The list is read into a cache the first time it is asked for, so this
  // check reads it through the reader itself and not through the cache.
  const broken = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-broken-'));
  fs.writeFileSync(path.join(broken, packedName), 'this is not a packed file');
  try {
    assert.equal(readPacked(broken), undefined, 'a broken list was read.');
  } finally {
    fs.rmSync(broken, { recursive: true, force: true });
  }
});

test('the app reads the list that comes with it before it fetches one', () => {
  // The list that comes with the app is read first, so that the phones are
  // named from the moment the app opens. The list that is fetched is read
  // over it, because it is the newer of the two.
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.match(main, /bundledCatalog\(process\.resourcesPath\)/,
    'the app does not read the list that comes with it.');
  assert.match(main, /bundled: bundledCatalog/, 'the list is not read.');
});

test('the packager carries the list into the app', () => {
  const packager = fs.readFileSync(path.join(root, 'scripts', 'package.cjs'), 'utf8');
  assert.match(packager, /google-play-devices\.csv\.gz/,
    'the packager does not carry the list into the app.');
});
