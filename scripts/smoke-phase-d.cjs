'use strict';

// A smoke test for the Phase D features: the clipboard, the virtual keyboard,
// the session statistics and the recording destination.
//
// The unit tests read the source of the page and of the scripts, so they
// prove the ids are there and the script mentions the right things. They do
// not prove the page actually runs. The Game control page passed eleven unit
// tests and was still completely broken: the mapping editor threw the moment
// it opened, because a wrapper div and the select inside it shared an id.
//
// This test opens the real page in a real browser, gives it the same
// channels the app gives it, drives the new features the way a user does and
// reports any error the page raises.
//
// The page is served over the "omnicast" scheme, the way the app serves it,
// because the preload asks the page for the channel list before it hands the
// window its channels.
//
// It is not part of "node --test" because it needs a display. Run it with:
//   node_modules/.bin/electron scripts/smoke-phase-d.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, protocol, ipcMain } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const { layout: keyboardLayout } = require('../src/virtual-keyboard.cjs');
const { rows: sessionStatRows } = require('../src/session-stats.cjs');
const { FLAGS: ADVANCED_FLAGS, normalizeAdvancedFlags } = require('../src/advanced-flags.cjs');
const { themeTable } = require('../src/theme.cjs');
const { capabilitySummary, meterSummary, parseCapabilities, parseMeters } = require('../src/device-meters.cjs');
const { buildInfo } = require('../src/build-info.cjs');
const {
  AUDIO_SOURCES: CAPTURE_AUDIO_SOURCES,
  CAMERA_RATES: CAPTURE_CAMERA_RATES,
  CAMERA_SIZES: CAPTURE_CAMERA_SIZES,
  SOURCES: CAPTURE_SOURCES,
} = require('../src/capture-section.cjs');

const root = path.resolve(__dirname, '..');
const ui = path.join(root, 'src', 'ui');

// The files the page asks for that live in node_modules. Without them the
// page's own scripts 404, and the test proves nothing.
const vendors = new Map([
  ['/ghostty.js', require.resolve('ghostty-web')],
  ['/ghostty-vt.wasm', require.resolve('ghostty-web/ghostty-vt.wasm')],
  ['/jsqr.js', require.resolve('jsqr')],
  ['/qrcode.js', require.resolve('qrcode-generator')],
]);

