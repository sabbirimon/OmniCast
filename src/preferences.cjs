'use strict';

const { defaultStreamSettings, normalizeStreamSettings } = require('./streaming.cjs');
const { defaultCaptureSettings, normalizeCaptureSettings } = require('./capture-section.cjs');
const { AUDIO_ROUTES, DEFAULT_ROUTE } = require('./audio-route.cjs');
const { defaults: advancedFlagDefaults, normalizeAdvancedFlags } = require('./advanced-flags.cjs');
const { defaults: autoPullDefaults, normalizeAutoPull } = require('./auto-pull.cjs');
const { defaults: themeDefaults, normalizeTheme } = require('./theme.cjs');
const { defaults: appLockDefaults, normalizeAppLock } = require('./app-lock.cjs');


// The gamepad modes the native client understands.
//
//   off    the gamepad is not forwarded to the phone at all
//   uhid   the controller is presented to Android as a USB HID gamepad,
//           which is the mode that Android's own gamepads use
//   aoa    the controller is presented through the Android Open Accessory
//           protocol, which is the mode that works in OTG mode
const GAMEPAD_MODES = ['off', 'uhid', 'aoa'];

const defaults = {
  size: '1440', fps: '0', bitRate: '8', codec: 'h264', keyboard: 'default', hidTransport: 'adb',
  mouse: 'default', rightClick: 'auto', wallZoomGesture: false, gamepad: 'off', clipboard: true, fullscreen: false,
  decoder: 'auto', keepActive: false, screenOff: false, showTouches: false,
  retry: true, fallback: true, autoWirelessOnUsb: true, wallQuality: 'balanced', wallColumns: '0', wallSync: true,
  remoteProtocol: 'rustdesk',
  callingRoute: 'phone', callMode: 'video', callCopyToPhone: false,
  // The folder the downloads are saved in. An empty value means the folder
  // of the system, which is where a download goes when nothing was chosen.
  downloadDestination: '',
  // The folder the recordings are saved in. An empty value means the file
  // chooser is asked for every recording.
  recordingDestination: '',
  // Where the sound of a mirror is heard. The source says what is heard;
  // the route says where it is heard. The phone is the default: a mirror
  // should not take the sound away from the phone.
  audioRoute: DEFAULT_ROUTE,
  // Whether an outside program may drive the phones.
  //
  // This is off until a person turns it on. It opens a port that can tap,
  // type and open apps on a phone with no further asking, so it is never
  // something the app decides for itself.
  agentEnabled: false,
  // The port the agent listens on. Loopback only; the host is not a setting,
  // because a port on every interface would put the phone on the network.
  agentPort: 8765,
  // The live stream settings. The stream key is not stored here: it comes
  // from the OMNICAST_STREAM_KEY environment variable, so it never ends up
  // in the preferences file.
  stream: defaultStreamSettings(),
  // The capture settings: what is recorded, and with which camera and which
  // sound.
  capture: defaultCaptureSettings(),
  // The advanced scrcpy flags. These are the options of the native client
  // that the ordinary settings do not cover.
  advancedFlags: advancedFlagDefaults(),
  // The files that arrive on the phone are pulled to the computer.
  autoPull: autoPullDefaults(),
  // The colours and the density of the page.
  theme: themeDefaults(),
  // The lock of the app: whether it asks for a secret, what kind of secret,
  // and when it asks.
  //
  // The secret itself is not here. It lives in a file of its own, so that
  // the preferences file can be shared or copied without giving the secret
  // away.
  appLock: appLockDefaults(),
};

function normalizePreferences(options = {}) {
  const value = (key, choices) => choices.includes(String(options[key])) ? String(options[key]) : defaults[key];
  const toggle = (key) => typeof options[key] === 'boolean' ? options[key] : defaults[key];
  // The gamepad used to be a checkbox. An older preferences file holds a
  // boolean, so it is read as "uhid" when it is on: that is the mode that
  // Android's own gamepads use, and it is the mode that works without OTG.
  const gamepad = typeof options.gamepad === 'boolean'
    ? (options.gamepad ? 'uhid' : 'off')
    : value('gamepad', GAMEPAD_MODES);
  // The stream settings are merged with the ones already stored, so a partial
  // update (only the platform, for instance) does not lose the custom URL or
  // the chosen format.
  const stream = normalizeStreamSettings({ ...(options.currentStream || {}), ...(options.stream || {}) });
  // The stream key is never stored: it lives in memory only, and it is passed
  // to the mirror through the environment.
  stream.key = '';
  return {
    size: value('size', ['0', '720', '1080', '1440', '1920', '2560']),
    fps: value('fps', ['0', '15', '30', '60', '90', '120']),
    bitRate: value('bitRate', ['2', '4', '8', '12', '16', '24']),
    decoder: options.softwareDecoder === true ? 'software' : value('decoder', ['auto', 'hardware', 'software']),
    codec: value('codec', ['h264', 'h265', 'av1']),
    hidTransport: value('hidTransport',['usb','adb']),
    keyboard: value('keyboard', ['default', 'text', 'raw', 'physical']),
    mouse: value('mouse', ['default', 'touch', 'physical']),
    rightClick: value('rightClick', ['auto', 'forward', 'back', 'home', 'panels']),
    ...Object.fromEntries(Object.keys(defaults).filter((key) => typeof defaults[key] === 'boolean')
      .map((key) => [key, toggle(key)])),
    gamepad,
    wallQuality: value('wallQuality', ['compact','balanced','detailed']),
    wallColumns: value('wallColumns', ['0','2','3','4','6','8']),
    remoteProtocol: value('remoteProtocol', ['rustdesk','rdp','vnc']),
    callingRoute: value('callingRoute', ['phone','system','native']),
    callMode: value('callMode', ['audio','video']),
    // The download folder is a path the user chose. It is kept as it is, and
    // an empty value means the system folder.
    downloadDestination: typeof options.downloadDestination === 'string'
      ? options.downloadDestination.trim()
      : defaults.downloadDestination,
    // The recording folder is a path the user chose. An empty value means the
    // file chooser is asked for every recording.
    recordingDestination: typeof options.recordingDestination === 'string'
      ? options.recordingDestination.trim()
      : defaults.recordingDestination,
    // Where the sound is heard. The phone is the safe default, because a
    // mirror should not take the sound away from the phone.
    audioRoute: value('audioRoute', AUDIO_ROUTES),
    screenOff: !toggle('keepActive') && toggle('screenOff'),
    stream,
    // The capture settings. They are the defaults of the capture section,
    // so a capture the page starts keeps the choices that were made.
    capture: normalizeCaptureSettings(options.capture || {}),
    // The advanced flags are read from their own table, so an option the
    // client does not know never reaches the command line.
    advancedFlags: normalizeAdvancedFlags(options.advancedFlags || {}),
    // The files that arrive on the phone are pulled to the computer.
    autoPull: normalizeAutoPull(options.autoPull || {}),
    // The colours and the density of the page. Every part is checked on its
    // own, so a file that holds one unknown value keeps the rest.
    theme: normalizeTheme(options.theme || {}),
    // The lock of the app. The secret is not in the preferences file, so
    // this holds only the choices.
    appLock: normalizeAppLock(options.appLock || {}),
    // The agent is off unless it was explicitly turned on, and the port has
    // to be a usable one: a port under 1024 needs privileges this app does
    // not have, and one that is not a whole number cannot be listened on.
    agentEnabled: toggle('agentEnabled'),
    agentPort: (() => {
      const port = Number(options.agentPort);
      return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : defaults.agentPort;
    })(),
  };
}

module.exports = { GAMEPAD_MODES, defaults, normalizePreferences };
