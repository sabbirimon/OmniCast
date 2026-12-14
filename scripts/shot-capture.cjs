'use strict';

// A picture of the capture page.
//
// The unit tests prove the sources and the rules are right in the numbers,
// and the smoke test proves the page draws them. Neither shows what it looks
// like, so this opens the real page, opens the capture tab and writes a PNG
// of it. It is a development aid, not a test.
//
// It is not part of "node --test" because it needs a display. Run it with:
//   node_modules/.bin/electron scripts/shot-capture.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, protocol, ipcMain } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const {
  AUDIO_SOURCES,
  CAMERA_RATES,
  CAMERA_SIZES,
  SOURCES,
} = require('../src/capture-section.cjs');

const root = path.resolve(__dirname, '..');
const ui = path.join(root, 'src', 'ui');

// The files the page asks for that live in node_modules. Without them the
// page's own scripts 404, and the picture shows a broken app.
const vendors = new Map([
  ['/xterm.js', require.resolve('@xterm/xterm')],
  ['/xterm.css', require.resolve('@xterm/xterm/css/xterm.css')],
  ['/fit.js', require.resolve('@xterm/addon-fit')],
  ['/jsqr.js', require.resolve('jsqr')],
  ['/qrcode.js', require.resolve('qrcode-generator')],
]);

app.setName('OmniCastShotCapture');
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([
  { scheme: 'omnicast', privileges: { standard: true, secure: true } },
]);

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
      sdk: 34,
      model: 'Pixel 8',
      brand: 'Google',
      powerActions: ['wake', 'off', 'restart', 'normal'],
    },
  ],
};

const state = {
  phones: [phone],
  sessions: [],
  events: [],
  failures: [],
  logRules: { failureTypes: [], failureWords: [], reportCategories: [] },
  error: '',
  canMix: false,
  controlLibrary: [],
  transfers: [],
  lastBackups: [],
  backupFolders: [],
  virtualLayers: ['letters', 'symbols', 'numbers', 'navigation', 'functions'],
  // The capture tables come from the module, so the shot shows the real
  // sources and the real sound sources.
  captureSources: SOURCES,
  captureAudioSources: AUDIO_SOURCES,
  captureCameraSizes: CAMERA_SIZES,
  captureCameraRates: CAMERA_RATES,
  downloads: [],
  tasks: [],
  autoPull: { enabled: false, folder: 'Download', folders: [], destination: '', intervalSeconds: 20, phones: {} },
  settings: {
    clipboard: true,
    recordingDestination: '/Users/test/Movies/OmniCast Recordings',
    advancedFlags: {},
    autoPull: { enabled: false, folder: 'Download', destination: '', intervalSeconds: 20 },
    theme: { accent: 'mint', contrast: 'plain', density: 'comfortable' },
    capture: { source: 'camera', audio: 'mic', facing: 'back', cameraSize: '', cameraFps: '', cameraId: '' },
  },
  powerLabels: { wake: 'Wake', off: 'Power off', restart: 'Restart', normal: 'Power on' },
  platform: process.platform,
  otg: false,
  build: { name: 'OmniCast Studio', version: '2.1.4', label: 'OmniCast 2.1.4', description: 'Mirror and control Android devices.', lines: [] },
};

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try { return { ok: true, result: await fn(...args) }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
}

handle('state', () => state);
handle('settings', (options) => {
  state.settings = { ...state.settings, ...(options || {}) };
  if (options?.capture) state.settings.capture = { ...(state.settings.capture || {}), ...options.capture };
  return state.settings;
});
handle('virtual-input', () => true);
handle('virtual-key', () => true);
handle('virtual-keyboard-layout', (type, options) => ({ type: 'text', layer: 'letters', rows: [] }));
handle('control-state', () => ({}));
handle('device-tile-states', () => ({}));
handle('download-destination-current', () => '');
handle('omni-assets', () => []);
handle('issue-report', () => true);
handle('clipboard-set', () => true);
handle('clipboard-push', () => true);
handle('clipboard-get', () => '');
handle('quick-tiles', () => []);
handle('device-tiles', () => []);
handle('info', () => ({}));
handle('meters', () => ({}));
handle('capabilities', () => ({}));
handle('recording-destination', () => '/Users/test/Movies/OmniCast Recordings');
handle('recording-destination-current', () => '/Users/test/Movies/OmniCast Recordings');
handle('renderer-fault', () => true);
// The camera sizes of the phone, so the button can be pressed in the shot.
handle('capture-cameras', () => ({
  sizes: [
    { value: '1920x1080', label: '1920 x 1080' },
    { value: '1280x720', label: '1280 x 720' },
    { value: '640x480', label: '640 x 480' },
  ],
  ids: ['0', '1'],
}));

app.whenReady().then(async () => {
  protocol.handle('omnicast', (request) => {
    const url = new URL(request.url);
    const name = url.pathname === '/' ? '/index.html' : url.pathname;
    const vendor = vendors.get(name);
    if (vendor) return new Response(fs.readFileSync(vendor));
    const file = path.join(ui, path.normalize(name).replace(/^(\.\.[/\\])+/, ''));
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    return new Response(fs.readFileSync(file));
  });

  const window = new BrowserWindow({
    width: 1200,
    height: 1000,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(root, 'src', 'preload.cjs'),
    },
  });

  await window.loadURL('omnicast://app/index.html');
  await new Promise(resolve => setTimeout(resolve, 1200));

  await window.webContents.executeJavaScript(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    document.querySelector('.tab[data-page="captures"]')?.click();
    await wait(600);
    // Ask the phone for its camera sizes, so the picker is filled with the
    // sizes a phone really gives.
    document.getElementById('capture-cameras')?.click();
    await wait(500);
    window.scrollTo(0, 0);
    await wait(200);
  })()`);

  const shots = path.join(root, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const file = path.join(shots, 'capture.png');
  fs.writeFileSync(file, (await window.webContents.capturePage()).toPNG());
  console.log('Wrote ' + file);
  exitWith(0);
});
