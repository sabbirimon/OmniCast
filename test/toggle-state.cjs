'use strict';

// The buttons that turn a feature on or off.
//
// A button that says "Desktop mode" but is actually on tells the user
// nothing, so every one of these buttons says whether it is pressed, both to
// a person (the accent colour) and to a screen reader (aria-pressed).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'src', 'ui', 'styles.css'), 'utf8');

test('the desktop mode button says whether it is on', () => {
  assert.ok(renderer.includes("' aria-pressed=\"' + (desktopSession ? 'true' : 'false') + '\">'"),
    'the desktop mode button has no pressed state');
});

test('the TalkBack button says whether it is on', () => {
  assert.ok(renderer.includes("' aria-pressed=\"' + (talkBackOn ? 'true' : 'false') + '\">'"),
    'the TalkBack button has no pressed state');
});

test('the USB input button says whether it is on', () => {
  assert.ok(renderer.includes("'\" aria-pressed=\"' + (state.otg ? 'true' : 'false') + '\">'"),
    'the USB input button has no pressed state');
});

test('every accent swatch says whether it is the chosen one', () => {
  // The chosen swatch was marked, but the others were left unmarked, so a
  // screen reader was told nothing about them.
  assert.ok(renderer.includes("swatch.setAttribute('aria-pressed', value === chosen ? 'true' : 'false')"),
    'the accent swatches do not all carry a pressed state');
});

test('a pressed button looks pressed', () => {
  // The state has to be visible as well as announced.
  assert.ok(styles.includes('.button.secondary[aria-pressed=true]'),
    'a pressed button has no style of its own');
});

test('an unchosen accent swatch is dimmed', () => {
  assert.ok(styles.includes('.theme-swatch[aria-pressed=false]'),
    'the swatches that are not chosen look the same as the one that is');
});

test('a tile that is off looks off', () => {
  assert.ok(styles.includes('.tile-button.is-off'),
    'the off tile has no style of its own');
});

test('the buttons that switch a feature on and off are all marked', () => {
  // Every button that carries a pressed state must have one, so a new
  // toggle is not added without it.
  const marked = renderer.match(/data-action="(desktopMode|talkBack)"/g) || [];
  assert.equal(marked.length, 3, 'the toggling buttons are: ' + marked.join(', '));
  // The USB input button picks its action when it is built, so it is marked
  // by that name rather than a literal.
  assert.ok(renderer.includes("(state.otg ? 'stopOtg' : 'otg')"),
    'the USB input button no longer says which way it is');
});
