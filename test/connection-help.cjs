'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  CONNECTION_STATES,
  connectionHelp,
  isConnectionProblem,
} = require('../src/connection-help.cjs');

test('every state Android reports has an answer', () => {
  for (const state of Object.keys(CONNECTION_STATES)) {
    const help = connectionHelp('The phone did not connect.', state);
    assert.equal(help.title, CONNECTION_STATES[state].title);
    assert.equal(help.solution, CONNECTION_STATES[state].solution);
    assert.ok(help.solution.length > 30, 'the answer for ' + state + ' is too short to be useful.');
  }
});

test('the state is matched without regard to capital letters', () => {
  assert.equal(connectionHelp('x', 'UNAUTHORIZED').title, CONNECTION_STATES.unauthorized.title);
  assert.equal(connectionHelp('x', 'Offline').title, CONNECTION_STATES.offline.title);
});

test('a known state wins over the text of the error', () => {
  const help = connectionHelp('connection refused', 'unauthorized');
  assert.equal(help.title, CONNECTION_STATES.unauthorized.title);
  assert.equal(help.state, 'unauthorized');
});

test('a refused connection is answered', () => {
  const help = connectionHelp('connection refused');
  assert.equal(help.kind, 'caution');
  assert.match(help.solution, /pair/i);
});

test('a timeout is answered', () => {
  const help = connectionHelp('adb: timed out');
  assert.equal(help.kind, 'caution');
  assert.match(help.solution, /same network/i);
});

test('an address that cannot be found is answered', () => {
  const help = connectionHelp('host is unknown');
  assert.equal(help.kind, 'caution');
  assert.match(help.solution, /pair/i);
});

test('a phone that is not found is answered', () => {
  const help = connectionHelp("error: device 'ABC123' not found");
  assert.equal(help.kind, 'caution');
  assert.match(help.solution, /cable/i);
});

test('a phone that went offline is answered', () => {
  const help = connectionHelp('error: device offline');
  assert.equal(help.kind, 'caution');
  assert.match(help.solution, /plug/i);
});

test('the ADB service failing is answered', () => {
  const help = connectionHelp('adb: cannot bind listener: address already in use');
  assert.equal(help.kind, 'caution');
  assert.match(help.solution, /close the other program/i);
});

test('an empty problem still has an answer', () => {
  const help = connectionHelp('');
  assert.equal(help.kind, 'caution');
  assert.match(help.title, /not connected/i);
  assert.ok(help.solution.length > 30);
});

test('a problem nothing matches falls back to a general answer', () => {
  const help = connectionHelp('the mirror engine said something odd');
  assert.equal(help.kind, 'error');
  assert.equal(help.detail, 'the mirror engine said something odd');
  assert.ok(help.solution.length > 30);
});

test('a message about the connection is recognised', () => {
  assert.equal(isConnectionProblem('The phone disconnected over USB.'), true);
  assert.equal(isConnectionProblem('adb: device offline'), true);
  assert.equal(isConnectionProblem('The mirror engine started.'), false);
  assert.equal(isConnectionProblem(''), false);
});

test('the answer never contains a serial, a path or a session id', () => {
  const answers = Object.values(CONNECTION_STATES).map((row) => row.solution).join(' ');
  assert.ok(!/\b[0-9a-f]{8,}\b/.test(answers), 'the answer holds something that looks like an identifier.');
  assert.ok(!/\/[A-Za-z]/.test(answers), 'the answer holds a path.');
});
