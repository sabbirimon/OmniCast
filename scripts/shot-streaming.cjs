'use strict';

// A picture of the live streaming settings.
//
// The unit tests prove the platform list is right in the numbers, and the
// smoke test proves the page draws it. Neither shows what it looks like, so
// this opens the real page, opens the settings and writes a PNG of the
// streaming card. It is a development aid, not a test.
//
// It is not part of "node --test" because it needs a display. Run it with:
//   node_modules/.bin/electron scripts/shot-streaming.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, protocol, ipcMain } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const { PLATFORMS } = require('../src/streaming.cjs');

const root = path.resolve(__dirname, '..');
const ui = path.join(root, 'src', 'ui');

app.setName('OmniCastShotStreaming');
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
  }],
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
  // The platforms come from the module, so the shot shows the real list.
  streamPlatforms: PLATFORMS,
  streamCustomSites: [
    { name: 'My server', url: 'rtmp://a.b/live', format: 'flv' },
    { name: 'The studio', url: 'https://live.example.test/whip/abc', format: 'whip' },
  ],
  downloads: [],
  tasks: [],
  autoPull: { enabled: false, folder: 'Download', folders: [], destination: '', intervalSeconds: 20, phones: {} },
  settings: {
    clipboard: true,
    recordingDestination: '',
    advancedFlags: {},
    autoPull: { enabled: false, folder: 'Download', destination: '', intervalSeconds: 20 },
    theme: { accent: 'mint', contrast: 'plain', density: 'comfortable' },
    stream: { platform: 'twitch', url: '', customSites: [] },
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
  if (options?.stream) state.settings.stream = { ...(state.settings.stream || {}), ...options.stream };
  return state.settings;
});
handle('virtual-input', () => true);
handle('virtual-key', () => true);
handle('virtual-keyboard-layout', (type, options) => ({ type: 'text', layer: 'letters', rows: [] }));
handle('control-state', () => ({}));
handle('device-tile-states', () => ({}));
handle('stream-key', () => true);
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
handle('recording-destination', () => '/tmp/omnicast-recordings');
handle('recording-destination-current', () => '/tmp/omnicast-recordings');
handle('renderer-fault', () => true);

app.whenReady().then(async () => {
  protocol.handle('omnicast', (request) => {
    const url = new URL(request.url);
    const name = url.pathname === '/' ? '/index.html' : url.pathname;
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
    document.querySelector('.tab[data-page="settings"]')?.click();
    await wait(600);
    const card = [...document.querySelectorAll('.guide-card')].find(el => /Live streaming/.test(el.textContent));
    card?.scrollIntoView({ block: 'center' });
    await wait(300);
  })()`);

  const shots = path.join(root, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const file = path.join(shots, 'streaming.png');
  fs.writeFileSync(file, (await window.webContents.capturePage()).toPNG());
  console.log('Wrote ' + file);
  exitWith(0);
});
