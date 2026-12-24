'use strict';

const { spawn } = require('node:child_process');
const { accessSync, constants, readdirSync } = require('node:fs');
const { isIP } = require('node:net');
const path = require('node:path');

const deviceStates = new Set(['device', 'offline', 'unauthorized', 'authorizing', 'connecting', 'recovery', 'sideload', 'bootloader', 'no']);
const audioModes = new Set(['off', 'output', 'playback', 'mic', 'voice-call', 'voice-call-uplink', 'voice-call-downlink']);
const { normalizePreferences } = require('./preferences.cjs');
const { audioRoute, computerPlayback, sourceForRoute } = require('./audio-route.cjs');
const { advancedFlagArgs } = require('./advanced-flags.cjs');
const { unsupported } = require('./unsupported.cjs');
const { chooseEngine } = require('./engine-fallback.cjs');

function readDevices(output) {
  const lines = output.split(/\r?\n/);
  const header = lines.findIndex((line) => line.trim() === 'List of devices attached');
  if (header === -1) return [];
  return lines.slice(header + 1).flatMap((line) => {
    const [serial, state, ...properties] = line.trim().split(/\s+/);
    if (!deviceStates.has(state) || !serial || serial.length > 256) return [];
    const attrs = Object.fromEntries(properties.filter((part) => part.includes(':'))
      .map((part) => [part.slice(0, part.indexOf(':')), part.slice(part.indexOf(':') + 1)]));
    let kind = 'usb';
    if (serial.startsWith('emulator-')) kind = 'emulator';
    else if (!attrs.usb && (serial.includes(':') || serial.includes('._adb-'))) kind = 'wifi';
    return [{
      serial, state, kind, transport: attrs.transport_id || serial,
      ...(kind === 'usb' && /^[a-zA-Z0-9.:-]{1,32}$/.test(attrs.usb || '') ? { usbPath: attrs.usb } : {}),
      model: attrs.model?.replaceAll('_', ' ') || 'Android device',
    }];
  });
}

function macUsbDebuggingModels(output) {
  const models = [];
  for (const entry of output.split(/^\+-o /m).slice(1)) {
    if (!/"bInterfaceClass" = 255\b/.test(entry) || !/"bInterfaceSubClass" = 66\b/.test(entry)
      || !/"bInterfaceProtocol" = 1\b/.test(entry)) continue;
    models.push(entry.match(/"USB Product Name" = "([^"\n]+)"/)?.[1] || 'Android device');
  }
  return [...new Set(models)];
}

function identityFor(device, hardwareSerial) {
  const validSerial = /^[a-zA-Z0-9_.-]{4,128}$/;
  if (hardwareSerial && validSerial.test(hardwareSerial) && !/^(unknown|0123456789abcdef)$/i.test(hardwareSerial)) {
    return { key: 'serial:' + hardwareSerial, canSave: true };
  }
  if (device.kind === 'usb' && validSerial.test(device.serial)) {
    return { key: 'serial:' + device.serial, canSave: true };
  }
  if (device.kind === 'wifi' && device.serial.includes('._adb-tls-connect._tcp')) {
    return { key: 'wireless:' + device.serial, canSave: true };
  }
  return { key: 'connection:' + device.serial, canSave: false };
}

function groupDevices(devices, saved) {
  const phones = new Map(saved.map((device) => [device.key, { ...device, saved: true, canSave: true, connections: [] }]));
  for (const device of devices) {
    const phone = phones.get(device.key) || {
      key: device.key, model: device.model, title: device.title, style: device.style,
      name: '', saved: false, canSave: device.canSave, connections: [],
    };
    const dupe = phone.connections.find((connection) => connection.kind === device.kind);
    const preferredWifi = device.kind === 'wifi' && device.serial.includes('._adb-tls-connect._tcp');
    if (!dupe) phone.connections.push(device);
    else if ((dupe.state !== 'device' && device.state === 'device')
      || (dupe.state === device.state && preferredWifi)) {
      phone.connections.splice(phone.connections.indexOf(dupe), 1, device);
    }
    // The maker of the phone is the same on every connection, and the logo of
    // the phone falls back to the mark of the maker, so it is carried up.
    if (device.manufacturer && !phone.manufacturer) phone.manufacturer = device.manufacturer;
    const active = phone.connections.find(link => link.state === 'device' && link.catalogPhoto)
      || phone.connections.find(link => link.state === 'device');
    if (active && active.model !== 'Android device') {
      phone.model = active.model;
      phone.title = active.title || active.model;
      phone.style = active.style;
    }
    phones.set(device.key, phone);
  }
  return [...phones.values()].sort((a, b) => Number(b.saved) - Number(a.saved)
    || Number(b.connections.length > 0) - Number(a.connections.length > 0)
    || (a.name || a.model).localeCompare(b.name || b.model));
}

