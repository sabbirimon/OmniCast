'use strict';

/**
 * The OmniCast capture section.
 *
 * This is the part of the app that records what the phone can show and hear,
 * apart from the call capture, which has its own page because it keeps the
 * details of the call.
 *
 * The section offers four sources:
 *
 *   - "screen"      the phone screen, the same picture the mirror shows.
 *   - "camera"      one of the cameras of the phone. The phone has to be
 *                   Android 12 or newer, because that is when the capture
 *                   of a camera became available to a normal app.
 *   - "microphone"  the microphone of the phone on its own, with no picture.
 *   - "cameraAudio" the camera and the microphone together.
 *
 * The camera size and the camera frame rate are the two settings the native
 * client offers for a camera, and they are only read from the phone when a
 * camera is the source, so a phone without a camera is never asked about it.
 */

/**
 * The sources the section offers.
 */
const SOURCES = [
  { id: 'screen', label: 'Phone screen', video: true, audio: false, camera: false },
  { id: 'camera', label: 'Camera', video: true, audio: false, camera: true },
  { id: 'microphone', label: 'Microphone only', video: false, audio: true, camera: false },
  { id: 'cameraAudio', label: 'Camera with microphone', video: true, audio: true, camera: true },
];

/**
 * The sound sources the phone offers for a capture.
 *
 * These are the sources the native client knows. "off" is the screen without
 * any sound, and it is the default because a screen recording that is
 * silent is the least surprising thing.
 */
const AUDIO_SOURCES = [
  { id: 'off', label: 'No sound', help: 'Records the picture without any sound.' },
  { id: 'mic', label: 'Phone microphone', help: 'Records what the microphone of the phone hears.' },
  { id: 'output', label: 'Phone playback', help: 'Records the sound the phone plays. App sound may be left out.' },
  { id: 'both', label: 'Playback and microphone', help: 'Records the phone playback and the microphone separately and mixes them. FFmpeg is needed.' },
  { id: 'voice-call', label: 'Cellular call, both directions', help: 'Records the cellular call. The phone and the Android version decide what it gives.' },
  { id: 'voice-call-uplink', label: 'Cellular call, what you say', help: 'Records the cellular uplink when Android exposes it.' },
  { id: 'voice-call-downlink', label: 'Cellular call, what you hear', help: 'Records the cellular downlink when Android exposes it.' },
  { id: 'voip', label: 'App call, microphone and voice', help: 'Records the local microphone and the remote voice of an app call. Android 14 or newer is needed, and the capture has to start before the call.' },
];

/**
 * The camera sizes the section offers.
 *
 * The phone has its own list, which the client reads with
 * "--list-camera-sizes". This list is the fallback for a phone that has not
 * been asked yet, and it holds the sizes that almost every camera has.
 */
const CAMERA_SIZES = [
  { value: '', label: 'The size the phone prefers' },
  { value: '1920x1080', label: '1920 x 1080 · Full HD' },
  { value: '1280x720', label: '1280 x 720 · HD' },
  { value: '640x480', label: '640 x 480 · SD' },
];

/**
 * The camera frame rates the section offers.
 */
const CAMERA_RATES = [
  { value: '', label: 'The rate the phone prefers' },
  { value: '30', label: '30 fps' },
  { value: '15', label: '15 fps' },
  { value: '10', label: '10 fps' },
  { value: '5', label: '5 fps' },
];

/**
 * The default capture settings.
 */
function defaultCaptureSettings() {
  return {
    // What is recorded: the screen, a camera, the microphone, or both.
    source: 'screen',
    // The sound that is recorded with it.
    audio: 'off',
    // Which way the camera looks.
    facing: 'back',
    // The size of the camera picture.
    cameraSize: '',
    // The frame rate of the camera picture.
    cameraFps: '',
    // The camera of the phone, when the phone has more than one that is not
    // a front or a back camera.
    cameraId: '',
  };
}

