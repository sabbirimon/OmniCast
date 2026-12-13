'use strict';

// The table of the phone models, built once and carried inside the app.
//
// The list of models that Google publishes for the Play Store is read by the
// app every time it starts. Reading the list takes a hundred and fifty
// milliseconds, and the table that comes out of it does not change between
// two runs of the app.
//
// So the table is built here, once, and written beside the list as a packed
// JSON file. The app reads that instead of the list, which takes a third of
// the time, and the list stays in the app as the source of the table.
//
// Run it with:
//   node scripts/make-model-index.cjs
//
// The file it writes is the one the packager carries into the app.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.resolve(__dirname, '..');
const { readCatalog, writeIndex } = require(path.join(root, 'src', 'model-database.cjs'));
const { indexName, packedName } = require(path.join(root, 'src', 'catalog-resource.cjs'));

const listFile = path.join(root, 'assets', packedName);
const indexFile = path.join(root, 'assets', indexName);

if (!fs.existsSync(listFile)) {
  console.error('The list of the phone models is not there: ' + listFile);
  process.exit(1);
}

const started = Date.now();
const list = zlib.gunzipSync(fs.readFileSync(listFile));
const index = readCatalog(list);
const parsed = Date.now();

const json = writeIndex(index);
const written = Date.now();

const packed = zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 9 });
fs.writeFileSync(indexFile, packed);

console.log('models   :', index.size);
console.log('read     :', (parsed - started) + ' ms');
console.log('written  :', (written - parsed) + ' ms');
console.log('table    :', (json.length / 1024 / 1024).toFixed(2), 'MB as JSON');
console.log('packed   :', (packed.length / 1024).toFixed(0), 'KB');
console.log('written  :', path.relative(root, indexFile));

// The table must give the same answers as the list, so it is checked here
// rather than in the app.
const check = readCatalog(packed);
if (!check || check.size !== index.size) {
  console.error('The table that was written does not match the list.');
  process.exit(1);
}
for (const [key, entries] of index) {
  const other = check.get(key);
  if (!other || JSON.stringify(entries) !== JSON.stringify(other)) {
    console.error('The table that was written does not match the list at ' + key + '.');
    process.exit(1);
  }
}
console.log('checked  : the table gives the same answers as the list');
