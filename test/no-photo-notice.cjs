'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');

test('the panel says that the phone is Using a device icon when it has no picture', () => {
  assert.ok(renderer.includes("phone.photo ? '' :"),
    'the panel says nothing about a phone that has no picture');
  assert.ok(/Using a device icon/i.test(renderer),
    'the panel does not say that the phone is Using a device icon');
});

test('the panel offers the picture of the model and a picture of the person\'s own', () => {
  // The note is written over several lines, so the whole of it is read.
  const start = renderer.indexOf('Using a device icon');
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
  assert.ok(renderer.includes("phone.photo ? '' : '<div class=\"device-photo-options\">"),
    'the note is shown for a phone that has a picture');
});
