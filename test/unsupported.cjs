'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { UnsupportedError, kindFor, unsupported } = require('../src/unsupported.cjs');

test('a function the phone does not have is a caution, not a failure', () => {
  const failure = unsupported('This phone does not have that control.', 'Unknown command: tile');
  assert.equal(failure.name, 'UnsupportedError');
  assert.equal(failure.message, 'This phone does not have that control.');
  assert.equal(failure.detail, 'Unknown command: tile');
  assert.equal(kindFor(failure), 'caution');
});

test('something that broke is an error', () => {
  assert.equal(kindFor(new Error('The mirror engine exited.')), 'error');
  assert.equal(kindFor(new TypeError('x is not a function')), 'error');
  assert.equal(kindFor(undefined), 'error');
});

test('a failure without a detail line still carries the kind', () => {
  const failure = unsupported('This phone is older than Android 10, so it has no desktop mode.');
  assert.equal(failure.detail, '');
  assert.equal(kindFor(failure), 'caution');
});

test('the error is a real Error, so the usual catch works', () => {
  const failure = unsupported('No gamepad.');
  assert.ok(failure instanceof Error);
  assert.throws(() => { throw failure; }, /No gamepad/);
});

test('a plain Error is never mistaken for an unsupported one', () => {
  const failure = new Error('The phone refused that change.');
  assert.equal(failure.name, 'Error');
  assert.notEqual(failure.name, 'UnsupportedError');
  assert.equal(kindFor(failure), 'error');
});

test('the class can be constructed directly as well', () => {
  const failure = new UnsupportedError('No gamepad.', 'the detail');
  assert.equal(failure.detail, 'the detail');
  assert.equal(kindFor(failure), 'caution');
});

test('no module leaks a serial or an identifier into an unsupported message', () => {
  const source = require('node:fs').readFileSync(require.resolve('../src/unsupported.cjs'), 'utf8');
  assert(!/serial|imei|\bimei\b|mac address|uuid/i.test(source.replace(/\/\/.*$/gm, '')));
});