/**
 * Look up a source by its id.
 */
function findSource(id) {
  return SOURCES.find((source) => source.id === id) || null;
}

/**
 * Normalise the capture settings.
 *
 * A source that is not known falls back to the screen, because a capture
 * with no source would record nothing.
 */
function normalizeCaptureSettings(settings = {}) {
  const base = defaultCaptureSettings();
  const source = findSource(settings.source) ? settings.source : base.source;
  const audio = AUDIO_SOURCES.some((item) => item.id === settings.audio) ? settings.audio : base.audio;
  const facing = ['front', 'back', 'external'].includes(settings.facing) ? settings.facing : base.facing;
  const cameraSize = CAMERA_SIZES.some((size) => size.value === settings.cameraSize)
    ? settings.cameraSize : base.cameraSize;
  const cameraFps = CAMERA_RATES.some((rate) => rate.value === settings.cameraFps)
    ? settings.cameraFps : base.cameraFps;
  const cameraId = typeof settings.cameraId === 'string' && /^\d{1,3}$/.test(settings.cameraId.trim())
    ? settings.cameraId.trim() : base.cameraId;
  return { source, audio, facing, cameraSize, cameraFps, cameraId };
}

/**
 * Whether the settings describe a capture that can be started.
 *
 * A capture needs a source, and a source that has no picture needs a sound,
 * because there would be nothing else to record.
 */
function canCapture(settings) {
  const normalized = normalizeCaptureSettings(settings);
  const source = findSource(normalized.source);
  if (!source) return false;
  if (!source.video && normalized.audio === 'off') return false;
  return true;
}

/**
 * Whether the settings ask for a camera.
 *
 * The camera options are only sent to the client when the client is showing
 * a camera, because it refuses to start when it is given a camera option
 * with a screen source.
 */
function usesCamera(settings) {
  return Boolean(findSource(normalizeCaptureSettings(settings).source)?.camera);
}

/**
 * The reasons a capture cannot start on a phone.
 *
 * The Android version is the limit that matters: a camera cannot be captured
 * before Android 12, and the sound of an app call needs Android 14.
 */
function captureBlockers(settings, sdk = 0) {
  const normalized = normalizeCaptureSettings(settings);
  const blockers = [];
  if (usesCamera(normalized) && sdk > 0 && sdk < 31) {
    blockers.push('Recording a camera needs Android 12 or later.');
  }
  if (normalized.audio === 'voip' && sdk < 34) {
    blockers.push('Recording an app call needs Android 14 or later.');
  }
  if (normalized.audio !== 'off' && sdk > 0 && sdk < 30) {
    blockers.push('Recording sound needs Android 11 or later.');
  }
  return blockers;
}

/**
 * The camera sizes of a phone.
 *
 * The client lists them, and the list is a plain text of lines like
 * "1920x1080". A phone that does not answer leaves the fallback list, so the
 * picker always has something in it.
 */
function parseCameraSizes(output) {
  const text = String(output || '');
  const found = new Set();
  for (const line of text.split(/\r?\n/)) {
    const match = /(\d{2,5})x(\d{2,5})/.exec(line);
    if (match) found.add(match[1] + 'x' + match[2]);
  }
  if (!found.size) return [];
  return [...found]
    .map((value) => {
      const [width, height] = value.split('x').map(Number);
      return { value, label: width + ' x ' + height, pixels: width * height };
    })
    .sort((a, b) => b.pixels - a.pixels)
    .map(({ value, label }) => ({ value, label }));
}

/**
 * The camera ids of a phone.
 *
 * The client lists them as lines like "0". Only the numbers are kept, because
 * the client refuses an id that is not a number.
 */
function parseCameraIds(output) {
  const text = String(output || '');
  const found = new Set();
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(\d{1,3})\s*$/.exec(line);
    if (match) found.add(match[1]);
  }
  return [...found];
}

module.exports = {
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
};
