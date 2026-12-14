'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const capture = fs.readFileSync(path.join(root, 'src', 'ui', 'capture-ui.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const devices = fs.readFileSync(path.join(root, 'src', 'devices.cjs'), 'utf8');
const preferences = fs.readFileSync(path.join(root, 'src', 'preferences.cjs'), 'utf8');

test('the Capture page is reachable from the tabs', () => {
  assert.ok(html.includes('data-page="captures"'), 'There is no Capture tab.');
  assert.ok(/<main[^>]*id="captures"/.test(html), 'There is no Capture page.');
});

test('the page script is loaded', () => {
  assert.ok(html.includes('src="capture-ui.js"'), 'The capture page script is not loaded.');
});

test('the capture form has a phone, a source and a sound picker', () => {
  assert.ok(html.includes('id="capture-form"'));
  assert.ok(html.includes('id="capture-device"'));
  assert.ok(html.includes('id="capture-source"'));
  assert.ok(html.includes('id="capture-audio"'));
});

test('the camera options have a facing, a size and a frame rate picker', () => {
  assert.ok(html.includes('id="capture-camera-options"'));
  assert.ok(html.includes('id="capture-facing"'));
  assert.ok(html.includes('id="capture-size"'));
  assert.ok(html.includes('id="capture-fps"'));
});

test('the camera options are hidden until a camera is the source', () => {
  assert.ok(capture.includes("'capture-camera-options'"), 'The camera options are not looked for.');
  assert.ok(capture.includes('.hidden = !shows'), 'The camera options are not hidden.');
});

test('the page offers a way to ask the phone for its camera sizes', () => {
  assert.ok(html.includes('id="capture-cameras"'));
  assert.ok(capture.includes('omni.captureCameras'), 'The camera sizes are not asked for.');
});

test('the page says where the recordings are saved', () => {
  assert.ok(html.includes('id="capture-folder"'));
  assert.ok(html.includes('id="capture-destination"'));
  assert.ok(capture.includes('recordingDestination'), 'The recordings folder is not asked for.');
});

test('the running captures are shown with a stop button', () => {
  assert.ok(html.includes('id="capture-active"'));
  assert.ok(capture.includes("'Stop & save'"), 'There is no stop button.');
  assert.ok(capture.includes('omni.stop('), 'The capture is never stopped.');
});

test('the page reads the published tables', () => {
  // The page cannot require() the capture module, so the tables are
  // published in the state. The page reads them from there, so the picker
  // and the module can never disagree about which sources exist.
  assert.ok(main.includes('captureSources: CAPTURE_SOURCES'), 'The sources are not published.');
  assert.ok(main.includes('captureAudioSources: CAPTURE_AUDIO_SOURCES'), 'The sound sources are not published.');
  assert.ok(main.includes('captureCameraSizes: CAPTURE_CAMERA_SIZES'), 'The camera sizes are not published.');
  assert.ok(main.includes('captureCameraRates: CAPTURE_CAMERA_RATES'), 'The camera rates are not published.');
  assert.ok(capture.includes('state.captureSources'), 'The page does not read the published sources.');
  assert.ok(capture.includes('state.captureAudioSources'), 'The page does not read the published sound sources.');
});

test('the page has a fallback for when the state has not arrived', () => {
  assert.ok(capture.includes('Phone screen'), 'The page has no fallback source.');
  assert.ok(capture.includes('No sound'), 'The page has no fallback sound source.');
});

test('the page listens for the selection event', () => {
  assert.ok(capture.includes("addEventListener('omni-selection', render)"),
    'The page does not refresh when the state changes.');
  assert.ok(!capture.includes("addEventListener('omni-state'"),
    'The page listens for an event that is never sent.');
});

test('the page only draws when the capture page is open', () => {
  assert.ok(capture.includes("currentPage !== 'captures'"), 'The page draws on every page.');
});

test('the capture is started with the settings that were chosen', () => {
  assert.ok(capture.includes('capture: { ...settings }'), 'The settings are not sent.');
  assert.ok(capture.includes('record:'), 'The record mode is not sent.');
  assert.ok(capture.includes('viewOnly: true'), 'The capture is not a view-only session.');
});

test('the capture settings are saved so the page starts with them', () => {
  assert.ok(capture.includes('omni.settings('), 'The settings are not saved.');
  assert.ok(preferences.includes('capture: defaultCaptureSettings()'), 'There is no default for the capture.');
  assert.ok(preferences.includes('capture: normalizeCaptureSettings'), 'The capture settings are not normalised.');
});

test('the preload exposes the camera list channel', () => {
  assert.ok(preload.includes('captureCameras:'), 'captureCameras is not exposed.');
  assert.ok(main.includes("'capture-cameras'"), 'The capture-cameras channel is not handled.');
});

test('the camera flags only reach the client when a camera is shown', () => {
  assert.ok(devices.includes('--camera-size='), 'The camera size is never sent.');
  assert.ok(devices.includes('--camera-fps='), 'The camera frame rate is never sent.');
  assert.ok(devices.includes('--camera-id='), 'The camera id is never sent.');
  assert.ok(devices.includes('options.camera && options.capture'),
    'The camera flags are sent without a camera.');
});

test('a capture of the microphone is an audio-only recording', () => {
  assert.ok(main.includes('captureAudioOnly'), 'The audio-only capture is not handled.');
  assert.ok(main.includes('chooseRecording(name, audioOnly || captureAudioOnly'),
    'The recording is not named after what it holds.');
});

test('the Android floors are the ones the phone imposes', () => {
  const section = fs.readFileSync(path.join(root, 'src', 'capture-section.cjs'), 'utf8');
  assert.ok(section.includes('sdk < 31'), 'There is no Android 12 floor for the camera.');
  assert.ok(section.includes('sdk < 30'), 'There is no Android 11 floor for the sound.');
  assert.ok(section.includes('sdk < 34'), 'There is no Android 14 floor for an app call.');
});
