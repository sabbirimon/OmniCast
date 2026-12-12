'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  AUDIO_SOURCES,
  CAMERA_RATES,
  CAMERA_SIZES,
  SOURCES,
  canCapture,
  captureBlockers,
  defaultCaptureSettings,
  findSource,
  normalizeCaptureSettings,
  parseCameraIds,
  parseCameraSizes,
  usesCamera,
} = require('../src/capture-section.cjs');

test('the capture section offers four sources', () => {
  assert.equal(SOURCES.length, 4);
  assert.deepEqual(SOURCES.map((source) => source.id), ['screen', 'camera', 'microphone', 'cameraAudio']);
});

test('every source has a label', () => {
  for (const source of SOURCES) {
    assert.equal(typeof source.label, 'string');
    assert.ok(source.label.length > 0, 'the source ' + source.id + ' has no label');
  }
});

test('only the microphone source has no picture', () => {
  const withoutPicture = SOURCES.filter((source) => !source.video);
  assert.deepEqual(withoutPicture.map((source) => source.id), ['microphone']);
});

test('the two camera sources ask for a camera', () => {
  const cameras = SOURCES.filter((source) => source.camera);
  assert.deepEqual(cameras.map((source) => source.id), ['camera', 'cameraAudio']);
});

test('the camera source records the picture without a sound of its own', () => {
  assert.equal(findSource('camera').audio, false);
  assert.equal(findSource('cameraAudio').audio, true);
});

test('an unknown source is not found', () => {
  assert.equal(findSource('nonsense'), null);
  assert.equal(findSource(''), null);
  assert.equal(findSource(undefined), null);
});

test('the sound sources are the ones the client knows', () => {
  const ids = AUDIO_SOURCES.map((item) => item.id);
  assert.deepEqual(ids, ['off', 'mic', 'output', 'both', 'voice-call', 'voice-call-uplink',
    'voice-call-downlink', 'voip']);
});

test('every sound source explains itself', () => {
  for (const item of AUDIO_SOURCES) {
    assert.equal(typeof item.help, 'string');
    assert.ok(item.help.length > 0, 'the sound source ' + item.id + ' has no help');
  }
});

test('the camera sizes and the camera rates start with what the phone prefers', () => {
  assert.equal(CAMERA_SIZES[0].value, '');
  assert.equal(CAMERA_RATES[0].value, '');
});

test('every camera size is a width by a height', () => {
  for (const size of CAMERA_SIZES.slice(1)) {
    assert.match(size.value, /^\d+x\d+$/, 'the camera size ' + size.value + ' is not a size');
  }
});

test('every camera rate is a number', () => {
  for (const rate of CAMERA_RATES.slice(1)) {
    assert.match(rate.value, /^\d+$/, 'the camera rate ' + rate.value + ' is not a number');
  }
});

test('the default capture records the screen without a sound', () => {
  const defaults = defaultCaptureSettings();
  assert.equal(defaults.source, 'screen');
  assert.equal(defaults.audio, 'off');
  assert.equal(defaults.facing, 'back');
  assert.equal(defaults.cameraSize, '');
  assert.equal(defaults.cameraFps, '');
  assert.equal(defaults.cameraId, '');
});

test('the capture settings are kept when they are known', () => {
  const settings = normalizeCaptureSettings({
    source: 'cameraAudio', audio: 'mic', facing: 'front',
    cameraSize: '1280x720', cameraFps: '30', cameraId: '1',
  });
  assert.equal(settings.source, 'cameraAudio');
  assert.equal(settings.audio, 'mic');
  assert.equal(settings.facing, 'front');
  assert.equal(settings.cameraSize, '1280x720');
  assert.equal(settings.cameraFps, '30');
  assert.equal(settings.cameraId, '1');
});

test('an unknown source falls back to the screen', () => {
  assert.equal(normalizeCaptureSettings({ source: 'hologram' }).source, 'screen');
});

test('an unknown sound falls back to no sound', () => {
  assert.equal(normalizeCaptureSettings({ audio: 'telepathy' }).audio, 'off');
});

test('an unknown facing falls back to the back camera', () => {
  assert.equal(normalizeCaptureSettings({ facing: 'sideways' }).facing, 'back');
});

test('a camera size the section does not know falls back to what the phone prefers', () => {
  assert.equal(normalizeCaptureSettings({ cameraSize: '9999x9999' }).cameraSize, '');
});

test('a camera rate the section does not know falls back to what the phone prefers', () => {
  assert.equal(normalizeCaptureSettings({ cameraFps: '120' }).cameraFps, '');
});

test('a camera id that is not a number is dropped', () => {
  assert.equal(normalizeCaptureSettings({ cameraId: 'front' }).cameraId, '');
  assert.equal(normalizeCaptureSettings({ cameraId: '1; rm -rf' }).cameraId, '');
  assert.equal(normalizeCaptureSettings({ cameraId: '1234' }).cameraId, '');
});

