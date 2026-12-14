'use strict';

// The external display dialog.
//
// The three sources are three cards, each with its own controls. The old
// dialog had one dropdown for the source and one set of buttons below it, so
// the sound box was read for a source that could not use it and the buttons
// changed their meaning when the source changed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(root, 'src', 'ui', 'external-display-ui.js'), 'utf8');

const dialog = html.slice(html.indexOf('<dialog id="external-display"'), html.indexOf('</dialog>', html.indexOf('<dialog id="external-display"')));

test('the dialog has one card for each source', () => {
  for (const name of ['phone', 'virtual', 'wired']) {
    assert.ok(dialog.includes('data-source-card="' + name + '"'),
      'there is no card for the ' + name + ' source');
  }
});

test('the old dropdown of the source is gone', () => {
  // The cards replace it, and a dropdown left behind would be a second way
  // of saying the same thing.
  assert.ok(!dialog.includes('id="external-source"'),
    'the old dropdown of the source is still there');
  assert.ok(!dialog.includes('<select id="external-source"'),
    'the old dropdown of the source is still there');
});

test('the sound box belongs to the phone source only', () => {
  const phone = dialog.slice(dialog.indexOf('data-source-card="phone"'), dialog.indexOf('data-source-card="virtual"'));
  assert.ok(phone.includes('id="external-sound"'),
    'the phone source has no sound box');
  const virtual = dialog.slice(dialog.indexOf('data-source-card="virtual"'), dialog.indexOf('data-source-card="wired"'));
  assert.ok(!virtual.includes('id="external-sound"'),
    'the sound box is in the second screen card');
  const wired = dialog.slice(dialog.indexOf('data-source-card="wired"'));
  assert.ok(!wired.includes('id="external-sound"'),
    'the sound box is in the wired display card');
});

test('every card has its own capture buttons', () => {
  // A card that borrows the buttons of another one cannot work on its own.
  for (const name of ['phone', 'virtual', 'wired']) {
    const start = dialog.indexOf('data-source-card="' + name + '"');
    const next = dialog.indexOf('data-source-card="', start + 10);
    const card = dialog.slice(start, next > 0 ? next : dialog.length);
    assert.ok(card.includes('data-source-action="view"'),
      'the ' + name + ' card has no view button');
    assert.ok(card.includes('data-source-action="record"'),
      'the ' + name + ' card has no record button');
  }
});

test('the sound is asked about only for the phone source', () => {
  // The wired display plays its own audio and the second screen carries the
  // phone's audio with the picture, so neither is given the phone's own
  // capture setting.
  assert.ok(script.includes('...(wired || virtual ? {} : { audio:'),
    'the sound is still asked about for every source');
});

test('only the card of the chosen source is shown', () => {
  assert.ok(script.includes('item.hidden = item.dataset.sourceCard !== source()'),
    'the cards are not hidden by the chosen source');
});

test('the dialog is opened on the phone source', () => {
  assert.ok(script.includes("radio.checked = radio.value === 'phone'"),
    'the dialog does not start on the phone source');
});

test('the wired display list is hidden until the phone has said what it has', () => {
  assert.ok(script.includes("$('external-choice').hidden = !wired || !displays.length"),
    'the list of wired displays is shown before there is anything in it');
});
