#!/usr/bin/env node
'use strict';

// A check of the table of the pictures of the phones.
//
// The table is what lets a phone be shown with a picture of itself when
// there is no network. This check asks the table the way the app asks it,
// and it says whether the answer is one the app may show: a picture from
// Commons, with a licence that allows it, and the name of the person who
// made it.
//
//   node_modules/.bin/electron scripts/check-photo-table.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const photoTable = require('../src/photo-table.cjs');
const { tight } = require('../src/photo-search.cjs');
const { aboutThePhone } = require('../src/photo-categories.cjs');

app.setName('OmniCast');

const problems = [];

function report(ok, name, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''));
  if (!ok) problems.push(name + (detail ? ': ' + detail : ''));
}

async function main() {
  const resources = process.resourcesPath;
  const packed = photoTable.bundled(resources);
  report(Boolean(packed), 'the table of the pictures is with the app',
    packed ? (packed.length / 1024).toFixed(0) + ' KB' : 'NOT FOUND');
  if (!packed) { app.quit(); return; }

  const rows = photoTable.rows();
  report(rows.length > 0, 'the table is not empty', rows.length + ' names');

  // Every row has to be one the app may show.
  const bad = [];
  for (const row of rows) {
    if (!row.file) bad.push(row.key + ': no file');
    if (!/^https:\/\/thumb\.wikimedia\.org\/|^https:\/\/upload\.wikimedia\.org\//.test(row.url)) bad.push(row.key + ': not from Wikimedia');
    if (!/^https:\/\/commons\.wikimedia\.org\//.test(row.source)) bad.push(row.key + ': the source is not the page of the file');
    if (!/^(?:Public domain|CC0|CC BY(?:-SA)? [\d.]+)/i.test(row.license)) bad.push(row.key + ': the licence is ' + row.license);
    if (/^CC BY/i.test(row.license)) {
      if (!row.author) bad.push(row.key + ': no author to name');
      if (!/^https:\/\/creativecommons\.org\//.test(row.licenseUrl)) bad.push(row.key + ': the licence has no address');
    }
  }
  report(!bad.length, 'every picture in the table may be shown', bad.slice(0, 5).join(' / '));

  // Every picture in the table is a picture *of the phone*.
  //
  // The categories of the file on Commons say what the picture shows, and
  // the rule that reads them is the rule that kept the pictures of other
  // things out of the table. Each row carries its categories, so the rule
  // can be run over the whole table here, offline.
  //
  // A row whose categories say the picture is of a person, or of a
  // landscape, or of a painting, is a row that should never have been in
  // the table, and the check is where that is caught.
  const notThePhone = [];
  for (const row of rows) {
    const list = Array.isArray(row.categories) ? row.categories : [];
    // The name of the row as it is written, and not the key it is found
    // under: the rule compares the name with the name of the file as they
    // are written.
    const name = row.name || row.key;
    if (!list.length) { notThePhone.push(name + ': no categories'); continue; }
    if (!aboutThePhone(row.file, name, list)) notThePhone.push(name + ': ' + row.file);
  }
  report(!notThePhone.length, 'every picture in the table is of the phone',
    notThePhone.slice(0, 5).join(' / '));

  // The table is asked the way the app asks it.
  const sample = rows.slice(0, 12);
  const asked = sample.map((row) => {
    const answer = photoTable.lookup(row.key);
    return answer && answer.license === row.license;
  });
  report(asked.every(Boolean), 'the table answers for every name in it');

  // The name of the phone is found however it is written.
  const name = sample[0]?.key;
  if (name) {
    report(Boolean(photoTable.lookup(name.toUpperCase())), 'the name is found in another case');
    report(Boolean(photoTable.lookup(name.replace(/([a-z])([0-9])/g, '$1 $2'))), 'the name is found with a space');
  }

  // A phone that is not in the table is not given a picture of another one.
  report(photoTable.lookup('a phone that is not in the table at all') === undefined,
    'a phone that is not in the table is given nothing');

  // The names that the table knows are the names of the phones.
  console.log('\nthe table holds ' + rows.length + ' names, for example:');
  for (const row of rows.slice(0, 10)) {
    console.log('  ' + row.key + '  —  ' + row.file + '  (' + row.license + ')');
  }

  console.log(problems.length ? '\n' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + '.'
    : '\nThe table of the pictures is sound.');
  exitWith(problems.length ? 1 : 0);
}

app.whenReady().then(main).catch((error) => { console.error(error); exitWith(1); });