test('a camera id of a number is kept', () => {
  assert.equal(normalizeCaptureSettings({ cameraId: '2' }).cameraId, '2');
});

test('empty settings give the defaults', () => {
  assert.deepEqual(normalizeCaptureSettings({}), defaultCaptureSettings());
  assert.deepEqual(normalizeCaptureSettings(), defaultCaptureSettings());
});

test('a screen capture can start', () => {
  assert.equal(canCapture({ source: 'screen', audio: 'off' }), true);
});

test('a camera capture can start', () => {
  assert.equal(canCapture({ source: 'camera' }), true);
});

test('a microphone capture without a sound cannot start', () => {
  assert.equal(canCapture({ source: 'microphone', audio: 'off' }), false);
});

test('a microphone capture with a sound can start', () => {
  assert.equal(canCapture({ source: 'microphone', audio: 'mic' }), true);
});

test('the camera options are only used for a camera source', () => {
  assert.equal(usesCamera({ source: 'camera' }), true);
  assert.equal(usesCamera({ source: 'cameraAudio' }), true);
  assert.equal(usesCamera({ source: 'screen' }), false);
  assert.equal(usesCamera({ source: 'microphone' }), false);
});

test('a camera capture is blocked on Android 11', () => {
  const blockers = captureBlockers({ source: 'camera', audio: 'off' }, 30);
  assert.ok(blockers.some((reason) => /Android 12/.test(reason)));
});

test('a camera capture is allowed on Android 12', () => {
  assert.deepEqual(captureBlockers({ source: 'camera', audio: 'off' }, 31), []);
});

test('the sound of a capture is blocked on Android 10', () => {
  const blockers = captureBlockers({ source: 'screen', audio: 'mic' }, 29);
  assert.ok(blockers.some((reason) => /Android 11/.test(reason)));
});

test('the sound of a capture is allowed on Android 11', () => {
  assert.deepEqual(captureBlockers({ source: 'screen', audio: 'mic' }, 30), []);
});

test('a silent capture is never blocked by the sound floor', () => {
  assert.deepEqual(captureBlockers({ source: 'screen', audio: 'off' }, 29), []);
});

test('an app call sound is blocked before Android 14', () => {
  const blockers = captureBlockers({ source: 'screen', audio: 'voip' }, 33);
  assert.ok(blockers.some((reason) => /Android 14/.test(reason)));
});

test('an app call sound is allowed on Android 14', () => {
  assert.deepEqual(captureBlockers({ source: 'screen', audio: 'voip' }, 34), []);
});

test('a phone that does not report its version is not blocked', () => {
  assert.deepEqual(captureBlockers({ source: 'camera', audio: 'off' }, 0), []);
});

test('a camera on an old phone reports both the camera and the sound reason', () => {
  const blockers = captureBlockers({ source: 'cameraAudio', audio: 'mic' }, 29);
  assert.equal(blockers.length, 2);
});

test('the camera sizes of a phone are read from its answer', () => {
  const sizes = parseCameraSizes([
    'Camera sizes:',
    '1920x1080',
    '1280x720',
    '640x480',
    '',
  ].join('\n'));
  assert.deepEqual(sizes.map((size) => size.value), ['1920x1080', '1280x720', '640x480']);
});

test('the camera sizes are sorted with the biggest first', () => {
  const sizes = parseCameraSizes('640x480\n1920x1080\n1280x720');
  assert.deepEqual(sizes.map((size) => size.value), ['1920x1080', '1280x720', '640x480']);
});

test('a size that is listed twice is only counted once', () => {
  const sizes = parseCameraSizes('1920x1080\n1920x1080');
  assert.equal(sizes.length, 1);
});

test('a phone that does not answer with sizes gives no sizes', () => {
  assert.deepEqual(parseCameraSizes(''), []);
  assert.deepEqual(parseCameraSizes('Error: device offline'), []);
  assert.deepEqual(parseCameraSizes(undefined), []);
});

test('a size is labelled the way it is written', () => {
  assert.equal(parseCameraSizes('1920x1080')[0].label, '1920 x 1080');
});

test('the camera ids of a phone are the numbers it lists', () => {
  assert.deepEqual(parseCameraIds('0\n1\n2'), ['0', '1', '2']);
});

test('a line that is not a number is not a camera id', () => {
  assert.deepEqual(parseCameraIds('0\nCamera IDs:\n1'), ['0', '1']);
});

test('a phone that does not answer with ids gives no ids', () => {
  assert.deepEqual(parseCameraIds(''), []);
  assert.deepEqual(parseCameraIds(undefined), []);
});
