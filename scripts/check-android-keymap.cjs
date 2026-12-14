#!/usr/bin/env node
'use strict';

// The check that the phone's keyboard has not drifted away from the desktop's.
//
// The desktop keyboard lives in `src/keymap.cjs` (the key table) and
// `src/virtual-keyboard.cjs` (the layers). The phone's copy lives in
// `android/app/src/main/java/tech/devline/scropy_ui/keymap/KeyTable.kt`.
//
// The two are written out by hand, because the phone's is Kotlin and the
// desktop's is CommonJS, and the phone app carries no build step that could
// read a `.cjs` file. That is a reason to check them against each other on
// every run, so a key that changes on one side cannot quietly change only
// there.
//
// The check reads both files and compares them:
//
//   1. Every key of the table: the label, the Android keycode and the text.
//   2. The dial pad.
//   3. The shifted characters.
//   4. The modifiers.
//   5. The rows of every layer, and the names of the layers.
//
// The phone's table is written one entry per line, so the check can read it
// without having to understand Kotlin.
//
//   node scripts/check-android-keymap.cjs

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const { KEYS, DIAL_KEYS, MODIFIERS } = require('../src/keymap.cjs');
const { SHIFTED, LAYERS, LETTER_ROWS, SYMBOL_ROWS, NUMBER_ROWS, DIAL_ROWS, DIAL_EXTRA,
  NAVIGATION_ROW, EDITING_ROW, FUNCTION_ROWS, DIGITS } = require('../src/virtual-keyboard.cjs');

const kotlinFile = path.join(
  root, 'android', 'app', 'src', 'main', 'java', 'tech', 'devline', 'scropy_ui', 'keymap', 'KeyTable.kt');

const problems = [];

function report(ok, name, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''));
  if (!ok) problems.push(name + (detail ? ': ' + detail : ''));
}

function fail(message) {
  console.log('FAIL  ' + message);
  problems.push(message);
}

// ── The Kotlin file, read as text ──────────────────────────────────────────

if (!fs.existsSync(kotlinFile)) {
  console.log('FAIL  the phone\'s key table is not there: ' + kotlinFile);
  process.exit(1);
}
const source = fs.readFileSync(kotlinFile, 'utf8');

/**
 * The body of a Kotlin `val NAME ...` member, up to the next member.
 *
 * A member runs until the next line that starts another member at the same
 * indentation, so the block of one member never bleeds into the next.
 */
function block(name) {
  const pattern = new RegExp('^([ \\t]*)(?:internal |private |public )?(?:val|const val|fun)\\s+' + name + '\\b', 'm');
  const match = pattern.exec(source);
  if (!match) return null;
  const indent = match[1];
  const rest = source.slice(match.index + match[0].length);
  // The block ends at the next line that starts a member at the same
  // indentation as this one.
  const next = new RegExp('\\n' + indent + '(?:internal |private |public )?(?:val|const val|fun)\\s+\\w+\\b');
  const end = next.exec(rest);
  return end ? rest.slice(0, end.index) : rest;
}

/** Every `"id" to Key("id", "label", code, "text")` in the text. */
function kotlinKeys(text) {
  const found = new Map();
  const pattern = /"([^"]+)"\s+to\s+Key\(\s*"([^"]*)"\s*,\s*"((?:[^"\\]|\\.)*)"\s*,\s*(\d+)\s*(?:,\s*"((?:[^"\\]|\\.)*)"\s*)?\)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    found.set(match[1], {
      label: unescape(match[3]),
      android: Number(match[4]),
      text: match[5] === undefined ? null : unescape(match[5]),
    });
  }
  return found;
}

/** Every `"name" to Modifier("label", code, META)` in the text. */
function kotlinModifiers(text) {
  const found = new Map();
  const pattern = /"([^"]+)"\s+to\s+Modifier\(\s*"([^"]*)"\s*,\s*(\d+)\s*,\s*([A-Za-z_0-9]+)\s*\)/g;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    found.set(match[1], { label: unescape(match[2]), android: Number(match[3]), meta: match[4] });
  }
  return found;
}

