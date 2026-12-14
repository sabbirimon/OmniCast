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
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');

test('no download folder is chosen to begin with', () => {
  assert.equal(defaults.downloadDestination, '');
  assert.equal(normalizePreferences({}).downloadDestination, '');
});

test('the chosen download folder is kept', () => {
  assert.equal(normalizePreferences({ downloadDestination: '/Users/me/Videos' }).downloadDestination,
    '/Users/me/Videos');
});

test('a folder that is not text is not kept', () => {
  assert.equal(normalizePreferences({ downloadDestination: 42 }).downloadDestination, '');
  assert.equal(normalizePreferences({ downloadDestination: null }).downloadDestination, '');
});

test('the folder is trimmed', () => {
  assert.equal(normalizePreferences({ downloadDestination: '  /Users/me/Videos  ' }).downloadDestination,
    '/Users/me/Videos');
});

test('the folder chooser opens the system folder by default', () => {
  assert.ok(main.includes("defaultPath: settings.downloadDestination || app.getPath('downloads')"),
    'The chooser does not start in the folder of the system.');
});

test('the chosen folder is remembered', () => {
  assert.ok(main.includes("saveSettings({ downloadDestination: directory })"),
    'The chosen folder is not remembered.');
});

test('a download always goes to the folder that is in use', () => {
  assert.ok(main.includes("job?.directory || settings.downloadDestination"),
    'The folder in use is not applied to the download.');
});

test('the page shows the folder and a button to change it', () => {
  assert.ok(html.includes('id="download-destination"'), 'There is no button to choose a folder.');
  assert.ok(html.includes('id="download-folder"'), 'The folder is not shown.');
  assert.ok(html.includes('id="download-folder-label"'), 'The field has no label.');
});

test('the page reads the folder that was remembered', () => {
  assert.ok(renderer.includes('downloadDestinationCurrent'), 'The remembered folder is not read.');
  assert.ok(renderer.includes('showDownloadDestination'), 'The folder is not shown.');
});

test('the chooser is reachable from the page', () => {
  assert.ok(preload.includes('downloadDestination:'), 'The chooser is not offered to the page.');
  assert.ok(renderer.includes("$('download-destination').onclick"),
    'The button does not open the chooser.');
});

test('the folder is not typed in by hand any more', () => {
  assert.ok(!renderer.includes("$('download-folder').value"),
    'The folder is still read as a typed-in value.');
});
