'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  DEFAULT_LAYER,
  DIAL_ROWS,
  EDITING_ROW,
  FUNCTION_ROWS,
  LAYERS,
  LETTER_ROWS,
  NAVIGATION_ROW,
  NUMBER_ROWS,
  SHIFTED,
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
} = require('../src/virtual-keyboard.cjs');
const { DIAL_KEYS, KEYS } = require('../src/keymap.cjs');

const root = path.join(__dirname, '..');

// Every key of the letter layer, flattened.
function flat(rows) {
  return rows.flat().map(entry => entry.id);
}

test('the letter layer holds every letter and digit', () => {
  const ids = flat(letterRows());
  for (const letter of 'abcdefghijklmnopqrstuvwxyz') {
    assert.ok(ids.includes(letter), 'the letter ' + letter + ' is missing.');
  }
  for (const digit of '0123456789') {
    assert.ok(ids.includes(digit), 'the digit ' + digit + ' is missing.');
  }
});

test('no key appears twice in the letter layer', () => {
  const ids = flat(letterRows());
  assert.equal(new Set(ids).size, ids.length);
});

test('the letter layer does not carry a key that the table does not have', () => {
  for (const id of flat(letterRows())) {
    assert.ok(KEYS[id], 'the key ' + id + ' is not in the key table.');
  }
});

test('the layout is built from the key table and not typed out', () => {
  // The rows are the QWERTY order, so the table is the source of truth and
  // the layout cannot drift away from it.
  assert.deepEqual(LETTER_ROWS[1], 'qwertyuiop'.split(''));
  assert.deepEqual(LETTER_ROWS[2], 'asdfghjkl'.split(''));
  assert.deepEqual(LETTER_ROWS[3], 'zxcvbnm'.split(''));
});

test('the shift modifier makes a letter uppercase', () => {
  const rows = letterRows({ shifted: true });
  const a = rows.flat().find(entry => entry.id === 'a');
  assert.equal(a.label, 'A');
  assert.equal(a.text, 'A');
  assert.deepEqual(a.modifiers, ['shift']);
});

test('the text of a key is the character it types', () => {
  // The label of a letter is its capital, but the key types the small
  // letter unless the shift modifier is held.
  assert.equal(describe('a').label, 'A');
  assert.equal(describe('a').text, 'a');
  assert.equal(describe('space').text, ' ');
  assert.equal(describe('enter').text, undefined);
});

test('the text of a chord is the shifted character', () => {
  assert.equal(describe('1').text, '!');
  assert.equal(describe('slash').text, '?');
});

test('a shifted symbol is a chord and not a key of its own', () => {
  // Android makes "!" from the keycode of the digit and the shift bit of the
  // metaState, so the symbol is the digit key with the shift modifier held.
  const bang = describe('1');
  assert.equal(bang.label, '!');
  assert.deepEqual(bang.modifiers, ['shift']);
  assert.equal(bang.chord, true);
  assert.equal(KEYS['!'], undefined, 'the symbol has a key of its own.');
});

test('every shifted symbol has a base key in the table', () => {
  for (const [id, symbol] of Object.entries(SHIFTED)) {
    assert.ok(KEYS[id], 'the base key ' + id + ' is not in the key table.');
    assert.equal(describe(id).label, symbol);
    assert.deepEqual(describe(id).modifiers, ['shift']);
  }
});

test('the four symbols the old keyboard had are chords now', () => {
  // The old keyboard handed the whole string to "adb shell input text", so
  // it could type "!?@_". Sending single keys means they need a chord each.
  assert.equal(describe('1').label, '!');
  assert.equal(describe('2').label, '@');
  assert.equal(describe('slash').label, '?');
  assert.equal(describe('minus').label, '_');
});

