'use strict';

// The export of the catalogue of phone models.
//
// The catalogue is a nice thing to have: fifty-five thousand phones, the name
// each one is sold under and the code it answers to. It is bundled with the
// app, and the app knows a phone by that table alone when there is no network.
//
// This module writes that table out as a CSV that a person can read, so the
// catalogue can be used outside the app: in a spreadsheet, in a script, in a
// search of one's own.
//
// Two rules hold for the export.
//
// The first is that it carries **the mark of OmniCast inside it**. The file
// begins with lines that name the app that made it, the version it was made
// by, the date it was made, and where the list of models itself came from.
// A file that has travelled away from the app must still say where it came
// from, or the person who has it has no way of knowing what it is.
//
// The second is that it carries **nothing about the person**. The catalogue
// is a list of phones and nothing else: no serial, no IMEI, no MAC address, no
// path, no session id. Nothing about the phones the app happens to have seen
// is in it, because the export is of the *catalogue*, not of the devices.
//
// The list of models comes from the list Google publishes for the Play Store.
// That list is read at the URL below, and it is the same list that the app
// fetches when the network is there.

const catalogUrl = 'https://storage.googleapis.com/play_public/supported_devices.csv';

// The name the app carries itself under.
const appName = 'OmniCast';

// The words that name the app and where it lives.
const appHome = 'https://github.com/sabbirimon/OmniCast';

// The date the file was made, in the one form that is never ambiguous.
function stamp(date = new Date()) {
  const value = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return value.toISOString().slice(0, 10);
}

// The lines that go at the head of the file.
//
// The head is a comment, and every line of it begins with a "#", so that a
// spreadsheet reads the file as a table and a person reads the head and knows
// at once what the file is and who made it.
//
// @param {object} options what is known about the app and the list
// @return {string[]} the lines of the head
function header(options = {}) {
  const version = String(options.version || '').trim();
  const models = Number(options.models) || 0;
  const lines = [
    '# ' + appName + ' — the catalogue of phone models',
    '# Made by ' + appName + ' Studio'
      + (version ? ' ' + version : '') + ' on ' + stamp(options.date),
    '# The models are the ones the Google Play catalogue lists:',
    '# ' + catalogUrl,
    '# The list is a public list of model names and the codes they answer to.',
    '# It holds nothing about any phone, and nothing about the person who made',
    '# this file: no serial number, no IMEI, no MAC address, no path, no session.',
    '# The file may be shared and reused freely.',
    '# ' + appHome,
  ];
  if (models) lines.splice(2, 0, '# It holds ' + models + ' models.');
  return lines;
}

/**
 * One cell of the table, quoted the way a CSV needs it.
 *
 * A cell that holds a comma, a quote or a line break is put in quotes, and a
 * quote inside it is doubled. A cell that holds none of those is left as it
 * is, because most cells are plain names and a file full of quotes is hard to
 * read.
 *
 * @param {string} value the value of the cell
 * @return {string} the cell, ready to be written
 */
function cell(value) {
  const text = value === undefined || value === null ? '' : String(value);
  if (!/[",\r\n]/.test(text)) return text;
  return '"' + text.replaceAll('"', '""') + '"';
}

/**
 * One line of the table.
 *
 * @param {string[]} values the values of the line
 * @return {string} the line, ready to be written
 */
function line(values) {
  return values.map(cell).join(',');
}

// The columns of the table, and what each one holds.
const columns = [
  ['Brand', 'the name the phone is sold under'],
  ['Model', 'the full name of the model'],
  ['Device', 'the code the phone answers to'],
  ['Marketing name', 'the name the maker gives the phone'],
];

/**
 * The table of the catalogue, as lines of CSV.
 *
 * The rows come in the order the catalogue gives them, so the file is the
 * same table the app reads and not a tidied-up version of it. A person who
 * wants the table in another order can sort it; the app cannot.
 *
 * The key of the table is the name of the model in lower case, and it is
 * not what a person wants to read, so the name as it is written is used.
 *
 * @param {object} index the table of models, as the app reads it
 * @return {string[]} the lines of the file
 */
function rows(index) {
  const lines = [];
  for (const [key, entries] of index || new Map()) {
    for (const entry of entries || []) {
      const model = entry.model || entry.title || key;
      // The marketing name is only written when it says something the model
      // does not, because two columns that hold the same text are noise.
      const marketing = entry.title && entry.title !== model ? entry.title : '';
      lines.push(line([entry.brand || '', model, entry.device || '', marketing]));
    }
  }
  return lines;
}

/**
 * The whole export, as text.
 *
 * @param {object} index the table of models, as the app reads it
 * @param {object} options what is known about the app
 * @return {string} the file
 */
function build(index, options = {}) {
  const table = rows(index);
  const lines = [...header({ ...options, models: table.length })];
  lines.push('#');
  lines.push(line(columns.map(([name]) => name)));
  lines.push(...table);
  return lines.join('\n') + '\n';
}

/**
 * Write the export to a file.
 *
 * The file is written whole, because a file that is half written is worse
 * than no file, and it is written with the permission of the person alone,
 * because the catalogue is nobody else's business.
 *
 * @param {string} file where the file is to be written
 * @param {object} index the table of models, as the app reads it
 * @param {object} options what is known about the app
 * @return {object} what was written
 */
async function write(file, index, options = {}) {
  const fs = require('node:fs');
  const text = build(index, options);
  await fs.promises.writeFile(file, text, { mode: 0o600 });
  return { file, models: rows(index).length, bytes: Buffer.byteLength(text) };
}

module.exports = { appHome, appName, build, cell, columns, catalogUrl, header, line, rows, stamp, write };
