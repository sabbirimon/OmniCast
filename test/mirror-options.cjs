'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { mirrorArgs } = require('../src/devices.cjs');
const { normalizePreferences } = require('../src/preferences.cjs');

const root = path.join(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');

// The keys the Mirror & record panel sends when a mirror starts.
function mirrorDefaultKeys() {
  const match = /const mirrorDefaults = \{([\s\S]*?)\};/.exec(renderer);
  assert.ok(match, 'mirrorDefaults was not found in renderer.js');
  return [...match[1].matchAll(/(\w+)\s*:/g)].map(found => found[1]);
}

// Every video setting the engine reads. If one of these is missing from the
// list the panel sends, the mirror runs at whatever the saved defaults happen
// to be and the control in Settings has no effect on it.
const VIDEO_KEYS = ['size', 'fps', 'bitRate', 'codec', 'decoder'];

test('the mirror panel sends every video setting the engine reads', () => {
  const keys = mirrorDefaultKeys();
  for (const key of VIDEO_KEYS) {
    assert.ok(keys.includes(key), `${key} is not sent when a mirror starts, so the engine never sees it`);
  }
});

test('each video setting the panel sends becomes a real engine flag', () => {
  const chosen = { size: '1080', fps: '30', bitRate: '12', codec: 'h265', decoder: 'software' };
  const args = mirrorArgs('SERIAL', 'title', { audio: 'off', audioRoute: 'device', ...chosen });
  assert.ok(args.includes('--max-size=1080'));
  assert.ok(args.includes('--max-fps=30'));
  assert.ok(args.includes('--video-codec=h265'));
  assert.ok(args.includes('--video-bit-rate=12M'));
  assert.ok(args.includes('--hwdec=disabled'));
});

test('the panel offers a control for every video setting it sends', () => {
  // A key that is sent but has no dropdown is a setting the person cannot
  // change from the panel, which is the fault this test exists to catch.
  for (const key of VIDEO_KEYS) {
    assert.match(renderer, new RegExp(`selectElement\\('[^']+', '${key}'`),
      `${key} is sent but the Mirror & record panel offers no control for it`);
  }
});

test('an automatic frame rate means no frame limit is passed at all', () => {
  // "Automatic" has to mean "let the phone decide", not "limit to zero".
  const args = mirrorArgs('SERIAL', 'title', { audio: 'off', audioRoute: 'device', fps: '0' });
  assert.ok(!args.some(arg => arg.startsWith('--max-fps')),
    'an automatic frame rate must not become --max-fps=0');
});

test('original resolution means no size limit is passed at all', () => {
  const args = mirrorArgs('SERIAL', 'title', { audio: 'off', audioRoute: 'device', size: '0' });
  assert.ok(!args.some(arg => arg.startsWith('--max-size')),
    'original resolution must not become --max-size=0');
});

test('the video settings survive the trip through the main process', () => {
  // The main process rebuilds the options from the saved settings and the
  // request, so a key dropped by the normalizer would be lost here.
  const round = normalizePreferences({ fps: '30', bitRate: '12', codec: 'h265', decoder: 'software', size: '1080' });
  assert.equal(String(round.fps), '30');
  assert.equal(String(round.bitRate), '12');
  assert.equal(round.codec, 'h265');
  assert.equal(round.decoder, 'software');
  assert.equal(round.size, '1080');
});

test('a value the panel cannot offer is replaced rather than passed to the engine', () => {
  // The engine refuses to start on an unknown codec, so a bad value must not
  // reach it.
  const round = normalizePreferences({ codec: 'not-a-codec', fps: '9999' });
  assert.equal(round.codec, 'h264');
  assert.notEqual(String(round.fps), '9999');
  const args = mirrorArgs('SERIAL', 'title', { audio: 'off', audioRoute: 'device', ...round });
  assert.ok(args.includes('--video-codec=h264'));
});