app.setName('OmniCastSmokePhaseD');
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([
  { scheme: 'omnicast', privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// The state the page sees. One phone, connected over USB, with a live
// session that carries the control relay.
const phone = {
  key: 'abc123',
  name: 'Test Phone',
  brand: 'Google',
  model: 'Pixel 8',
  status: 'device',
  connections: [
    {
      kind: 'usb',
      state: 'device',
      transport: 'usb',
      model: 'Pixel 8',
      brand: 'Google',
      powerActions: ['wake', 'off', 'restart', 'normal'],
    },
  ],
};

const state = {
  phones: [phone],
  sessions: [{
    key: 'abc123', kind: 'usb', clock: Date.now(), state: 'running', down: 4_500_000, up: 120_000,
    recording: false, recordingReady: false, finalizing: false, hasRelay: true,
    keepActive: false, audio: 'off', camera: false, micActive: false, cameraActive: false,
    protectedScreen: false, physicalFallback: false, captureWarning: '',
    startedAt: Date.now() - 65_000,
    options: { size: '1080', fps: 60, codec: 'h264', decoder: 'auto' },
    stats: sessionStatRows({
      startedAt: Date.now() - 65_000,
      down: 4_500_000,
      up: 120_000,
      options: { size: '1080', fps: 60, codec: 'h264', decoder: 'auto' },
    }),
  }],
  events: [
    { time: Date.now() - 3000, type: 'Connection', message: 'The phone connected over USB.' },
    { time: Date.now() - 2000, type: 'Relay', message: 'The relay socket opened.' },
    { time: Date.now() - 1000, type: 'Error', message: 'The mirror engine exited.' },
  ],
  failures: [
    { time: Date.now() - 1000, type: 'Error', category: 'Main process failure', title: 'Main process failure',
      message: 'The mirror engine exited.', filed: false },
  ],
  logRules: {
    failureTypes: ['Error', 'Failure', 'Crash'],
    failureWords: ['failed', 'failure', 'could not', 'cannot', 'unable', 'refused', 'denied', 'timed out', 'crashed'],
    reportCategories: ['Interface failure', 'Renderer crash', 'Main process failure'],
  },
  error: '',
  canMix: false,
  controlLibrary: [],
  transfers: [],
  lastBackups: [],
  backupFolders: ['DCIM', 'Pictures', 'Download'],
  // The layers of the virtual keyboard, so the switcher is drawn.
  virtualLayers: ['letters', 'symbols', 'numbers', 'navigation', 'functions'],
  // The live streaming platforms, so the picker is drawn from them.
  streamPlatforms: [
    { id: 'youtube', label: 'YouTube', url: 'rtmp://a.rtmp.youtube.com/live2', format: 'flv', credential: 'key',
      servers: [{ label: 'Primary', url: 'rtmp://a.rtmp.youtube.com/live2' }, { label: 'Backup', url: 'rtmp://b.rtmp.youtube.com/live2' }],
      note: 'Create a live stream in YouTube Studio, then paste the stream key.' },
    { id: 'twitch', label: 'Twitch', url: 'rtmp://ingest.global-contribute.live-video.net/app', format: 'flv', credential: 'key',
      servers: [{ label: 'Global', url: 'rtmp://ingest.global-contribute.live-video.net/app' }],
      note: 'Use the stream key from Twitch.' },
    { id: 'cloudflare', label: 'Cloudflare Stream (WHIP)', url: '', format: 'whip', credential: 'urlSecret',
      servers: [], note: 'Paste the whole WHIP endpoint URL.' },
    { id: 'custom', label: 'Custom RTMP or WHIP', url: '', format: 'flv', credential: 'key',
      servers: [], note: 'Paste any RTMP or WHIP URL.' },
  ],
  // A saved custom site, so the list of the sites is drawn.
  streamCustomSites: [{ name: 'My server', url: 'rtmp://a.b/live', format: 'flv' }],
  // The capture section. The tables come from the main process, so the
  // pickers are drawn from them.
  captureSources: CAPTURE_SOURCES,
  captureAudioSources: CAPTURE_AUDIO_SOURCES,
  captureCameraSizes: CAPTURE_CAMERA_SIZES,
  captureCameraRates: CAPTURE_CAMERA_RATES,
  // The connection problems, so the Logs page shows the panel with a
  // problem and its answer.
  connectionProblems: [
    { id: 1, time: Date.now() - 120000, title: 'The phone is waiting for permission',
      problem: 'Pixel 7 · USB · unauthorized', state: 'unauthorized', kind: 'caution',
      solution: 'Unlock the phone and tap "Allow USB debugging" in the dialog it shows. Tick "Always allow from this computer" so it does not ask again.' },
    { id: 2, time: Date.now() - 30000, title: 'The connection to the phone failed',
      problem: 'adb: device offline', state: '', kind: 'caution',
      solution: 'The phone is connected but not answering. Unplug the cable and plug it back in.' },
  ],
  // The engine the app fell back to, so the Logs page can say that the
  // older engine is being used and why.
  engineFallback: {
    binary: '/tools/omnicast-mirror-5.1',
    version: '5.1',
    reason: 'The new engine did not work (The engine did not answer in time.) '
      + 'The engine that worked before is being used instead.',
  },
  // The transfers that have finished, so the panel can show what they cost.
  transferRows: [
    { direction: 'To the phone', count: 2, bytes: 1500000, ms: 3000, text: '1.5 MB · 3.0 s · 0.50 MB/s' },
    { direction: 'From the phone', count: 1, bytes: 2000000, ms: 4000, text: '2.0 MB · 4.0 s · 0.50 MB/s' },
  ],
  transferTotals: { count: 2, bytes: 3500000, ms: 7000, size: '3.5 MB', time: '7.0 s', rate: '0.50 MB/s' },
  downloads: [],
  tasks: [],
  autoPull: {
    enabled: true,
    folder: 'Download',
    folders: ['Download', 'Documents', 'Movies', 'Music', 'Pictures'],
    destination: '/tmp/omnicast-pulled',
    intervalSeconds: 20,
    phones: {
      abc123: {
        lastRun: Date.now(),
        arrivals: [{ folder: '/tmp/omnicast-pulled/OmniCast-pulled-1', files: ['report.pdf'], at: Date.now() }],
        error: '',
      },
    },
  },
  settings: {
    clipboard: true,
    recordingDestination: '',
    advancedFlags: normalizeAdvancedFlags({}),
    autoPull: { enabled: true, folder: 'Download', destination: '/tmp/omnicast-pulled', intervalSeconds: 20 },
    theme: { accent: 'mint', contrast: 'plain', density: 'comfortable' },
    // The live stream settings, so the streaming card has a platform.
    stream: { platform: 'youtube', url: '', customSites: [{ name: 'My server', url: 'rtmp://a.b/live', format: 'flv' }] },
  },
  powerLabels: {
    wake: 'Wake',
    off: 'Power off',
    restart: 'Restart',
    normal: 'Power on',
    safeMenu: 'Safe mode',
    recovery: 'Recovery',
    loader: 'Bootloader',
    fastbootd: 'Fastboot',
  },
  platform: process.platform,
  otg: false,
  groupMirror: null,
  advancedFlagTable: ADVANCED_FLAGS,
  themeTable: themeTable(),
  build: buildInfo({
    version: '2.1.4',
    engine: '5.0.1',
    electron: '45.3.3',
    chrome: '140.0.0',
    node: '24.0.0',
    platform: process.platform,
    arch: process.arch,
  }),
};

// The clipboard the phone answers with.
const phoneClipboard = 'text from the phone';

const clipboardCalls = { set: [], push: [], get: 0 };

// The keys the page sent to the phone.
const virtualCalls = [];

// The checks the page asked the main process to run.
const autoPullCalls = { check: 0, destination: 0 };

// The app answers every channel with {ok, result}, and the page checks the
// flag before it uses the value. The test answers the same way.
function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try { return { ok: true, result: await fn(...args) }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
}

state.calls = [{ id: 'sample', status: 'saved', type: 'meeting', contact: 'Test host', notes: 'Test notes',
  startedAt: new Date().toISOString(), warnings: [], files: [{name: 'sample.mp4', role: 'screen'}], device: {name: 'Test phone'} }];
const libraryActions = new Map();
for (const channel of ['call-edit', 'call-rename', 'call-trash', 'calling-launch']) {
  handle(channel, (...args) => { libraryActions.set(channel, args); return true; });
}
handle('calling-apps', () => [{ id: 'com.tinder', name: 'Tinder', recognized: true },
  { id: 'com.sample', name: 'Other', recognized: false }]);
handle('state', () => state);
handle('connection-dismiss', id => {
  state.dismissedProblem = id;
  return state;
});
handle('cancel-recovery', requestId => {
  state.pendingMirrors = state.pendingMirrors.filter(item => item.requestId !== requestId);
  BrowserWindow.getAllWindows()[0].webContents.send('state', state);
});
handle('settings', (options) => {
  state.settings = { ...state.settings, ...(options || {}) };
  if (options?.advancedFlags) {
    state.settings.advancedFlags = normalizeAdvancedFlags(options.advancedFlags);
  }
  // The stream settings are merged with the ones already stored, so a partial
  // update does not lose the custom sites.
  if (options?.stream) {
    state.settings.stream = { ...(state.settings.stream || {}), ...options.stream };
  }
  return state.settings;
});
handle('clipboard-set', (key, kind, text) => { clipboardCalls.set.push(text); return true; });
handle('clipboard-push', (key, kind, text) => { clipboardCalls.push.push(text); return true; });
handle('clipboard-get', () => { clipboardCalls.get += 1; return phoneClipboard; });
handle('virtual-input', () => true);
handle('recording-destination', () => '/tmp/omnicast-recordings');
handle('recording-destination-current', () => '/tmp/omnicast-recordings');
// The camera sizes of a phone. The test answers with the list a phone gives,
// so the picker is drawn with the sizes the phone really has.
handle('capture-cameras', () => ({
  sizes: [{ value: '1920x1080', label: '1920 x 1080' }, { value: '1280x720', label: '1280 x 720' }],
  ids: ['0', '1'],
}));
handle('virtual-key', (key, kind, id, modifiers) => {
  virtualCalls.push({ id, modifiers: modifiers || [] });
  return true;
});
handle('virtual-keyboard-layout', (type, options) => keyboardLayout(type, options || {}));
handle('auto-pull-check', (key, kind) => {
  autoPullCalls.check += 1;
  return { folder: '/tmp/omnicast-pulled/OmniCast-pulled-1', pulled: ['report.pdf'], failed: [] };
});
handle('auto-pull-destination', () => { autoPullCalls.destination += 1; return '/tmp/omnicast-pulled'; });
handle('auto-pull-destination-current', () => '/tmp/omnicast-pulled');
handle('auto-pull-reveal', () => true);

// The meters and the capabilities of the phone. The test feeds the parsers
// the output a real phone gives, so the panel shows what it would show on
// the device.
const meterOutput = [
  'STAT=cpu  600 0 300 0 100 0 0 0 0 0',
  'ENDSTAT=cpu  620 0 310 70 100 0 0 0 0 0',
  'MEM=MemTotal:       8000000 kB',
  'MemFree:         1000000 kB',
  'MemAvailable:    2000000 kB',
  'BAT=  level: 80',
  '  status: 3',
  '  health: 2',
  '  temperature: 300',
  'THERM=Current temperatures from HAL:',
  '  Temperature{mValue=45.0, mType=0, mName=CPU0, mStatus=0}',
  '  Temperature{mValue=33.0, mType=2, mName=battery, mStatus=0}',
].join('\n');
const capabilityOutput = [
  'CODECS=video/avc',
  'Decoder "c2.qti.avc.decoder" supports',
  'Encoder "c2.qti.avc.encoder" supports',
  'video/hevc',
  'Encoder "c2.qti.hevc.encoder" supports',
  'DISPLAY=Physical size: 1080x2400',
  'Physical density: 420',
  'FREEFORM=1',
  'FEATURES=android.hardware.touchscreen,android.hardware.microphone,android.hardware.wifi,',
  'HARDWARE=rhol',
  'rk3399',
  'MEMTOTAL=MemTotal:       8000000 kB',
  'ABL=34',
].join('\n');
handle('meters', () => {
  const meters = parseMeters(meterOutput);
  return { meters, rows: meterSummary(meters),sampledAt:Date.now() };
});
handle('capabilities', () => {
  const capabilities = parseCapabilities(capabilityOutput, { sdk: 34, model: 'Pixel 8', manufacturer: 'Google' });
  return { capabilities, lines: capabilitySummary(capabilities) };
});
// The quick settings tiles of the phone. The device panel reads them on a
// timer, so the test has to answer: an unanswered channel pops an error
// notice every few seconds and the page drowns in them.
handle('desktop-mode-state', () => ({ supported: true, enabled: true }));
handle('desktop-mode-apps', () => [{ package: 'com.android.settings' }]);
handle('bridge-devices', platform => [platform === 'ios' ? '00008000-0011223344556677' : 'HDC-TEST']);
handle('bridge-details', () => 'ProductType  iPhone');
handle('terminal-start', (key, kind, size) => {
  if (kind !== 'harmony' || key !== 'HDC-TEST' || !(size?.cols > 0 && size?.rows > 0)) throw new Error('Unexpected terminal target or size.');
  return {id: 'terminal-test'};
});
handle('terminal-stop', () => true);
handle('external-display-tools', () => ({}));
handle('device-tiles', () => ({ groups: [] }));
handle('device-tile-states', () => ({}));
handle('quick-tiles', () => []);
handle('info', () => ({}));

// The page asks for this one when the preload starts, so it must answer.
handle('omni-assets', () => []);

// The page asks for these on load, so they must answer.
handle('download-destination-current', () => '');
handle('issue-report', () => true);
handle('control-state', () => ({}));
handle('stream-key', () => true);
handle('stream-saved', () => true);

// The storage browser.
//
// The tree is the one a scan leaves behind, and the page walks it. The test
// answers with a small tree so the navigation, the folder list and the file
// actions can be driven the way a user drives them.
const storageNodes = new Map();
function storageNode(id, parent, name, path, type, size = 0) {
  const node = { id, parent, name, path, type, size, children: [] };
  storageNodes.set(id, node);
  if (parent !== null) storageNodes.get(parent).children.push(id);
  return node;
}
storageNode('0', null, 'sdcard', '/sdcard', 'directory', 0);
storageNode('1', '0', 'Download', '/sdcard/Download', 'directory', 0);
storageNode('2', '0', 'Documents', '/sdcard/Documents', 'directory', 0);
storageNode('3', '1', 'photo.jpg', '/sdcard/Download/photo.jpg', 'file', 4096);
storageNode('4', '1', 'notes.txt', '/sdcard/Download/notes.txt', 'file', 128);
const storageCalls = { rename: [], move: [], delete: [], open: [] };
function storageBrowse(id) {
  const entry = storageNodes.get(String(id));
  if (!entry) throw new Error('Scan this phone to browse its files.');
  const breadcrumbs = [];
  let parent = entry;
  while (parent) {
    breadcrumbs.unshift({ id: parent.id, name: parent.name });
    parent = storageNodes.get(parent.parent);
  }
  const children = entry.children.map(child => {
    const node = storageNodes.get(child);
    return { id: node.id, name: node.name, size: node.size, type: node.type, path: node.path };
  }).sort((a, b) => b.size - a.size || a.name.localeCompare(b.name));
  return {
    key: 'abc123',
    entry: { id: entry.id, path: entry.path, parent: entry.parent },
    children, breadcrumbs,
    stats: { files: 2, directories: 2, bytes: 4224, errors: 0, skipped: 0, scanMs: 120 },
  };
}
handle('storage-scan', () => storageBrowse('0'));
handle('storage-browse', (key, id) => storageBrowse(id));
handle('storage-folders', () => {
  const out = [];
  const walk = (node, depth) => {
    out.push({ id: node.id, name: node.name, path: node.path, depth });
    for (const child of node.children) {
      const kid = storageNodes.get(child);
      if (kid && kid.type === 'directory') walk(kid, depth + 1);
    }
  };
  walk(storageNodes.get('0'), 0);
  return out;
});
handle('storage-mkdir', (key, id, name) => '/sdcard/' + name);
handle('storage-download', () => '/tmp/omnicast-downloads/photo.jpg');
handle('storage-rename', (key, id, name) => {
  storageCalls.rename.push({ id, name });
  const node = storageNodes.get(String(id));
  if (node) node.name = name;
  return node?.path || '';
});
handle('storage-move', (key, id, destinationId) => {
  storageCalls.move.push({ id, destinationId });
  return '/sdcard/Documents/moved';
});
handle('storage-delete', (key, id) => {
  storageCalls.delete.push(id);
  return '/sdcard/Download/photo.jpg';
});
handle('storage-open-on-phone', (key, id) => {
  storageCalls.open.push(id);
  return '/sdcard/Download/photo.jpg';
});
handle('storage-path', (key, id) => storageNodes.get(String(id))?.path || '');

app.whenReady().then(async () => {
  // A file the page asks for that is not served is a 404, and the feature it
  // belongs to silently does not work. This is how the capture page and the
  // popup system were both missing from the release without anything
  // noticing, so the test watches for it.
  const missingFiles = [];

  protocol.handle('omnicast', (request) => {
    const url = new URL(request.url);
    const name = url.pathname === '/' ? '/index.html' : url.pathname;
    // The files the page asks for that live in node_modules. Without them
    // the page's own scripts 404, and the test proves nothing.
    const vendor = vendors.get(name);
    if (vendor) return new Response(fs.readFileSync(vendor));
    const file = path.join(ui, path.normalize(name).replace(/^(\.\.[/\\])+/, ''));
    if (!fs.existsSync(file)) {
      missingFiles.push(name);
      return new Response('not found', { status: 404 });
    }
    return new Response(fs.readFileSync(file));
  });

  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(root, 'src', 'preload.cjs'),
    },
  });

  const problems = [];
  window.webContents.on('console-message', (event, level, message, line, sourceId) => {
    // level 3 is an error in Electron.
    if (level >= 3) {
      problems.push('console: ' + message + ' @ ' + sourceId + ':' + line);
      console.log('CONSOLE ERROR  ' + message + ' @ ' + sourceId + ':' + line);
    }
  });
  window.webContents.on('preload-error', (event, file, error) => {
    problems.push('preload: ' + file + ' ' + error.message);
  });

  await window.loadURL('omnicast://app/index.html');
  await new Promise(resolve => setTimeout(resolve, 1200));

  state.pendingMirrors = [{ name: 'Other phone', kind: 'usb', slot: '', check: 2, total: 8, requestId: 'test-retry' }];
  window.webContents.send('state', state);
  await window.webContents.executeJavaScript(`(async () => {
    const list = document.getElementById('pending-mirror-list');
    if (!list.textContent.includes('Other phone') || !list.textContent.includes('Check 2 of 8')) throw Error('Missing recovery progress');
    list.querySelector('button').click();
    await new Promise(resolve => setTimeout(resolve, 200));
    if (!list.hidden || !document.querySelector('[data-stop-session]')) throw Error('Cancel changed another session');
  })()`);
  console.log('PASS  Cancel reconnect leaves another mirror running');

  await window.webContents.executeJavaScript(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    document.querySelector('.tab[data-page="calls"]').click(); await wait(200);
    function clickLibrary(label) {
      const button = [...document.querySelectorAll('#call-library button')].find(b => b.textContent === label);
      if (!button) throw Error('Missing call library action: ' + label);
      button.click();
    }
    clickLibrary('Edit details');
    if (!document.getElementById('call-edit-dialog').open) throw Error('Recording editor did not open');
    document.getElementById('call-edit-notes').value = 'Revised';
    document.getElementById('call-edit-form').requestSubmit(); await wait(100);
    clickLibrary('Rename screen'); await wait(80);
    document.getElementById('value-text').value = 'Interview';
    document.querySelector('#value-dialog form').requestSubmit(); await wait(100);
    clickLibrary('Move recording to Trash');
    document.getElementById('calling-list').click(); await wait(100);
    const select = document.getElementById('calling-app');
    if (select.options.length !== 1) throw Error('Installed chat app was missing');
    document.getElementById('calling-all').click();
    if (select.options.length !== 2) throw Error('Other installed apps were missing');
    select.value = 'com.tinder'; document.getElementById('calling-open').click(); await wait(100);
    document.querySelector('.tab[data-page="devices"]').click();
  })()`);
  if (libraryActions.get('call-edit')?.[1]?.notes !== 'Revised' || libraryActions.get('call-rename')?.[2] !== 'Interview'
    || !libraryActions.has('call-trash') || libraryActions.get('calling-launch')?.[1] !== 'com.tinder') {
    throw Error('The Call library or installed app selection sent the wrong action');
  }
  console.log('PASS  Call library edit, rename and Trash, installed Android app selection');
  let result;
  try {
    result = await window.webContents.executeJavaScript(`(async () => {
    const out = { checks: {} };
    const wait = (ms) => new Promise(r => setTimeout(r, ms));

    // The clipboard section of the phone controls.
    const section = document.querySelector('.clipboard-block');
    out.checks.clipboardSection = Boolean(section);
    out.checks.clipboardPush = Boolean(document.querySelector('[data-action="clipboardPush"]'));
    out.checks.clipboardGet = Boolean(document.querySelector('[data-action="clipboardGet"]'));
    out.checks.clipboardSend = Boolean(document.querySelector('[data-action="clipboardSend"]'));
    out.checks.clipboardField = Boolean(document.getElementById('clipboard-text'));

    // The buttons must be usable, because the session carries a relay.
    const pushButton = document.querySelector('[data-action="clipboardPush"]');
    out.checks.clipboardEnabled = Boolean(pushButton) && !pushButton.disabled;

    // Type a text and send it, so the manual paste path is driven.
    const field = document.getElementById('clipboard-text');
    if (field) {
      field.value = 'hello from the test';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    document.querySelector('[data-action="clipboardSend"]')?.click();
    await wait(500);
    out.checks.clipboardFieldCleared = field?.value === '';
    // The message is a popup now, not a line of text in the page.
    const popups = document.querySelectorAll('#notice-stack .popup');
    out.checks.notice = popups.length ? popups[popups.length - 1].querySelector('.popup-text')?.textContent || '' : '';
    out.checks.popupCount = popups.length;
    out.checks.popupKind = popups.length ? popups[popups.length - 1].className : '';
    out.checks.popupHasIcon = Boolean(popups.length && popups[popups.length - 1].querySelector('.popup-icon svg use'));
    out.checks.popupHasClose = Boolean(popups.length && popups[popups.length - 1].querySelector('.popup-close'));

    // A function the phone does not have must show the caution sign.
    const caution = window.omniPopup.show('This phone does not have that control.', 'caution', 'Unknown command');
    await wait(120);
    out.checks.cautionPopup = caution?.className.includes('popup-caution') === true;
    out.checks.cautionIcon = caution?.querySelector('svg use')?.getAttribute('href') || '';
    out.checks.cautionHasDetail = caution?.querySelector('.popup-detail')?.textContent || '';
    caution?.querySelector('.popup-close')?.click();
    await wait(320);
    out.checks.cautionClosed = document.querySelectorAll('#notice-stack .popup.closing').length === 0;

    // A failure must show the cross.
    const failure = window.omniPopup.show('The mirror engine exited.', 'error');
    await wait(120);
    out.checks.errorPopup = failure?.className.includes('popup-error') === true;
    out.checks.errorIcon = failure?.querySelector('svg use')?.getAttribute('href') || '';
    window.omniPopup.clear();
    await wait(320);

    // The virtual keyboard dialog must open.
    document.querySelector('[data-action="keyboard"]')?.click();
    await wait(400);
    const dialog = document.getElementById('virtual-dialog');
    out.checks.keyboardOpen = Boolean(dialog && dialog.open);
    out.checks.keyboardKeys = document.querySelectorAll('#virtual-keys button').length;
    out.checks.keyboardRows = document.querySelectorAll('#virtual-keys > div').length;

    // Type a letter. The key must be sent to the phone as it is pressed.
    document.querySelector('#virtual-keys button[data-virtual="a"]')?.click();
    await wait(250);
    out.checks.keyboardPreview = document.getElementById('virtual-field')?.value || '';

    // The shift key is sticky: it arms the next letter and then clears.
    const shift = document.querySelector('#virtual-keys button[data-virtual="__shift"]');
    out.checks.shiftPresent = Boolean(shift);
    shift?.click();
    await wait(250);
    // The keys are redrawn, so the old node is stale and must be read again.
    out.checks.shiftLabel = document.querySelector('#virtual-keys button[data-virtual="__shift"]')?.textContent || '';
    const upper = document.querySelector('#virtual-keys button[data-virtual="b"]');
    out.checks.upperLabel = upper?.textContent || '';
    out.checks.upperText = upper?.dataset.text || '';
    upper?.click();
    await wait(250);

    // The symbol layer swaps the letters for the symbols.
    document.querySelector('#virtual-keys button[data-virtual="__symbols"]')?.click();
    await wait(250);
    const bang = document.querySelector('#virtual-keys button[data-virtual="1"]');
    out.checks.symbolLabel = bang?.textContent || '';
    out.checks.symbolModifiers = bang?.dataset.modifiers || '';
    // The symbol layer must have no letter left.
    out.checks.symbolHasLetter = Boolean(document.querySelector('#virtual-keys button[data-virtual="q"]'));
    bang?.click();
    await wait(250);

    // The layer switcher must be drawn, from the layers the main process
    // published, and it must say which one is open.
    out.checks.layerButtons = document.querySelectorAll('#virtual-keys button[data-virtual-layer]').length;
    out.checks.layerOpen = document.querySelector('#virtual-keys button[data-virtual-layer][aria-pressed="true"]')
      ?.dataset.virtualLayer || '';

    // The number layer holds the digits alone.
    document.querySelector('#virtual-keys button[data-virtual-layer="numbers"]')?.click();
    await wait(250);
    out.checks.numberHasDigit = Boolean(document.querySelector('#virtual-keys button[data-virtual="7"]'));
    out.checks.numberHasLetter = Boolean(document.querySelector('#virtual-keys button[data-virtual="q"]'));

    // The navigation layer holds the keys that move the caret.
    document.querySelector('#virtual-keys button[data-virtual-layer="navigation"]')?.click();
    await wait(250);
    out.checks.navigationHasArrow = Boolean(document.querySelector('#virtual-keys button[data-virtual="left"]'));
    out.checks.navigationHasTab = Boolean(document.querySelector('#virtual-keys button[data-virtual="tab"]'));

    // The function layer holds the twelve function keys.
    document.querySelector('#virtual-keys button[data-virtual-layer="functions"]')?.click();
    await wait(250);
    out.checks.functionHasF1 = Boolean(document.querySelector('#virtual-keys button[data-virtual="f1"]'));
    out.checks.functionHasF12 = Boolean(document.querySelector('#virtual-keys button[data-virtual="f12"]'));

    // A navigation key goes to the phone as it is pressed.
    document.querySelector('#virtual-keys button[data-virtual-layer="navigation"]')?.click();
    await wait(250);
    document.querySelector('#virtual-keys button[data-virtual="left"]')?.click();
    await wait(250);

    dialog?.close();
    await wait(200);

    // The dial pad must open too, with its own layout.
    document.querySelector('[data-action="dial"]')?.click();
    await wait(400);
    const dial = document.getElementById('virtual-dialog');
    out.checks.dialOpen = Boolean(dial && dial.open);
    out.checks.dialKeys = document.querySelectorAll('#virtual-keys button').length;
    out.checks.dialClass = document.getElementById('virtual-keys')?.className || '';
    out.checks.dialHasLetters = Boolean(document.querySelector('#virtual-keys button[data-virtual="q"]'));
    document.querySelector('#virtual-keys button[data-virtual="5"]')?.click();
    await wait(250);
    out.checks.dialPreview = document.getElementById('virtual-field').value === '5';
    dial?.close();
    await wait(200);

    // The session statistics panel.
    const stats = document.querySelector('.session-stats');
    out.checks.statsPanel = Boolean(stats);
    out.checks.statsText = (stats?.textContent || '').replace(/\\s+/g, ' ').trim();

    // The recording destination is remembered.
    const destination = await window.omni.recordingDestinationCurrent();
    out.checks.destination = destination;

    // The advanced flags section of the settings.
    document.querySelector('.tab[data-page="settings"]')?.click();
    await wait(400);
    const flags = document.getElementById('advanced-flags');
    out.checks.flagsSection = Boolean(flags);
    out.checks.flagsToggles = flags?.querySelectorAll('input[type="checkbox"]').length || 0;
    out.checks.flagsPickers = flags?.querySelectorAll('select').length || 0;
    out.checks.flagsFields = flags?.querySelectorAll('input[type="text"]').length || 0;
    out.checks.flagsNames = [...(flags?.querySelectorAll('[name^="flag:"]') || [])]
      .map(field => field.name).slice(0, 4);
    out.checks.flagsPick = flags?.querySelector('select[name="flag:renderDriver"]')?.options.length || 0;
    // The name of the virtual display is a free field, so it has to be one
    // of the fields and not one of the toggles or the pickers.
    out.checks.flagsVdName = flags?.querySelector('input[type="text"][name="flag:vdName"]')?.value ?? '';

    // Turn a flag on and save, so the path to the preferences is driven.
    const toggle = flags?.querySelector('input[name="flag:alwaysOnTop"]');
    if (toggle) toggle.checked = true;
    const picker = flags?.querySelector('select[name="flag:renderDriver"]');
    if (picker) picker.value = 'opengl';
    const vdName = flags?.querySelector('input[type="text"][name="flag:vdName"]');
    if (vdName) vdName.value = 'OmniCast';
    document.getElementById('settings-form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(600);
    out.checks.flagsSaved = await window.omni.state();
    out.checks.flagsSaved = out.checks.flagsSaved?.result?.settings?.advancedFlags || {};

    // The auto pull section of the settings: the watched folder, the interval
    // and the switch. The folders offered must be the ones the phone has.
    const pull = document.getElementById('auto-pull');
    out.checks.autoPullSection = Boolean(pull);
    const folderPicker = pull?.querySelector('select[name="autoPullFolder"]');
    out.checks.autoPullFolders = [...(folderPicker?.options || [])].map(o => o.value);
    const intervalPicker = pull?.querySelector('select[name="autoPullInterval"]');
    out.checks.autoPullIntervals = [...(intervalPicker?.options || [])].map(o => o.value);
    out.checks.autoPullSwitch = Boolean(pull?.querySelector('input[name="autoPullEnabled"]'));

    // The live streaming section. The platform list comes from the main
    // process, so the picker must offer the published platforms, and the
    // servers of the chosen one must be there.
    const streamPicker = document.querySelector('select[name="streamPlatform"]');
    out.checks.streamPlatforms = [...(streamPicker?.options || [])].map(o => o.value);
    out.checks.streamNote = (document.getElementById('stream-platform-note')?.textContent || '').trim();
    out.checks.streamServers = [...(document.querySelector('select[name="streamServer"]')?.options || [])]
      .map(o => o.value);
    out.checks.streamUrlField = Boolean(document.querySelector('input[name="streamUrl"]'));
    out.checks.streamSites = document.querySelectorAll('[data-stream-site-remove]').length;
    // Choosing another platform must bring its own servers.
    if (streamPicker) {
      streamPicker.value = 'twitch';
      streamPicker.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(300);
    }
    out.checks.streamServersAfter = [...(document.querySelector('select[name="streamServer"]')?.options || [])]
      .map(o => o.value);
    out.checks.streamNoteAfter = (document.getElementById('stream-platform-note')?.textContent || '').trim();

    // Saving must carry the destination URL and the saved sites to the main
    // process, and the stream key must not be among them.
    const urlField = document.querySelector('input[name="streamUrl"]');
    if (urlField) urlField.value = 'rtmp://chosen.example.test/live';
    document.getElementById('settings-form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(600);
    const savedStream = (await window.omni.state())?.result?.settings?.stream || {};
    out.checks.streamSavedUrl = savedStream.url || '';
    out.checks.streamSavedSites = (savedStream.customSites || []).map(site => site.name);
    out.checks.streamSavedPlatform = savedStream.platform || '';

    // Removing a destination used to rebuild the entire form and discard unrelated edits.
    const preferences = document.getElementById('settings-form');
    preferences.elements.fps.value = '15';
    preferences.querySelector('[data-stream-site-remove]')?.click();
    out.checks.settingsDraftSurvivesRemove = preferences.elements.fps.value === '15' && !preferences.querySelector('[data-stream-site-remove]');
    const search = document.getElementById('settings-find');
    search.value = 'catalogue';
    search.dispatchEvent(new Event('input'));
    out.checks.settingsFindsCatalogue = !document.querySelector('.about-app').hidden && document.getElementById('issue-form').hidden;
    search.value = 'unfindable-text';
    search.dispatchEvent(new Event('input'));
    out.checks.settingsEmptySearch = document.getElementById('settings-matches').textContent.includes('No matching settings') && document.querySelector('.about-app').hidden;
    search.value = '';
    search.dispatchEvent(new Event('input'));

    // The capture section. The source list comes from the main process, so
    // the picker must offer the published sources, and the camera options
    // must only appear when a camera is the source.
    document.querySelector('.tab[data-page="captures"]')?.click();
    await wait(400);
    const sourcePicker = document.getElementById('capture-source');
    out.checks.captureSources = [...(sourcePicker?.options || [])].map(o => o.value);
    out.checks.captureAudio = [...(document.getElementById('capture-audio')?.options || [])].map(o => o.value);
    out.checks.captureDevices = [...(document.getElementById('capture-device')?.options || [])].length;
    out.checks.captureCameraHidden = document.getElementById('capture-camera-options')?.hidden;
    out.checks.captureStatus = (document.getElementById('capture-status')?.textContent || '').trim();
    // Choosing a camera must show the camera options.
    if (sourcePicker) {
      sourcePicker.value = 'camera';
      sourcePicker.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(250);
    }
    out.checks.captureCameraShown = !document.getElementById('capture-camera-options')?.hidden;
    out.checks.captureFacing = [...(document.getElementById('capture-facing')?.options || [])].map(o => o.value);
    // The microphone on its own has no picture, so it needs a sound.
    if (sourcePicker) {
      sourcePicker.value = 'microphone';
      sourcePicker.dispatchEvent(new Event('change', { bubbles: true }));
      await wait(250);
    }
    out.checks.captureMicStatus = (document.getElementById('capture-status')?.textContent || '').trim();
    // Asking the phone must fill the size picker with what the phone said.
    document.getElementById('capture-cameras')?.click();
    await wait(400);
    out.checks.captureSizes = [...(document.getElementById('capture-size')?.options || [])].map(o => o.value);
    // The notice must count the sizes the phone really gave. The popups
    // pile up, so the newest one is the notice the camera button raised.
    const capturePopups = [...document.querySelectorAll('.popup-text')];
    out.checks.captureSizesNotice = (capturePopups[capturePopups.length - 1]?.textContent || '').trim();
    // The recording folder is shown.
    out.checks.captureFolder = (document.getElementById('capture-folder')?.textContent || '').trim();

    // The auto pull block of the phone panel.
    document.querySelector('.tab[data-page="devices"]')?.click();
    await wait(400);
    const block = document.querySelector('.auto-pull-block');
    out.checks.autoPullBlock = Boolean(block);
    out.checks.autoPullCheckButton = Boolean(document.querySelector('[data-action="autoPullCheck"]'));
    out.checks.autoPullDestinationButton = Boolean(document.querySelector('[data-action="autoPullDestination"]'));
    out.checks.autoPullRevealButton = Boolean(document.querySelector('[data-action="autoPullReveal"]'));
    out.checks.autoPullText = (block?.textContent || '').replace(/\\s+/g, ' ').trim();

    // The pull must run when the button is pressed.
    document.querySelector('[data-action="autoPullCheck"]')?.click();
    await wait(400);
    document.querySelector('[data-action="autoPullDestination"]')?.click();
    await wait(400);

    // The desktop mode. The button has to be there, and the window has to
    // have the choices the module makes.
    const desktopButton = document.querySelector('[data-action="desktopMode"]');
    out.checks.desktopModeButton = Boolean(desktopButton);
    out.checks.desktopModeLabel = (desktopButton?.textContent || '').trim();
    // A phone that is connected must have the button enabled, otherwise the
    // feature cannot be reached at all.
    out.checks.desktopModeEnabled = Boolean(desktopButton) && !desktopButton.disabled;
    out.checks.desktopModeDialog = Boolean(document.getElementById('desktop-mode'));
    out.checks.desktopModeChannels = {
      state: typeof window.omni?.desktopModeState,
      apps: typeof window.omni?.desktopModeApps,
      toggle: typeof window.omni?.desktopModeToggle,
    };
    // Clicking the button must open the window with the choices in it.
    desktopButton?.click();
    await wait(500);
    // The sizes are shown as buttons rather than in a dropdown, because a
    // list of nine sizes is taller than the dialog and a dropdown opens over
    // the buttons underneath it. The buttons carry the size in a dataset,
    // and they are filled when the window opens.
    out.checks.desktopModeSizes = [...(document.getElementById('desktop-mode-size')?.querySelectorAll('.size-chip') || [])]
      .map((chip) => chip.dataset.size).filter(Boolean);
    const desktopDialog = document.getElementById('desktop-mode');
    out.checks.desktopModeOpens = Boolean(desktopDialog?.open);
    out.checks.desktopModeTarget = (document.getElementById('desktop-mode-target')?.textContent || '').trim();
    const startup = document.getElementById('desktop-mode-app');
    const rememberDesktop = document.getElementById('desktop-remember');
    out.checks.desktopAppListed = [...startup.options].some(option => option.value === 'com.android.settings');
    rememberDesktop.click();
    document.querySelector('#desktop-mode-size [data-size="1920x1080"]').click();
    startup.value = 'com.android.settings';
    startup.dispatchEvent(new Event('change'));
    desktopDialog.close();
    await wait(100);
    desktopButton.click();
    await wait(250);
    out.checks.desktopRemembered = rememberDesktop.checked && startup.value === 'com.android.settings'
      && document.querySelector('#desktop-mode-size .chosen')?.dataset.size === '1920x1080';
    rememberDesktop.click();
    desktopDialog.close();
    await wait(100);
    desktopButton.click();
    await wait(250);
    out.checks.desktopForgotten = !rememberDesktop.checked && startup.value === '';
    desktopDialog?.close();
    await wait(200);

    // The external display dialog has one card per source, and only the card
    // of the chosen source is shown.
    const externalButton = document.querySelector('[data-action="externalDisplay"]');
    externalButton?.click();
    await wait(400);
    const externalDialog = document.getElementById('external-display');
    out.checks.externalOpens = Boolean(externalDialog?.open);
    out.checks.externalCards = [...(externalDialog?.querySelectorAll('[data-source-card]') || [])]
      .map(card => card.dataset.sourceCard);
    out.checks.externalVisibleCards = [...(externalDialog?.querySelectorAll('[data-source-card]') || [])]
      .filter(card => !card.hidden).map(card => card.dataset.sourceCard);
    // The sound box belongs to the phone source only, so it must not be
    // inside any of the other two cards.
    out.checks.externalSoundInPhoneCard = Boolean(
      externalDialog?.querySelector('[data-source-card="phone"] #external-sound'));
    out.checks.externalSoundElsewhere = [...(externalDialog?.querySelectorAll('#external-sound') || [])]
      .filter(box => !box.closest('[data-source-card="phone"]')).length;
    // Each card must carry its own buttons, so no workflow depends on a
    // button that belongs to another one.
    out.checks.externalCardButtons = [...(externalDialog?.querySelectorAll('[data-source-card]') || [])]
      .map(card => (card.dataset.sourceCard || '?') + ':' + card.querySelectorAll('[data-source-action]').length);
    // The old dropdown must be gone, so the source is picked from the cards.
    out.checks.externalOldSelect = Boolean(document.getElementById('external-source'));
    // Choosing the second screen must show that card and hide the others.
    const virtualRadio = externalDialog?.querySelector('input[value="virtual"]');
    virtualRadio?.click();
    await wait(300);
    out.checks.externalAfterVirtual = [...(externalDialog?.querySelectorAll('[data-source-card]') || [])]
      .filter(card => !card.hidden).map(card => card.dataset.sourceCard);
    out.checks.externalVirtualSizes = (document.getElementById('external-size')?.options.length || 0);
    const wiredRadio = externalDialog?.querySelector('input[value="wired"]');
    wiredRadio?.click();
    await wait(400);
    out.checks.externalAfterWired = [...(externalDialog?.querySelectorAll('[data-source-card]') || [])]
      .filter(card => !card.hidden).map(card => card.dataset.sourceCard);
    externalDialog?.close();
    await wait(200);

    // The version of the build. The corner of the window shows the one line,
    // and the About card shows the whole of it.
    out.checks.buildLabel = (document.getElementById('build-label')?.textContent || '').trim();
    out.checks.buildFull = (document.getElementById('build-label-full')?.textContent || '').trim();
    // The About card has to say what the app is, in the words the app
    // carries, not a blank.
    out.checks.buildDescription = (document.getElementById('build-description')?.textContent || '').trim();
    out.checks.buildLines = [...(document.getElementById('build-lines')?.querySelectorAll('dt') || [])]
      .map(item => item.textContent.trim());
    // The version must be on the left of the bottom bar and the donation
    // button on the right, so the two must not be in the same place.
    const footerLabel = document.getElementById('build-label')?.getBoundingClientRect();
    const footerDonate = document.querySelector('.donate-footer .donate-shortcut')?.getBoundingClientRect();
    out.checks.buildLabelOnLeft = Boolean(footerLabel && footerDonate) && footerLabel.left < footerDonate.left;
    out.checks.buildLabelVisible = Boolean(footerLabel) && footerLabel.width > 0 && footerLabel.height > 0;

    // The appearance settings. The page offers the accents the module knows,
    // and the swatches show the colour of each one.
    document.querySelector('.tab[data-page="settings"]')?.click();
    await wait(400);
    const theme = document.getElementById('theme-settings');
    out.checks.themeSection = Boolean(theme);
    out.checks.themeAccents = [...(theme?.querySelector('select[name="themeAccent"]')?.options || [])].map(o => o.value);
    out.checks.themeContrasts = [...(theme?.querySelector('select[name="themeContrast"]')?.options || [])].map(o => o.value);
    out.checks.themeDensities = [...(theme?.querySelector('select[name="themeDensity"]')?.options || [])].map(o => o.value);
    out.checks.themeSwatches = theme?.querySelectorAll('.theme-swatch').length || 0;

    // Choosing an accent shows it at once, before anything is saved.
    const accentPicker = theme?.querySelector('select[name="themeAccent"]');
    if (accentPicker) {
      accentPicker.value = 'violet';
      accentPicker.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(200);
    }
    out.checks.themeAccentColor = getComputedStyle(document.documentElement)
      .getPropertyValue('--accent').trim();
    out.checks.themeSwatchPressed = theme?.querySelector('.theme-swatch[aria-pressed="true"]')?.dataset.accent || '';
    // The theme is saved through the form.
    document.getElementById('settings-form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(600);
    out.checks.themeSaved = (await window.omni.state())?.result?.settings?.theme || null;

    // The performance panel. The page must ask the phone for the readings
    // and show them as bars, and the capabilities as the words they are.
    document.querySelector('.tab[data-page="devices"]')?.click();
    await wait(400);
    const meterButton = document.querySelector('[data-action="refreshMeters"]');
    out.checks.meterButton = Boolean(meterButton);
    out.checks.meterButtonEnabled = Boolean(meterButton) && !meterButton.disabled;
    meterButton?.click();
    await wait(700);
    const panel = document.getElementById('performance');
    out.checks.performancePanel = Boolean(panel);
    out.checks.meterRows = panel?.querySelectorAll('.gauge-card').length || 0;
    out.checks.meterNeedles = panel?.querySelectorAll('.dial-needle').length || 0;
    out.checks.meterText = (panel?.textContent || '').replace(/\\s+/g, ' ').trim();
    out.checks.capabilityHead = Boolean(panel?.querySelector('.capability-head'));
    out.checks.capabilityItems = panel?.querySelectorAll('.capability-list dd').length || 0;
    out.checks.capabilityText = (panel?.querySelector('.capability-list')?.textContent || '')
      .replace(/\\s+/g, ' ').trim();

    const savedPhone = current().phone;
    const previousRoutes = savedPhone.connections;
    const existingSessions = state.sessions;
    try {
      savedPhone.connections = [];
      state.sessions = [];
      renderDetail();
      const emptyCard = document.querySelector('.mirror-offline');
      out.checks.offlineMirrorActions = !!emptyCard && !!emptyCard.querySelector('[data-page="setup"]')
        && !!emptyCard.querySelector('[data-action="pair"]') && !emptyCard.closest('.card').querySelector('select, button:disabled');
    } finally {
      savedPhone.connections = previousRoutes;
      state.sessions = existingSessions;
      renderDetail();
    }
    out.checks.reconnectedMirrorActions = !!document.querySelector('button[data-action="mirror"]:enabled, button[data-action="stop"]:enabled');
    const details = 'DiagnosticLine'.repeat(110);
    for (let i = 0; i < 4; i++) window.omniPopup.show('Connection warning ' + i, 'caution', details, 'Device'.repeat(20));
    await wait(250);
    const stack = document.getElementById('notice-stack');
    const newest = stack.lastElementChild;
    newest.querySelector('summary').click();
    const body = newest.querySelector('.popup-body');
    const closer = newest.querySelector('.popup-close').getBoundingClientRect();
    const bounds = newest.getBoundingClientRect();
    out.checks.warningStackFits = stack.children.length === 4 && body.scrollWidth <= body.clientWidth + 1
      && closer.right <= bounds.right && closer.top >= 0 && closer.bottom <= innerHeight;
    window.omniPopup.clear();

    // The storage page. The page must let a person walk the tree of a scan:
    // open a folder, go back, go forward, go up, and see the folders on the
    // left. The file actions must reach the main process.
    document.querySelector('.tab[data-page="storage"]')?.click();
    await wait(400);
    const storageDevice = document.getElementById('storage-device');
    out.checks.storagePhone = storageDevice?.options?.length || 0;
    document.getElementById('storage-scan')?.click();
    await wait(900);
    const storageRows = document.querySelectorAll('#storage-files tr');
    out.checks.storageRows = storageRows.length;
    out.checks.storageCount = (document.getElementById('storage-count')?.textContent || '').trim();
    out.checks.storageTree = document.querySelectorAll('#storage-folders button').length;
    out.checks.storageBreadcrumbs = document.querySelectorAll('#storage-breadcrumbs button').length;
    out.checks.storageBackDisabled = document.getElementById('storage-back')?.disabled;
    out.checks.storageUpDisabled = document.getElementById('storage-up')?.disabled;

    const folderFilter = document.getElementById('storage-folder-filter');
    folderFilter.value = 'docu';
    folderFilter.dispatchEvent(new Event('input'));
    out.checks.storageFolderSearch = document.querySelector('#storage-folders').textContent.trim();
    folderFilter.value = '';
    folderFilter.dispatchEvent(new Event('input'));
    const fileSort = document.getElementById('storage-sort');
    fileSort.value = 'name';
    fileSort.dispatchEvent(new Event('change'));
    out.checks.storageSortedNames = [...document.querySelectorAll('#storage-files tr td:first-child button')].map(b => b.textContent);
    const alt = new Option('Second test phone', 'qa:second');
    storageDevice.add(alt);
    const original = storageDevice.value;
    storageDevice.value = alt.value;
    storageDevice.dispatchEvent(new Event('change'));
    out.checks.storageSwitchCleared = !document.querySelector('#storage-folders button, #storage-files tr');
    storageDevice.value = original;
    storageDevice.dispatchEvent(new Event('change'));
    alt.remove();
    await wait(100);
    // Open the Download folder and walk back out of it.
    const downloadRow = [...document.querySelectorAll('#storage-files tr')]
      .find(row => row.textContent.includes('Download/'));
    downloadRow?.querySelector('button')?.click();
    await wait(700);
    out.checks.storageInside = [...document.querySelectorAll('#storage-files tr')]
      .map(row => row.querySelector('td')?.textContent || '');
    out.checks.storageBackEnabled = !document.getElementById('storage-back')?.disabled;
    document.getElementById('storage-back')?.click();
    await wait(700);
    out.checks.storageAfterBack = [...document.querySelectorAll('#storage-files tr')]
      .map(row => row.querySelector('td')?.textContent || '');
    out.checks.storageForwardEnabled = !document.getElementById('storage-forward')?.disabled;

    // The transfers that have finished are shown with what they cost, so a
    // slow transfer can be told from a fast one.
    document.querySelector('.tab[data-page="devices"]')?.click();
    await wait(300);
    const history = document.querySelector('.transfer-history');
    out.checks.transferHistoryShown = Boolean(history);
    out.checks.transferHistorySummary = (history?.querySelector('summary')?.textContent || '').trim();
    out.checks.transferHistoryRows = [...(history?.querySelectorAll('li') || [])]
      .map(item => item.textContent.trim());

    // The file actions of a file. The file is inside the Download folder, so
    // the page goes back into it first.
    document.querySelector('.tab[data-page="storage"]')?.click();
    await wait(300);
    const folderRow = [...document.querySelectorAll('#storage-files tr')]
      .find(row => row.textContent.includes('Download/'));
    folderRow?.querySelector('button')?.click();
    await wait(700);
    const fileRow = [...document.querySelectorAll('#storage-files tr')]
      .find(row => row.textContent.includes('notes.txt'));
    out.checks.storageManageButton = fileRow?.textContent.includes('Manage');
    fileRow?.querySelector('button')?.click();
    await wait(500);
    const actions = document.getElementById('storage-actions');
    out.checks.storageActionsOpen = actions?.open === true;
    out.checks.storageActionNames = [...(actions?.querySelectorAll('button') || [])]
      .map(button => button.textContent.trim());
    actions?.querySelector('button')?.click();
    await wait(200);

    // The Logs page has two lists, each with its own filter.
    document.querySelector('.tab[data-page="logs"]')?.click();
    await wait(400);
    // The quiet banner on the device list points at the Logs page, so the
    // connection trouble is known about without a popup over the app.
    const banner = document.getElementById('connection-banner');
    out.checks.connectionBannerVisible = banner ? banner.hidden === false : false;
    out.checks.connectionBannerCount = (document.getElementById('connection-banner-count')?.textContent || '').trim();
    out.checks.connectionBannerPage = banner?.querySelector('[data-page]')?.dataset.page || '';
    out.checks.logEventRows = document.querySelectorAll('#log-list .log-row').length;
    out.checks.logEventSummary = document.getElementById('log-event-summary')?.textContent || '';
    out.checks.logReportRows = document.querySelectorAll('#log-reports .log-row').length;
    out.checks.logReportSummary = document.getElementById('log-report-summary')?.textContent || '';
    out.checks.logKindChoices = [...(document.getElementById('log-event-kind')?.options || [])]
      .map(option => option.textContent);
    out.checks.logReportKindChoices = [...(document.getElementById('log-report-kind')?.options || [])]
      .map(option => option.textContent);
    out.checks.logHasFileButton = Boolean(document.querySelector('#log-reports .report-file'));

    // The connection problems, with the answer beside each one.
    out.checks.logConnectionRows = document.querySelectorAll('#log-connections .connection-row').length;
    out.checks.logConnectionSummary = document.getElementById('log-connection-summary')?.textContent || '';
    out.checks.logConnectionTitles = [...document.querySelectorAll('#log-connections .connection-body b')]
      .map(node => node.textContent);
    out.checks.logConnectionFixes = [...document.querySelectorAll('#log-connections .connection-fix')]
      .map(node => node.textContent);
    out.checks.logConnectionEmpty = document.getElementById('log-connections')?.textContent || '';
    document.getElementById('dismiss-connection').click();
    await wait(200);
    out.checks.dismissPreservesLog = banner.hidden && document.querySelectorAll('#log-connections .connection-row').length === 2;

    // The engine that is being used. The panel is shown because the app fell
    // back to the older engine, and it says which one and why.
    out.checks.logEngineVisible = document.getElementById('log-engine-panel')?.hidden === false;
    out.checks.logEngineState = document.getElementById('log-engine-state')?.textContent || '';

    // The search of the events filters the events only.
    const eventSearch = document.getElementById('log-event-search');
    if (eventSearch) {
      eventSearch.value = 'relay';
      eventSearch.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await wait(300);
    out.checks.logAfterSearch = [...document.querySelectorAll('#log-list .log-row b')].map(node => node.textContent);
    out.checks.logReportsAfterSearch = document.querySelectorAll('#log-reports .log-row').length;

    // Clearing brings everything back.
    document.getElementById('log-event-clear')?.click();
    await wait(300);
    out.checks.logAfterClear = document.querySelectorAll('#log-list .log-row').length;

    // The failures-only box keeps only the failures.
    const failuresOnly = document.getElementById('log-failures-only');
    if (failuresOnly) {
      failuresOnly.checked = true;
      failuresOnly.dispatchEvent(new Event('change', { bubbles: true }));
    }
    await wait(300);
    out.checks.logFailuresOnly = [...document.querySelectorAll('#log-list .log-row b')].map(node => node.textContent);
    document.getElementById('log-event-clear')?.click();
    await wait(300);

    // The search of the reports filters the reports only.
    const reportSearch = document.getElementById('log-report-search');
    if (reportSearch) {
      reportSearch.value = 'nothing matches this';
      reportSearch.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await wait(300);
    out.checks.logReportsFiltered = document.querySelectorAll('#log-reports .log-row').length;
    out.checks.logReportEmpty = document.querySelector('#log-reports .log-empty')?.textContent || '';
    out.checks.logEventsUnchanged = document.querySelectorAll('#log-list .log-row').length;
    document.getElementById('log-report-clear')?.click();
    await wait(300);

    // The preload must have handed the window its channels.
    out.checks.channels = {
      set: typeof window.omni?.clipboardSet,
      push: typeof window.omni?.clipboardPush,
      get: typeof window.omni?.clipboardGet,
      virtualKey: typeof window.omni?.virtualKey,
      destination: typeof window.omni?.recordingDestination,
      autoPullCheck: typeof window.omni?.autoPullCheck,
      autoPullDestination: typeof window.omni?.autoPullDestination,
      autoPullReveal: typeof window.omni?.autoPullReveal,
    };

    document.querySelector('.tab[data-page="adb-tools"]').click();
    const platform = document.getElementById('terminal-platform');
    platform.value = 'harmony';
    platform.dispatchEvent(new Event('change'));
    await wait(100);
    document.getElementById('terminal-open').click();
    for (let i=0; i<40 && !document.getElementById('terminal-status').textContent.includes('Shell on'); i++) await wait(100);
    out.checks.ghosttyOpened = document.getElementById('terminal-status').textContent.includes('Shell on HDC-TEST')
      && Boolean(document.querySelector('#terminal canvas'));
    document.getElementById('terminal-close').click();
    await wait(100);
    platform.value = 'ios';
    platform.dispatchEvent(new Event('change'));
    await wait(100);
    document.getElementById('bridge-details').click();
    await wait(150);
    out.checks.appleDiagnostics = document.getElementById('terminal-open').hidden
      && document.getElementById('bridge-result').textContent.includes('iPhone');
    return out;
  })()`);
  } catch (error) {
    // The page threw. Without this the rejection is unhandled and the script
    // waits forever instead of saying what went wrong.
    console.log('PAGE ERROR  ' + (error && error.message ? error.message : String(error)));
    console.log('\nThe smoke test found 1 problem(s).');
    exitWith(1);
    return;
  }

  // The calls the page made, read back through the same channels.
  const calls = await window.webContents.executeJavaScript(`(async () => {
    return {
      set: await window.omni.clipboardSet('abc123', 'usb', 'probe'),
      push: await window.omni.clipboardPush('abc123', 'usb', 'probe'),
      get: await window.omni.clipboardGet('abc123', 'usb'),
    };
  })()`);

  // Every file the page asked for must have been served. A missing one is a
  // feature that does not work in the release.
  const missingOk = missingFiles.length === 0;
  console.log((missingOk ? 'PASS' : 'FAIL') + '  noMissingFiles: ' + JSON.stringify(missingFiles));
  if (!missingOk) problems.push('the page asked for files that are not served: ' + missingFiles.join(', '));

  for (const [name, value] of Object.entries(result.checks)) {
    let ok;
    if (name === 'channels') ok = Object.values(value).every(t => t === 'function');
    else if (name === 'notice') ok = value.length > 0;
    else if (name === 'popupCount') ok = value >= 1;
    else if (name === 'popupKind') ok = value.includes('popup-');
    else if (name === 'popupHasIcon' || name === 'popupHasClose') ok = value === true;
    else if (name === 'cautionPopup') ok = value === true;
    else if (name === 'cautionIcon') ok = value.includes('triangle-alert');
    else if (name === 'cautionHasDetail') ok = value === 'Unknown command';
    else if (name === 'cautionClosed') ok = value === true;
    else if (name === 'errorPopup') ok = value === true;
    else if (name === 'errorIcon') ok = value.includes('circle-x');
    else if (name === 'statsText') ok = value.length > 0;
    else if (name === 'destination') ok = value?.result === '/tmp/omnicast-recordings';
    else if (name === 'keyboardKeys') ok = value > 40;
    else if (name === 'dialKeys') ok = value > 10;
    else if (name === 'keyboardRows') ok = value >= 5;
    else if (name === 'dialClass') ok = value.includes('dial-keys');
    else if (name === 'keyboardPreview') ok = value === 'a';
    else if (name === 'shiftLabel') ok = value === 'ABC';
    else if (name === 'upperLabel') ok = value === 'B';
    else if (name === 'upperText') ok = value === 'B';
    else if (name === 'symbolLabel') ok = value === '!';
    else if (name === 'symbolModifiers') ok = value === 'shift';
    // The symbol layer and the dial pad must have no letter in them.
    else if (name === 'symbolHasLetter' || name === 'dialHasLetters') ok = value === false;
    // The layer switcher is drawn from the layers the main process published.
    else if (name === 'layerButtons') ok = value === 5;
    else if (name === 'layerOpen') ok = value === 'symbols';
    // The number layer holds the digits alone.
    else if (name === 'numberHasDigit') ok = value === true;
    else if (name === 'numberHasLetter') ok = value === false;
    // The navigation layer holds the keys that move the caret.
    else if (name === 'navigationHasArrow' || name === 'navigationHasTab') ok = value === true;
    // The function layer holds the twelve function keys.
    else if (name === 'functionHasF1' || name === 'functionHasF12') ok = value === true;
    else if (name === 'flagsToggles') ok = value >= 9;
    else if (name === 'flagsPickers') ok = value >= 3;
    else if (name === 'flagsFields') ok = value >= 8;
    else if (name === 'flagsNames') ok = Array.isArray(value) && value.length === 4 && value.every(n => n.startsWith('flag:'));
    else if (name === 'flagsPick') ok = value >= 6;
    else if (name === 'flagsVdName') ok = value === '';
    else if (name === 'flagsSaved') ok = value?.alwaysOnTop === true && value?.renderDriver === 'opengl'
      && value?.vdName === 'OmniCast';
    else if (name === 'autoPullFolders') ok = Array.isArray(value) && value.includes('Download') && value.length === 5;
    else if (name === 'autoPullIntervals') ok = Array.isArray(value) && value.includes('20')
      && value.includes('1800') && value.includes('3600') && value.includes('0');
    else if (name === 'autoPullText') {
      ok = value.includes('Files from the phone') && value.includes('every 20 seconds');
    }
    // The streaming platforms come from the main process, so the picker
    // offers the published ones and nothing else.
    else if (name === 'streamPlatforms') {
      ok = Array.isArray(value) && value.includes('youtube') && value.includes('twitch')
        && value.includes('custom') && value.length === 4;
    }
    // The note of the platform explains what it wants.
    else if (name === 'streamNote') ok = value.includes('YouTube Studio');
    // YouTube has two ingest servers, so the picker must offer both.
    else if (name === 'streamServers') {
      ok = Array.isArray(value) && value.length === 2 && value[0] === 'rtmp://a.rtmp.youtube.com/live2';
    }
    else if (name === 'streamUrlField') ok = value === true;
    // The saved site is shown, so it can be removed.
    else if (name === 'streamSites') ok = value === 1;
    // Choosing another platform brings its own servers and its own note.
    else if (name === 'streamServersAfter') {
      ok = Array.isArray(value) && value.length === 1
        && value[0] === 'rtmp://ingest.global-contribute.live-video.net/app';
    }
    else if (name === 'streamNoteAfter') ok = value.includes('Twitch');
    // The saved stream must carry the URL that was typed and the sites that
    // were saved, and the platform that was chosen.
    else if (name === 'streamSavedUrl') ok = value === 'rtmp://chosen.example.test/live';
    else if (['settingsDraftSurvivesRemove','settingsFindsCatalogue','settingsEmptySearch'].includes(name)) ok = value === true;
    else if (name === 'streamSavedSites') ok = Array.isArray(value) && value.includes('My server');
    else if (name === 'streamSavedPlatform') ok = value === 'twitch';
    // The capture sources come from the main process, so the picker offers
    // the four sources and nothing else.
    else if (name === 'captureSources') {
      ok = Array.isArray(value) && value.length === 4
        && value.includes('screen') && value.includes('camera')
        && value.includes('microphone') && value.includes('cameraAudio');
    }
    // The sound sources come from the main process as well.
    else if (name === 'captureAudio') {
      ok = Array.isArray(value) && value.includes('off') && value.includes('mic')
        && value.includes('voip');
    }
    // The connected phone is offered.
    else if (name === 'captureDevices') ok = value === 1;
    // The camera options are hidden while the screen is the source.
    else if (name === 'captureCameraHidden') ok = value === true;
    // Choosing a camera shows the camera options.
    else if (name === 'captureCameraShown') ok = value === true;
    // The screen is the source, so there is nothing to stop.
    else if (name === 'captureStatus') ok = value === 'Ready to record.';
    // The microphone on its own has no picture, so it needs a sound.
    else if (name === 'captureMicStatus') ok = value.includes('Choose a sound source');
    // Both ways of looking are offered.
    else if (name === 'captureFacing') {
      ok = Array.isArray(value) && value.includes('front') && value.includes('back');
    }
    // The sizes the phone answered with are in the picker.
    else if (name === 'captureSizes') {
      ok = Array.isArray(value) && value.includes('1920x1080') && value.includes('1280x720');
    }
    // The notice counts the sizes the phone really gave.
    else if (name === 'captureSizesNotice') ok = value.includes('2 camera sizes');
    // The folder the recordings go to is shown.
    else if (name === 'captureFolder') ok = value.length > 0;
    else if (name === 'desktopModeLabel') ok = value === 'Desktop mode';
    else if (name === 'desktopModeEnabled') ok = value === true;
    else if (name === 'desktopModeOpens') ok = value === true;
    else if (['desktopAppListed', 'desktopRemembered', 'desktopForgotten', 'ghosttyOpened', 'appleDiagnostics'].includes(name)) ok = value === true;
    else if (name === 'desktopModeTarget') ok = value.includes('Test Phone');
    else if (name === 'buildLabel') ok = typeof value === 'string' && value.startsWith('OmniCast ');
    else if (name === 'buildFull') ok = typeof value === 'string' && value.startsWith('OmniCast ');
    else if (name === 'buildDescription') {
      ok = typeof value === 'string' && value.includes('Mirror and control Android devices')
        && value.includes('USB or Wi-Fi');
    }
    else if (name === 'buildLines') ok = Array.isArray(value) && value.includes('Version')
      && value.includes('Native client') && value.includes('Electron');
    else if (name === 'buildLabelOnLeft') ok = value === true;
    else if (name === 'buildLabelVisible') ok = value === true;
    else if (name === 'desktopModeSizes') {
      // The sizes the page offers are the ones the phone accepts, and the
      // 2K and the 4K are among them.
      ok = Array.isArray(value) && value.includes('1280x800')
        && value.includes('2560x1440') && value.includes('3840x2160') && value.length >= 5;
    }
    else if (name === 'desktopModeChannels') {
      ok = value?.state === 'function' && value?.apps === 'function' && value?.toggle === 'function';
    }
    else if (name === 'themeAccents') ok = Array.isArray(value) && value.includes('mint')
      && value.includes('violet') && value.length >= 8;
    else if (name === 'themeContrasts') ok = Array.isArray(value) && value.includes('plain')
      && value.includes('soft') && value.includes('deep');
    else if (name === 'themeDensities') ok = Array.isArray(value) && value.includes('comfortable')
      && value.includes('compact');
    else if (name === 'themeSwatches') ok = value >= 8;
    // The accent the page was given has to be the one that is shown.
    else if (name === 'themeAccentColor') ok = value === '#c9a7ff';
    else if (name === 'themeSwatchPressed') ok = value === 'violet';
    // The theme has to survive the trip through the preferences file.
    else if (name === 'themeSaved') ok = value?.accent === 'violet' && value?.contrast === 'plain'
      && value?.density === 'comfortable';
    // The meters must come back from the phone and be drawn.
    else if (name === 'meterButton' || name === 'meterButtonEnabled' || name === 'performancePanel') ok = value === true;
    else if (name === 'meterRows') ok = value === 5;
    else if (name === 'meterNeedles') ok = value === 5;
    else if (name === 'meterText') {
      ok = value.includes('Processor') && value.includes('Memory') && value.includes('Battery')
        && value.includes('Temperature');
    }
    else if (name === 'capabilityHead') ok = value === true;
    else if (name === 'capabilityItems') ok = value >= 4;
    else if (name === 'capabilityText') {
      ok = value.includes('H.264') && value.includes('1080 × 2400') && value.includes('Desktop mode')
        && value.includes('8 GiB') && value.includes('rhol');
    }
    // The storage page has to let a person walk the tree of a scan.
    else if (name === 'storagePhone') ok = value === 1;
    else if (name === 'storageRows') ok = value === 2;
    else if (name === 'storageCount') ok = value.includes('entries') && value.includes('2 / 2');
    else if (['offlineMirrorActions', 'reconnectedMirrorActions', 'warningStackFits'].includes(name)) ok = value === true;
    else if (name === 'storageFolderSearch') ok = value === 'Documents';
    else if (name === 'storageSortedNames') ok = value.join() === 'Documents/,Download/';
    else if (name === 'storageSwitchCleared') ok = value === true;
    else if (name === 'storageTree') ok = value === 3;
    else if (name === 'storageBreadcrumbs') ok = value === 1;
    else if (name === 'storageBackDisabled') ok = value === true;
    else if (name === 'storageUpDisabled') ok = value === true;
    else if (name === 'storageInside') {
      ok = value.length === 2 && value.some(text => text.includes('photo.jpg'))
        && value.some(text => text.includes('notes.txt'));
    }
    else if (name === 'storageAfterBack') {
      ok = value.length === 2 && value.some(text => text.includes('Download'))
        && value.some(text => text.includes('Documents'));
    }
    else if (name === 'storageBackEnabled' || name === 'storageForwardEnabled') ok = value === true;
    else if (name === 'storageManageButton') ok = value === true;
    else if (name === 'storageActionsOpen') ok = value === true;
    else if (name === 'storageActionNames') {
      ok = value.includes('Download to this computer') && value.includes('Open on the phone')
        && value.includes('Rename') && value.includes('Move to another folder')
        && value.includes('Copy the path') && value.includes('Delete from the phone');
    }
    else if (name === 'logEventRows') ok = value === 3;
    else if (name === 'logEventSummary') ok = value === '3 events.';
    else if (name === 'logReportRows') ok = value === 1;
    else if (name === 'logReportSummary') ok = value === '1 report.';
    else if (name === 'logKindChoices') {
      ok = value.length === 4 && value.some(text => text.includes('Relay · 1'));
    }
    else if (name === 'logReportKindChoices') {
      ok = value.length === 2 && value.some(text => text.includes('Main process failure · 1'));
    }
    else if (name === 'logHasFileButton') ok = value === true;
    else if (name === 'logAfterSearch') ok = value.length === 1 && value[0] === 'Relay';
    else if (name === 'logReportsAfterSearch') ok = value === 1;
    else if (name === 'logAfterClear') ok = value === 3;
    else if (name === 'logFailuresOnly') ok = value.length === 1 && value[0] === 'Error';
    else if (name === 'logReportsFiltered') ok = value === 0;
    else if (name === 'logReportEmpty') ok = value.includes('No report matches');
    else if (name === 'logEventsUnchanged') ok = value === 3;
    // The connection problems carry the answer with them.
    else if (name === 'logConnectionRows') ok = value === 2;
    else if (name === 'logConnectionSummary') ok = value === '2 connection problems.';
    else if (name === 'logConnectionTitles') {
      ok = Array.isArray(value) && value.length === 2
        && value.includes('The phone is waiting for permission')
        && value.includes('The connection to the phone failed');
    }
    else if (name === 'logConnectionFixes') {
      ok = Array.isArray(value) && value.length === 2
        && value.some(text => text.includes('Allow USB debugging'))
        && value.some(text => text.includes('Unplug the cable'));
    }
    else if (name === 'logConnectionEmpty') ok = !value.includes('No connection problems.');
    // The engine that is being used, when the app fell back to the older one.
    else if (name === 'logEngineVisible') ok = value === true;
    else if (name === 'logEngineState') {
      ok = typeof value === 'string' && value.includes('5.1')
        && value.includes('engine that worked before');
    }
    // The quiet banner that points at the Logs page.
    else if (name === 'connectionBannerVisible') ok = value === true;
    else if (name === 'connectionBannerCount') ok = value === '2 connection alerts · View all';
    else if (name === 'connectionBannerPage') ok = value === 'logs';
    // The external display dialog is three cards, one workflow at a time.
    else if (name === 'externalOpens') ok = value === true;
    else if (name === 'externalCards') {
      ok = Array.isArray(value) && value.length === 3
        && value.includes('phone') && value.includes('virtual') && value.includes('wired');
    }
    else if (name === 'externalVisibleCards') ok = Array.isArray(value) && value.length === 1;
    else if (name === 'externalSoundInPhoneCard') ok = value === true;
    else if (name === 'externalSoundElsewhere') ok = value === 0;
    else if (name === 'externalCardButtons') {
      ok = Array.isArray(value) && value.length === 3 && value.every(entry => entry.endsWith(':2'));
    }
    else if (name === 'externalOldSelect') ok = value === false;
    else if (name === 'externalAfterVirtual') ok = Array.isArray(value) && value.length === 1
      && value[0] === 'virtual';
    else if (name === 'externalVirtualSizes') ok = value >= 5;
    else if (name === 'externalAfterWired') ok = Array.isArray(value) && value.length === 1
      && value[0] === 'wired';
    // The transfers that have finished are shown with what they cost.
    else if (name === 'transferHistoryShown') ok = value === true;
    else if (name === 'transferHistorySummary') {
      ok = value.includes('Recent transfers') && value.includes('3.5 MB');
    }
    else if (name === 'transferHistoryRows') {
      ok = Array.isArray(value) && value.length === 2
        && value.some(text => text.includes('To the phone') && text.includes('1.5 MB'))
        && value.some(text => text.includes('From the phone') && text.includes('2.0 MB'));
    }
    else ok = value === true;
    console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + ': ' + JSON.stringify(value));
    if (!ok) problems.push('check failed: ' + name);
  }

  // The clipboard calls that actually reached the main process.
  const callChecks = {
    'clipboard-set called': clipboardCalls.set.includes('hello from the test'),
    'clipboard-push called': clipboardCalls.push.includes('probe'),
    'clipboard-get called': clipboardCalls.get >= 1,
    'clipboard-get answered': calls.get?.ok === true && calls.get?.result === 'text from the phone',
    'the letter was sent': virtualCalls.some(call => call.id === 'a'),
    'the upper letter was sent': virtualCalls.some(call => call.id === 'b' && call.modifiers.includes('shift')),
    'the symbol was sent as a chord': virtualCalls.some(call => call.id === '1' && call.modifiers.includes('shift')),
    'the navigation key was sent': virtualCalls.some(call => call.id === 'left'),
    'the dial pad kept its input local': !virtualCalls.some(call => call.id === '5'),
    'the layer keys were not sent': !virtualCalls.some(call => call.id.startsWith('__')),
    'the auto pull was asked to run': autoPullCalls.check >= 1,
    'the auto pull destination was asked for': autoPullCalls.destination >= 1,
  };
  for (const [name, ok] of Object.entries(callChecks)) {
    console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + ': ' + JSON.stringify(ok));
    if (!ok) problems.push('check failed: ' + name);
  }

  for (const problem of problems) console.log('PROBLEM  ' + problem);

  const failed = problems.length;
  console.log(failed
    ? '\nThe smoke test found ' + failed + ' problem(s).'
    : '\nThe Phase D features loaded cleanly.');
  // The test must leave nothing behind. app.exit() ends the app but not the
  // helper processes, and each helper keeps its own icon in the dock.
  exitWith(failed ? 1 : 0);
});
