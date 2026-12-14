#!/usr/bin/env node
'use strict';

// A look at what the catalogue says about a model.
//
// The catalogue that comes with the app holds every phone of every maker and
// every country, and it is far too big to read in a text editor. This script
// shows what the catalogue says about the models whose name holds a piece of
// text.
//
//   node scripts/peek-catalog.cjs             how many models are there
//   node scripts/peek-catalog.cjs galaxy a15   the models that hold that text
//
// The text is matched without regard to case, and it is matched anywhere in
// the name of the model or in the name the model is sold under, so
// "honor 100" finds the model that is sold as "HONOR 100".
//
// The name of the model is the key of the catalogue. The names a maker sells
// a phone under are in the rows. A hardware code such as "AAP-AN00" is not
// a key of the catalogue at all; it is answered by src/honor-models.cjs.

const { bundled } = require('../src/catalog-resource.cjs');
const { readCatalog } = require('../src/model-database.cjs');

const wanted = String(process.argv[2] || '').trim();
const needle = wanted.toLowerCase();
const index = readCatalog(bundled());

console.log('the catalogue holds', index.size, 'models');

if (!needle) {
  process.exit(0);
}

let shown = 0;
for (const [key, rows] of index) {
  const names = [key, ...rows.map((row) => row.title || ''), ...rows.map((row) => row.brand || '')];
  if (!names.some((name) => name.toLowerCase().includes(needle))) continue;
  shown += 1;
  console.log('\nKEY:', JSON.stringify(key));
  console.log(JSON.stringify(rows, null, 2).slice(0, 900));
  if (shown >= 20) {
    console.log('\n(and more; give a narrower text to see them all)');
    break;
  }
}

if (!shown) console.log('no model holds that text.');
