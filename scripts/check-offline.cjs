'use strict';

// A check of the catalogue when there is no network.
//
// The names of the phones come from a list of fifty thousand models. The
// list comes inside the app, so that a phone is named correctly when the
// network is not there.
//
// This script reads the list the way the app reads it and reports whether
// the phone that is connected is named. It never touches the network.
//
// Run it with:
//   node_modules/.bin/electron scripts/check-offline.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app } = require('electron');
const { bundled } = require('../src/catalog-resource.cjs');
const { readCatalog } = require('../src/model-database.cjs');
const { profile, logo } = require('../src/catalog.cjs');
const photoTable = require('../src/photo-table.cjs');
const { run } = require('../src/devices.cjs');

app.setName('OmniCast');

async function main() {
  const resources = process.resourcesPath;
  console.log('resources  :', resources);

  // The list is looked for in the resources of the packaged app and in the
  // assets of the development tree.
  const started = Date.now();
  const data = bundled(resources);
  console.log('list read  :', data ? (data.length / 1024 / 1024).toFixed(2) + ' MB in '
    + (Date.now() - started) + ' ms' : 'NOT FOUND');

  const parsed = Date.now();
  const index = readCatalog(data);
  console.log('models     :', index.size, 'in', (Date.now() - parsed) + ' ms');

  // The table of the pictures of the phones.
  const pictures = photoTable.bundled(resources);
  const rows = photoTable.rows();
  console.log('pictures   :', rows.length, 'names,',
    pictures ? (pictures.length / 1024).toFixed(0) + ' KB packed' : 'NOT FOUND');

  // The phone that is connected.
  const adb = process.env.ADB || 'adb';
  const output = await run(adb, ['devices', '-l'], { env: process.env }).catch(() => '');
  const serials = String(output).split('\n').map((line) => line.trim().split(/\s+/)[0])
    .filter((part) => part && part !== 'List' && part !== 'of');

  for (const serial of serials) {
    const model = await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.product.model'],
      { env: process.env }).catch(() => '');
    const maker = await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.product.manufacturer'],
      { env: process.env }).catch(() => '');
    const name = String(model).trim();
    const info = profile(name, { manufacturer: String(maker).trim() }, index);
    const picture = photoTable.lookup(info.title, info.retailBrand);
    console.log('\nphone      :', serial);
    console.log('  model    :', name, '(what the phone says)');
    console.log('  title    :', info.title, '(what the app shows)');
    console.log('  brand    :', info.brand);
    console.log('  logo     :', logo(info.brand, String(maker).trim()) || '(none)');
    console.log('  picture  :', picture ? picture.file + ' (' + picture.license + ')'
      : 'not in the table that comes with the app');
    console.log('  named    :', info.title !== name ? 'yes, from the list that comes with the app'
      : 'no, the list does not hold it');
  }

  app.quit();
}

app.whenReady().then(main).catch((error) => { console.error(error); app.quit(); });