test('the symbol layer swaps the letters for the symbols', () => {
  const letters = flat(letterRows());
  const symbols = flat(symbolRows());
  assert.equal(symbols.includes('q'), false, 'the symbol layer still has a letter.');
  const labels = symbolRows().flat().map(entry => entry.label);
  assert.ok(labels.includes('!'), 'the symbol layer is missing the exclamation mark.');
  assert.ok(labels.includes('?'), 'the symbol layer is missing the question mark.');
  assert.ok(letters.includes('q'), 'the letter layer is missing a letter.');
});

test('the symbol layer holds no key twice', () => {
  const ids = flat(symbolRows());
  assert.equal(new Set(ids).size, ids.length);
});

test('the symbol layer holds no key that the table does not have', () => {
  for (const id of flat(symbolRows())) {
    assert.ok(KEYS[id], 'the key ' + id + ' is not in the key table.');
  }
});

test('the symbol rows keep the order of the table', () => {
  assert.deepEqual(SYMBOL_ROWS[0], ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
  assert.deepEqual(SYMBOL_ROWS[3], ['comma', 'period', 'slash']);
});

test('the dial pad holds the thirteen dial keys', () => {
  // The grid holds twelve and the plus sign sits beside it, so the pad
  // offers every dial key of the table.
  const ids = flat(dialRows());
  assert.equal(ids.length, 12);
  assert.deepEqual(ids, ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'star', '0', 'pound']);
  for (const id of ids) {
    assert.ok(DIAL_KEYS[id], 'the dial key ' + id + ' is not in the dial table.');
  }
});

test('the whole pad holds every dial key of the table', () => {
  const ids = dialKeys().map(entry => entry.id);
  assert.equal(ids.length, 13);
  assert.ok(ids.includes('plus'), 'the plus sign is missing from the pad.');
  for (const id of Object.keys(DIAL_KEYS)) {
    assert.ok(ids.includes(id), 'the dial key ' + id + ' is missing from the pad.');
  }
});

test('the dial pad is three keys wide and four rows deep', () => {
  const rows = dialRows();
  assert.equal(rows.length, 4);
  for (const row of rows) assert.equal(row.length, 3);
});

test('the star, the pound and the plus have no HID usage', () => {
  // A key with no HID usage cannot go through the UHID keyboard, so it falls
  // back to an injected keycode. There are exactly three of them.
  const without = Object.keys(DIAL_KEYS).filter(id => !DIAL_KEYS[id].hid);
  assert.deepEqual(without.sort(), ['plus', 'pound', 'star']);
});

test('the layout asks for the dial pad by its type', () => {
  assert.equal(layout('dial').type, 'dial');
  assert.equal(layout('text').type, 'text');
  assert.equal(layout().type, 'text');
});

test('the layout follows the symbol flag', () => {
  const symbols = layout('text', { symbols: true });
  assert.ok(symbols.rows.flat().some(entry => entry.label === '!'), 'the symbol layer is missing.');
  assert.equal(symbols.rows.flat().some(entry => entry.id === 'q'), false, 'the symbol layer still has a letter.');
  const letters = layout('text', { symbols: false });
  assert.ok(letters.rows.flat().some(entry => entry.id === 'q'), 'the letter layer is missing.');
});

test('a key that is not in the table has no description', () => {
  assert.equal(describe('nope'), null);
  assert.equal(describe(''), null);
});

test('a chord adds the shift to the modifiers already held', () => {
  assert.deepEqual(modifiersFor('1'), ['shift']);
  assert.deepEqual(modifiersFor('1', ['ctrl']), ['ctrl', 'shift']);
  assert.deepEqual(modifiersFor('a'), []);
  assert.deepEqual(modifiersFor('a', ['alt']), ['alt']);
});

test('a modifier is not added twice', () => {
  assert.deepEqual(modifiersFor('1', ['shift']), ['shift']);
});

