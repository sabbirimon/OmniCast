'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { mirrorArgs } = require('../src/devices.cjs');
const args = options => mirrorArgs('phone', 'Test', options);

test('mouse modes preserve the other buttons and Shift shortcuts', () => {
  assert.ok(args({ rightClick: 'panels' }).includes('--mouse-bind=nhsn:++++'));
  assert.ok(args({ mouse: 'physical', rightClick: 'forward' }).includes('--mouse-bind=++++:bhsn'));
  assert.ok(!args({ rightClick: 'invalid' }).some(arg => arg.startsWith('--mouse-bind')));
});

test('text, raw keys and touch modes only apply to controlled mirrors', () => {
  const options = { keyboard: 'text', mouse: 'touch', rightClick: 'home' };
  assert.ok(args(options).includes('--prefer-text'));
  assert.ok(args(options).includes('--no-mouse-hover'));
  assert.ok(args({ keyboard: 'raw' }).includes('--raw-key-events'));
  const view = args({ ...options, viewOnly: true });
  assert.ok(view.includes('--no-control'));
  assert.ok(!view.some(arg => /mouse-bind|prefer-text|mouse-hover/.test(arg)));
});