function validateAddress(value) {
  const address = typeof value === 'string' ? value.trim() : '';
  const match = /^(\[[0-9a-f:.%a-z0-9_-]+\]|[a-z0-9][a-z0-9.-]{0,252}):(\d{1,5})$/i.exec(address);
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 65535
    || (match[1].startsWith('[') && isIP(match[1].slice(1, -1)) !== 6)) {
    throw new Error('Enter an address and port, such as 192.168.1.20:37001.');
  }
  return address;
}

function findTools(resources, { adbOnly = false } = {}) {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const home = process.env.HOME || process.env.USERPROFILE || '';
  const bundled = path.join(resources, 'tools');
  const bundledMirror = process.platform === 'darwin'
    ? path.join(bundled, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror')
    : path.join(bundled, 'omnicast-mirror' + suffix);
  const developmentBundle = path.join(__dirname, '..', '.cache', 'engines', process.platform + '-' + process.arch, 'tools');
  // The client is in a bundle of its own on macOS, so that the computer
  // groups all of the mirror windows under one mark in the dock. A bare
  // program has no bundle identifier, and every window would then be an
  // application of its own, with a mark of its own.
  const developmentMirror = process.platform === 'darwin'
    ? path.join(developmentBundle, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror')
    : path.join(developmentBundle, 'omnicast-mirror' + suffix);
  const base = [
    path.join(home, 'Library', 'Android', 'sdk', 'platform-tools'),
    path.join(home, 'Android', 'Sdk', 'platform-tools'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools'),
    process.env.ANDROID_HOME && path.join(process.env.ANDROID_HOME, 'platform-tools'),
    '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/opt/local/bin',
    ...(process.env.PATH || '').split(path.delimiter),
  ].filter(Boolean);
  const gui = '/Applications/ScrcpyGUI.app/Contents/MacOS/scrcpy-bin';
  function firstExecutable(name, dirs, override) {
    const candidates = [override, ...dirs.map((dir) => path.join(dir, name + suffix))].filter(Boolean);
    return candidates.find((file) => {
      try { accessSync(file, constants.X_OK); return true; } catch { return false; }
    });
  }
  const adb = firstExecutable('adb', [...base, bundled, developmentBundle, gui], process.env.ADB);
  if (!adb) throw new Error('OmniCast could not find ADB. Install Android SDK Platform-Tools or re-extract the full app.');
  const platformTools = { adb, env: { ...process.env, ADB: adb },
    fastboot: firstExecutable('fastboot', [path.dirname(adb), ...base, bundled], process.env.FASTBOOT) };
  if (adbOnly) return platformTools;
  const custom = firstExecutable('omnicast-mirror', [], process.env.OMNICAST_MIRROR_BINARY)
    || firstExecutable('omnicast-mirror', [], bundledMirror)
    || firstExecutable('omnicast-mirror', [], developmentMirror);
  let scrcpy = firstExecutable('scrcpy', [bundled, developmentBundle, ...base, gui], process.env.OMNICAST_MIRROR_BINARY || process.env.SCRCPY || custom);
  if (!scrcpy) throw new Error('OmniCast could not find its mirror engine. Re-extract the full app or configure the development tools.');
  // The resources are the folder that holds the marks and the server.
  //
  // On macOS the client lives inside a bundle of its own, at
  // "tools/OmniCast Mirror.app/Contents/MacOS/omnicast-mirror", so the
  // folder that holds them is the one the bundle sits in.
  const engineResources = (() => {
    const marker = '.app' + path.sep + 'Contents' + path.sep + 'MacOS' + path.sep;
    const at = scrcpy.indexOf(marker);
    if (at === -1) return path.dirname(scrcpy);
    return path.dirname(scrcpy.slice(0, at + '.app'.length));
  })();
  const server = path.join(engineResources, 'scrcpy-server');
  // The name and the identifier are not set here on purpose.
  //
  // The library reads them from the environment when it starts, and a name
  // that is set twice cannot be changed afterwards, so the client would log
  // that it could not set the name it already had. The bundle on macOS
  // carries both, and the client sets them for itself on the other systems.
  const { env } = platformTools;
  // The window wears the mark of the app, and the mark is next to the
  // engine. The icon directory is named, because on macOS the engine lives
  // inside the app bundle, where the mark is one folder above it.
  const iconDir = [engineResources, bundled].find((dir) => {
    try { accessSync(path.join(dir, 'scrcpy.png'), constants.R_OK); return true; } catch { return false; }
  });
  if (iconDir) env.SCRCPY_ICON_DIR = iconDir;
  try { accessSync(server, constants.R_OK); env.SCRCPY_SERVER_PATH = server; } catch { /* System scrcpy knows its server path. */ }
  // The engine that is being replaced is kept beside the new one, and it is
  // used when the new one does not work.
  //
  // A new build of the engine can be worse than the one it replaced, so the
  // app asks the new engine whether it can work, and falls back to the
  // engine that worked before when it cannot.
  const fallback = findFallbackEngine(engineFolder(scrcpy));
  if (fallback) {
    const choice = chooseEngine(scrcpy, fallback);
    if (choice.fellBack) {
      scrcpy = choice.binary;
      const fallbackResources = path.dirname(fallback);
      // The server must match the client, or the two speak different
      // protocols and the mirror never opens. So the server that belongs to
      // the engine that is being used is the one that is given to it, and it
      // is found by the version in the name of the engine.
      const fallbackVersion = path.basename(fallback).replace('omnicast-mirror-', '');
      const fallbackServer = path.join(fallbackResources, 'scrcpy-server-' + fallbackVersion);
      try { accessSync(fallbackServer, constants.R_OK); env.SCRCPY_SERVER_PATH = fallbackServer; }
      catch { /* The fallback engine finds its own server. */ }
      const fallbackIcon = path.join(fallbackResources, 'scrcpy.png');
      try { accessSync(fallbackIcon, constants.R_OK); env.SCRCPY_ICON_DIR = fallbackResources; }
      catch { /* The mark of the new engine is used instead. */ }
      engineFallback = { binary: scrcpy, reason: choice.reason, version: choice.version };
    }
  }
  return { ...platformTools, scrcpy };
}

// The engine the app fell back to, and why.
//
// It is published so that the Logs page can say that the old engine is being
// used, which is the difference between a mirror that works and a mirror
// that looks broken to the person using it.
let engineFallback = null;

/**
 * The engine the app fell back to, and why.
 *
 * @returns {{binary: string, reason: string, version: string}|null} The
 *   fallback, or null when the new engine is being used.
 */
function engineFallbackState() {
  return engineFallback;
}

/**
 * The folder the engine lives in, with its server and its mark.
 *
 * On macOS the client lives inside a bundle of its own, so the folder that
 * holds the server and the mark is the one the bundle sits in, not the one
 * the client is in.
 *
 * @param {string} binary The engine.
 * @returns {string} The folder that holds the engine's own files.
 */
function engineFolder(binary) {
  if (!binary) return '';
  const marker = '.app' + path.sep + 'Contents' + path.sep + 'MacOS' + path.sep;
  const at = binary.indexOf(marker);
  if (at !== -1) return path.dirname(binary.slice(0, at + '.app'.length));
  return path.dirname(binary);
}

/**
 * The engine that the new engine replaces, if there is one.
 *
 * The build writes the engine it keeps aside next to the current one, under
 * a name that carries the version, and beside it the server that matches it.
 *
 * @param {string} bundle The folder the engine lives in.
 * @returns {string} The engine to fall back to, or an empty string.
 */
function findFallbackEngine(bundle) {
  if (!bundle) return '';
  let names = [];
  try { names = readdirSync(bundle); } catch { return ''; }
  for (const name of names) {
    const match = /^omnicast-mirror-(\d+(?:\.\d+)*)$/.exec(name);
    if (!match) continue;
    const file = path.join(bundle, name);
    try { accessSync(file, constants.X_OK); return file; } catch { /* Not runnable. */ }
  }
  return '';
}

function run(file, args, { env, input, timeout = 6_000, maxOutput = 128_000, signal, onStdout, stdoutOnly = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env, windowsHide: true, timeout, signal, stdio: ['pipe', 'pipe', 'pipe'] });
    // The standard output and the standard error are collected apart, and
    // they are joined again before the result is handed back.
    //
    // They used to share one buffer that kept only the last 128 kB, so the
    // beginning of a large output was dropped. yt-dlp's JSON is larger than
    // that, and the result could not be parsed: every real download failed
    // with "yt-dlp did not return usable information about this URL". The
    // standard output is now never truncated, and the standard error is the
    // part that is capped, because that is where the noise is.
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { if (onStdout) onStdout(chunk); else stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-maxOutput); });
    child.stdin.on('error', () => {});
    let spawnError;
    child.once('error', error => { spawnError = error; });
    child.once('close', (code, signal) => {
      if (spawnError) reject(spawnError);
      else if (signal) reject(new Error('The device did not respond in time. Try again.'));
      else if (code !== 0) {
        const message = stderr.trim().slice(-360) || stdout.trim().slice(-360);
        const error = new Error(message || 'The device command failed.');
        error.output = stderr.trim();
        reject(error);
      }
      else resolve((stdoutOnly ? stdout : stdout + stderr).trim());
    });
    child.stdin.end(input);
  });
}

