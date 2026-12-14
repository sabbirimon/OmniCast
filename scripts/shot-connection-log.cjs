'use strict';

// A picture of the connection problems on the Logs page.
//
// The unit tests prove the answers are right in the words, and the smoke
// test proves the page draws them. Neither shows what it looks like, so
// this opens the real page, opens the Logs tab and writes a PNG of it. It
// is a development aid, not a test.
//
// It is not part of "node --test" because it needs a display. Run it with:
//   node_modules/.bin/electron scripts/shot-connection-log.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, protocol, ipcMain } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const { CONNECTION_STATES, connectionHelp } = require('../src/connection-help.cjs');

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

app.setName('OmniCastShotConnectionLog');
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

// The problems come from the module, so the shot shows the real answers.
const problems = [
  { problem: 'Pixel 8 · USB · unauthorized', state: 'unauthorized' },
  { problem: 'adb: device offline', state: '' },
  { problem: 'adb: connect failed: Connection refused', state: '' },
].map((row, index) => {
  const help = connectionHelp(row.problem, row.state);
  return {
    time: Date.now() - (index + 1) * 60000,
    title: help.title,
    problem: row.problem,
    solution: help.solution,
    detail: '',
    kind: help.kind,
    state: help.state || '',
  };
});

const state = {
  phones: [phone],
  sessions: [],
  events: [
    { time: Date.now(), type: 'Connection', message: 'The phone connected over USB.' },
    { time: Date.now() - 1000, type: 'Relay', message: 'The relay socket opened.' },
  ],
  failures: [],
  logRules: { failureTypes: [], failureWords: [], reportCategories: [] },
  error: '',
  canMix: false,
  controlLibrary: [],
  transfers: [],
  lastBackups: [],
  backupFolders: [],
  virtualLayers: ['letters', 'symbols', 'numbers', 'navigation', 'functions'],
  captureSources: [],
  captureAudioSources: [],
  captureCameraSizes: [],
  captureCameraRates: [],
  connectionProblems: problems,
  downloads: [],
  tasks: [],
  autoPull: { enabled: false, folder: 'Download', folders: [], destination: '', intervalSeconds: 20, phones: {} },
  settings: {
    clipboard: true,
    recordingDestination: '/Users/test/Movies/OmniCast Recordings',
    advancedFlags: {},
    autoPull: { enabled: false, folder: 'Download', destination: '', intervalSeconds: 20 },
    theme: { accent: 'mint', contrast: 'plain', density: 'comfortable' },
  },
  powerLabels: { wake: 'Wake', off: 'Power off', restart: 'Restart', normal: 'Power on' },
  platform: process.platform,
  otg: false,
  build: { name: 'OmniCast Studio', version: '2.1.4', label: 'OmniCast 2.1.4', description: 'Mirror and control Android devices.', lines: [] },
};

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    try { return { ok: true, result: await fn(...args) }; }
    catch (error) {
      console.error('HANDLER FAILURE in ' + channel + ': '
        + (error && error.stack ? error.stack : String(error)));
      return { ok: false, error: error.message };
    }
  });
}

handle('state', () => state);
handle('settings', (options) => {
  state.settings = { ...state.settings, ...(options || {}) };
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
handle('quiet-failure', () => true);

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
    height: 900,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(root, 'src', 'preload.cjs'),
    },
  });

  // The page's own failures are printed, so a broken page is visible here
  // rather than only in the picture. The listeners are installed with the
  // page itself, so a failure that happens while the page loads is caught.
  window.webContents.on('console-message', (event, level, message) => {
    console.log('PAGE LOG  ' + message);
  });
  const trace = `(() => {
    window.addEventListener('error', (event) => {
      console.log('PAGE ERROR  ' + event.message + ' :: ' + (event.error && event.error.stack));
    });
    window.addEventListener('unhandledrejection', (event) => {
      console.log('PAGE REJECTION  ' + ((event.reason && event.reason.stack) || event.reason));
    });
  })()`;

  await window.loadURL('omnicast://app/index.html', { initScript: trace });
  await new Promise(resolve => setTimeout(resolve, 1200));

  await window.webContents.executeJavaScript(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms));
    document.querySelector('.tab[data-page="logs"]')?.click();
    await wait(600);
    window.scrollTo(0, 0);
    await wait(200);
    // Wait long enough for the page's own poll to run, so a failure that
    // arrives on a timer is caught.
    await wait(7000);
  })()`);

  const shots = path.join(root, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  const file = path.join(shots, 'connection-log.png');
  fs.writeFileSync(file, (await window.webContents.capturePage()).toPNG());
  console.log('Wrote ' + file);
  exitWith(0);
});