test('the keyboard is drawn from the layout of the main process', () => {
  // The page has no key table of its own, so the layout always comes from
  // the same table the native client uses.
  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /omni\.virtualKeyboardLayout\(/, 'the page does not ask for the layout.');
  assert.match(renderer, /omni\.virtualKey\(/, 'the page does not send the keys.');
});

test('the page sends the modifiers of a key', () => {
  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /data-modifiers/, 'the page does not carry the modifiers.');
  assert.match(renderer, /dataset\.modifiers/, 'the page does not read the modifiers.');
});

test('the sticky shift is cleared after a letter', () => {
  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /virtualShift = false/, 'the shift is never cleared.');
});

test('the keys go through the relay and fall back to the ADB path', () => {
  const main = fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8');
  assert.match(main, /relay\.sendKey\(/, 'the relay path is missing.');
  assert.match(main, /input keyevent/, 'the ADB fallback is missing.');
  assert.match(main, /if \(relay\?\.connected\)/, 'the relay path is not chosen.');
});

test('a key that is not in the table is refused', () => {
  const main = fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8');
  assert.match(main, /Unknown key\./, 'an unknown key is not refused.');
});

test('the dial pad rows are the ones the module builds', () => {
  assert.deepEqual(DIAL_ROWS, [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['star', '0', 'pound']]);
});

// The layers of the full keyboard.
//
// The key table already holds every key a desktop keyboard needs, so the
// layers are made of keys that exist rather than new ones.

test('the keyboard has a layer for every set of keys', () => {
  assert.deepEqual(LAYERS, ['letters', 'symbols', 'numbers', 'navigation', 'functions']);
  assert.equal(DEFAULT_LAYER, 'letters');
});

test('every layer has a row of keys that the table knows', () => {
  for (const layer of LAYERS) {
    const ids = flat(rowsFor(layer));
    assert.ok(ids.length, 'the layer ' + layer + ' is empty.');
    for (const id of ids) {
      assert.ok(KEYS[id], 'the key ' + id + ' is not in the key table.');
    }
  }
});

test('no layer holds a key twice', () => {
  for (const layer of LAYERS) {
    const ids = flat(rowsFor(layer));
    assert.equal(new Set(ids).size, ids.length, 'the layer ' + layer + ' repeats a key.');
  }
});

test('the number layer holds the ten digits alone', () => {
  // A number is often typed on its own, so the letters in the way would only
  // be pressed by accident.
  const ids = flat(numberRows());
  assert.deepEqual(ids.slice().sort(), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
  assert.equal(numberRows().length, 4);
});

test('the number layer shows the digits and not the symbols', () => {
  // A digit is a chord of the digit and the shift modifier, so a keyboard
  // that shows the digits must not carry the modifier with them.
  const one = numberRows().flat().find(entry => entry.id === '1');
  assert.equal(one.label, '1');
  assert.equal(one.text, '1');
  assert.deepEqual(one.modifiers, []);
  assert.equal(one.chord, false);
});

test('the top row of the letter layer shows the digits', () => {
  // The keyboard has a row of digits above the letters, and it shows them
  // plain. The symbols live in the symbol layer.
  const top = letterRows()[0];
  assert.deepEqual(top.map(entry => entry.label), ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
  for (const entry of top) {
    assert.deepEqual(entry.modifiers, [], 'the digit ' + entry.id + ' carries the shift modifier.');
  }
});

test('the shifted letter layer shows the symbols above the letters', () => {
  // The shift turns the digits into their symbols, and the symbol carries
  // the modifier with it.
  const top = letterRows({ shifted: true })[0];
  assert.deepEqual(top.map(entry => entry.label), ['!', '@', '#', '$', '%', '^', '&', '*', '(', ')']);
  for (const entry of top) {
    assert.deepEqual(entry.modifiers, ['shift'], 'the symbol ' + entry.label + ' carries no modifier.');
  }
});

test('a plain key is not a chord', () => {
  assert.equal(describe('1', { plain: true }).chord, false);
  assert.equal(describe('1', { plain: true }).label, '1');
  assert.equal(describe('1').chord, true);
  assert.equal(describe('1').label, '!');
});

test('the number layer rows are the ones the module builds', () => {
  assert.deepEqual(NUMBER_ROWS, [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['0']]);
});

test('the navigation layer holds the keys that move the caret', () => {
  const ids = flat(navigationRows());
  for (const id of ['tab', 'escape', 'left', 'down', 'up', 'right']) {
    assert.ok(ids.includes(id), 'the key ' + id + ' is missing from the navigation layer.');
  }
  for (const id of ['home', 'end', 'pageUp', 'pageDown', 'delete']) {
    assert.ok(ids.includes(id), 'the key ' + id + ' is missing from the navigation layer.');
  }
});

test('the navigation layer is two rows, one for moving and one for editing', () => {
  assert.deepEqual(NAVIGATION_ROW, ['tab', 'escape', 'left', 'down', 'up', 'right']);
  assert.deepEqual(EDITING_ROW, ['home', 'end', 'pageUp', 'pageDown', 'delete']);
  assert.equal(navigationRows().length, 2);
});

test('the function layer holds the twelve function keys', () => {
  const ids = flat(functionRows());
  assert.equal(ids.length, 12);
  for (let n = 1; n <= 12; n++) {
    assert.ok(ids.includes('f' + n), 'the key f' + n + ' is missing from the function layer.');
  }
});

test('the function keys sit in the order they sit on a keyboard', () => {
  assert.deepEqual(FUNCTION_ROWS, [
    ['f1', 'f2', 'f3', 'f4'],
    ['f5', 'f6', 'f7', 'f8'],
    ['f9', 'f10', 'f11', 'f12'],
  ]);
});

test('the layout names the layer it is showing', () => {
  assert.equal(layout('text').layer, 'letters');
  assert.equal(layout('text', { layer: 'numbers' }).layer, 'numbers');
  assert.equal(layout('text', { layer: 'functions' }).layer, 'functions');
});

test('the layout shows the rows of the layer it names', () => {
  const numbers = layout('text', { layer: 'numbers' });
  assert.ok(numbers.rows.flat().some(entry => entry.id === '7'), 'the number layer is missing.');
  assert.equal(numbers.rows.flat().some(entry => entry.id === 'q'), false, 'the number layer has a letter.');
});

test('the symbol flag still opens the symbol layer', () => {
  // The flag is the older way of asking, so a caller that has not heard of
  // layers still gets what it asks for.
  const symbols = layout('text', { symbols: true });
  assert.equal(symbols.layer, 'symbols');
  assert.ok(symbols.rows.flat().some(entry => entry.label === '!'), 'the symbol layer is missing.');
});

test('a layer that is not known falls back to the letter layer', () => {
  // A bad name must never leave the user with no keys at all.
  const fallback = layout('text', { layer: 'nope' });
  assert.equal(fallback.layer, 'letters');
  assert.ok(fallback.rows.flat().some(entry => entry.id === 'q'), 'the letter layer is missing.');
});

test('the dial pad has no layer', () => {
  assert.equal(layout('dial', { layer: 'numbers' }).type, 'dial');
  assert.equal(layout('dial', { layer: 'numbers' }).layer, 'dial');
});

test('the page offers the layers the module knows', () => {
  // The page cannot require() the module, so the list is published and the
  // switcher is built from it: the two can never disagree.
  const main = fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8');
  assert.match(main, /virtualLayers: KEYBOARD_LAYERS/, 'the layers are not published.');
  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /state\.virtualLayers/, 'the page does not read the published layers.');
  assert.match(renderer, /data-virtual-layer/, 'the page has no layer switcher.');
});

test('the page asks for the layer it is showing', () => {
  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /layer: virtualLayer/, 'the page does not ask for the layer.');
});

test('the layer switcher says which layer is open', () => {
  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /aria-pressed="\' \+ \(virtualLayer === name/, 'the switcher does not say which layer is open.');
});