/** Every `"id" to "value"` pair in a map literal. */
function kotlinMap(text) {
  const found = new Map();
  const pattern = /"([^"]+)"\s+to\s+"((?:[^"\\]|\\.)*)"/g;
  let match;
  while ((match = pattern.exec(text)) !== null) found.set(match[1], unescape(match[2]));
  return found;
}

/**
 * The innermost lists of strings in the text, in the order they are written.
 *
 * A list is `listOf(...)` and the brackets have to be counted, because a
 * list of lists holds the lists of the rows inside it. Only the lists that
 * hold nothing but strings are returned, because those are the rows.
 */
function kotlinLists(text) {
  const found = [];
  let index = 0;
  while (index < text.length) {
    const start = text.indexOf('listOf(', index);
    if (start < 0) break;
    // The opening bracket of the list is the one of "listOf(", so the walk
    // starts on it and the depth is counted from there.
    const open = start + 'listOf'.length;
    let depth = 0;
    let end = open;
    for (; end < text.length; end += 1) {
      const character = text[end];
      if (character === '(') depth += 1;
      else if (character === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    const inside = text.slice(open + 1, end);
    // A list that holds another list is a list of rows, not a row, so the
    // scan goes on inside it.
    if (inside.includes('listOf(')) index = open + 1;
    else {
      const items = [];
      const item = /"((?:[^"\\]|\\.)*)"/g;
      let one;
      while ((one = item.exec(inside)) !== null) items.push(unescape(one[1]));
      found.push(items);
      index = end;
    }
  }
  return found;
}

/** Undo the escaping that a Kotlin string literal carries. */
function unescape(text) {
  return text.replace(/\\(.)/g, (_, character) => {
    switch (character) {
      case 'n': return '\n';
      case 't': return '\t';
      case '\\': return '\\';
      case '"': return '"';
      default: return character;
    }
  });
}

// ── 1. The key table ───────────────────────────────────────────────────────

const kotlinKeyMap = kotlinKeys(block('KEYS') || '');
let keyProblems = 0;

for (const [id, entry] of Object.entries(KEYS)) {
  const found = kotlinKeyMap.get(id);
  if (!found) {
    fail('the phone has no key "' + id + '"');
    keyProblems += 1;
    continue;
  }
  if (found.android !== entry.android) {
    fail('the key "' + id + '" sends ' + found.android + ' on the phone and ' + entry.android + ' on the desktop');
    keyProblems += 1;
  }
  if (found.label !== entry.label) {
    fail('the key "' + id + '" shows "' + found.label + '" on the phone and "' + entry.label + '" on the desktop');
    keyProblems += 1;
  }
  if ((found.text || null) !== (entry.text || null)) {
    fail('the key "' + id + '" types "' + (found.text || '') + '" on the phone and "' + (entry.text || '') + '" on the desktop');
    keyProblems += 1;
  }
}
for (const id of kotlinKeyMap.keys()) {
  if (!Object.prototype.hasOwnProperty.call(KEYS, id)) {
    fail('the phone has a key "' + id + '" that the desktop does not have');
    keyProblems += 1;
  }
}
report(keyProblems === 0, 'the keys of the table are the same on both sides',
  keyProblems ? keyProblems + ' differences' : Object.keys(KEYS).length + ' keys');

// ── 2. The dial pad ────────────────────────────────────────────────────────

const kotlinDialMap = kotlinKeys(block('DIAL_KEYS') || '');
let dialProblems = 0;

for (const [id, entry] of Object.entries(DIAL_KEYS)) {
  const found = kotlinDialMap.get(id);
  if (!found) {
    fail('the phone has no dial key "' + id + '"');
    dialProblems += 1;
    continue;
  }
  if (found.android !== entry.android) {
    fail('the dial key "' + id + '" sends ' + found.android + ' on the phone and ' + entry.android + ' on the desktop');
    dialProblems += 1;
  }
  if (found.label !== entry.label) {
    fail('the dial key "' + id + '" shows "' + found.label + '" on the phone and "' + entry.label + '" on the desktop');
    dialProblems += 1;
  }
}
for (const id of kotlinDialMap.keys()) {
  if (!Object.prototype.hasOwnProperty.call(DIAL_KEYS, id)) {
    fail('the phone has a dial key "' + id + '" that the desktop does not have');
    dialProblems += 1;
  }
}
report(dialProblems === 0, 'the dial pad is the same on both sides',
  dialProblems ? dialProblems + ' differences' : Object.keys(DIAL_KEYS).length + ' keys');

// ── 3. The shifted characters ──────────────────────────────────────────────

const kotlinShifted = kotlinMap(block('SHIFTED') || '');
let shiftedProblems = 0;

for (const [id, character] of Object.entries(SHIFTED)) {
  const found = kotlinShifted.get(id);
  if (found === undefined) {
    fail('the phone has no shifted form for "' + id + '"');
    shiftedProblems += 1;
  } else if (found !== character) {
    fail('the shifted form of "' + id + '" is "' + found + '" on the phone and "' + character + '" on the desktop');
    shiftedProblems += 1;
  }
}
for (const id of kotlinShifted.keys()) {
  if (!Object.prototype.hasOwnProperty.call(SHIFTED, id)) {
    fail('the phone has a shifted form for "' + id + '" that the desktop does not have');
    shiftedProblems += 1;
  }
}
report(shiftedProblems === 0, 'the shifted characters are the same on both sides',
  shiftedProblems ? shiftedProblems + ' differences' : Object.keys(SHIFTED).length + ' characters');

// ── 4. The modifiers ───────────────────────────────────────────────────────

const kotlinMods = kotlinModifiers(block('MODIFIERS') || '');
let modifierProblems = 0;

for (const [name, entry] of Object.entries(MODIFIERS)) {
  const found = kotlinMods.get(name);
  if (!found) {
    fail('the phone has no "' + name + '" modifier');
    modifierProblems += 1;
    continue;
  }
  if (found.android !== entry.android) {
    fail('the "' + name + '" modifier sends ' + found.android + ' on the phone and ' + entry.android + ' on the desktop');
    modifierProblems += 1;
  }
}
for (const name of kotlinMods.keys()) {
  if (!Object.prototype.hasOwnProperty.call(MODIFIERS, name)) {
    fail('the phone has a "' + name + '" modifier that the desktop does not have');
    modifierProblems += 1;
  }
}
report(modifierProblems === 0, 'the modifiers are the same on both sides',
  modifierProblems ? modifierProblems + ' differences' : Object.keys(MODIFIERS).length + ' modifiers');

// ── 5. The rows of the layers ──────────────────────────────────────────────

/**
 * The rows of a layer, read out of the Kotlin file.
 *
 * A layer is a list of lists, so every `listOf` inside it is one row, and
 * the row that is written as the name of another list (`DIGITS`) is put
 * back the way the desktop has it.
 */
function sameRows(label, wanted, found) {
  if (!found) {
    fail('the phone has no rows for the ' + label + ' layer');
    return false;
  }
  let ok = true;
  if (found.length !== wanted.length) {
    fail('the ' + label + ' layer has ' + found.length + ' rows on the phone and ' + wanted.length + ' on the desktop');
    ok = false;
  }
  for (let index = 0; index < Math.min(found.length, wanted.length); index += 1) {
    if (found[index].join(' ') !== wanted[index].join(' ')) {
      fail('row ' + index + ' of the ' + label + ' layer is [' + found[index].join(' ') +
        '] on the phone and [' + wanted[index].join(' ') + '] on the desktop');
      ok = false;
    }
  }
  return ok;
}

/** The rows of a layer, as the Kotlin file writes them. */
function rowsOf(name) {
  const text = block(name);
  if (!text) return null;
  // Only the innermost lists are returned, and those are the rows.
  return kotlinLists(text);
}

let rowsProblems = 0;

// The letter layer. Its first row is the DIGITS list, so it is read as the
// list it names plus the three rows of letters.
const letterText = block('LETTER_ROWS') || '';
const digitsList = kotlinLists(block('DIGITS') || '')[0] || [];
// The rows of the letter layer are the lists inside it, except that the
// first one is written as the name of the DIGITS list.
const letterRows = kotlinLists(letterText);
if (letterText.includes('DIGITS')) letterRows.unshift(digitsList);
if (!sameRows('letter', LETTER_ROWS, letterRows)) rowsProblems += 1;

if (!sameRows('symbol', SYMBOL_ROWS, rowsOf('SYMBOL_ROWS'))) rowsProblems += 1;
if (!sameRows('number', NUMBER_ROWS, rowsOf('NUMBER_ROWS'))) rowsProblems += 1;
if (!sameRows('dial', DIAL_ROWS, rowsOf('DIAL_ROWS'))) rowsProblems += 1;
if (!sameRows('function', FUNCTION_ROWS, rowsOf('FUNCTION_ROWS'))) rowsProblems += 1;

// The navigation layer is two rows: the movement keys and the editing keys.
const navigation = kotlinLists(block('NAVIGATION_ROW') || '')[0] || [];
const editing = kotlinLists(block('EDITING_ROW') || '')[0] || [];
if (navigation.join(' ') !== NAVIGATION_ROW.join(' ')) {
  fail('the movement row is [' + navigation.join(' ') + '] on the phone and [' + NAVIGATION_ROW.join(' ') + '] on the desktop');
  rowsProblems += 1;
}
if (editing.join(' ') !== EDITING_ROW.join(' ')) {
  fail('the editing row is [' + editing.join(' ') + '] on the phone and [' + EDITING_ROW.join(' ') + '] on the desktop');
  rowsProblems += 1;
}

// The key that sits beside the dial pad.
const dialExtra = kotlinLists(block('DIAL_EXTRA') || '')[0] || [];
if (dialExtra.join(' ') !== DIAL_EXTRA.join(' ')) {
  fail('the key beside the pad is [' + dialExtra.join(' ') + '] on the phone and [' + DIAL_EXTRA.join(' ') + '] on the desktop');
  rowsProblems += 1;
}

report(rowsProblems === 0, 'the rows of the layers are the same on both sides',
  rowsProblems ? rowsProblems + ' differences' : 'letters, symbols, numbers, navigation, functions, dial');

// ── 6. The names of the layers ─────────────────────────────────────────────

const kotlinLayers = kotlinLists(block('LAYERS') || '')[0] || [];
const layersOk = kotlinLayers.join(' ') === LAYERS.join(' ');
if (!layersOk) {
  fail('the layers are [' + kotlinLayers.join(' ') + '] on the phone and [' + LAYERS.join(' ') + '] on the desktop');
}
report(layersOk, 'the layers are the same on both sides', LAYERS.join(', '));

// ── 7. The digits row ──────────────────────────────────────────────────────

const digitsOk = digitsList.join(' ') === DIGITS.join(' ');
if (!digitsOk) {
  fail('the digits are [' + digitsList.join(' ') + '] on the phone and [' + DIGITS.join(' ') + '] on the desktop');
}
report(digitsOk, 'the digits are the same on both sides', DIGITS.join(' '));

// ── The result ─────────────────────────────────────────────────────────────

if (problems.length) {
  console.log('');
  console.log(problems.length + ' problem' + (problems.length === 1 ? '' : 's') + '.');
  process.exit(1);
}
console.log('');
console.log('The phone\'s keyboard is the same as the desktop\'s.');
