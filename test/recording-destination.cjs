'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const path = require('node:path');

const { defaults, normalizePreferences } = require('../src/preferences.cjs');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');

test('the recording destination has a default and is remembered', () => {
  assert.equal(defaults.recordingDestination, '', 'the recording destination has no default.');
  assert.equal(normalizePreferences({}).recordingDestination, '', 'the default is not an empty folder.');
  assert.equal(normalizePreferences({ recordingDestination: '/tmp/recordings' }).recordingDestination,
    '/tmp/recordings', 'the chosen folder was not kept.');
  assert.equal(normalizePreferences({ recordingDestination: '  /tmp/recordings  ' }).recordingDestination,
    '/tmp/recordings', 'the folder was not trimmed.');
  assert.equal(normalizePreferences({ recordingDestination: 42 }).recordingDestination,
    '', 'a folder that is not a path was kept.');
});

test('a recording with a destination does not ask for a file', () => {
  // The chooser is only opened when there is no folder. The order of the
  // two matters: the folder is used first, so a recording session never
  // blocks on a dialog.
  const body = main.match(/async function chooseRecording\(phone, audioOnly, source\) \{([\s\S]*?)\n\}/);
  assert.ok(body, 'the recording chooser was not found.');
  const code = body[1];
  const destinationAt = code.indexOf('settings.recordingDestination');
  const dialogAt = code.indexOf('showSaveDialog');
  assert.ok(destinationAt >= 0, 'the recording folder is not used.');
  assert.ok(dialogAt >= 0, 'the file chooser is missing.');
  assert.ok(destinationAt < dialogAt, 'the file chooser is opened before the folder is used.');
});

test('a recording without a destination asks for a file', () => {
  // The chooser is still there, so nothing is lost when the user never
  // chooses a folder.
  const body = main.match(/async function chooseRecording\(phone, audioOnly, source\) \{([\s\S]*?)\n\}/);
  assert.ok(body[1].includes('if (file.canceled || !file.filePath) return null;'),
    'the chooser no longer lets the user cancel.');
});

test('the name of a recording says what was recorded', () => {
  // A folder of recordings has to be readable without opening every file,
  // so a screen recording and a camera recording cannot be told apart.
  const body = main.match(/async function chooseRecording\(phone, audioOnly, source\) \{([\s\S]*?)\n\}/);
  const code = body[1];
  for (const [source, kind] of [['camera', 'camera'], ['cameraAudio', 'camera-audio'],
    ['microphone', 'microphone'], ['screen', 'screen']]) {
    assert.ok(code.includes("'" + kind + "'"), 'the ' + source + ' recording is not named.');
  }
});

test('the recording destination has its own channels', () => {
  assert.ok(main.includes("handle('recording-destination'"), 'the chooser channel is missing.');
  assert.ok(main.includes("handle('recording-destination-current'"), 'the current folder channel is missing.');
  assert.ok(preload.includes('recordingDestination:'), 'the page cannot open the chooser.');
  assert.ok(preload.includes('recordingDestinationCurrent:'), 'the page cannot read the folder.');
});

test('the page shows the recording folder', () => {
  assert.ok(renderer.includes('id="recording-folder"'), 'the folder is not shown.');
  assert.ok(renderer.includes("id=\"recording-destination\""), 'the button that changes the folder is missing.');
  assert.ok(renderer.includes('recordingDestinationCurrent'), 'the page does not read the folder.');
  assert.ok(renderer.includes('showRecordingDestination'), 'the folder is never shown.');
});

test('the recording folder is not shown in a way that breaks the layout', () => {
  // The full path goes in the title of the field, and only the name of the
  // folder is written on the page, so a long path does not break the card.
  assert.ok(renderer.includes('field.title = recordingDirectory'), 'the full path is not in the title.');
});

test('the recording destination is not written to a log', () => {
  // The destination is a path on this computer. It is a setting, so it is
  // kept in the preferences file, but the path must not reach the event
  // log, which the user may share when they report a problem.
  const lines = main.split('\n');
  lines.forEach((line, at) => {
    if (!/\blog\(/.test(line)) return;
    assert.equal(/recordingDestination/.test(line), false,
      'the recording folder is written to the log at line ' + (at + 1) + '.');
  });
});
