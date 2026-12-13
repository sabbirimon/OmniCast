'use strict';

// The note that says a phone is drawn without a picture.
//
// Some phones have no picture that may be shown. The Redmi Note 13, for
// example, is not on Wikimedia Commons and has no picture on Wikidata, so
// the app draws it as a plain phone. The person saw a phone with no picture
// and no word about why, and the picture of the same phone in the sidebar
// looked like a mistake.
//
// The panel says why, and it offers the two ways of getting a picture: the
// picture of the model, and a picture of the person's own choosing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');

test('the panel says that the phone is drawn as a phone when it has no picture', () => {
  assert.ok(renderer.includes("phone.photo ? '' :"),
    'the panel says nothing about a phone that has no picture');
  assert.ok(/drawn as a phone/i.test(renderer),
    'the panel does not say that the phone is drawn as a phone');
});

test('the panel offers the picture of the model and a picture of the person\'s own', () => {
  // The note is written over several lines, so the whole of it is read.
  const start = renderer.indexOf('drawn as a phone');
  assert.ok(start > 0, 'the note about the missing picture is gone');
  const note = renderer.slice(start, start + 700);
  assert.ok(note.includes('data-action="productPhoto"'),
    'the note does not offer the picture of the model');
  assert.ok(note.includes('data-action="localPhoto"'),
    'the note does not offer a picture of the person\'s own choosing');
});

test('the note is not shown for a phone that has a picture', () => {
  // The note is written only when the phone has no picture, so a phone with
  // one is not told about a picture it does not need.
  assert.ok(renderer.includes("phone.photo ? '' : '<p class=\"capture-note\">"),
    'the note is shown for a phone that has a picture');
});
