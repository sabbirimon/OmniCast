'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const {
  DEFAULT_SIZE,
  DESKTOP_SIZES,
  MAXIMUM,
  MINIMUM,
  isUsable,
  options,
} = require('../src/desktop-sizes.cjs');

// The desktop mode of the phone is a virtual display, and the size of that
// display is the size of the desktop the user sees. The list of sizes lives
// in one place, and the page reads it from the main process, so the page and
// the phone can never disagree about what is on offer.

test('the sizes include a 2K and a 4K desktop', () => {
  const values = DESKTOP_SIZES.map((size) => size.value);
  assert.ok(values.includes('2560x1440'), 'there is no 2K size');
  assert.ok(values.includes('3840x2160'), 'there is no 4K size');
  assert.deepEqual(options().sizes.find((size) => size.value === '3840x2160').label, '3840 × 2160');
});

test('every size the page offers is one the phone accepts', () => {
  for (const size of DESKTOP_SIZES) {
    assert.ok(isUsable(size.value), size.value + ' is offered but cannot be used.');
    const [width, height] = size.value.split('x').map(Number);
    assert.ok(width >= MINIMUM && width <= MAXIMUM, size.value + ' is outside the bounds.');
    assert.ok(height >= MINIMUM && height <= MAXIMUM, size.value + ' is outside the bounds.');
  }
});

test('a size that is not a size is refused', () => {
  assert.equal(isUsable('1280x800'), true);
  assert.equal(isUsable('nonsense'), false);
  assert.equal(isUsable('1280'), false);
  assert.equal(isUsable(''), false);
  assert.equal(isUsable(undefined), false);
  assert.equal(isUsable('1280x8000'), false, 'the phone refuses a width of four digits and more.');
});

test('a size outside the bounds is refused, because the phone refuses it too', () => {
  assert.equal(isUsable('200x800'), false, 'too small.');
  assert.equal(isUsable('5000x800'), false, 'too big.');
});

test('the default size is one of the sizes', () => {
  assert.ok(DESKTOP_SIZES.some((size) => size.value === DEFAULT_SIZE));
  assert.equal(options().default, DEFAULT_SIZE);
});

test('the page is given the sizes with a name for each one', () => {
  const published = options();
  assert.equal(published.sizes.length, DESKTOP_SIZES.length);
  for (const size of published.sizes) {
    assert.ok(size.value && size.label && size.name, 'a size is missing a part.');
  }
});
