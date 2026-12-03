'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { parseExternalDisplays, selectedExternalDisplay, listExternalDisplays } = require('../src/external-displays.cjs');
const { mirrorArgs } = require('../src/devices.cjs');

function info(name, type, id) {
  return 'DisplayInfo{"' + name + '", displayId ' + id + ', real 1920 x 1080, state ON, type ' + type + ', uniqueId "local:' + id + '"}';
}
test('uses logical IDs and excludes internal, Wi-Fi, virtual and invalid displays', () => {
  const raw = [
    'Displays:',
    '  Display id 0: ' + info('Built-in Screen', 'INTERNAL', 0),
    '  Display id 1: ' + info('HDMI cast', 'WIFI', 1),
    '  Display id 2: ' + info('Simulated HDMI', 'VIRTUAL', 2),
    '  Display id 3: ' + info('Office', 'EXTERNAL', 3),
    '  Display id 4: ' + info('Old TV', 'HDMI', 4) + ', isValid=false',
  ].join('\n');
  const [display] = parseExternalDisplays(raw);
  assert.deepEqual(parseExternalDisplays(raw), [{id: 3, name: 'Office', uniqueId: 'local:3', size: '1920 × 1080'}]);
  assert.equal(selectedExternalDisplay([display], display), display);
  assert.throws(() => selectedExternalDisplay([display], { id: '3;input', uniqueId: display.uniqueId }));
  assert.throws(() => selectedExternalDisplay([display], { ...display, uniqueId: 'old' }));
  assert.deepEqual(parseExternalDisplays('Display id 0: ' + info('Front panel', 'INTERNAL', 0)), []);
});

test('older Android display dump falls back to logical display blocks', async () => {
  const rows = ['  mDisplayId=7', '  mBaseDisplayInfo=DisplayInfo{"TV", real 1920 x 1080, type HDMI, state ON}'];
  let calls = 0;
  const [display] = await listExternalDisplays(async () => ++calls === 1 ? 'Unknown command' : rows.join('\n'));
  assert.equal(display.id, 7);
  assert.equal(mirrorArgs('test', 'TV', {externalDisplay: display, viewOnly: true, record: 'test.mp4'}).includes('--display-id=7'), true);
  assert.equal(calls, 2);
  await assert.rejects(listExternalDisplays(async () => 'Service unavailable'));
});