function mirrorArgs(serial, title, options) {
  const settings = normalizePreferences(options);
  // The route says where the sound is heard. The source says what is heard.
  const route = audioRoute(options.audioRoute);
  const source = sourceForRoute(options.audio, route);
  const audio = audioModes.has(source) ? source : 'off';
  // A recording takes the sound whether it is heard or not. The route is
  // about playback, so a route that leaves the sound on the phone still
  // records it.
  const records = Boolean(options.record);
  // The "output" source silences the phone while it captures, because it
  // takes over the whole mix. When the phone has to keep playing, the
  // "playback" source captures the same mix without silencing it. Every
  // other source is a microphone and does not touch the speaker.
  const keepsPhoneSound = route === 'device' || route === 'device+pc';
  const captured = keepsPhoneSound && audio === 'output' ? 'playback' : audio;
  const args = ['--serial', serial, '--window-title=' + title];
  if (audio === 'off' || route === 'off') {
    // Nothing is taken from the phone, and nothing is heard anywhere.
    args.push('--no-audio');
  } else if (keepsPhoneSound && !records && route !== 'device+pc') {
    // The phone keeps its own speaker, and nothing is taken from it.
    args.push('--no-audio');
  } else if (route === 'device+pc') {
    // The phone keeps playing its own sound, and this computer plays it too.
    // The client does this with --audio-dup, which it only accepts with the
    // "playback" source: the phone is not silenced, and the mix is captured
    // for the computer at the same time.
    args.push('--audio-source=playback', '--audio-dup');
  } else {
    args.push('--audio-source=' + captured);
    // On the "clients" route the computer must stay quiet, because the
    // other phones are the ones that make the sound.
    //
    // The client refuses to run with the playback off and no recording, so
    // the sound is dropped entirely in that case: a mirror that cannot
    // keep the capture alive asks for no audio at all.
    if (!computerPlayback({ source: audio, route })) {
      args.push('--no-audio-playback');
      if (!records && !options.liveAudioCodec) args.push('--no-audio');
    }
  }
  if (['aac', 'opus'].includes(options.liveAudioCodec) && audio !== 'off') args.push('--audio-codec=' + options.liveAudioCodec);
  if (!options.audioOnly) {
    if (settings.size !== '0') args.push('--max-size=' + settings.size);
    if (settings.fps !== '0') args.push('--max-fps=' + settings.fps);
    args.push('--video-codec=' + settings.codec, '--video-bit-rate=' + settings.bitRate + 'M');
    const backends = { darwin: 'videotoolbox', win32: 'd3d11va', linux: 'vaapi' };
    if (settings.decoder === 'software' || options.webcam) args.push('--hwdec=disabled');
    else if (settings.decoder === 'hardware' && backends[process.platform]) args.push('--hwdec=' + backends[process.platform]);
    if (settings.fullscreen) args.push('--fullscreen');
    if (options.externalDisplay) args.push('--display-id=' + options.externalDisplay.id);
    if (options.virtualDisplay) {
      args.push('--new-display=' + options.virtualDisplay);
      if (options.flex) args.push('--flex-display');
      if (options.startApp) args.push('--start-app=' + options.startApp);
    }
    if (options.webcam) args.push('--v4l2-sink=' + options.webcam);
  }
  if (options.viewOnly) {
    // A view-only mirror does not accept any input of its own. When it is
    // driven from another window, the control socket is still needed, because
    // that is where the injected touches travel: the client opens the socket
    // for the relay alone and attaches no local input processor.
    args.push(options.relayOnly ? '--omnicast-relay-only' : '--no-control');
  } else {
    if (settings.keyboard === 'physical') args.push('--keyboard=uhid');
    if (settings.keyboard === 'text') args.push('--prefer-text');
    if (settings.keyboard === 'raw') args.push('--raw-key-events');
    if (settings.mouse === 'touch') args.push('--no-mouse-hover');
    if (settings.rightClick !== 'auto') {
      const binding = { forward: '+', back: 'b', home: 'h', panels: 'n' }[settings.rightClick];
      const physical = settings.mouse === 'physical';
      args.push('--mouse-bind=' + binding + (physical ? '+++:bhsn' : 'hsn:++++'));
    }
    if (settings.mouse === 'physical') args.push('--mouse=uhid');
    // The gamepad mode is a choice: "uhid" presents the controller to
    // Android as a USB HID gamepad, and "aoa" uses the Android Open
    // Accessory protocol. "off" forwards nothing.
    if (settings.gamepad === 'uhid') args.push('--gamepad=uhid');
    else if (settings.gamepad === 'aoa') args.push('--gamepad=aoa');
    // The controller mapping is a table the native client reads at startup.
    // It is only given when there is one, so a client without a table lets
    // every button reach the game.
    if (typeof options.mappingTable === 'string' && options.mappingTable) {
      args.push('--omnicast-mapping=' + options.mappingTable);
    }
    if (!settings.clipboard) args.push('--no-clipboard-autosync');
    if (settings.keepActive) args.push('--keep-active');
    if (!options.virtualDisplay && settings.screenOff) args.push('--turn-screen-off');
    if (!options.virtualDisplay && settings.showTouches) args.push('--show-touches');
  }
  if (options.record) {
    args.push('--record=' + options.record);
    if (audio !== 'off') {
      if (!options.liveAudioCodec) args.push('--audio-codec=aac');
      if (!options.callCapture) args.push('--require-audio');
    }
    if (options.callCapture) args.push('--no-audio-playback');
  }
  if (options.audioOnly) args.push('--no-video', '--no-playback');
  else if (options.camera) args.push('--video-source=camera', '--camera-facing=' + options.camera);
  // The capture section offers a camera size and a camera frame rate. They
  // are only sent when the client is showing a camera, because the client
  // refuses to start when it is given a camera option with a screen source.
  if (options.camera && options.capture) {
    if (options.capture.cameraSize) args.push('--camera-size=' + options.capture.cameraSize);
    if (options.capture.cameraFps) args.push('--camera-fps=' + options.capture.cameraFps);
    if (options.capture.cameraId) args.push('--camera-id=' + options.capture.cameraId);
  }
  // The advanced flags are the options of the native client that the
  // ordinary settings do not cover.
  //
  // The camera options only mean something when the mirror shows a camera,
  // and the sound options only when there is sound, so they are left out
  // otherwise: the client would refuse to start with them.
  //
  // The name of the virtual display is the same. The client refuses it when
  // the source is a camera, and it only names a display the client creates,
  // so it is left out when no new display is asked for.
  const advanced = advancedFlagArgs(settings.advancedFlags);
  const camera = options.camera ? advanced.filter(arg => arg.startsWith('--camera-')) : [];
  const sound = audio === 'off' ? [] : advanced.filter(arg => arg.startsWith('--audio-'));
  const virtual = options.virtualDisplay && !options.camera
    ? advanced.filter(arg => arg.startsWith('--vd-name'))
    : [];
  const rest = advanced.filter(arg => !arg.startsWith('--camera-')
    && !arg.startsWith('--audio-')
    && !arg.startsWith('--vd-name'));
  args.push(...rest, ...virtual, ...camera, ...sound);
  return args;
}

async function resolveLauncher(adb, route, pkg, userArgs = []) {
  const result = await adb([...route, 'shell', 'cmd', 'package', 'resolve-activity', '--brief', ...userArgs,
    '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-p', pkg]);
  const component = result.trim().split(/\r?\n/).at(-1);
  if (!/^[a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+$/.test(component) || !component.startsWith(pkg + '/'))
    throw unsupported('This app has no available launcher activity on the phone.');
  return component;
}

module.exports = { macUsbDebuggingModels, findTools, groupDevices, identityFor, mirrorArgs, readDevices, resolveLauncher, run, validateAddress, engineFallbackState };
