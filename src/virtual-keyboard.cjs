'use strict';

// The layout of the OmniCast virtual keyboard.
//
// The keyboard is built from the key table in src/keymap.cjs, so a key is
// defined once and the layout follows the table.
//
// A key that is not in the table is a chord: a base key plus the modifiers
// that are held while it is pressed. That is how the shifted characters
// work. "!" is the digit 1 with the shift modifier, because Android makes
// it from the keycode of the digit and the shift bit of the metaState, and
// the native key table has no key of its own for it.

const { DIAL_KEYS, KEYS } = require('./keymap.cjs');

// The letters, in the QWERTY order.
const LETTERS = 'abcdefghijklmnopqrstuvwxyz'.split('');

// The digits, in the order they sit above the letters.
//
// The zero is last, because that is where a keyboard puts it.
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

// The keys that are typed with the shift modifier held.
//
// The name is the key id of the key underneath, and the value is the
// character that is produced. The ids are the ones of the key table, so
// "minus" is the key that makes "-", and its shifted form is "_".
const SHIFTED = {
  1: '!', 2: '@', 3: '#', 4: '$', 5: '%', 6: '^', 7: '&', 8: '*', 9: '(', 0: ')',
  minus: '_', equal: '+', leftBracket: '{', rightBracket: '}', semicolon: ':',
  apostrophe: '"', comma: '<', period: '>', slash: '?', grave: '~', backslash: '|',
};

// The keys of the symbol layer, in the order they are laid out.
const SYMBOL_KEYS = Object.keys(SHIFTED);

// The rows of the letter layer.
//
// The digits are the same keys as in the symbol layer, so the two layers
// share the key ids of the table.
const LETTER_ROWS = [
  DIGITS,
  'qwertyuiop'.split(''),
  'asdfghjkl'.split(''),
  'zxcvbnm'.split(''),
];

// The rows of the symbol layer. The first row is the numbers with their
// symbols, and the other rows are the punctuation.
const SYMBOL_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['minus', 'equal', 'leftBracket', 'rightBracket'],
  ['semicolon', 'apostrophe', 'grave', 'backslash'],
  ['comma', 'period', 'slash'],
];

// The rows of the dial pad.
//
// The last row is the star, the zero and the pound. The plus sign is the
// thirteenth dial key, and it sits beside the pad rather than in it.
const DIAL_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['star', '0', 'pound'],
];

// The row of the keys that move around.
//
// A phone's own keyboard has these, and a text field on the phone needs
// them: the tab moves the field, the escape closes the keyboard, and the
// arrows move the caret.
const NAVIGATION_ROW = ['tab', 'escape', 'left', 'down', 'up', 'right'];

// The row of the keys that jump about in a long text.
const EDITING_ROW = ['home', 'end', 'pageUp', 'pageDown', 'delete'];

// The function keys, in the order they sit on a keyboard.
const FUNCTION_ROWS = [
  ['f1', 'f2', 'f3', 'f4'],
  ['f5', 'f6', 'f7', 'f8'],
  ['f9', 'f10', 'f11', 'f12'],
];

// The layers of the keyboard.
//
// The layer is what the page asks for, and the rows follow it. The letter
// layer is the one that is open to begin with.
const LAYERS = ['letters', 'symbols', 'numbers', 'navigation', 'functions'];

// The layer that is open to begin with.
const DEFAULT_LAYER = 'letters';

// The rows of the number layer.
//
// The digits sit alone, because a number is often typed on its own and the
// letters in the way would only be pressed by accident.
const NUMBER_ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['0'],
];

// The dial keys that sit beside the pad.
const DIAL_EXTRA = ['plus'];

// The label of a key, and the modifiers it is pressed with.
//
// A key of the table has its own label. A chord shows the character it
// produces, so the user sees what will be typed.
//
// The text is the character the key makes, which is not the label: the
// label of a letter is its capital, but the key types the small letter
// unless the shift modifier is held.
//
// The plain option asks for the key itself instead of the chord it makes.
// A digit is a chord of "1" and the shift modifier, but a keyboard that
// shows the digits needs the digit, not the "!".
function describe(id, { shifted = false, plain = false } = {}) {
  const entry = KEYS[id] || DIAL_KEYS[id];
  if (!entry) return null;
  const isChord = Object.prototype.hasOwnProperty.call(SHIFTED, id);
  // A key that is shown plain is not a chord, so it carries no modifier and
  // types the digit rather than the symbol.
  const modifiers = ((isChord && !plain) || (shifted && /^[a-z]$/.test(id))) ? ['shift'] : [];
  let label = entry.label;
  let text = entry.text;
  if (isChord && plain) {
    label = id;
    text = id;
  } else if (isChord) {
    label = SHIFTED[id];
    text = SHIFTED[id];
  } else if (shifted && /^[a-z]$/.test(id)) {
    label = id.toUpperCase();
    text = id.toUpperCase();
  }
  return { id, label, text, modifiers, chord: isChord && !plain };
}

