'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const { normalizePreferences, defaults } = require('../src/preferences.cjs');

const root = path.resolve(__dirname, '..');

test('the auto pull settings are off by default', () => {
  const settings = normalizePreferences({});
  assert.strictEqual(settings.autoPull.enabled, false);
  assert.strictEqual(settings.autoPull.folder, 'Download');
  assert.strictEqual(settings.autoPull.destination, '');
});

test('the auto pull settings survive a round trip through the preferences', () => {
  const settings = normalizePreferences({
    autoPull: { enabled: true, folder: 'Movies', destination: '/tmp/pulled', intervalSeconds: 60 },
  });
  assert.strictEqual(settings.autoPull.enabled, true);
  assert.strictEqual(settings.autoPull.folder, 'Movies');
  assert.strictEqual(settings.autoPull.destination, '/tmp/pulled');
  assert.strictEqual(settings.autoPull.intervalSeconds, 60);
});

test('a folder the phone does not have is not kept', () => {
  const settings = normalizePreferences({ autoPull: { folder: '/etc' } });
  assert.strictEqual(settings.autoPull.folder, 'Download');
});

test('the defaults block carries the auto pull settings', () => {
  assert.ok(defaults.autoPull);
  assert.strictEqual(defaults.autoPull.enabled, false);
});

test('an old preferences file without the auto pull settings still reads', () => {
  const settings = normalizePreferences({ size: '1080', fps: '60' });
  assert.strictEqual(settings.autoPull.folder, 'Download');
  assert.strictEqual(settings.autoPull.enabled, false);
});

test('the settings of the auto pull do not disturb the other settings', () => {
  const settings = normalizePreferences({
    size: '1080',
    autoPull: { enabled: true, folder: 'Music' },
  });
  assert.strictEqual(settings.size, '1080');
  assert.strictEqual(settings.autoPull.enabled, true);
  assert.strictEqual(settings.autoPull.folder, 'Music');
});

test('the page asks the main process for the auto pull channels', () => {
  const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
  assert.ok(preload.includes("autoPullCheck"));
  assert.ok(preload.includes("autoPullDestination"));
  assert.ok(preload.includes("autoPullReveal"));
});

test('the main process answers the auto pull channels', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes("handle('auto-pull-check'"));
  assert.ok(main.includes("handle('auto-pull-destination'"));
  assert.ok(main.includes("handle('auto-pull-reveal'"));
});

test('the page shows the files that arrived on the phone', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes('renderAutoPull'));
  assert.ok(renderer.includes('autoPullCheck'));
  assert.ok(renderer.includes('autoPullFolder'));
});

test('the snapshot publishes the settings the page shows', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  // The page says how often the phone is checked. If the interval is not in
  // the snapshot, the page says "every undefined seconds".
  assert.ok(/intervalSeconds:\s*settings\.autoPull\?\.intervalSeconds/.test(main));
  // The page lists the files of the last arrival. The entry carries them
  // under "files", so the page must read that name.
  assert.ok(renderer_reads('files'));
});

function renderer_reads(name) {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  return renderer.includes('last.' + name);
}