// The rows of the letter layer.
//
// The shift modifier is sticky: the page arms it, and the keyboard clears it
// after the letter is sent.
//
// The top row holds the digits, and it shows them plain. A digit is a chord
// of the digit and the shift modifier, so a shifted keyboard shows the
// symbols there, but an unshifted one shows the digits.
function letterRows({ shifted = false } = {}) {
  return LETTER_ROWS.map(row => row.map(id => describe(id, { shifted, plain: !shifted })).filter(Boolean));
}

// The rows of the symbol layer.
function symbolRows() {
  return SYMBOL_ROWS.map(row => row.map(id => describe(id)).filter(Boolean));
}

// The rows of the dial pad.
function dialRows() {
  return DIAL_ROWS.map(row => row.map(id => describe(id, { plain: true })).filter(Boolean));
}

// The whole dial pad, the grid and the keys beside it.
//
// The plus sign is not in the grid, because a phone pad has no plus in it,
// but it is a dial key and the page draws it next to the pad.
function dialKeys() {
  return [...DIAL_ROWS.flat(), ...DIAL_EXTRA].map(id => describe(id, { plain: true })).filter(Boolean);
}

// The rows of the number layer.
//
// A phone has no number layer of its own, but a desktop keyboard does, and a
// number is often typed on its own.
function numberRows() {
  return NUMBER_ROWS.map(row => row.map(id => describe(id, { plain: true })).filter(Boolean));
}

// The rows of the navigation layer.
//
// These are the keys that move the caret and the focus around, so they are
// kept together and away from the letters, which are pressed by accident.
function navigationRows() {
  return [NAVIGATION_ROW, EDITING_ROW].map(row => row.map(id => describe(id)).filter(Boolean));
}

// The rows of the function layer.
function functionRows() {
  return FUNCTION_ROWS.map(row => row.map(id => describe(id)).filter(Boolean));
}

// The rows of a layer.
//
// The layer names are the ones in LAYERS. An unknown layer falls back to the
// letter layer, so a bad name can never leave the user with no keys at all.
function rowsFor(layer, { symbols = false, shifted = false } = {}) {
  switch (layer) {
    case 'symbols': return symbolRows();
    case 'numbers': return numberRows();
    case 'navigation': return navigationRows();
    case 'functions': return functionRows();
    case 'letters': return letterRows({ shifted });
    default: return symbols ? symbolRows() : letterRows({ shifted });
  }
}

// The whole layout of a keyboard.
//
// The type is "text" for the keyboard and "dial" for the pad. The layer says
// which set of keys is open, and the symbols flag is the older way of asking
// for the symbol layer, so a caller that has not heard of layers still works.
function layout(type = 'text', { layer, symbols = false, shifted = false } = {}) {
  if (type === 'dial') return { type: 'dial', layer: 'dial', rows: dialRows() };
  const chosen = LAYERS.includes(layer) ? layer : (symbols ? 'symbols' : DEFAULT_LAYER);
  return {
    type: 'text',
    layer: chosen,
    rows: rowsFor(chosen, { symbols, shifted }),
  };
}

// The modifiers a key press carries.
//
// The shift modifier of a chord is added to whatever the page already holds,
// so a chord can be pressed together with another modifier.
function modifiersFor(id, held = []) {
  const entry = describe(id);
  const modifiers = [...held];
  for (const modifier of entry?.modifiers || []) {
    if (!modifiers.includes(modifier)) modifiers.push(modifier);
  }
  return modifiers;
}

module.exports = {
  DEFAULT_LAYER,
  DIAL_EXTRA,
  DIAL_ROWS,
  DIGITS,
  EDITING_ROW,
  FUNCTION_ROWS,
  LAYERS,
  LETTERS,
  LETTER_ROWS,
  NAVIGATION_ROW,
  NUMBER_ROWS,
  SHIFTED,
  SYMBOL_KEYS,
  SYMBOL_ROWS,
  describe,
  dialKeys,
  dialRows,
  functionRows,
  layout,
  letterRows,
  modifiersFor,
  navigationRows,
  numberRows,
  rowsFor,
  symbolRows,
};
