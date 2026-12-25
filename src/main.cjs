'use strict';

const power = require('./power.cjs');
const { listExternalDisplays, selectedExternalDisplay } = require('./external-displays.cjs');
const {
  disableCommands,
  enableCommands,
  freeformStartCommand,
  parseDesktopState,
  parseResolvedActivities,
  supportsDesktopMode,
  supportsFreeformWindows,
} = require('./desktop-mode.cjs');
const { DEFAULT_SIZE: DEFAULT_DESKTOP_SIZE, isUsable: usableDesktopSize, options: desktopSizeOptions } = require('./desktop-sizes.cjs');
const { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
// A distribution-provided Electron (Alpine) locates its runtime separately from the app resources.
const appResourceDirectory = path.resolve(__dirname, '..', '..');
const studioResources = process.defaultApp && fs.existsSync(path.join(appResourceDirectory, 'tools', 'omnicast-mirror'))
  ? appResourceDirectory : process.resourcesPath;
const { pathToFileURL } = require('node:url');
const { macUsbDebuggingModels, findTools, groupDevices, identityFor, mirrorArgs, readDevices, resolveLauncher, run, validateAddress, engineFallbackState } = require('./devices.cjs');
const { createAgentServer } = require('./agent-server.cjs');
const { parseApps, validComponent, validPackage } = require('./installed-apps.cjs');
const { createAgentBridge } = require('./agent-bridge.cjs');
const { startVoipCapture } = require('./voip-capture.cjs');
const { createStorageBrowser } = require('./storage-browser.cjs');
const { trackName, trackTags } = require('./call-recordings.cjs');
const { createCallManager, callDetails } = require('./call-manager.cjs');
const { clearStaleLock } = require('./single-instance.cjs');
const { tableDirectory, tableForSession } = require('./game-mapping-session.cjs');
const { hasAudioTrack } = require('./recording.cjs');
const { markNotificationsRead, notificationAppName, notificationCommand, notificationsUnlocked, readNotifications, updateFeed } = require('./notifications.cjs');
const { controls, controlLibrary } = require('./controls.cjs');
const { ACTION, parseUhidPermission } = require('./control-protocol.cjs');
const { DIAL_KEYS, KEYS, MODIFIERS, modifierBits } = require('./keymap.cjs');
const { LAYERS: KEYBOARD_LAYERS, layout: keyboardLayout } = require('./virtual-keyboard.cjs');
const { defaults, normalizePreferences } = require('./preferences.cjs');
const { kindFor, unsupported } = require('./unsupported.cjs');
// What a phone is able to do. The page asks this, so a button for a
// function the phone lacks stays enabled and says why when it is pressed.
const featureSupport = require('./feature-support.cjs');
// The notifications of the app. Each one names the phone it was about.
const notices = require('./notices.cjs');
const { isFailure, REPORT_CATEGORIES, rules: logRules } = require('./log-view.cjs');
const {
  AUDIO_ROUTE_HINTS,
  AUDIO_ROUTE_ITEMS,
  audioRoute: normalizeAudioRoute,
  followerOptions,
  leaderOptions,
  routeForPhone,
} = require('./audio-route.cjs');
const { actions, createTerminal } = require('./terminal.cjs');
const { describeServices, parseServices, qrCredentials, readAdbQR } = require('./wireless.cjs');
const { createMeter } = require('./meter.cjs');
const { logo, profile } = require('./catalog.cjs');
const { catalogUrl, download } = require('./model-database.cjs');
const { createCatalogClient } = require('./catalog-client.cjs');
const photoTable = require('./photo-table.cjs');
const { detailCommand, parseDetails } = require('./device-info.cjs');
const {
  clickArgs: tileClickArgs,
  groups: tileGroups,
  isOn: tileIsOn,
  parseFeatures: parseTileFeatures,
  parseStates: parseTileStates,
  parseTileSpecs: parseTileSpecList,
  readArgs: tileReadArgs,
  stateCommand: tileStateCommand,
  tilesFor: deviceTilesFor,
} = require('./quick-tiles.cjs');
const {
  capabilityCommand,
  capabilitySummary,
  meterCommand,
  meterSummary,
  parseCapabilities,
  parseMeters,
} = require('./device-meters.cjs');
const { createTalkBackControl } = require('./talkback-control.cjs');
const talkBackControl = createTalkBackControl();
const { inspectDisplay } = require('./display-diagnostics.cjs');
const { createNativeDisplayWatch } = require('./native-display-watch.cjs');
const { createNativeScreenSampler, sampleScreenshot } = require('./native-screen-sample.cjs');
const { backupFiles, backupFolders, sendFiles } = require('./file-transfer.cjs');
const { transferRows: transferStatRows, transferTotals: transferStatTotals } = require('./transfer-stats.cjs');
const { LatencyMeter, rows: latencyRows } = require('./input-latency.cjs');
const { pullArrivals } = require('./auto-pull-service.cjs');
const { INTERVALS: AUTO_PULL_INTERVALS, WATCHED_FOLDERS, intervalLabel } = require('./auto-pull.cjs');

// The receiver of an Apple phone.
//
// The receiver builds a certificate of its own, and the library that builds
// it is heavy — it is a third of the time the app takes to read its own
// code. It is not read until an Apple phone is paired, which is a thing the
// person asks for and not a thing the app does on its own.
let iosReceiver;
function appleReceiver() {
  return iosReceiver ||= require('./ios-receiver.cjs');
}
const { createTaskQueue, validateSequence } = require('./task-queue.cjs');
const { readSetup, applySetup } = require('./group-setup.cjs');
const { createLiveWall } = require('./live-wall.cjs');
const { checkAction, forGroup, gestureArgs, members, nativeGesture, tileBounds } = require('./group-control.cjs');
const { ScreenSizeCache, displaySize } = require('./screen-size-cache.cjs');
const { gesturePackets } = require('./touch-packet.cjs');
const { RelayServer } = require('./relay.cjs');
const { createClipboard } = require('./clipboard.cjs');
const { rows: sessionStatRows } = require('./session-stats.cjs');
const { FLAGS: ADVANCED_FLAGS } = require('./advanced-flags.cjs');
const { canRaise, frontmostScript, mirrorPid } = require('./mirror-focus.cjs');
const { desktopCapability, shellNote } = require('./dext-mode.cjs');
const { themeStyle, themeTable, themeVariables } = require('./theme.cjs');
const { buildInfo, commitOf } = require('./build-info.cjs');
const {
  PLATFORMS: STREAM_PLATFORMS,
  streamArguments,
  streamEnvironment,
  canStream, streamUrl,
  normalizeStreamSettings,
} = require('./streaming.cjs');
const {
  AUDIO_SOURCES: CAPTURE_AUDIO_SOURCES,
  CAMERA_RATES: CAPTURE_CAMERA_RATES,
  CAMERA_SIZES: CAPTURE_CAMERA_SIZES,
  SOURCES: CAPTURE_SOURCES,
  findSource: findCaptureSource,
  normalizeCaptureSettings,
  parseCameraIds,
  parseCameraSizes,
} = require('./capture-section.cjs');
const { connectionHelp, isConnectionProblem } = require('./connection-help.cjs');
const { findIcon } = require('./app-icon.cjs');
const { dockBundle, clearDockBundles } = require('./dock-icon.cjs');
const { AppLock, LOCK_KINDS, LOCK_MODES, IDLE_MINUTES } = require('./app-lock.cjs');
const biometric = require('./biometric.cjs');

app.setName('OmniCast');
// The mark in the dock.
//
// The dock is on the screen before the window is, so the mark is set here
// rather than when the window opens. Otherwise the Electron mark is in the
// dock for as long as it takes to get there, and the person sees the wrong
// mark every single time the app starts.
//
// The file is looked for in the assets folder and next to the code, because
// the code sits inside the archive when the app is packaged and outside it
// when the app runs from a checkout.
{
  const icon = findIcon(path.resolve(__dirname, '..'), studioResources);
  if (icon && app.dock) {
    const image = nativeImage.createFromPath(icon);
    // An empty image means the mark was not read, and setting an empty
    // image leaves the platform's own mark on the screen.
    if (!image.isEmpty()) app.dock.setIcon(image);
  }
}
protocol.registerSchemesAsPrivileged([{ scheme: 'omnicast', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
const page = 'omnicast://app/index.html';
const vendors = new Map([
  ['/ghostty.js', require.resolve('ghostty-web')],
  ['/ghostty-vt.wasm', require.resolve('ghostty-web/ghostty-vt.wasm')],
  ['/jsqr.js', require.resolve('jsqr')],
  ['/qrcode.js', require.resolve('qrcode-generator')],
]);
const assets = new Set(['/index.html', '/styles.css', '/control-icons.svg', '/donation-qr.gif', '/renderer.js', '/inter.woff2', '/sharp-mark.png', '/omnicast.png', '/adb-tools.js', '/adb-help.js', '/wireless-ui.js', '/group-ui.js', '/wall-handoff.js', '/talkback-ui.js', '/ios-ui.js', '/call-ui.js', '/calling-ui.js', '/broadcast-ui.js', '/virtual-hid-ui.js', '/game-ui.js', '/storage-ui.js', '/external-display-ui.js', '/desktop-mode-ui.js', '/hdmi-input.js', '/issue-report.js', '/capture-ui.js', '/notice-ui.js', '/lock-ui.js', '/session-view.js', '/donate-ui.js']);
let window;
let tools;
let platformTools;
const hdmiRecorder = require('./hdmi-recorder.cjs').createHdmiRecorder(async () => {
  const answer = await dialog.showSaveDialog(window, {
    title: 'Record video', defaultPath: 'OmniCast-capture.webm',
    filters: [{ name: 'WebM video', extensions: ['webm'] }],
  });
  return answer.canceled ? null : answer.filePath;
});
let stateFile;
let settingsFile;
// The table of the phone models that was fetched.
//
// The list that comes from Google is written as it comes, and the table that
// comes out of it is written beside it. The table is what the app reads,
// because a table is read in a third of the time a list is read in.
let catalogClient;
let settings = { ...defaults };
let otg;
let pairingPromise;
const phoneBridges = require('./phone-bridges.cjs');
const terminal = createTerminal({
  getTools,
  send(data) { if (window && !window.isDestroyed()) window.webContents.send('terminal-data', data); },
});
let logFile;
// The lock of the app.
//
// The secret is kept in a file of its own, apart from the preferences, so
// that the preferences file can be copied or shared without giving the
// secret away. The file is also the way out: a person who forgets the
// secret can delete it and the lock is gone.
let appLock;
let saved = [];
let detected = [];
// What each phone is able to do. The answer of a phone does not change while
// it stays connected, so it is kept for a while.
const capabilityCache = new Map();
const CAPABILITY_TTL = 60_000;
// What this build is. It is filled in straight away, so the page has the
// version of the app without waiting for anything, and the native client
// version is added later when it answers.
let build = buildInfo({
  version: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
  // The commit this build was made from. The version alone cannot tell two
  // builds apart, because a version only moves when there is a release.
  commit: commitOf(path.join(__dirname, '..')),
});
let connections = [];
let discovery;
let usbModels = [];
let lastUsbProbe = 0;
let bootDevices = { fastboot: [], usb: [] };
let modeScan;
let nextModeScan = 0;
async function scanBootModes() {
  if (modeScan || quitting || workerOnly || Date.now() < nextModeScan) return;
  modeScan = true;
  try {
    // Recheck for Platform-Tools installed while Studio is open.
    if (!platformTools?.fastboot) platformTools = findTools(studioResources, { adbOnly: true });
    const { fastboot } = platformTools;
    let scanError = '';
    const [loaders, usb] = await Promise.all([
      fastboot ? power.listFastboot(run, fastboot).catch(error => { scanError = error.message; return []; }) : [],
      power.usbModes(run).catch(() => []),
    ]);
    bootDevices = { fastboot: loaders, usb, hasFastboot: Boolean(fastboot), scanError };
    publish();
  } finally { modeScan = false; nextModeScan = Date.now() + 5000; }
}

// The boot modes are scanned once the list of the phones is on the screen.
//
// The scan waits for the window, so that the work of the two programs it
// starts sits behind the work of the window and not in front of it.
let bootScanDeferred = false;

function deferBootModeScan() {
  if (bootScanDeferred || quitting) return;
  bootScanDeferred = true;
  setTimeout(() => {
    bootScanDeferred = false;
    void scanBootModes().catch(() => {});
  }, 1_000).unref();
}
let usbRestart;
let latestError = '';
// The ADB service is restarted by itself when it fails in a way that only a
// restart can mend, so that a person who unplugs the phone and plugs it back
// in does not have to do anything about it.
//
// The failures that are mended are the ones where the service itself is
// wrong rather than the phone: the service could not be asked for its
// version, the conversation with it broke, or the system refused the phone's
// USB interface to the service. A phone that is simply absent, offline or
// not yet allowed is not a fault of the service, and restarting it would
// only cost a second and a half on every poll while nothing is connected.
//
// The restart is rate limited, because a service that fails for a reason a
// restart cannot mend — a cable that carries no data, say — would otherwise
// be restarted twice a minute for as long as the app is open.
const adbServiceFaults = /protocol fault|couldn't read status|cannot connect to daemon|failed to start daemon|cannot bind|address already in use|Could not open interface|not permitted/i;
let lastAdbHeal = 0;
let adbHeals = 0;
async function healAdbService(error) {
  const text = String(error?.message || '') + ' ' + String(error?.output || '');
  if (quitting || !adbServiceFaults.test(text)) return false;
  const now = Date.now();
  if (now - lastAdbHeal < 15_000) return false;
  if (adbHeals >= 5) return false;
  lastAdbHeal = now;
  adbHeals += 1;
  tools = null;
  platformTools = null;
  try {
    await adb(['kill-server']);
    await adb(['start-server']);
    log('Recovery', 'The ADB service was restarted after it failed: ' + String(error?.message || '').slice(0, 120));
    return true;
  } catch {
    // A service that will not start cannot be mended from here, and the
    // person is told about it by the detection error instead.
    return false;
  }
}
let lastRecording;
let callManager;
let storageBrowser;
let quitting = false;
const sessions = new Map();
const identityCache = new Map();
const autoAttempts = new Set();
const recoveries = new Map();
const knownWireless = new Map();
const events = [];
// The failures, kept apart from the ordinary events.
//
// The Logs page shows the two lists separately: the events say what the app
// was doing, the failures say what went wrong. A failure is also a bug
// report the person can file, so each one keeps the words it needs.
const failures = [];
// The connection problems, kept apart from the ordinary events.
//
// A phone that does not connect is the commonest thing that goes wrong, and
// almost every one of these has a fix. They are kept in their own list so
// the Logs page can show the problem and the solution together, and so the
// page never has to guess whether a line of the log is about the connection
// or about the app.
const connectionProblems = [];
const connectionContext = require('./connection-context.cjs');
const usbEvidence = require('./usb-evidence.cjs');
const usbLink = require('./usb-link.cjs');
const player = require('./player.cjs');
let nextProblemId = 0, dismissedProblem = 0;
// The recent notices of the app.
//
// A notice is something that happened and that the person may not have been
// looking at when it did. They are kept in a short list, so a notice they
// missed is still readable, and each one names the phone it was about.
let notices_ = [];
const photoAttempts = new Map();
const notificationFeeds = new Map();
const notificationReceipts = new Map();
let receiptsFile;
function saveNotificationReceipts(key, items) {
  const read = items.filter(item => !item.unread).map(({key, updated}) => [key, updated]);
  if (JSON.stringify(notificationReceipts.get(key) || []) === JSON.stringify(read)) return;
  const next = new Map(notificationReceipts);
  if (read.length) next.set(key, read);
  else next.delete(key);
  fs.writeFileSync(receiptsFile + '.tmp', JSON.stringify(Object.fromEntries(next)), {mode:0o600});
  fs.renameSync(receiptsFile + '.tmp', receiptsFile);
  if (read.length) notificationReceipts.set(key, read);
  else notificationReceipts.delete(key);
}
let notificationRefresh;
let knownLinks = new Map();
const transfers = new Set();
// The transfers that have finished, so the panel can say what each one
// cost. They carry no name and no path, only the size and the time.
const transferHistory = [];
const lastBackups = new Map();
// The state of the auto pull, per phone.
//
// The seen set holds the paths of the phone that were pulled already, so a
// file that stays on the phone is not pulled over and over.
const autoPullState = new Map();
let nearbyWireless = [];
let wirelessScan;
// The wireless over the cable: the part of the app that looks for the
// companion app on a phone that is plugged in.
//
// It is made when it is needed and not when the app opens, because reading
// its own file is a cost of thirty milliseconds and a person who never
// plugs a phone in never pays it.
//
// The making is behind a function, so that the file is read at the moment
// of the first use and not at the moment of the reading of the code.
let usbWireless;
function openUsbWireless() {
  if (!usbWireless) {
    usbWireless = require('./usb-wireless.cjs').createUsbWireless({
      shell: (target, args) => targetSetting(args, target, { timeout: 5000 }),
      lookupCompanion: target => targetSetting(['am', 'broadcast', '--receiver-foreground',
        '-n', 'com.omnicast.mobile/tech.devline.scropy_ui.WirelessEndpointReceiver',
        '-a', 'com.omnicast.mobile.QUERY_TLS_ENDPOINT', '--es', 'serial', target.hardwareSerial], target, { timeout: 6500 }),
      adb, getRoutes: () => connections, services: () => nearbyWireless,
      auto: () => settings.autoWirelessOnUsb && !quitting, publish,
    });
  }
  return usbWireless;
}
let groupMirror;
let groupBusy = false;
let taskQueue;
// The size of the screen of every phone that was driven recently. The size
// is asked for once and kept, because asking costs more than the gesture.
const screenSizes = new ScreenSizeCache();
let downloads;
// The game profiles: the settings that belong to a game rather than to a
// phone. They are shared between the phones of the same account.
//
// They are made when a game is played, not when the app opens. A person who
// only mirrors a phone never has them.
let gameProfiles;
function openGameProfiles() {
  if (!gameProfiles) {
    gameProfiles = require('./game-profiles.cjs').createGameProfiles({ file: path.join(app.getPath('userData'), 'game-profiles.json') });
  }
  return gameProfiles;
}
// The live stream key. It is held in memory only: it is never written to
// the preferences file, and it never appears in the process list.
let streamKey = '';
let streamSites;
const pendingBroadcasts = new Map();
const { canRecover, resumeMirror, shouldAutoOpen, videoReady } = require('./mirror-recovery.cjs');
let streamKeyDestination = '';
let privateStreamDestination;
let workerOnly = process.argv.includes('--task-worker');
const nativeDisplayReports = new Map();
// Whether TalkBack is running on a phone, as it was last seen.
//
// The page shows it on the button, so the user can tell that the screen
// reader is on without opening the TalkBack window.
const talkBackStates = new Map();
const sampleNativeScreen = createNativeScreenSampler({
  sessionFor: (key, kind) => sessions.get(sessionID(key, kind)), routeFor: requireDevice,
  visible: () => Boolean(window && !window.isDestroyed() && window.isVisible() && !window.isMinimized()),
  sample: async target => sampleScreenshot(await screenBytes(target), nativeImage),
});
const nativeDisplayWatch = createNativeDisplayWatch({
  onChange(key, report) {
    if (report) nativeDisplayReports.set(key, report);
    else nativeDisplayReports.delete(key);
    publish();
  },
});
const liveWall = createLiveWall({
  getTools, adb, adbTarget, targetFor: groupTarget,
  send: event => { if (window && !window.isDestroyed()) window.webContents.send('wall-event',event); },
});

const iosReceivers = new Map();
function stopAppleReceivers() {
  for (const receiver of iosReceivers.values()) receiver.close();
}

// The relay of a phone, when it has a controllable session.
//
// The clipboard and the virtual keyboard both need it. A phone that has no
// session, or whose session is view-only, has no relay and therefore no
// clipboard.
function relayFor(key, kind) {
  const session = sessions.get(sessionID(key, kind));
  return session?.relay || undefined;
}

const virtualHid = require('./virtual-hid.cjs');
const {parseUsbPhones, openUsbRelay} = require('./usb-input.cjs');
let inputPanel, usbScan, usbScannedAt = 0, usbPhones = [];

// The agent server, when a person has turned it on.
//
// It is created on demand and torn down when it is turned off, so an app
// that never enables it never opens a port and never writes a token.
let agentServer = null;
let agentStarting = null;
let agentError = '';

// The phones an agent may drive: the same ones the app itself can drive,
// with a usable route each. A phone that is present but not authorized is
// left out, because a command to it would fail anyway.
function agentDevices() {
  return groupDevices(connections, saved).flatMap(phone => {
    const route = ['usb', 'wifi', 'emulator'].map(kind =>
      phone.connections.find(c => c.state === 'device' && c.kind === kind)).find(Boolean);
    if (!route) return [];
    return [{ key: phone.key, title: phone.title, model: phone.model, state: route.state,
      kind: route.kind, serial: route.serial, transport: route.transport }];
  });
}

function agentStatus() {
  if (!agentServer) return { enabled: false, listening: false, port: settings.agentPort, stopped: false, reason: '', actions: 0, error: agentError, tools: [] };
  const { stopped, reason } = agentServer.stopState();
  return {
    enabled: true, listening: agentServer.listening, port: agentServer.port,
    stopped, reason, actions: agentServer.state.actions, error: agentError,
    tools: agentServer.tools(), url: agentServer.url(), tokenFile: agentServer.tokenFile,
    logFile: agentServer.logFile, stopFile: agentServer.stopFile,
  };
}

// Turning it on and off. Both are idempotent, because the page may ask
// twice and the app may be closing while it asks.
async function startAgent() {
  if (agentServer?.listening) return agentStatus();
  if (agentStarting) return agentStarting;
  agentStarting = (async () => {
    try {
      agentError = '';
      if (!agentServer) {
        const { adb: executable } = platformTools ||= findTools(studioResources, { adbOnly: true });
        const bridge = createAgentBridge({
          adb: executable,
          // The same relay a person's own taps travel over, so the agent and
          // the window never fight over the screen.
          relayFor: device => relayFor(device.key, device.kind),
          listDevices: async () => agentDevices(),
          screenSize: device => screenSizes.size(device.key, async () => {
            const displays = await adb([...adbTarget(device), 'shell',
              "dumpsys window displays | grep -E 'Display: mDisplayId=| cur=[0-9]+x[0-9]+'"]);
            return displaySize(displays);
          }),
          log: message => log('Agent', message),
        });
        agentServer = createAgentServer({
          directory: path.join(app.getPath('userData'), 'agent'),
          port: settings.agentPort,
          bridge,
        });
      }
      await agentServer.start();
      log('Agent', `Listening on ${agentServer.url()}`);
    } catch (error) {
      agentError = String(error?.message || error);
      log('Agent failed to start', agentError);
      // A server that could not listen is torn down, so a later attempt
      // builds a fresh one rather than reusing a half-started object.
      agentServer = null;
    } finally {
      agentStarting = null;
      publish();
    }
    return agentStatus();
  })();
  return agentStarting;
}

async function stopAgent() {
  agentError = '';
  if (agentServer) {
    try { await agentServer.close(); } catch { /* It is going away regardless. */ }
    agentServer = null;
  }
  publish();
  return agentStatus();
}

// The server follows the setting: on when it is on, off when it is off, and
// restarted on a new port when the port changes.
async function applyAgentSetting() {
  if (settings.agentEnabled) {
    if (agentServer && agentServer.port !== settings.agentPort) await stopAgent();
    return startAgent();
  }
  return stopAgent();
}

function publicUsbPhones() {
  return usbPhones.map(({serial, ...phone}) => {
    const match = serial && connections.find(c => c.kind === 'usb' && (c.serial === serial || c.hardwareSerial === serial));
    return {...phone,label:match?.title || match?.model || phone.label,authorized:match?.state === 'device'};
  });
}

async function scanUsbPhones(force = false) {
  if (usbScan) return usbScan;
  if (!force && Date.now() - usbScannedAt < 6500) return publicUsbPhones();
  usbScannedAt = Date.now();
  usbScan = (async () => {
    if ((await nativeCapabilities()).has('usb-input-v1')) {
      const {scrcpy, env} = getTools();
      const list = parseUsbPhones(await run(scrcpy, ['--omnicast-usb-list'], {env,timeout:4000}));
      if (inputPanel?.usbId && !list.some(phone => phone.id === inputPanel.usbId)) closeInputPanel(inputPanel.id);
      if (JSON.stringify(list) !== JSON.stringify(usbPhones)) { usbPhones = list; publish(); }
    }
    return publicUsbPhones();
  })();
  try { return await usbScan; } finally { usbScan = undefined; }
}

function closeInputPanel(id) {
  const panel = inputPanel;
  if (!panel || (id && panel.id !== id)) return;
  inputPanel = undefined;
  for (const link of panel.links) {
    if (link.relay.connected) for (const packet of virtualHid.detach()) link.relay.send(packet);
    link.child?.stop();
    link.relay.close();
  }
}

async function openInputPanel(id, keys, transport = 'adb') {
  if (!/^[a-z0-9-]{36}$/i.test(id)) throw new Error('Invalid input session.');
  if (!['usb','adb'].includes(transport) || !Array.isArray(keys) || !keys.length || keys.length > 32) throw new Error('Choose an input connection and a phone.');
  const targets = transport === 'usb' ? [] : members(keys).map(key => {
    const phone = preferredTarget(key);
    if (!phone) throw new Error('A selected phone disconnected. Update your selection.');
    return phone;
  });
  closeInputPanel();
  const panel = { id, links: [], ready: false };
  inputPanel = panel;
  const name = 'OmniCast ' + id.slice(0, 8);
  try {
    if (transport === 'usb') {
      const available = await scanUsbPhones(true);
      if (keys.length !== 1 || !available.some(phone => phone.id === keys[0] && phone.kind === 'android')) throw new Error('Choose a connected Android USB phone.');
      if (inputPanel !== panel) throw new Error('Input panel closed.');
      const {scrcpy, env} = getTools();
      const relay = openUsbRelay(scrcpy, env, keys[0], name);
      panel.usbId = keys[0];
      panel.links.push({relay});
      relay.done.then(() => closeInputPanel(id));
      await relay.ready;
      if (inputPanel !== panel || !relay.connected) throw new Error('USB input closed.');
      panel.ready = true;
      return 1;
    }
    if (!(await nativeCapabilities()).has('relay-v1')) throw new Error('The installed mirror engine does not support virtual input.');
    await Promise.all(targets.map(async target => {
      if (inputPanel !== panel) throw new Error('Input panel closed.');
      const relay = new RelayServer();
      const link = { relay };
      panel.links.push(link);
      await relay.listen();
      if (inputPanel !== panel) { relay.close(); throw new Error('Input panel closed.'); }
      link.child = childMirror(['--serial', target.serial, '--no-video', '--no-audio', '--no-window', '--omnicast-relay-only'], { relay });
      link.child.done.then(() => { link.ended = true; if (panel.ready) closeInputPanel(id); });
      await link.child.started;
      const deadline = Date.now() + 12000;
      let attached = false;
      while (inputPanel === panel && !link.ended && Date.now() < deadline) {
        if (relay.connected) {
          if (!attached) {
            for (const packet of virtualHid.attach(name)) if (!relay.send(packet)) throw new Error('Input relay unavailable.');
            attached = true;
          }
          const devices = await adb([...adbTarget(target), 'shell', 'cat', '/proc/bus/input/devices'], { timeout: 1800 }).catch(() => '');
          if (devices.includes(name + ' Keys') && devices.includes(name + ' Mouse')) return;
          // Some Android builds restrict /proc while exposing the input registry through dumpsys.
          if (!devices.includes('N: Name=')) {
            const input = await adb([...adbTarget(target), 'shell', 'dumpsys', 'input'], { timeout: 2500 }).catch(() => '');
            if (input.includes(name + ' Keys') && input.includes(name + ' Mouse')) return;
          }
        }
        await new Promise(resolve => setTimeout(resolve, 180));
      }
      throw new Error((target.title || target.model) + ' did not register the virtual keyboard and mouse. Check the connection and device HID support.');
    }));
    if (inputPanel !== panel || panel.links.some(link => link.ended || !link.relay.connected)) throw new Error('Input connection closed.');
    panel.ready = true;
    return targets.length;
  } catch (error) { closeInputPanel(id); throw error; }
}

function sendInputPanel(id, event) {
  if (inputPanel?.id !== id || !inputPanel.ready) throw new Error('Virtual input disconnected. Reconnect the panel.');
  const packet = virtualHid.report(event);
  for (const { relay } of inputPanel.links) {
    if (!relay.connected || relay.socket?.writableLength > 65536 || !relay.send(packet)) {
      closeInputPanel(id);
      throw new Error('Virtual input disconnected. Reconnect the panel.');
    }
  }
}

const clipboardService = createClipboard({ relayFor });
async function pairAppleTarget(address) {
  const { createReceiver, interfaces: iosInterfaces } = appleReceiver();
  if (!iosInterfaces().some(item=>item.address===address)) throw new Error('Choose a local network interface.');
  const owner = window.webContents;
  let waiting = false;
  const receiver = await createReceiver({
    address,
    onInput(id, granted, epoch) {
      if (!owner.isDestroyed()) owner.send('ios-event', { id, type: 'input', granted, epoch });
    },
    onFrame(id, bytes) {
      if (waiting || owner.isDestroyed()) return;
      waiting = true;
      owner.send('ios-event',{id,type:'frame',bytes});
    },
    onStatus(id,message,ended) {
      if (ended) iosReceivers.delete(id);
      if (!owner.isDestroyed()) owner.send('ios-event',{id,type:'status',message,ended});
    },
  });
  if (owner.isDestroyed()) { receiver.close(); throw new Error('Studio closed.'); }
  receiver.ack=()=>{waiting=false;};
  iosReceivers.set(receiver.id,receiver);
  return {id:receiver.id,url:receiver.url};
}

function writeSaved(next) {
  fs.mkdirSync(path.dirname(stateFile), { recursive: true });
  fs.writeFileSync(stateFile + '.tmp', JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(stateFile + '.tmp', stateFile);
  saved = next;
}

/**
 * Change a few settings and write them to the disk.
 *
 * The file is written whole, so a change never leaves half a file behind.
 */
function saveSettings(changes) {
  const updated = normalizePreferences({ ...settings, ...(changes || {}), currentStream: settings.stream });
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile + '.tmp', JSON.stringify(updated, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(settingsFile + '.tmp', settingsFile);
  settings = updated;
  // The auto pull is timed, so a new interval has to take effect at once
  // rather than at the end of the old waiting period.
  if (changes && 'autoPull' in changes) scheduleAutoPull();
  // The theme is drawn into the page, so a new theme takes effect at once.
  if (changes && 'theme' in changes) applyTheme();
  return settings;
}

// The phone of a session.
//
// A notice about a session names the phone, so a person with several phones
// connected knows which one the notice is about.
function phoneOf(session) {
  if (!session) return null;
  return phoneForKey(session.key);
}

// The phone of a connection.
//
// A notice about a connection names the phone, so a person with several
// phones connected knows which one the notice is about.
function phoneOfTarget(target) {
  if (!target) return null;
  return phoneForKey(target.key);
}

// The phone behind a key, with the name and the model that are shown.
//
// The phone is the grouped shape: it carries the name the person gave the
// phone, the model the phone reports, and every connection it has. A notice
// that names it says both the name and the model, so a person with several
// phones connected knows which one it was about.
function phoneForKey(key) {
  if (!key) return null;
  const phone = groupDevices(connections, saved).find((item) => item.key === key);
  if (!phone) return null;
  const route = phone.connections.find((item) => item.state === 'device') || phone.connections[0];
  if (!route) return null;
  const model = phoneProfile(phone);
  return {
    key: phone.key,
    name: phone.name || phone.title || phone.model || '',
    title: model.title || phone.title || phone.model || '',
    model: route.model || phone.model || model.model || '',
    manufacturer: phone.manufacturer || route.manufacturer || '',
  };
}

// Say that something happened.
//
// The notice is kept in the list of recent notices, so a notice the person
// missed is still readable. A failure and a caution also come up as a popup,
// because they are the ones a person has to act on.
//
// A notice about a phone carries the name of the phone and its model, so a
// person with several phones connected knows which one it was about.
function sendNotice(message, kind = 'info', phone = null, detail = '') {
  const entry = notices.notice({ message, kind, phone, detail });
  notices_ = notices.add(notices_, entry);
  if (notices.worthPopup(entry) && window && !window.isDestroyed()) {
    window.webContents.send('notice', entry);
  }
  publish();
  return entry;
}

// The biometric that opens the app.
//
// The computer is asked what it can do, so that the option is only offered
// where it can work. A Mac with Touch ID says Touch ID; a computer with a
// sealed store but no fingerprint reader says "Your computer", because the
// store is what asks the person.
//
// The question is asked of the operating system, and on a Mac that is a
// round trip that takes several milliseconds. The state is published every
// few seconds, so the answer is kept rather than asked for again: a
// fingerprint reader does not change while the app is open.
function biometricCapability() {
  // The question is only asked when the lock is on, because the answer is
  // about the lock and a computer with no lock has no use for it.
  //
  // The question is a round trip into the operating system, and on a Mac it
  // takes several milliseconds. It is asked once and kept, so it is paid for
  // once and not once for every state that is published.
  if (!appLock?.settings?.enabled) {
    return { available: false, method: '', label: '', reason: biometric.REASON, ready: false, enabled: false };
  }
  const { systemPreferences, safeStorage } = require('electron');
  const ability = biometric.knownCapability(systemPreferences, safeStorage);
  return {
    ...ability,
    // Whether the lock has a master secret that the biometric can open.
    ready: Boolean(appLock?.stored && appLock?.masterSecret),
    enabled: Boolean(appLock?.settings?.biometric && appLock?.master),
  };
}

// Turn the biometric on.
//
// The master secret is put in the store of the operating system, sealed by
// it. The store only gives it back when the computer is satisfied the person
// is the one who is logged in.
async function enableBiometric() {
  if (!appLock?.stored) return { ok: false, message: 'Give a secret first, then turn the biometric on.' };
  const { safeStorage, systemPreferences } = require('electron');
  if (!safeStorage.isEncryptionAvailable() || !biometric.capability(systemPreferences, safeStorage).available) {
    return { ok: false, message: 'This computer cannot keep a secret safely, so the biometric is not offered.' };
  }
  try {
    const sealed = safeStorage.encryptString(String(appLock.masterSecret));
    const problem = appLock.enableBiometric(sealed.toString('base64'));
    if (problem) return { ok: false, message: problem };
    saveSettings({ appLock: { ...settings.appLock, biometric: true } });
    // The answer about the reader may have changed while the biometric was
    // being turned on, so it is asked for again.
    biometric.forgetCapability();
    publish();
    return { ok: true, message: 'The biometric is on.', state: appLock.describe() };
  } catch (error) {
    log('Error', 'The biometric could not be turned on. ' + error.message);
    return { ok: false, message: 'The biometric could not be turned on.' };
  }
}

// Open the lock with the biometric.
//
// The store hands the master secret back, and the master secret is checked
// against the same hash the PIN is checked against.
async function unlockWithBiometric() {
  const { systemPreferences, safeStorage } = require('electron');
  if (!appLock?.master) return { ok: false, message: 'The biometric is not on.', state: appLock?.describe() };
  try {
    if (biometric.capability(systemPreferences, safeStorage).method !== 'touchid')
      return { ok: false, message: 'Use the PIN or pattern on this computer.', state: appLock.describe() };
    await systemPreferences.promptTouchID(biometric.REASON);
    const sealed = Buffer.from(String(appLock.master.sealed), 'base64');
    const master = safeStorage.decryptString(sealed);
    const answer = appLock.unlockWithMaster(master);
    publish();
    return { ok: answer.ok, message: answer.message, state: appLock.describe() };
  } catch (error) {
    log('Error', 'The biometric could not open the lock. ' + error.message);
    return { ok: false, message: 'The biometric could not open the lock.', state: appLock.describe() };
  }
}

let logWriteTimer;
function flushEventLog() {
  if (!logWriteTimer) return;
  clearTimeout(logWriteTimer);
  logWriteTimer = undefined;
  if (logFile) {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.writeFileSync(logFile + '.tmp', JSON.stringify(events), { mode: 0o600 });
      fs.renameSync(logFile + '.tmp', logFile);
    } catch { /* Retain the current session's log in memory if storage is unavailable. */ }
  }
}
app.on('will-quit', flushEventLog);

function log(type, message) {
  events.unshift({ time: Date.now(), type, message });
  if (events.length > 100) events.pop();
  // A failure is also a bug report, so the Logs page can show the failures on
  // their own and the person can decide whether to file one.
  // USB warnings belong in the failures filter, but are not application crashes.
  if (type !== 'USB warning' && isFailure(events[0])) {
    failures.unshift({ time: events[0].time, type, message, category: 'Main process failure', filed: false });
    if (failures.length > 100) failures.pop();
  }
  if (logFile && !logWriteTimer) {
    logWriteTimer = setTimeout(flushEventLog, 150);
    logWriteTimer.unref();
  }
}

// Write a connection problem to the Logs page.
//
// A connection problem does not raise a popup. The person using the app was
// not asking anything at that moment, and a popup that arrives on its own
// interrupts whatever they were doing to tell them about a phone they may
// not even be looking at. The problem goes to the Logs page instead, where
// it sits with the solution until they go and read it.
//
// The event is written as well, so the ordinary event list still says what
// the app did.
//
// The problem is also a notice, so it is in the list of recent notices and
// says which phone it was about.
function logConnection(problem, state = '', detail = '', phone = null, route = null, quietDrop = false) {
  const text = connectionContext.diagnostic(problem, [route, phone]).trim();
  const help = connectionHelp(text, state);
  const entry = {
    time: Date.now(),
    id: ++nextProblemId,
    title: help.title,
    problem: text || help.title,
    solution: help.solution,
    detail: connectionContext.diagnostic(detail, [route, phone]) || help.detail || '',
    kind: help.kind,
    state: help.state || state,
  };
  // The same problem twice in a row is one problem, not two, so the newest
  // replaces the older one rather than piling up.
  connectionContext.identify(entry, phone, route);
  const same = connectionProblems.findIndex(row => connectionContext.same(row, entry));
  if (same >= 0) connectionProblems.splice(same, 1);
  connectionProblems.unshift(entry);
  if (connectionProblems.length > 40) connectionProblems.pop();
  if (quietDrop) {
    if (route?.kind === 'usb') {
      entry.summary = 'USB disconnected · Checking logs…';
      usbEvidence.diagnose(route, entry.time, diagnosis => {
        if (!connectionProblems.includes(entry)) return;
        if (diagnosis) Object.assign(entry, diagnosis);
        else entry.title = 'USB disconnected · Cause unknown';
        entry.summary = entry.title;
        // What the cable was carrying when the connection went. The log says
        // that a device went away; it does not say whether the link was ever
        // fast enough for a mirror, and that is the part a person cannot see.
        usbLink.read(route.usbPath || route.path, (link) => {
          if (!connectionProblems.includes(entry)) return;
          if (link) entry.detail = [entry.detail, link.advice].filter(Boolean).join(' · ');
          log('USB warning', [entry.deviceLabel, entry.routeLabel, entry.title, entry.detail].filter(Boolean).join(' · '));
          publish();
        });
      });
    }
    return entry;
  }
  const prefix = [entry.deviceLabel, entry.routeLabel].filter(Boolean).join(' · ');
  log('Connection', [prefix, entry.problem, entry.detail !== entry.problem && entry.detail].filter(Boolean).join(' · '));
  // The notice names the phone, so a person with several phones connected
  // knows which one the trouble is about. The name is the tag of the entry,
  // so the message itself does not say it a second time.
  //
  // A trouble with a connection is something the person has to act on, so it
  // comes up as a popup and not only as a line in the list.
  const kind = entry.kind === 'caution' ? 'caution' : 'error';
  const notice = notices.notice({
    kind,
    message: [entry.routeLabel, entry.summary].filter(Boolean).join(' · '),
    title: entry.title,
    detail: entry.solution || entry.detail,
    phone,
  });
  notices_ = notices.add(notices_, notice);
  if (window && !window.isDestroyed()) window.webContents.send('notice', notice);
  publish();
  return entry;
}

// A failure the app found on its own.
//
// Nothing covers the app with a popup for a failure the person did not
// ask about. A trouble with the phone goes to the connection panel, where
// it carries its answer. Anything else is a fault of the app, so it goes
// to the ordinary events and the bug reports.
function logQuiet(problem, detail = '', key, kind) {
  const text = String(problem || '').trim();
  if (!text) return null;
  if (isConnectionProblem(text)) {
    const route = connections.find(d => d.key === key && d.kind === kind) || knownLinks.get(key + '|' + kind);
    return logConnection(text, '', detail, phoneForKey(key) || saved.find(d => d.key === key), route);
  }
  log('Error', text + (detail ? ' · ' + detail : ''));
  // A failure the app found on its own is a failure the person has to know
  // about, so it is in the list of recent notices as well as in the Logs
  // page. It comes up as a popup, because it is the kind of thing that is
  // missed when it is only a line in a list.
  sendNotice(text, 'error', null, detail);
  return null;
}

// The name of a session.
//
// A phone can have more than one session at the same time: the mirror of the
// phone screen, and the desktop mode, which is a second screen of the same
// phone. The slot tells them apart, so one can be closed while the other
// keeps running.
function sessionID(key, kind, slot) {
  return key + '|' + kind + (slot ? '|' + slot : '');
}

function photoKey(model) {
  return createHash('sha256').update(model).digest('hex') + '.png';
}

function photoPath(filename) {
  return path.join(app.getPath('userData'), 'photos', filename);
}

const { modelPhotographs } = require('./photo-search.cjs');
const catalogFetch = (...args) => net.fetch(...args);

// Only the rows for visible devices are kept on the UI thread.
let modelIndex = new Map();

function phoneProfile(phone) {
  const route = phone.connections.find(({ state }) => state === 'device') || phone.connections[0];
  return route?.catalogPhoto ? route : profile(phone.model, {
    manufacturer: route?.manufacturer || phone.brand,
    form: route?.form || (['tablet', 'tv'].includes(phone.style) ? phone.style : ''),
    retailBrand: phone.retailBrand, device: phone.codename, marketingName: phone.title !== phone.model ? phone.title : '',
  }, modelIndex);
}

// The picture of a phone.
//
// The answer is kept, because finding it is not cheap: the file has to be
// read and decoded, and a decoded picture is a megabyte or two of memory
// that is thrown away again. The state is published every few seconds, and
// the picture of a phone does not change while the app is open.
//
// The cache is thrown away when the app writes a new picture, which is the
// only time the answer can be a different one.
const photoCache = new Map();

// The credit of each picture, read from the file beside it.
//
// The credit is shown on the page, and the page is redrawn every few
// seconds, so the file is read once and the answer kept.
const attributionCache = new Map();

function phonePhotos(phone, model) {
  const custom = photoKey('device\n' + phone.key);
  const catalog = photoKey(['catalog-photograph-v2', model.retailBrand, model.title, phone.model].join('\n'));
  const legacy = photoKey(phone.model);
  const cached = photoCache.get(phone.key);
  if (cached?.catalog === catalog && cached.identified === model.catalogPhoto) return cached;
  let modified;
  const image = [custom, catalog, legacy].find((name) => {
    try {
      const stat = fs.statSync(photoPath(name));
      modified = stat.mtimeMs;
      return stat.size > 0 && !nativeImage.createFromPath(photoPath(name)).isEmpty();
    }
    catch { return false; }
  });
  const known = !image && model.catalogPhoto && photoTable.lookup(model.title, model.retailBrand);
  const local = known && photoTable.localArtwork(known);
  const answer = { custom, catalog, image, identified: model.catalogPhoto, file: image ? photoPath(image) : local?.file,
    url: image ? '/photos/' + image + '?v=' + modified : local?.url || '', credit: local ? known : undefined };
  photoCache.set(phone.key, answer);
  return answer;
}

// Throw the pictures away, so that they are looked for again.
//
// The app writes a picture when the person uploads one or when it fetches
// the picture of a phone from the maker, and those are the only times the
// answer can be a different one.
function forgetPhotos() {
  photoCache.clear();
  attributionCache.clear();
}

function mirrorPortraitFile(phone) {
  return phonePhotos(phone, phoneProfile(phone)).file;
}

const pendingMirrorPhotos = new Map();

function mirrorIconPng(file) {
  const photo = nativeImage.createFromBuffer(fs.readFileSync(file));
  if (photo.isEmpty()) throw new Error('Unreadable phone photo');
  const size = 256;
  const { width, height } = photo.getSize();
  const scale = 240 / Math.max(width, height);
  const fit = photo.resize({ width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), quality: 'best' });
  const fitted = fit.getSize();
  const pixels = fit.toBitmap();
  const icon = Buffer.alloc(size * size * 4);
  const left = Math.floor((size - fitted.width) / 2);
  const top = Math.floor((size - fitted.height) / 2);
  const stride = fitted.width * 4;
  for (let row = 0; row < fitted.height; row++) {
    pixels.copy(icon, ((top + row) * size + left) * 4, row * stride, (row + 1) * stride);
  }
  return nativeImage.createFromBitmap(icon, { width: size, height: size }).toPNG();
}

function refreshMirrorPhotos(key, file) {
  let png;
  for (const [directory, phoneKey] of pendingMirrorPhotos) {
    if (phoneKey !== key) continue;
    try {
      png ||= mirrorIconPng(file);
      const photo = path.join(directory, 'model-photo.png');
      fs.writeFileSync(photo + '.tmp', png);
      fs.renameSync(photo + '.tmp', photo);
      pendingMirrorPhotos.delete(directory);
    } catch { /* Keep the original window icon if the session has ended. */ }
  }
}

function mirrorIconDirectory(key, defaultDirectory) {
  if (!key) return;
  const phone = groupDevices(connections, saved).find((device) => device.key === key);
  if (!phone) return;
  const file = mirrorPortraitFile(phone);
  let directory;
  try {
    directory = fs.mkdtempSync(path.join(app.getPath('temp'), 'omnicast-icon-'));
    const startup = path.join(directory, 'scrcpy.png');
    if (file) fs.writeFileSync(startup, mirrorIconPng(file));
    else {
      fs.copyFileSync(path.join(defaultDirectory, 'scrcpy.png'), startup);
      pendingMirrorPhotos.set(directory, key);
    }
    const disconnected = path.join(defaultDirectory, 'disconnected.png');
    if (fs.existsSync(disconnected)) fs.copyFileSync(disconnected, path.join(directory, 'disconnected.png'));
    return directory;
  } catch {
    removeMirrorIconDirectory(directory);
    // Cosmetic assets must never keep the session from opening.
    return undefined;
  }
}

function removeMirrorIconDirectory(directory) {
  if (!directory) return;
  pendingMirrorPhotos.delete(directory);
  try { fs.rmSync(directory, { recursive: true, force: true }); }
  catch { /* Leave temporary files for the OS to clean up if removal fails. */ }
}

// The mark the mirror window wears in the dock.
//
// The window of a mirror belongs to the native client, which is an
// application of its own: the computer reads the mark of that bundle for
// the dock. So the picture of the phone cannot be given to the window as a
// picture — it is given to the bundle instead.
//
// The bundle that is made here is a copy of the client's own, in a temporary
// folder, that carries the picture of the phone drawn over the mark of the
// app. The identifier of the bundle is the same as the one of the shipped
// bundle, so the computer still groups every mirror window under one mark.
const activeDockBundles = new Map();

function mirrorDockBundle(scrcpy, deviceKey) {
  if (process.platform !== 'darwin') return undefined;
  if (!deviceKey) return undefined;
  const active = activeDockBundles.get(deviceKey);
  if (active) {
    active.users++;
    return active;
  }
  const phone = groupDevices(connections, saved).find((device) => device.key === deviceKey);
  if (!phone) return undefined;
  const file = mirrorPortraitFile(phone);
  if (!file) return undefined;
  try {
    const photo = nativeImage.createFromBuffer(fs.readFileSync(file));
    if (photo.isEmpty()) return undefined;
    const mark = findIcon(path.resolve(__dirname, '..'), studioResources);
    if (!mark) return undefined;
    const appMark = nativeImage.createFromBuffer(fs.readFileSync(mark));
    if (appMark.isEmpty()) return undefined;
    const bundle = dockBundle(scrcpy, appMark, photo, deviceKey);
    if (!bundle) return undefined;
    bundle.users = 1;
    activeDockBundles.set(deviceKey, bundle);
    return bundle;
  } catch (error) {
    log('Error', 'The dock mark could not carry the picture of the phone. ' + error.message);
    return undefined;
  }
}

// The bundle of the mirror of a phone is not removed when one session ends,
// because the other session of the same phone may still be running out of it.
// The folder is removed when the phone is no longer mirrored at all, and the
// rest is cleared when the app ends.
function removeDockBundle(bundle, key) {
  if (!bundle || !bundle.folder) return;
  if (--bundle.users > 0) return;
  activeDockBundles.delete(key);
  try { fs.rmSync(bundle.folder, { recursive: true, force: true }); }
  catch { /* Leave temporary files for the OS to clean up if removal fails. */ }
}

async function setPhoto(key, useCatalog, automatic = false) {
  const phone = groupDevices(connections, saved).find((device) => device.key === key);
  if (!phone) throw new Error('Select a phone first.');
  const model = phoneProfile(phone);
  const paths = phonePhotos(phone, model);
  let image;
  let attribution;
  if (useCatalog === true) {
    if (!model.catalogPhoto) throw new Error('Identify this model before looking up its photo.');
    const tried = new Set();
    let unreachable = false;
    const readImage = async (url) => {
      if (!url || tried.has(url)) return;
      tried.add(url);
      try {
        const product = await download(catalogFetch, url, 5 * 1024 * 1024);
        if (/^image\/(?:png|jpeg|webp)\b/i.test(product.contentType)) {
          const decoded = nativeImage.createFromBuffer(product.data);
          if (!decoded.isEmpty()) return decoded;
        }
      } catch (error) {
        // A source that is unreachable because the network is down is kept,
        // so that the panel can say that the picture is a connection away
        // rather than that no picture exists.
        if (offlineErrors.test(String(error?.message || '') + ' ' + String(error?.cause?.message || '') + ' ' + String(error?.cause?.code || ''))) unreachable = true;
      }
    };
    const known = photoTable.lookup(model.title, model.retailBrand);
    const local = photoTable.localArtwork(known);
    if (local) {
      image = nativeImage.createFromBuffer(fs.readFileSync(local.file));
      if (image.isEmpty()) image = undefined;
      else attribution = known;
    }
    // The photograph on the maker's own page.
    //
    // The table that comes with the app only knows the pictures that are on
    // Wikimedia Commons, and a model that has no picture there used to fall
    // through to a search that finds nothing for it either. The catalogue
    // already carries the maker's own address for a dozen models, and that
    // address was read by no one, so those models were drawn as a phone
    // although a picture of them was one request away.
    //
    // It is asked after the table and before the search, because a picture
    // on Commons has a photographer and a licence that the app can name, and
    // a picture on a maker's page has neither. A maker's picture is written
    // without a credit, which is what the read-back below already expects.
    if (!image && model.photo) image = await readImage(model.photo);
    if (!image) {
      for await (const photo of modelPhotographs(catalogFetch, model.title, model.retailBrand, known)) {
        image = await readImage(photo.url);
        if (image) { attribution = photo; break; }
      }
    }
    if (!image) {
      // Every source was tried and none gave a picture. Whether that was
      // because the network could not be reached is carried out of here, so
      // that the panel can say which of the two it was.
      const failure = new Error('Could not load a verified model photo. Try again or choose a photo from your computer.');
      failure.unreachable = unreachable;
      throw failure;
    }
  } else {
    const answer = await dialog.showOpenDialog(window, {
      title: 'Choose a device photo', properties: ['openFile'],
      filters: [{ name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (answer.canceled) return;
    const filename = answer.filePaths[0];
    if (fs.statSync(filename).size > 10 * 1024 * 1024) throw new Error('Choose a photo smaller than 10 MB.');
    image = nativeImage.createFromBuffer(fs.readFileSync(filename));
  }
  if (image.isEmpty()) throw new Error('OmniCast could not read that photo.');
  const filename = photoPath(useCatalog ? paths.catalog : paths.custom);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  // Recheck after the download. A manual selection may have completed
  // while this request was running. A corrupt cache file can be replaced.
  if (automatic && fs.existsSync(filename) && !nativeImage.createFromPath(filename).isEmpty()) return;
  const temporary = filename + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temporary, image.resize({ width: 320, quality: 'good' }).toPNG(), { mode: 0o600 });
    if (attribution) {
      const { source, license, licenseUrl, author } = attribution;
      fs.writeFileSync(filename + '.json', JSON.stringify({ source, license, licenseUrl, author }), { mode: 0o600 });
    } else {
      fs.rmSync(filename + '.json', { force: true });
    }
    fs.renameSync(temporary, filename);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  // The picture of the phone has changed, so the answer about which file it
  // is in is no longer the right one.
  photoStates.delete(phone.key);
  forgetPhotos();
  refreshMirrorPhotos(phone.key, mirrorPortraitFile(phone));
  publish();
}

function loadCatalogPhotos() {
  for (const phone of groupDevices(connections, saved)) {
    const model = phoneProfile(phone);
    if (!model.catalogPhoto || !phone.connections.some(link => link.state === 'device')) continue;
    const { catalog, file } = phonePhotos(phone, model);
    if (file) { refreshMirrorPhotos(phone.key, file); continue; }
    if ((photoAttempts.get(catalog) || 0) > Date.now()) continue;
    photoAttempts.set(catalog, Infinity);
    setPhoto(phone.key, true, true).then(() => photoAttempts.delete(catalog), (error) => {
      photoAttempts.set(catalog, Date.now() + 5 * 60_000);
      // The reason is remembered and published, so that the panel can say
      // whether the picture is a connection away or whether none exists.
      notePhotoFailure(phone.key, error?.unreachable ? { message: 'offline' } : error);
      publish();
    });
  }
}

// The pictures of the phones, fetched later.
//
// The picture of a phone is fetched from the network and decoded into a
// picture of the app's own. Both cost something, and the decode costs a
// hundred milliseconds on a slow machine.
//
// The first discovery happens while the app is still opening, so the fetch
// is not done then. It is done once the window is up and the list of the
// phones has settled, which is the first moment where the work of the
// network sits behind the work of the window rather than in front of it.
//
// The pictures arrive a second later, which is what the person sees when
// they plug a phone in: the phone is on the list at once, and its picture
// comes when it has been fetched.
let photosDeferred = false;

// Why the picture of a model was not found.
//
// The fetch used to end in silence. A phone whose picture could not be had
// showed an icon, and nothing said whether the computer was off the network,
// whether the picture was still being fetched, or whether no picture of that
// model exists to be had. The three look the same on the screen and mean
// different things, so the reason is kept and the panel says which it was.
//
// The reason is cleared as soon as a picture is found, so a phone that was
// offline and is then connected does not keep saying that it was.
const photoStates = new Map();

// Whether the fetch failed because the network could not be reached, as
// opposed to a picture that was fetched and turned out to be unusable.
//
// The catalog server being unavailable says nothing about the network, and a
// fetch that was cut off after twelve seconds is a slow link rather than no
// link. Only the errors that a missing network raises are counted.
const offlineErrors = /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETDOWN|ENETUNREACH|EHOSTUNREACH|network.*(?:down|unreachable)|fetch failed|failed to fetch|load failed|internet.*(?:offline|disconnected)|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED/i;


function photoStateOf(key) {
  return photoStates.get(key) || '';
}

function notePhotoFailure(key, error) {
  // The fetch itself says when the network could not be reached, and the text
  // of the error is read as well for a failure that came from elsewhere.
  const text = String(error?.message || '') + ' ' + String(error?.cause?.message || '') + ' ' + String(error?.cause?.code || '');
  photoStates.set(key, error?.unreachable || offlineErrors.test(text) ? 'offline' : 'none');
}

function deferCatalogPhotos() {
  if (photosDeferred || quitting) return;
  photosDeferred = true;
  setTimeout(() => {
    photosDeferred = false;
    loadCatalogPhotos();
  }, 1_000).unref();
}

// The Android version of a phone.
//
// A phone can have more than one connection, and they are all the same phone,
// so the version is the one of the connection that is in use, and the newest
// one the app knows of otherwise. A phone whose version is not known has a
// version of 0, and a phone of an unknown version is not refused any
// function: the app does not know that the function is missing.
function phoneSdk(phone) {
  const versions = (phone?.connections || []).map((connection) => Number(connection.sdk) || 0).filter(Boolean);
  return versions.length ? Math.max(...versions) : 0;
}

function snapshot() {
  return {
    phones: groupDevices(connections, saved).map((phone) => {
      const model = phoneProfile(phone);
      const { catalog, image, url, credit } = phonePhotos(phone, model);
      let attribution = credit;
      if (image === catalog) {
        // The credit of a picture is read from the file next to it, and the
        // file is read once. The state is published every few seconds, and
        // the credit of a picture does not change.
        if (!attributionCache.has(catalog)) {
          let credit = null;
          try { credit = JSON.parse(fs.readFileSync(photoPath(catalog) + '.json', 'utf8')); }
          catch { /* Manufacturer photos and pre-existing uploads need no Commons credit. */ }
          attributionCache.set(catalog, credit);
        }
        attribution = attributionCache.get(catalog) || undefined;
      }
      // What this phone cannot do. The buttons for these functions stay
      // enabled, and the page says why when the button is pressed, so the
      // person is told what is missing instead of finding a grey button.
      //
      // The warning names the phone, because a person can have several
      // phones connected at the same time and has to know which one is
      // meant.
      const shown = { ...phone, title: model.title, model: model.model || phone.model };
      const missing = {};
      for (const feature of featureSupport.missing(phoneSdk(phone))) {
        missing[feature.id] = {
          ...feature,
          reason: featureSupport.warningMessage(shown, feature),
        };
      }
      return {
        ...phone, title: model.title, style: model.style, brand: model.brand, retailBrand: model.retailBrand,
        brandLogo: logo(model.brand, phone.manufacturer), catalogPhoto: model.catalogPhoto, attribution,
        photo: url,
        // Why there is no picture: the network could not be reached, or no
        // picture of this model was found. Empty when nothing was tried yet.
        photoState: url ? '' : photoStateOf(phone.key),
        missing,
        connections: phone.connections.map(({ serial, hardwareSerial, photo: manufacturerImage, ...connection }) => ({ ...connection, powerActions: power.actionsFor(connection.state) })),
      };
    }),
    bootDevices, powerLabels: power.labels,
    // The engine the app fell back to, when the new one did not work. It is
    // published so that the Logs page can say that the older engine is being
    // used, which is the difference between a mirror that works and a mirror
    // that looks broken to the person using it.
    engineFallback: engineFallbackState(),
    usbModels, usbPhones: publicUsbPhones(),
    notificationFeeds: Object.fromEntries([...notificationFeeds].map(([key, feed]) => [
      key, { ...feed, active: feed.items.length, items: feed.items.map(item => ({...item, appName:notificationAppName(item.packageName)})), unread: feed.items.filter((item) => item.unread).length },
    ])),
    sessions: [...sessions.values()].map(({ key, kind, slot, desktop, clock, options, finalizing, meters = [], mirror, physicalFallback, recordingStartedAt, streamStatus, broadcastOutputs, screenSampleId, target, relay, primaryStartedAt, uhidAllowed, latency }) => {
      const tracks = meters.map((meter) => meter.stats());
      return {
        key, kind, slot: slot || '', desktop: Boolean(desktop), clock, keepActive: !options.viewOnly && options.keepActive, recording: Boolean(options.record), callCapture: Boolean(options.callCapture), capture: Boolean(options.capture), captureSource: options.capture?.source || '', recordingStartedAt, recordingReady: Boolean(recordingStartedAt), streamStatus, broadcastOutputs, captureWarning: options.captureWarning || '', audio: options.audio, camera: options.camera, finalizing, physicalFallback,
        // Where the sound is being heard. It is not on the panel otherwise,
        // so a person watching a mirror cannot tell whether the sound is on
        // the phone, on this computer, on both, or nowhere at all.
        audioRoute: options.audioRoute || '',
        // Whether the device lets the app open the UHID device. Null means
        // the device has not answered yet.
        uhidAllowed: uhidAllowed === undefined ? null : uhidAllowed,
        // The control relay carries the clipboard and the virtual keyboard.
        // A session without one cannot use either.
        hasRelay: Boolean(relay && relay.connected),
        // The session panel counts the time itself, so the main process only
        // publishes when the session started.
        startedAt: primaryStartedAt,
        recordingStartedAt,
        // What the session negotiated. The panel names it.
        options: { size: options.size, fps: options.fps, codec: options.codec, decoder: options.decoder, bitRate: options.bitRate, capture: options.capture || null },
        externalDisplay: options.externalDisplay?.name || (options.virtualDisplay ? 'Virtual display · ' + options.virtualDisplay : undefined),
        protectedScreen: !options.externalDisplay && !options.camera && !options.audioOnly && !options.virtualDisplay && nativeDisplayReports.has(key),
        screenSampleId, screenTransport: screenSampleId ? target.transport : undefined,
        panelOffAtStart: !options.viewOnly && !options.virtualDisplay && options.screenOff,
        state: finalizing ? 'finishing' : !mirror || (mirror.waitingForVideo && !recordingStartedAt) ? 'opening' : 'running',
        micActive: tracks[options.audio === 'both' ? 1 : 0]?.live && ['mic', 'both', 'voip'].includes(options.audio),
        cameraActive: tracks[0]?.live && Boolean(options.camera),
        down: tracks.reduce((sum, rate) => sum + rate.down, 0),
        up: tracks.reduce((sum, rate) => sum + rate.up, 0),
        // The statistics panel. The rows are formatted here, so the page
        // only has to show them.
        stats: sessionStatRows({
          startedAt: primaryStartedAt,
          recordingStartedAt,
          recordingStartedAt, recordingReady: Boolean(recordingStartedAt), streamStatus, broadcastOutputs,
          down: tracks.reduce((sum, rate) => sum + rate.down, 0),
          up: tracks.reduce((sum, rate) => sum + rate.up, 0),
          options: { size: options.size, fps: options.fps, codec: options.codec, decoder: options.decoder, bitRate: options.bitRate, capture: options.capture || null },
          // The input delay of this session, measured while it runs.
          latency: latencyRows(latency),
        }),
      };
    }),
    nativeDisplayReports: Object.fromEntries(nativeDisplayReports),
    // The sessions a person has paused. They are not running, so they carry
    // nothing but what a row needs to draw itself and to start again.
    paused: [...pausedSessions.values()].map(({ key, kind, slot, options, name, desktop, pausedAt }) => ({
      key, kind, slot: slot || '', name, desktop: Boolean(desktop), pausedAt,
      recording: Boolean(options.record), streamStatus: options.goLive ? 'live' : '',
    })),
    // Whether TalkBack is running on a phone, as it was last seen.
    talkBack: Object.fromEntries(talkBackStates),
    ...(callManager?.snapshot() || {}), tasks: taskQueue?.list() || [], error: latestError, lastRecording: lastRecording ? path.basename(lastRecording) : '',
    downloads: downloads?.list() || [], downloadParallel: downloads?.parallel() || 5,
    groupMirror: groupMirror ? { id: groupMirror.id, leader: groupMirror.leader, keys: groupMirror.keys,
      gestures: groupMirror.gestures, routes: Object.fromEntries(groupMirror.routes) } : null,
    transfers: [...transfers], lastBackups: [...lastBackups.keys()], backupFolders,
    // What the transfers that have finished cost. The rows are formatted
    // here, so the page only has to show them.
    transferRows: transferStatRows(transferHistory),
    transferTotals: transferStatTotals(transferHistory),
    // The state of the auto pull, per phone. The page shows the files that
    // arrived and the folder they landed in.
    autoPull: {
      enabled: Boolean(settings.autoPull?.enabled),
      folder: settings.autoPull?.folder || 'Download',
      folders: WATCHED_FOLDERS,
      destination: settings.autoPull?.destination || '',
      // How often the phone is checked. The page shows it, so the user can see
      // what the setting it chose actually does.
      intervalSeconds: settings.autoPull?.intervalSeconds || 20,
      // The intervals the page may offer, and the words for them. They are
      // published so that the page offers exactly what the module accepts.
      intervals: AUTO_PULL_INTERVALS,
      intervalLabels: Object.fromEntries(AUTO_PULL_INTERVALS.map((seconds) => [seconds, intervalLabel(seconds)])),
      phones: Object.fromEntries([...autoPullState.entries()].map(([key, state]) => [key, {
        lastRun: state.lastRun,
        arrivals: state.arrivals,
        error: state.error,
      }])),
    },
    usbWireless: openUsbWireless().snapshot(),
    nearbyWireless: describeWireless(nearbyWireless).map(({ name, ...service }) => service),
    canMix: Boolean(localFFmpeg()), events, controlLibrary, settings, platform: process.platform, otg: Boolean(otg),
    // The failures, on their own. The Logs page shows them in a list of
    // their own, with their own filter, because a failure is not an
    // ordinary event.
    failures,
    // The rules that say what a failure is. The page cannot require() the
    // module, so the rules are published here and the page uses these very
    // same words: the two lists can never disagree about what went wrong.
    logRules: logRules(),
    // What this build is. The page shows the version in the corner of the
    // window and the whole of it in the About card.
    build: build,
    // The table of the advanced flags. The page builds the Advanced section
    // from it, so the flags it offers are the flags the client knows.
    advancedFlagTable: ADVANCED_FLAGS,
    // The sound routes and the words that explain them. The page cannot
    // require() the module, so the list is published here and the page reads
    // it from here: the dropdown and the module can never disagree.
    audioRouteItems: AUDIO_ROUTE_ITEMS,
    audioRouteHints: AUDIO_ROUTE_HINTS,
    // The connection problems, each one with the solution. The Logs page
    // shows them in their own panel, so a trouble of the connection is never
    // mixed up with a fault in the app.
    connectionProblems: connectionProblems.map(row => connectionContext.current(row, connections)), dismissedProblem,
    // The recent notices of the app. Each one names the phone it was about,
    // so a person with several phones connected knows which one it was.
    notices: notices_,
    // The themes the page offers, and the choices of each one. The page
    // cannot require() the module, so the list is published here and the
    // page reads it from here: the dropdown and the module cannot disagree.
    themeTable: themeTable(),
    // The sizes the desktop mode can be opened at. The list is published
    // here for the same reason: the page offers what the phone accepts.
    desktopSizes: desktopSizeOptions(),
    // The layers of the virtual keyboard. The list is published here so the
    // switcher in the page is built from the layers the key table knows.
    virtualLayers: KEYBOARD_LAYERS,
    // The live streaming platforms, with their ingest URLs and their
    // alternate servers. The list is published here for the same reason: the
    // page offers what the streaming module knows.
    broadcastSites: streamSites?.list() || [],
    pendingBroadcasts: [...pendingBroadcasts.keys()],
    pendingMirrors: [...recoveries.values()].filter(token => !token.broadcast && !token.opening)
      .map(({ requestId, name, kind, slot, check, total }) => ({ requestId, name, kind, slot, check, total })),
    streamPlatforms: STREAM_PLATFORMS,
    streamKeyReady: Boolean(streamKey && streamKeyDestination === (privateStreamDestination?.url || streamUrl(settings.stream))),
    privateStreamReady: Boolean(privateStreamDestination),
    // The custom streaming sites the user saved. The list holds the name,
    // the URL and the container format of each one. The key of a site is
    // never stored, so it is not in the list either.
    streamCustomSites: normalizeStreamSettings(settings.stream || {}).customSites,
    // The capture section: the sources it offers, the sound sources of a
    // capture, and the camera sizes and rates. The page cannot require() the
    // module, so the tables are published here and the page reads them from
    // here: the picker and the module cannot disagree.
    captureSources: CAPTURE_SOURCES,
    captureAudioSources: CAPTURE_AUDIO_SOURCES,
    captureCameraSizes: CAPTURE_CAMERA_SIZES,
    captureCameraRates: CAPTURE_CAMERA_RATES,
    // The lock of the app. The secret is never in here: the page only needs
    // to know whether the app is locked and what kind of lock it is.
    appLock: appLock ? appLock.describe() : { enabled: false, kind: 'pin', mode: 'launch', idleMinutes: 5, locked: false, hasSecret: false, tries: 0, wait: 0 },
    // The kinds of lock and the ways it can be used. The page cannot
    // require() the module, so the list is published here and the page reads
    // it from here: the picker and the module cannot disagree.
    appLockKinds: LOCK_KINDS,
    appLockModes: LOCK_MODES,
    appLockIdleMinutes: IDLE_MINUTES,
    // What the computer can do about the biometric. A computer that cannot
    // do one says so, and the option is not offered.
    appLockBiometric: biometricCapability(),
    // The agent. The token is not here: the page asks for it only when a
    // person opens the panel that shows the configuration to paste.
    agent: agentStatus(),
  };
}

function publish() {
  if (window && !window.isDestroyed()) window.webContents.send('state', snapshot());
}

/**
 * Put the chosen theme into the page.
 *
 * The theme is a set of CSS custom properties, so it is added as a stylesheet
 * that the page never has to know about. The background of the window is set
 * to the same colour, so a window that is opening does not flash a different
 * shade before the page has drawn itself.
 */
function applyTheme() {
  if (!window || window.isDestroyed()) return;
  const style = themeStyle(settings.theme);
  // The colour of the window is set first and on its own. The stylesheet goes
  // into the page, and the page may not be there yet — the window is created
  // before the page is loaded, so the very first call is always too early.
  //
  // insertCSS answers with a promise, and a promise that is not waited for
  // fails on its own, away from the try. So the answer is caught where it is
  // made, and the window is never left without its colour.
  try {
    window.setBackgroundColor(themeVariables(settings.theme)['--bg']);
  } catch { /* The window is already gone. */ }
  try {
    const answer = window.webContents.insertCSS(style);
    if (answer && typeof answer.catch === 'function') {
      answer.catch(() => { /* The page is not ready yet; it is applied again on load. */ });
    }
  } catch { /* The page is not ready yet; it is applied again on load. */ }
}

function localFFmpeg() {
  return findBinary('ffmpeg', process.env.FFMPEG);
}

/**
 * The ffprobe binary.
 *
 * It is needed to verify a merged file. It is bundled next to ffmpeg, and it
 * falls back to the system one.
 */
function localFFprobe() {
  return findBinary('ffprobe', process.env.FFPROBE);
}

/**
 * The yt-dlp binary.
 *
 * It is used to discover the formats of a video. When it is not available,
 * only a direct media link can be downloaded.
 */
function localYtDlp() {
  return findBinary('yt-dlp', process.env.YT_DLP);
}

/**
 * Find a binary, in the bundled tools first, then in the system.
 */
function findBinary(name, override) {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const paths = [
    override,
    path.join(studioResources, 'tools', name + suffix),
    ...[...(process.env.PATH || '').split(path.delimiter), '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin']
      .filter(Boolean).map((dir) => path.join(dir, name + suffix)),
  ];
  return paths.find((candidate) => {
    try { fs.accessSync(candidate, fs.constants.X_OK); return true; } catch { return false; }
  });
}

function getTools() {
  return tools ||= findTools(studioResources);
}

function adb(args, options) {
  const { adb: executable, env } = platformTools ||= findTools(studioResources, { adbOnly: true });
  return run(executable, args, { env, ...options });
}

// The capabilities of the native mirror client, probed once.
//
// A stale client (one built before a feature existed) simply does not list
// the capability, and the app degrades instead of failing.
//
// The probe costs a thousand milliseconds, because it starts the client and
// asks it a question. It is asked once, and the answer is kept, so that the
// second thing that wants it waits for the first instead of asking again.
let capabilitiesPromise = null;

function nativeCapabilities() {
  if (!capabilitiesPromise) {
    capabilitiesPromise = (async () => {
      try {
        const { scrcpy, env } = getTools();
        const output = await run(scrcpy, ['--omnicast-capabilities'], { env });
        return new Set(output.split(/\r?\n/).filter(Boolean));
      } catch {
        return new Set();
      }
    })();
  }
  return capabilitiesPromise;
}

// The output of the probe, kept beside it, so that the version of the client
// is read out of the same answer as the capabilities.
//
// The client is asked one question and it answers with everything it knows,
// so the version is in that answer already. Asking a second time would
// start the client a second time, for nothing.
let capabilitiesOutput = null;

function nativeCapabilityLines() {
  if (capabilitiesOutput === null) {
    capabilitiesOutput = nativeCapabilities().then(set => [...set]);
  }
  return capabilitiesOutput;
}

// The cameras of a phone.
//
// The client lists the sizes and the ids it found, and the list is asked for
// once per phone, because the cameras of a phone do not change while it is
// connected.
//
// A phone that does not answer leaves the fallback list, so the picker in
// the page always has something in it.
const cameraListCache = new Map();

async function cameraList(target) {
  const cached = cameraListCache.get(target.serial);
  if (cached) return cached;
  const list = { sizes: CAPTURE_CAMERA_SIZES, ids: [] };
  try {
    const { scrcpy, env } = getTools();
    const sizes = await run(scrcpy, ['--list-camera-sizes', '-s', target.serial], { env, timeout: 12_000 });
    const found = parseCameraSizes(sizes);
    if (found.length) list.sizes = [{ value: '', label: 'The size the phone prefers' }, ...found];
    const ids = await run(scrcpy, ['--list-cameras', '-s', target.serial], { env, timeout: 12_000 });
    list.ids = parseCameraIds(ids);
  } catch (error) {
    log('Camera', 'The cameras of the phone could not be listed: ' + error.message);
  }
  cameraListCache.set(target.serial, list);
  return list;
}

// The version of the native client, probed once.
//
// The client writes it among its capabilities, as "version:5.1". A client
// that is too old to write it simply has no version, and the app shows the
// version of itself alone.
let engineVersionPromise = null;

function nativeEngineVersion() {
  if (!engineVersionPromise) {
    engineVersionPromise = nativeCapabilityLines().then((lines) => {
      const line = lines.find(item => item.startsWith('version:'));
      return line ? line.slice('version:'.length).trim() : '';
    });
  }
  return engineVersionPromise;
}

// What this build is. It is published to the page, which shows it in the
// corner of the window and in the About card.
//
// The version of the app is known at once. The version of the native client
// needs the client to answer, so the first call fills it in and the page is
// told about it afterwards.
async function currentBuildInfo() {
  const engine = await nativeEngineVersion();
  if (engine && engine !== build.engine) {
    build = { ...build, engine };
  }
  return build;
}

async function discover() {
  // The boot modes are scanned after the devices have been found, and not
  // before.
  //
  // The scan starts two programs of its own — one that asks the system for
  // the USB devices and one that asks for the fastboot ones — and each of
  // them costs about a second. A person who opens the app is waiting for
  // the list of the phones, not for the list of the phones that are in the
  // loader, so the scan is put behind the discovery.
  //
  // The scan publishes its own answer when it is done, so the list of the
  // fastboot phones arrives a moment after the list of the others.
  deferBootModeScan();
  void scanUsbPhones().catch(() => {});
  if (discovery) return discovery;
  discovery = (async () => {
    try {
      const output = await adb(['devices', '-l'], { stdoutOnly: true });
      if (!/^List of devices attached\s*$/m.test(output)) throw new Error('ADB returned an incomplete device list. Refresh to try again.');
      const listing = readDevices(output);
      if (JSON.stringify(listing) !== JSON.stringify(detected)) {
        const previous = new Map(connections.map(route => [route.serial, route]));
        connections = listing.map(route => {
          const last = previous.get(route.serial);
          if (last && last.transport === route.transport) return { ...last, ...route, model: last.model };
          return { ...route, ...identityFor(route), ...profile(route.model, {}, modelIndex) };
        });
        detected = listing;
        publish(); // Show every transport immediately, even if another phone's shell is slow.
      }
      if (detected.some(device => device.kind === 'usb')) {
        usbModels = [];
        lastUsbProbe = 0;
      } else if (process.platform === 'darwin' && Date.now() - lastUsbProbe > 5000) {
        lastUsbProbe = Date.now();
        // The system is asked which USB devices are there, so that a phone
        // that is plugged in but not allowed to be used can be offered to
        // the person.
        //
        // The question costs about a second, because the system program it
        // asks is a big one. The list of the phones is not held back for
        // it: the answer is wanted by nobody who is waiting for a phone to
        // appear, so the question is asked behind the discovery and its
        // answer is published when it comes.
        void run('/usr/sbin/ioreg', ['-r', '-c', 'IOUSBHostInterface', '-d', '1', '-w0', '-l'])
          .then((registry) => {
            usbModels = macUsbDebuggingModels(registry);
            publish();
          })
          .catch(() => {});
      }
      const identitySlot = device => JSON.stringify([device.transport, device.serial]);
      const live = new Set(detected.map(identitySlot));
      for (const transport of identityCache.keys()) {
        if (!live.has(transport)) identityCache.delete(transport);
      }
      const identified = await Promise.all(detected.map(async (device) => {
        let info = identityCache.get(identitySlot(device));
        if (!info && device.state === 'device') {
          try {
            // The name a phone is sold under is the vendor brand, not
            // ro.product.brand: the latter carries an internal code on many
            // phones ("SG" on a Sharp, "samsung" on a carrier-branded
            // Samsung), and it does not name the maker at all.
            //
            // The name the phone is sold under is read from several places,
            // because no two makers put it in the same one. A phone that
            // answers "ro.product.marketname" with nothing still answers
            // "ro.config.marketing_name" — that is where a Honor keeps it —
            // and a phone that keeps neither still answers
            // "ro.product.vendor.model". The first name that says something
            // is the name.
            const [, serial, manufacturer, sdk, form, model, codename, vendorBrand, productBrand,
              marketName, configName, vendorModel, androidName] = (await adb(
              [...adbTarget(device), 'shell', 'echo OMNICAST; getprop ro.serialno; getprop ro.product.manufacturer; getprop ro.build.version.sdk; getprop ro.build.characteristics; getprop ro.product.model; getprop ro.product.device; getprop ro.product.vendor.brand; getprop ro.product.brand; getprop ro.product.marketname; getprop ro.config.marketing_name; getprop ro.product.vendor.model; settings get global device_name'],
              { timeout: 2_500 },
            )).split(/\r?\n/);
            const identity = identityFor(device, serial);
            // The vendor brand is empty on some phones, and then the product
            // brand is the best name there is.
            const retailBrand = (vendorBrand || productBrand || '').trim();
            // A name that is the same as the model says nothing, and a name
            // that is only a code ("AAP", "canoe") is not a name either.
            const said = (value) => {
              const clean = (value || '').trim();
              if (!clean || clean.length > 128) return '';
              if (clean.toLowerCase() === (model || '').trim().toLowerCase()) return '';
              if (/^(?:null|unknown|android(?: device)?)$/i.test(clean)) return '';
              // A code of the model family is not a name: "AAP", "AAP-AN00",
              // "AAP_AN00" and the codename "HNAAP" all say which phone it
              // is, and none of them say what the phone is called.
              const family = new Set([(model || '').trim().toLowerCase(),
                (codename || '').trim().toLowerCase()]);
              const code = clean.toLowerCase().replace(/[-_]/g, '');
              const stem = code.replace(/(an00|an10|an20|an80|an90|nx1|nx3|nx9|al00|al09|w09|w19|w00|w10|w60|w69|l09|hn|0[0-9])$/, '');
              if (family.has(clean.toLowerCase()) || (stem && stem.length <= 4 && /^[a-z]{2,4}[0-9]{0,3}$/.test(stem))) return '';
              // A name in Chinese is a name, but the app shows a name in the
              // language of the person using it, so it is left for the table
              // of the maker to answer instead.
              if (/[\u3400-\u9fff\uf900-\ufaff]/.test(clean)) return '';
              return clean;
            };
            const marketingName = said(marketName) || said(configName) || said(vendorModel);
            info = { ...identity, hardwareSerial: serial && identity.key === 'serial:' + serial ? serial : '',
              manufacturer: manufacturer || '', sdk: Number(sdk) || 0,
              deviceName: androidName && androidName !== 'null' ? androidName.trim().slice(0, 128) : '',
              form, model: model?.trim() || device.model, codename, retailBrand, marketingName };
            if (serial || sdk) identityCache.set(identitySlot(device), info);
          } catch { /* A device can disconnect while it is being detected. */ }
        }
        const model = info?.model || device.model;
        return { ...device, ...(info || identityFor(device)), model, sdk: info?.sdk || 0 };
      }));
      const models = [...new Set([...identified, ...saved].map(phone => phone.model).filter(Boolean))];
      if (models.length) {
        try { modelIndex = await catalogClient.request('lookup', models); }
        catch { /* ADB devices remain usable with their reported model code. */ }
      }
      connections = identified.map(device => ({ ...device,
        ...profile(device.model, { ...device, device: device.codename }, modelIndex) }));
      const liveLinks = new Map(groupDevices(connections, []).flatMap((phone) => phone.connections.map((connection) => [
        phone.key + '|' + connection.kind, { key: phone.key, title: phone.title, model:phone.model, kind:connection.kind, state:connection.state,
          usbPath:connection.usbPath, transport:connection.transport, serial:connection.serial,
          name:saved.find(d => d.key === phone.key)?.name },
      ])));
      for (const [id, link] of knownLinks) if (!liveLinks.has(id) || connectionContext.usbReplaced(link, liveLinks.get(id))) {
        log('Disconnected', [notices.phoneLabel(link), connectionContext.routeName(link)].join(' · '));
        if (link.state === 'device' && ['usb','wifi'].includes(link.kind))
          logConnection('Connection lost', 'disconnected', '', link, link, true);
      }
      for (const [id, link] of liveLinks) {
        if (knownLinks.get(id)?.state === link.state) continue;
        // A phone that is present and usable is an ordinary event. A phone
        // that is there but cannot be used is a problem, and it goes to the
        // Logs page with the solution rather than to a popup: nobody asked
        // for it, and a popup that arrives on its own interrupts whatever
        // the person was doing.
        //
        // Both are notices, so the person can see at once which phone
        // connected and which one did not.
        // The notice names the phone and its model, so the phone is taken
        // through the same helper the other notices use.
        const phone = phoneForKey(link.key);
        if (link.state === 'device') {
          log('Connection', link.title + ' · ' + transportName(link.kind) + ' · ' + link.state);
          // The message does not name the phone: the tag carries the name and
          // the model, and saying it twice reads like a stutter.
          sendNotice('Connected over ' + transportName(link.kind) + '.', 'info', phone);
        } else {
          logConnection(link.state, link.state, '', phone || link, link);
        }
      }
      knownLinks = liveLinks;
      for (const link of connections) {
        if (link.kind === 'wifi' && link.state === 'device') {
          const service = nearbyWireless.find(s => s.kind === 'adb-tls-connect' && s.address === link.serial);
          const name = service?.name || link.serial.split('._adb-tls-connect._tcp')[0];
          knownWireless.set(link.key, { address: link.serial, name: name === link.serial ? knownWireless.get(link.key)?.name : name });
        }
      }
      if (!workerOnly && !quitting) openUsbWireless().sync();
      // The pictures are fetched later, once the window is up.
      deferCatalogPhotos();
      latestError = '';
      const usb = new Set(connections.filter((device) => device.kind === 'usb' && device.state === 'device').map((d) => d.key));
      for (const key of autoAttempts) if (!usb.has(key)) autoAttempts.delete(key);
      for (const phone of saved) {
        if (workerOnly || quitting || !phone.auto || !usb.has(phone.key) || autoAttempts.has(phone.key) || appLock?.isLocked()) continue;
        autoAttempts.add(phone.key);
        if (!shouldAutoOpen(phone.key, sessions, recoveries)) continue;
        startSession(phone.key, 'usb', { ...settings, audio: 'off' }).catch((error) => logConnection(error.message, '', '', phone, liveLinks.get(phone.key + '|usb')));
      }
    } catch (error) {
      // A service that failed in a way only a restart can mend is restarted
      // here, and the detection is run again straight away so that a phone
      // which was just plugged back in shows up without waiting for the next
      // poll.
      const healed = await healAdbService(error);
      if (latestError !== error.message) log('Error', 'Device detection failed. ' + error.message);
      latestError = error.message;
      tools = null;
      platformTools = null;
      if (healed) setTimeout(() => { if (!quitting) discover().catch(() => {}); }, 0);
    } finally {
      discovery = null;
    }
    const next = snapshot();
    if (window && !window.isDestroyed()) window.webContents.send('state', next);
    return next;
  })();
  return discovery;
}

function transportName(kind) {
  return { usb: 'USB', wifi: 'Wi‑Fi', emulator: 'Emulator' }[kind] || 'Connection';
}

function requireDevice(key, kind) {
  const target = groupDevices(connections, saved).find((device) => device.key === key)
    ?.connections.find((device) => device.kind === kind && device.state === 'device');
  if (!target) throw unsupported('That connection is unavailable. Reconnect the phone and approve debugging.');
  return target;
}

function preferredTarget(key) {
  const routes = groupDevices(connections, []).find((phone) => phone.key === key)?.connections || [];
  return ['usb', 'wifi', 'emulator'].map((kind) =>
    routes.find((route) => route.state === 'device' && route.kind === kind)).find(Boolean);
}

async function refreshNotifications() {
  if (notificationRefresh) return notificationRefresh;
  notificationRefresh = (async () => {
    const keys = new Set(connections.filter((route) => route.state === 'device').map((route) => route.key));
    for (const key of notificationFeeds.keys()) if (!keys.has(key)) notificationFeeds.delete(key);
    await Promise.all([...keys].map(async (key) => {
      const target = preferredTarget(key);
      if (!target) return;
      try {
        const raw = await adb([...adbTarget(target), 'shell', notificationCommand()], { timeout: 6000 });
        if (preferredTarget(key)?.transport !== target.transport) return;
        const items = readNotifications(raw);
        const previous = notificationFeeds.get(key)?.items || (notificationReceipts.get(key) || [])
          .map(([key, updated]) => ({key, updated, unread:false}));
        const next = items && updateFeed(previous, items);
        if (next) saveNotificationReceipts(key, next);
        notificationFeeds.set(key, next ? { status: 'ready', items: next }
          : { status: 'unsupported', items: [] });
      } catch {
        if (preferredTarget(key)?.transport === target.transport) {
          notificationFeeds.set(key, { status: 'unavailable', items: notificationFeeds.get(key)?.items || [] });
        }
      }
    }));
    publish();
  })();
  try { await notificationRefresh; }
  finally { notificationRefresh = undefined; }
}

async function notificationPreviews(key) {
  const target = preferredTarget(key);
  if (!target) throw new Error('Reconnect the phone to load its notifications.');
  const base = [...adbTarget(target), 'shell'];
  async function ensureUnlocked() {
    const lock = await adb([...base, 'dumpsys window policy | grep -E "^[[:space:]]*(showingAndNotOccluded|mIsShowing|showing)="']);
    if (preferredTarget(key)?.transport !== target.transport || !notificationsUnlocked(lock))
      throw new Error('Unlock the connected phone to see message previews.');
  }
  await ensureUnlocked();
  const records = readNotifications(await adb([...base, notificationCommand(true)], {maxOutput:4 * 1024 * 1024}));
  if (!records) throw new Error('Android could not provide notification previews.');
  const packages = [...new Set(records.map(item => item.packageName))].filter(pkg => /^[a-zA-Z0-9._]+$/.test(pkg));
  const labels = new Map();
  if (packages.length) {
    const cmd = 'for p in ' + packages.join(' ') + '; do n=$(cmd overlay lookup "$p" "$p:string/app_name" 2>/dev/null) && printf "%s\\t%s\\n" "$p" "$n"; done; true';
    const output = await adb([...base, cmd], {timeout: 3500}).catch(() => '');
    for (const line of output.split(/\r?\n/)) {
      const [pkg, label] = line.split('\t');
      if (label && !label.startsWith('@') && packages.includes(pkg)) labels.set(pkg, label.slice(0, 100));
    }
  }
  await ensureUnlocked();
  return records.map(({key, packageName, updated, title, text, bigText, subText}) =>
    ({key, updated, appName:labels.get(packageName) || notificationAppName(packageName), title, text:text || bigText || subText, detail:bigText || text || subText, subText}));

}

function adbTarget(target) {
  return /^\d+$/.test(target.transport) ? ['-t', target.transport] : ['-s', target.serial];
}

const mediaRestore = new Map();
const shadeAction = new Set(['notifications', 'quickSettings']);

async function shadeOpen(base) {
  const windows = await adb([...base, 'dumpsys window windows NotificationShade; dumpsys window policy | grep showingAndNotOccluded=']);
  if (/showingAndNotOccluded=true/.test(windows)) return null;
  const shade = /Window #\d+ Window\{[^\n}]+ NotificationShade\}:([\s\S]*?)(?=\n\s*Window #\d+ Window|$)/.exec(windows)?.[1];
  const visible = /\bisVisible=(true|false)\b/.exec(shade || '')?.[1];
  return visible === undefined ? null : visible === 'true';
}

async function readMediaState(base) {
  const audio = await adb([...base, 'dumpsys audio | sed -n "/^- STREAM_MUSIC:/,+6p"']);
  const mute = /\bMuted:\s*(true|false)\b/.exec(audio)?.[1];
  const volume = Number(/\bstreamVolume:\s*(\d+)/.exec(audio)?.[1]);
  const max = Number(/\bMax:\s*(\d+)/.exec(audio)?.[1]);
  const muted = mute === 'true' || volume === 0 ? true : mute === 'false' || volume > 0 ? false : null;
  return { muted, volume, max };
}

async function deviceControlState(key, kind) {
  const base = [...adbTarget(requireDevice(key, kind)), 'shell'];
  const [audio, shade] = await Promise.all([readMediaState(base).catch(() => null), shadeOpen(base).catch(() => null)]);
  return { muted: audio?.muted ?? null, shade };
}

async function toggleMediaMute(key, kind, base) {
  const current = await readMediaState(base).catch(() => null);
  if (current && Number.isFinite(current.volume)) {
    if (current.volume > 0) mediaRestore.set(key, current.volume);
    const previous = mediaRestore.get(key) || 5;
    const restored = Math.min(previous, Number.isFinite(current.max) && current.max > 0 ? current.max : previous);
    const index = current.muted ? restored : 0;
    try {
      await setting(['cmd', 'media_session', 'volume', '--stream', '3', '--set', String(index)], key, kind);
      const next = await readMediaState(base);
      if (next.muted !== current.muted) return { muted: next.muted };
    } catch { /* Older OEMs may only implement the hardware mute key. */ }
  }
  await setting(controls.get('mute'), key, kind);
  const after = await readMediaState(base).catch(() => null);
  return { muted: after?.muted ?? null };
}

async function deviceControl(key, kind, action, wasOpen) {
  if (!controls.has(action)) throw new Error('Unknown device control.');
  if (action === 'clearRecents') {
    const target = requireDevice(key, kind);
    const remote = '/data/local/tmp/omnicast-recents-' + randomUUID() + '.dex';
    const helper = await fs.promises.readFile(path.join(__dirname, 'android-tools', 'recent-apps.dex'));
    const command = "umask 077; trap 'rm -f " + remote + "' EXIT; cat > " + remote +
      " && chmod 400 " + remote + " && CLASSPATH=" + remote + " app_process / tech.devline.omnicast.tools.RecentApps";
    const route = adbTarget(target);
    try {
      const reply = await adb([...route, 'shell', '-T', command], { input: helper, timeout: 60000 });
      if (!reply.split(/\r?\n/).includes('OMNICAST_RECENTS_CLEARED')) throw new Error('Android did not confirm that recent apps were cleared.');
    } catch (e) {
      await adb([...route, 'shell', 'rm', '-f', remote]).catch(() => {});
      throw e;
    }
    return 'Cleared recent apps';
  }
  if (!shadeAction.has(action) && action !== 'mute') return setting(controls.get(action), key, kind);
  const base = [...adbTarget(requireDevice(key, kind)), 'shell'];
  if (action === 'mute') return toggleMediaMute(key, kind, base);
  const open = await shadeOpen(base).catch(() => null);
  const collapse = open ?? wasOpen === true;
  await setting(collapse ? ['cmd', 'statusbar', 'collapse'] : controls.get(action), key, kind);
  return { shade: !collapse };
}

async function quickTiles(key, kind) {
  const text = await setting(['settings', 'get', 'secure', 'sysui_qs_tiles'], key, kind);
  return [...new Set(text.split(',').map((tile) =>
    /^custom\(([a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+)\)$/.exec(tile.trim())?.[1]).filter(Boolean))];
}

async function clickQuickTile(key, kind, component) {
  if (!(await quickTiles(key, kind)).includes(component)) throw new Error('That tile is no longer pinned on the phone.');
  // The component is from the strict Quick Settings allowlist, with shell metacharacters quoted.
  await setting(['cmd', 'statusbar', 'click-tile', "'" + component + "'"], key, kind);
}

// The quick settings tiles of a phone.
//
// The phone is asked which tiles its own quick settings has, and which
// hardware it carries. The answer is kept for a short while, because the
// tiles do not change while a phone stays connected, and the page asks for
// them every time the device panel is drawn.
//
// A phone that does not answer is not an error: the page then falls back to
// the settings it knows, and says so.
const deviceTileCache = new Map();
// The apps a phone can open. They do not change while a phone stays
// connected, so the answer is kept for a minute rather than being asked for
// every time the panel is drawn.
const installedAppCache = new Map();
// Sessions a person has paused.
//
// The engine has no way to hold a picture still, so a pause is a real stop:
// the mirror process ends and the phone is released. What is kept here is
// everything needed to start it again exactly as it was, so Resume is not a
// fresh mirror with default settings.
const pausedSessions = new Map();
const installedAppAge = 60_000;
const deviceTileAge = 60_000;

async function deviceTiles(key, kind) {
  const device = requireDevice(key, kind);
  const cached = deviceTileCache.get(key);
  if (cached && Date.now() - cached.at < deviceTileAge && cached.kind === kind) return cached.value;

  const base = [...adbTarget(device), 'shell'];
  const [specs, features] = await Promise.all([
    adb([...base, 'cmd', 'statusbar', 'get-status-icons'], { timeout: 4000 }).catch(() => ''),
    adb([...base, 'pm', 'list', 'features'], { timeout: 4000 }).catch(() => ''),
  ]);
  const tiles = deviceTilesFor(parseTileSpecList(specs), parseTileFeatures(features));
  const value = { groups: tileGroups(tiles), known: tiles.length > 0, at: Date.now(), kind };
  deviceTileCache.set(key, value);
  return value;
}

async function clickDeviceTile(key, kind, spec) {
  // The tile is switched through its own command, never through the shade.
  //
  // "cmd statusbar click-tile" takes a component name and crashes SystemUI
  // when it is handed anything else, so it is not used here. Each switchable
  // tile has a command that has been tried on a real phone, and the current
  // state is read first so the tile goes to the other state.
  requireDevice(key, kind);
  const read = await setting(tileReadArgs(spec), key, kind).catch(() => '');
  const on = !tileIsOn(spec, read);
  await setting(tileClickArgs(spec, on), key, kind);
  return { on };
}

// The state of every switchable tile of a phone, read in one shell call.
//
// The page uses this to say which tiles are on, and to keep that true while
// the panel stays open.
async function deviceTileStates(key, kind) {
  const device = requireDevice(key, kind);
  const output = await adb([...adbTarget(device), 'shell', tileStateCommand], { timeout: 4000 }).catch(() => '');
  return parseTileStates(output);
}

async function virtualInput(key, kind, type, text) {
  if (type === 'dial') {
    if (typeof text !== 'string' || !/^[0-9*#+]{1,45}$/.test(text)) throw new Error('Enter a phone number or dial code.');
    const number = encodeURIComponent(text).replaceAll('*', '%2A');
    return setting(['am', 'start', '-a', 'android.intent.action.DIAL', '-d', 'tel:' + number], key, kind);
  }
  if (type !== 'text') throw new Error('Unknown input type.');
  return sendText(requireDevice(key, kind), text);
}

// Send one key of the virtual keyboard.
//
// The fast path is the control relay: the key goes to the phone as it is
// pressed, so the text appears in the field as the user types, instead of
// when a Send button is pressed.
//
// The relay is optional. A native client without relay-v1 keeps working, so
// the key falls back to the ADB path, which is slower but reaches the phone
// the same way.
async function virtualKey(key, kind, keyId, modifiers = []) {
  const entry = KEYS[keyId] || DIAL_KEYS[keyId];
  if (!entry) throw new Error('Unknown key.');
  if (!Array.isArray(modifiers) || modifiers.length > 8) throw new Error('Unknown modifiers.');
  const held = modifiers.filter(name => typeof name === 'string' && MODIFIERS[name]);
  const target = requireDevice(key, kind);
  const relay = relayFor(key, kind);
  if (relay?.connected) {
    // The native client turns the key id into the keycode and the HID usage,
    // and it latches a modifier for the length of the press.
    if (!relay.sendKey(ACTION.DOWN, keyId, modifierBits(held))) {
      throw new Error('The key could not be sent to the phone. Try again.');
    }
    relay.sendKey(ACTION.UP, keyId, modifierBits(held));
    return true;
  }
  // The fallback sends the keycode with the metaState, so a chord still
  // reaches the phone as a chord.
  if (held.length === 1 && held[0] === 'shift' && entry.text) {
    const { SHIFTED } = require('./virtual-keyboard.cjs');
    await sendText(target, SHIFTED[keyId] || entry.text.toUpperCase());
  } else if (held.length) {
    await targetSetting(['input', 'keycombination', ...held.map(m => String(MODIFIERS[m].android)), String(entry.android)], target);
  } else await targetSetting(['input', 'keyevent', String(entry.android)], target);
  return true;
}

async function sendText(target, text) {
  if (typeof text !== 'string' || !/^[ -~]{1,256}$/.test(text)) {
    throw new Error('Enter up to 256 ASCII characters or use clipboard paste in the mirror for other scripts.');
  }
  // Android input converts %s to a space. Split a literal %s into separate injections.
  const blocks = text.split(/(?<=%)\b(?=s)/);
  for (const block of blocks) {
    const literal = "'" + block.replaceAll(' ', '%s').replaceAll("'", "'\\''") + "'";
    await targetSetting(['input text ' + literal], target);
  }
}

async function setting(args, key, kind) {
  return targetSetting(args, requireDevice(key, kind));
}

async function targetSetting(args, target, options) {
  let response;
  try { response = await adb([...adbTarget(target), 'shell', ...args], options); }
  catch (error) {
    if (inputDenied(error.output)) throw new Error(inputHelp(target));
    throw error;
  }
  if (inputDenied(response)) throw new Error(inputHelp(target));
  if (/(?:^|\n)\s*(?:Error\b|Exception\b|Unknown command|Security exception)/i.test(response)) {
    // The phone did not understand the command, so it does not have that
    // function. That is a caution, not a failure.
    throw unsupported('This phone does not have that control.', String(response || '').trim().slice(0, 400));
  }
  return response;
}

const inputDenied = (output) => /\bINJECT_EVENTS\b|Injecting to another application requires/i.test(output || '');

function inputHelp(target) {
  if (target.brand === 'Xiaomi') {
    return 'MIUI blocked this input. Enable USB debugging (Security settings) in Developer options on the phone, then restart the phone and reconnect.';
  }
  return 'Android blocked simulated input. Try Physical mouse (UHID) in OmniCast’s input settings.';
}

function childMirror(args, { recordingTags, legacyReady, onStreamStatus, disconnect, onInputDenied, onRecordStart, onVideoReady, deviceKey, displayTarget, gestureToken, onGesture, relay, stream, onDisplay } = {}) {
  const { scrcpy, env } = getTools();
  let command = scrcpy;
  if (process.platform === 'win32') {
    command = path.join(studioResources, 'tools', 'mirror-host.exe');
    args = [scrcpy, ...args];
  }
  // The mark the mirror wears in the dock is the mark of the bundle the
  // client runs in, so the client is started from a bundle of its own that
  // carries the picture of the phone.
  const bundle = mirrorDockBundle(scrcpy, deviceKey);
  if (bundle) command = bundle.binary;
  // The native client connects out to the relay server, so the address is
  // passed on the command line.
  if (relay) {
    args = [...args, '--control-relay=127.0.0.1:' + relay.port];
  }
  // The live stream. The key travels through the environment, so it never
  // appears in the process list.
  let streamEnv = {};
  if (stream) {
    try {
      args = [...args, ...streamArguments(stream)];
      streamEnv = streamEnvironment(stream, env);
      streamEnv.OMNICAST_STREAM_COUNT = String(1 + stream.additional.length);
      streamEnv.OMNICAST_STREAM_RETRY = stream.autoRetry ? '1' : '0';
      stream.additional.forEach((dest, i) => {
        streamEnv['OMNICAST_STREAM_URL_' + (i+1)] = dest.url;
        streamEnv['OMNICAST_STREAM_KEY_' + (i+1)] = dest.key;
        streamEnv['OMNICAST_STREAM_FORMAT_' + (i+1)] = dest.format;
      });
    } catch (error) {
      // A stream that cannot be configured must not stop the mirror.
      log('Error', 'The live stream could not be configured. ' + error.message);
    }
  }
  const directory = mirrorIconDirectory(deviceKey, env.SCRCPY_ICON_DIR || path.dirname(scrcpy));
  let child;
  try {
    child = spawn(command, args, {
      env: { ...env, ...streamEnv,
        ...(recordingTags && { OMNICAST_RECORD_TITLE: recordingTags.title, OMNICAST_RECORD_DATE: recordingTags.creation_time, OMNICAST_RECORD_SERIAL: recordingTags.comment }), ...(directory && { SCRCPY_ICON_DIR: directory }),
        ...(pendingMirrorPhotos.has(directory) && { OMNICAST_PENDING_PHOTO: path.join(directory, 'model-photo.png') }), OMNICAST_GROUP_TOKEN: gestureToken || '' },
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    removeMirrorIconDirectory(directory);
    removeDockBundle(bundle, deviceKey);
    throw error;
  }
  let output = '';
  const outputStates = new Map();
  let reportedInput = false;
  let reportedRecording = false;
  let reportedDisplay = false;
  const append = (chunk) => {
    output = (output + chunk.toString()).slice(-8_000);
    if (onVideoReady && videoReady(output)) {
      const ready = onVideoReady;
      onVideoReady = undefined;
      ready();
    }
    if (stream && onStreamStatus) {
      const latest = new Map();
      for (const match of output.matchAll(/OmniCast output (\d+) (live|failed|retrying)\b/g)) latest.set(Number(match[1]), match[2]);
      for (const [i, status] of latest) {
        if (outputStates.get(i) !== status) { outputStates.set(i, status); onStreamStatus(i, status); }
      }
    }
    if (onRecordStart && !reportedRecording && (/OmniCast recording media ready/.test(output) || (legacyReady && /Recording started to /i.test(output)))) {
      reportedRecording = true;
      onRecordStart();
    }
    if (onInputDenied && !reportedInput && inputDenied(output)) {
      reportedInput = true;
      onInputDenied();
    }
    // The client names the screen it created. The desktop mode needs the
    // number of that screen, because the app is started on it.
    if (onDisplay && !reportedDisplay) {
      const display = /New display: .*\(id=(\d+)\)/i.exec(output);
      if (display) {
        reportedDisplay = true;
        onDisplay(Number(display[1]));
      }
    }
  };
  if (gestureToken) {
    const lines = require('node:readline').createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('line', line => {
      if (line.startsWith('OMNI_GESTURE ')) {
        const gesture = nativeGesture(line, gestureToken);
        if (gesture) onGesture(gesture);
      } else if (line === 'OMNI_KEY ' + gestureToken + ' back' || line === 'OMNI_KEY ' + gestureToken + ' home') {
        onGesture({ type: 'key', key: line.endsWith(' back') ? 'back' : 'home' });
      } else append(line + '\n');
    });
  } else child.stdout.on('data', append);
  child.stderr.on('data', append);
  child.stdin.on('error', () => {});
  const started = new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  let disconnectTimer;
  let killTimer;
  const done = new Promise((resolve) => {
    child.once('error', (error) => resolve({ code: -1, output: error.message }));
    child.once('close', (code) => {
      clearTimeout(disconnectTimer);
      clearTimeout(killTimer);
      removeMirrorIconDirectory(directory);
      removeDockBundle(bundle, deviceKey);
      resolve({ code, output: stream ? (code ? 'Live mirror exited with code ' + code : '') : output });
    });
  });
  if (displayTarget) {
    started.then(() => {
      const base = [...adbTarget(displayTarget), 'shell'];
      const release = nativeDisplayWatch.watch(deviceKey, args => adb([...base, ...args], { timeout: 3500 }));
      done.then(release);
    }, () => {});
  }
  return {
    started, done,
    get waitingForVideo() { return Boolean(onVideoReady); },
    // The number of the process of the client. The client is a program of its
    // own, so this is the only thing that can tell its window from the window
    // of the desktop mode, which runs the very same program.
    pid: child.pid,
    // The folder of the bundle the client runs out of. The bundle is the
    // mark the dock shows, and the phone screen and the desktop mode of one
    // phone share it.
    bundleFolder: bundle?.folder,
    stop() {
      if (killTimer || child.exitCode !== null || child.signalCode !== null) return;
      if (process.platform === 'win32') child.stdin.end('stop\n');
      else child.kill('SIGINT');
      // A headless engine may miss the signal. EOF lets its recorder finish writing the container.
      if (disconnect) disconnectTimer = setTimeout(disconnect, 1500);
      killTimer = setTimeout(() => child.kill('SIGKILL'), 12000);
    },
  };
}

async function chooseRecording(phone, audioOnly, source) {
  const ext = audioOnly ? 'm4a' : 'mp4';
  const safeName = phone.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'android';
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  // The name says what was recorded, so a folder of recordings can be told
  // apart without opening every file.
  const kind = source === 'camera' ? 'camera' : source === 'cameraAudio' ? 'camera-audio'
    : source === 'microphone' ? 'microphone' : 'screen';
  const fileName = safeName + '-' + kind + '-' + stamp + '.' + ext;
  // A folder the user chose means the recording lands there without a
  // dialog, so a recording session never blocks on a chooser.
  const destination = settings.recordingDestination;
  if (destination) {
    try { await fs.promises.mkdir(destination, { recursive: true }); }
    catch (error) { throw new Error('The recording folder cannot be used: ' + error.message); }
    return path.join(destination, fileName);
  }
  const file = await dialog.showSaveDialog(window, {
    title: audioOnly ? 'Save audio recording' : 'Save video recording',
    defaultPath: path.join(app.getPath('videos'), fileName),
    filters: [{ name: audioOnly ? 'M4A audio' : 'MP4 video', extensions: [ext] }],
  });
  if (file.canceled || !file.filePath) return null;
  if (file.filePath.toLowerCase().endsWith('.' + ext)) return file.filePath;
  const withExtension = file.filePath + '.' + ext;
  if (fs.existsSync(withExtension)) throw new Error('Choose the existing filename exactly to confirm that it can be replaced.');
  return withExtension;
}

// What the engine said when it died.
//
// The engine writes the reason for its own death to its output, and the app
// keeps that output to itself. So a mirror that ends for no visible reason
// leaves no trail: the person sees a window that closed, and nothing else.
// The last words of the engine are written next to the log, so the reason can
// be read.
//
// @param {string} name the name of the session
// @param {{code: number, output: string}} result what the engine left behind
function writeEngineOutput(name, result) {
  try {
    const folder = path.join(app.getPath('userData'), 'engine-output');
    fs.mkdirSync(folder, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(folder, stamp + '-' + name.replace(/[^\w.-]+/g, '-') + '.log');
    const body = ['exit code: ' + result.code, '', result.output].join('\n');
    fs.writeFileSync(file, body, { mode: 0o600 });
    // Only the last few are kept, so the folder does not grow without end.
    const files = fs.readdirSync(folder).filter((entry) => entry.endsWith('.log')).sort();
    for (const old of files.slice(0, Math.max(0, files.length - 10))) {
      try { fs.unlinkSync(path.join(folder, old)); } catch { /* It is already gone. */ }
    }
  } catch { /* The folder cannot be written to; the reason is lost. */ }
}

async function finishSession(session, result) {
  session.endedAt = Date.now();
  if (sessions.get(session.id) !== session) return;
  session.ending = true;
  clearTimeout(session.recordingStartupTimer);
  // A pending clipboard read would wait for a reply that can no longer come.
  clipboardService.forget(session.key, session.kind);
  session.relay?.close();
  session.relay = undefined;
  if (session.far) {
    session.far.stop();
    const farResult = await session.far.done.catch(e => ({ code: -1, output: e.message }));
    session.farResult ||= farResult;
  }
  if (session.mic) {
    session.mic.stop();
    await session.mic.done;
  }
  for (const meter of session.meters || []) meter.close();
  const unexpected = result.code !== 0 && !session.stopping;
  const errors = result.output.split(/\r?\n/).filter((line) => /ERROR:/i.test(line));
  const reported = errors.findLast((line) => /audio capture/i.test(line))
    || (inputDenied(result.output) ? inputHelp(session.target) : errors.at(-1));
  log(unexpected ? 'Disconnected' : 'Session',
    session.name + ' · ' + transportName(session.kind) + (unexpected ? ' mirror ended unexpectedly' : ' mirror stopped'));
  if (unexpected) writeEngineOutput(session.name, {
    code: result.code, output: connectionContext.diagnostic(result.output, [session.target, ...connections]),
  });
  if (session.callEntry) {
    session.finalizing = true;
    publish();
    try {
      const media = await callManager.finish(session, result);
      if (media) lastRecording = media;
      sendNotice(media ? 'Call capture saved. Review audio in the call library.' : 'Call capture failed. Open the call library for details.', media ? 'success' : 'error', phoneOf(session));
    } catch (e) { sendNotice('Call media remains in ' + session.callEntry.directory + '. Metadata could not be finalized. ' + e.message, 'error', phoneOf(session)); }
  } else if (session.options.record) {
    session.finalizing = true;
    publish();
    try {
      let output = session.recordOutput;
      if (session.mix) {
        const { directory, media, mic, ffmpeg } = session.mix;
        const partial = path.join(directory, session.options.audioOnly ? 'merged.m4a' : 'merged.mp4');
        const mapVideo = session.options.audioOnly ? [] : ['-map', '0:v:0', '-c:v', 'copy'];
        await run(ffmpeg, [
          '-nostdin', '-hide_banner', '-loglevel', 'error', '-i', media, '-i', mic,
          '-filter_complex', '[0:a:0][1:a:0]amix=inputs=2:duration=first:normalize=1[audio]',
          ...mapVideo, '-map', '[audio]', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', partial,
        ], { timeout: 300_000 });
        output = partial;
      }
      if (fs.statSync(output).size === 0) throw new Error('The recording is empty.');
      // Android may reject audio when recording is already writing video packets.
      if (session.options.audio !== 'off' && !await hasAudioTrack(output)) {
        throw new Error(reported || 'Android did not return an audio track. Unlock the phone and try again.');
      }
      fs.renameSync(output, session.options.record);
      lastRecording = session.options.record;
      try { fs.rmSync(session.recordDirectory, { recursive: true }); } catch { /* The recording was already saved. */ }
      log('Recording', session.name + ' · recording saved');
      sendNotice('Saved ' + path.basename(lastRecording), 'success', phoneOf(session));
    } catch (error) {
      log('Error', session.name + ' · recording could not be finalized');
      const where = session.recordDirectory ? ' Source files: ' + session.recordDirectory : '';
      const detail = error.code === 'ENOENT' && reported ? reported : error.message;
      sendNotice('Could not finish the recording. ' + detail + where, 'error', phoneOf(session));
    }
  } else if (unexpected) {
    // The mirror dropped. This is a trouble of the connection rather than a
    // fault in the app, so it goes to the Logs page with the solution and
    // does not raise a popup.
    //
    // The notice names the phone, so a person with several phones connected
    // knows which one dropped.
    const phone = { ...session.target, key:session.key, name:session.name };
    logConnection(reported || 'The mirror disconnected.', '', reported || '', phone, session.target);
  }
  sessions.delete(session.id);
  publish();
  if (unexpected && canRecover(session) && !quitting && !appLock?.isLocked()) {
    recoverSession(session).catch(error => log('Error', error.message));
  }
}

async function reconnectKnownWireless(key, active, signal) {
  const previous = knownWireless.get(key);
  const services = await wirelessServices().catch(() => []);
  if (!active() || connections.some(link => link.key === key && link.state === 'device' && link.kind === 'wifi')) return;
  const serial = key.startsWith('serial:') ? key.slice(7) : '';
  const service = services.find(s => s.kind === 'adb-tls-connect' && ((previous?.name && s.name === previous.name) ||
    (serial && (s.name === serial || s.name === 'adb-' + serial || s.name.startsWith('adb-' + serial + '-')))));
  const address = service?.address || previous?.address;
  if (address && !address.includes('._adb-tls-connect._tcp')) await connectWireless(address, signal);
}

function cancelRecovery(id) {
  const token = recoveries.get(id);
  if (!token) return;
  recoveries.delete(id);
  pendingBroadcasts.delete(id);
  token.controller.abort();
}

async function recoverSession(session) {
  const { id, key, name, kind, slot, broadcastPlan } = session;
  const token = { key, name, kind, slot, broadcast: Boolean(broadcastPlan), requestId: randomUUID(), controller: new AbortController() };
  cancelRecovery(id);
  recoveries.set(id, token);
  if (broadcastPlan) pendingBroadcasts.set(id, token);
  const active = () => !quitting && recoveries.get(id) === token && !appLock?.isLocked()
    && (!broadcastPlan || settings.stream.autoRetry);
  try {
    const outcome = await resumeMirror(session, {
      signal: token.controller.signal, active,
      progress(check, total) { Object.assign(token, { check, total, opening: false }); publish(); },
      occupied: route => sessions.has(sessionID(key, route, slot)),
      discover: async () => {
        await discover();
        return latestError ? [] : connections;
      },
      wireless: () => reconnectKnownWireless(key, active, token.controller.signal),
      launch: (route, retryCount) => {
        token.opening = true;
        return startSession(key, route.kind, { ...session.options, retryCount, desktopSize: session.options.virtualDisplay },
          broadcastPlan, active, session.usbOrigin);
      },
    });
    if (outcome === 'exhausted') log('Recovery', name + ' · retry limit reached. Reconnect the phone and start the mirror again.');
    if (outcome === 'occupied') log('Recovery', name + ' · keeping the existing mirror open');
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  } finally {
    if (recoveries.get(id) === token) cancelRecovery(id);
    publish();
  }
}

function externalDisplaysFor(target) {
  return listExternalDisplays(args => adb([...adbTarget(target), 'shell', ...args]));
}

// The controller mapping table of the game that is running.
//
// The package is the one the user named, or the one Android reports as the
// game in front. When there is no profile for the game, the controller is
// left alone: the buttons reach the game as they would without OmniCast.
//
// The table is written to the user data directory, so it never travels.
async function mappingTableFor(target, startApp) {
  // The profiles are made here rather than at the start of the app, because
  // a mirror without a gamepad mapping does not need them.
  let profiles;
  try {
    profiles = openGameProfiles();
  } catch {
    return null;
  }
  if (!profiles) return null;

  let packageName = typeof startApp === 'string' ? startApp.trim() : '';
  if (!packageName) {
    // The game in front is asked for. A phone that does not answer is not an
    // error: the mirror must start either way.
    const text = await adb([...adbTarget(target), 'shell', 'dumpsys', 'activity', 'activities'])
      .catch(() => '');
    packageName = /(?:topResumedActivity|mResumedActivity)[^\n]*?\s([a-zA-Z][a-zA-Z0-9_.]+)\//.exec(text)?.[1] || '';
  }
  if (!packageName) return null;

  try {
    const profile = profiles.get(packageName);
    if (!profile) return null;
    return { gamepad: profile.gamepad, mappingTable: tableForSession({
      packageName, profiles, directory: tableDirectory(app.getPath('userData')),
    }) };
  } catch (error) {
    // A table that cannot be written must not cost the mirror.
    log('Gamepad', 'The controller mapping could not be written: ' + error.message);
    return null;
  }
}

async function externalDisplayTools(key, kind, transport, action, selection) {
  const target = requireDevice(key, kind);
  if (target.transport !== transport) throw new Error('The connection changed. Reopen External display.');
  if (action === 'list') return externalDisplaysFor(target);
  if (action === 'settings') return targetSetting(['am', 'start', '-a', 'android.settings.DISPLAY_SETTINGS'], target);
  if (action !== 'presentation') throw new Error('Unknown external display action.');
  const component = 'com.omnicast.mobile/tech.devline.scropy_ui.ExternalDisplayActivity';
  const args = ['am', 'start', '--display', '0', '-n', component];
  if (selection) {
    const display = selectedExternalDisplay(await externalDisplaysFor(target), selection);
    args.push('--ei', 'display_id', String(display.id));
  }
  const response = await adb([...adbTarget(target), 'shell', ...args]).catch(error => {
    if (/Error type 3|Activity class .* does not exist/i.test(error.message)) {
      throw new Error('Install the updated OmniCast Mobile companion on the phone to show the test screen.');
    }
    throw error;
  });
  if (/Error type 3|Activity class .* does not exist/i.test(response)) {
    throw new Error('Install the updated OmniCast Mobile companion on the phone to show the test screen.');
  }
  if (/(?:^|\n)\s*(?:Error|Exception|Security exception)/i.test(response)) throw new Error('Android could not open the test screen.');
}

// The desktop mode of the phone.
//
// The desktop mode is the freeform windowing of Android. The phone reads the
// setting when the system starts, so the setting is written first and the
// phone is asked to restart the system for it to take effect.
async function desktopModeState(target) {
  if (!supportsDesktopMode(target.sdk)) return { supported: false, enabled: false };
  const listing = await adb([...adbTarget(target), 'shell',
    'settings get global enable_freeform_support; settings get global development_enable_freeform_support'])
    .catch(() => '');
  const state = parseDesktopState(listing);
  return { supported: true, enabled: state.enabled, ...await desktopShell(target) };
}

// What the phone has of the desktop.
//
// The windowing is Android's own and the app turns it on. The shell — the
// taskbar and the launcher — is the maker's, and the phone either has one
// or it does not, so the phone is asked.
//
// The three questions are asked together, and each of them is optional: a
// phone that will not answer one of them is not broken, it is just not
// known, and the answer says so.
async function desktopShell(target) {
  const base = [...adbTarget(target), 'shell'];
  const [packages, overlays, settings] = await Promise.all([
    adb([...base, 'pm', 'list', 'packages']).catch(() => ''),
    adb([...base, 'cmd', 'overlay', 'list', 'android']).catch(() => ''),
    adb([...base, 'settings', 'get', 'global', 'force_desktop_mode_on_external_displays;'
      + ' settings get global enable_freeform_support']).catch(() => ''),
  ]);
  const values = String(settings).split(/\r?\n/).map(line => line.trim());
  const capability = desktopCapability({
    packages,
    overlays,
    externalDesktop: values[0],
    freeform: values[1],
  });
  return {
    // Whether the phone has a desktop shell of its own.
    shell: capability.shell,
    shells: capability.shells,
    // Whether Android is told to show the shell on a secondary display.
    externalDesktop: capability.externalDesktop,
    // The words for the page, so the person knows what to expect.
    note: shellNote(capability),
  };
}

// Turn the desktop mode on.
//
// The two settings are what the developer options of the phone write, and
// the third is the one the developer options screen reads.
//
// The phone reads them when the system starts, so the phone is restarted for
// the change to take effect. The window manager decides at startup which
// windows may float.
//
// A phone that has a desktop shell of its own is also told to show that
// shell on a secondary display. That is the switch that makes the desktop
// look the way DeX looks: a taskbar and a launcher, and windows that snap.
// Without the shell the switch is worth nothing, so it is not written.
async function enableDesktopMode(target) {
  const shell = await desktopShell(target);
  for (const command of enableCommands()) {
    await adb([...adbTarget(target), 'shell', ...command]).catch(() => {});
  }
  if (shell.shell) {
    await adb([...adbTarget(target), 'shell', 'settings', 'put', 'global',
      'force_desktop_mode_on_external_displays', '1']).catch(() => {});
  }
  log('Desktop', 'The desktop mode was turned on. The phone restarts for it to take effect.');
  sendNotice('The desktop mode is on. The phone restarts now.', 'info', phoneOfTarget(target));
  await adb([...adbTarget(target), 'shell', 'am', 'broadcast', '-a', 'android.intent.action.REBOOT']).catch(() => {});
}

// Turn the desktop mode off.
//
// The setting is put back the way it was found, so a phone that had the
// desktop mode on before OmniCast touched it keeps it.
//
// The switch for the desktop shell is put back too, and it is put back to
// what it was, not to a fixed value.
async function disableDesktopMode(target) {
  const shell = await desktopShell(target);
  for (const command of disableCommands()) {
    await adb([...adbTarget(target), 'shell', ...command]).catch(() => {});
  }
  if (shell.shell) {
    await adb([...adbTarget(target), 'shell', 'settings', 'put', 'global',
      'force_desktop_mode_on_external_displays', shell.externalDesktop ? '1' : '0']).catch(() => {});
  }
  log('Desktop', 'The desktop mode was turned off. The phone restarts for it to take effect.');
  sendNotice('The desktop mode is off. The phone restarts now.', 'info', phoneOfTarget(target));
  await adb([...adbTarget(target), 'shell', 'am', 'broadcast', '-a', 'android.intent.action.REBOOT']).catch(() => {});
}

// The apps that the phone can show in the desktop mode.
//
// The list is the launchers of the phone, so the user can pick the app that
// the desktop mode opens.
async function desktopModeApps(target) {
  const listing = await adb([...adbTarget(target), 'shell', 'cmd package query-activities',
    '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER'])
    .catch(() => '');
  return parseResolvedActivities(listing);
}

// Put the app into a floating window on the second screen.
//
// The windowing mode 5 is the freeform one, and it is what makes the app a
// window that can be moved and resized instead of a full screen. The screen
// is the one the client created for the desktop mode, and its number is
// only known once the client has started.
async function launchDesktopApp(target, pkg, displayId) {
  if (!pkg) return;
  // The activity of the app is looked up, because the "am start" command
  // wants the activity as well as the package.
  const component = await resolveLauncher(adb, adbTarget(target), pkg).catch(() => '');
  if (!component) throw new Error('The desktop mode could not find the app on this phone.');
  const response = await adb([...adbTarget(target), 'shell',
    ...freeformStartCommand(component, displayId)], { timeout: 8000 }).catch(error => {
    throw new Error('The desktop mode could not open the app: ' + error.message);
  });
  if (/Error type 3|does not exist/i.test(response)) {
    throw new Error('The desktop mode could not find the app on this phone.');
  }
  log('Desktop', 'The app was opened as a window on the desktop screen.');
}

// Bring a mirror window to the front.
//
// A mirror is a window of the native client, which is a program of its own,
// so the app cannot raise it the way it raises its own window. The client is
// found by the number of its process, and on a Mac the program is told to
// come to the front.
//
// The window of the phone screen and the window of the desktop mode run the
// very same program, so the process is the only thing that tells them apart.
//
// On the systems that have no way of saying this, the window is left where
// the system put it, and the app says so rather than pretending it worked.
//
// @param {object} session the session whose window is to be raised
// @return {boolean} true when the window was raised
function raiseMirror(session) {
  const pid = mirrorPid(session);
  if (!pid || !canRaise()) return false;
  return new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-e', frontmostScript(pid)], { timeout: 4000 }, (error) => {
      resolve(!error);
    });
  });
}

function broadcastPlan(key) {
  const profiles = streamSites.list();
  if (profiles.some(site => site.selected)) {
    const selected = streamSites.selected(key);
    if (!selected.length || selected.length > 3) throw new Error('Assign one to three selected destinations to this phone.');
    return selected;
  }
  const url = privateStreamDestination?.url || streamUrl(settings.stream);
  return [{ id: 'default', label: settings.stream.platform, ...settings.stream, url,
    key: url === streamKeyDestination ? streamKey : '' }];
}

async function startSession(key, kind, request, previousPlan, recoveryActive, usbOrigin = false) {
  const target = requireDevice(key, kind);
  let outputs;
  if (request.goLive === true) {
    if (request.capture || request.callCapture || request.desktopMode || request.virtualDisplay) throw new Error('Choose the phone screen to start a live broadcast.');
    outputs = broadcastPlan(key);
    if (previousPlan && (outputs.length !== previousPlan.length || outputs.some(out => !previousPlan.some(old =>
      old.id === out.id && old.url === out.url && old.key === out.key)))) throw new Error('The broadcast destinations changed. Start a new broadcast.');
    const sameIngest = (a,b) => a.url === b.url && a.key === b.key;
    if (outputs.some((out,i) => outputs.slice(0,i).some(other => sameIngest(out,other)))) throw new Error('Two selected sites use the same ingest URL and key.');
    if ([...sessions.values()].some(s => s.broadcastPlan?.some(other => outputs.some(dest => sameIngest(dest,other))))) {
      throw new Error('Another phone is already publishing to that destination.');
    }
    const tracks = settings.stream;
    request = { ...request, source: 'screen', viewOnly: true, audio: tracks.audio ? 'output' : 'off', audioRoute: 'pc',
      record: tracks.localCopy ? (tracks.video ? 'video' : 'audio') : '', retry: tracks.autoRetry, fallback: tracks.autoRetry };
  }
  // The desktop mode is a second screen of the same phone, so it has its own
  // slot. The phone screen and the desktop mode can be open at the same time,
  // and each of them is closed on its own.
  const desktop = Boolean(request.desktopMode);
  const slot = desktop ? 'desktop' : '';
  const id = sessionID(key, kind, slot);
  if (sessions.has(id)) throw new Error(desktop
    ? 'The desktop mode is already open for this connection.'
    : 'This connection already has an open session.');
  if (!recoveryActive) cancelRecovery(id);
  const name = saved.find((phone) => phone.key === key)?.name || target.title || target.model;
  const audio = ['off', 'output', 'mic', 'both', 'voice-call', 'voice-call-uplink', 'voice-call-downlink', 'voip'].includes(request.audio) ? request.audio : 'off';
  // Where the sound is heard. It is separate from the source, which says
  // what is heard.
  const audioRoute = normalizeAudioRoute(request.audioRoute);
  // The route is remembered, so the group wall uses the same choice as the
  // single mirror.
  if (!outputs && audioRoute !== settings.audioRoute) saveSettings({ audioRoute });
  // A phone that cannot duplicate the audio keeps its own sound, so the
  // mirror is never silent because of a choice it cannot honour.
  const route = routeForPhone(audioRoute, target.sdk);
  if (route !== audioRoute && audioRoute === 'device+pc') {
    sendNotice('This phone is older than Android 13, so the sound stays on the phone.', 'caution', phoneOfTarget(target));
  }
  const audioOnly = request.record === 'audio';
  // The capture section names its own sources, and a capture that asks for a
  // camera or for the microphone is recorded rather than mirrored.
  const capture = request.capture ? normalizeCaptureSettings(request.capture) : null;
  const captureSource = capture ? findCaptureSource(capture.source) : null;
  // A capture that has no picture records the sound on its own, so it is an
  // audio-only recording.
  const captureAudioOnly = Boolean(captureSource && !captureSource.video);
  const captureCamera = Boolean(captureSource?.camera);
  const camera = !audioOnly && !captureAudioOnly && captureCamera
    ? capture.facing
    : (!audioOnly && !capture && ['front', 'back'].includes(request.source) ? request.source : '');
  const recording = audioOnly || captureAudioOnly || request.record === 'video';
  // The desktop mode is a screen of its own, so it needs a virtual display.
  // The size is the one the user chose for it, or a size that suits the apps
  // of a desktop.
  if (desktop) {
    if (!supportsDesktopMode(target.sdk)) {
      throw unsupported(featureSupport.reasonFor(target.sdk, 'desktopMode'));
    }
    if (audioOnly || captureAudioOnly || camera) throw new Error('The desktop mode shows a screen, not a camera or an audio source.');
    if (request.externalDisplay) throw new Error('The desktop mode opens its own window.');
  }
  const requestedDisplay = desktop
    ? (usableDesktopSize(request.desktopSize) ? request.desktopSize : DEFAULT_DESKTOP_SIZE)
    : request.virtualDisplay;
  const dimensions = typeof requestedDisplay === 'string' && /^(\d{3,4})x(\d{3,4})$/.exec(requestedDisplay);
  const virtualDisplay = !audioOnly && !captureAudioOnly && !camera && dimensions
    && dimensions.slice(1).every((dimension) => Number(dimension) >= 240 && Number(dimension) <= 4096) ? dimensions[0] : '';
  if (requestedDisplay && !virtualDisplay) throw new Error('Use a virtual display size such as 720x1280 with the phone screen source.');
  const flex = Boolean(virtualDisplay && request.flex === true);
  if (flex && request.viewOnly) throw new Error('Use Mirror & Control for a flex display.');
  const startApp = virtualDisplay && typeof request.startApp === 'string' ? request.startApp.trim() : '';
  if (startApp && (!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+$/.test(startApp) || request.viewOnly)) {
    throw new Error('Enter an Android package name and use Mirror & Control to launch it on a virtual display.');
  }
  const webcam = process.platform === 'linux' && !audioOnly && !captureAudioOnly && !flex && typeof request.webcam === 'string'
    && /^\/dev\/video\d{1,3}$/.test(request.webcam) ? request.webcam : '';
  if (request.webcam && !webcam) throw new Error('Choose a Linux loopback device such as /dev/video2. Flex displays need a fixed-size source to use a webcam sink.');
  if ((audioOnly || captureAudioOnly) && audio === 'off') throw new Error('Choose an audio source for an audio-only recording.');
  // A phone that is too old for what was asked for says so in a caution, and
  // not as a failure: the person is told what the phone cannot do.
  if (audio !== 'off' && !featureSupport.supports(target.sdk, 'audioForwarding')) {
    throw unsupported(featureSupport.reasonFor(target.sdk, 'audioForwarding'));
  }
  if (camera && !featureSupport.supports(target.sdk, 'cameraMirror')) {
    throw unsupported(featureSupport.reasonFor(target.sdk, 'cameraMirror'));
  }
  if (audio === 'both' && !recording) throw new Error('Choose screen or audio recording to mix media and microphone.');
  if (audio === 'voip' && !featureSupport.supports(target.sdk, 'appCallAudio')) {
    throw unsupported(featureSupport.reasonFor(target.sdk, 'appCallAudio'));
  }
  const ffmpeg = ['both','voip'].includes(audio) ? localFFmpeg() : null;
  if (audio === 'both' && !ffmpeg) throw new Error('Install FFmpeg and reopen OmniCast to mix phone audio with its microphone.');
  const external = request.externalDisplay;
  if (external != null && (audioOnly || captureAudioOnly || camera || request.virtualDisplay || request.callCapture || request.webcam)) {
    throw new Error('Choose an external display for a screen mirror or video recording.');
  }
  if (request.externalTransport != null && request.externalTransport !== target.transport) {
    throw new Error('The connection changed. Reopen the display source.');
  }
  const details = request.callCapture ? callDetails({ ...request.callCapture, audio, mode: (audioOnly || captureAudioOnly) ? 'audio' : 'video' }) : null;
  if (details && (!recording || camera || virtualDisplay)) throw new Error('Call capture uses the phone screen or audio.');
  const session = {
    key, id, kind, slot, desktop, target, name, usbOrigin: kind === 'usb' || usbOrigin, broadcastPlan: outputs, clock: Date.now(), stopping: false, finalizing: false, meters: [],
    // Whether the device lets the app open the UHID device. It is null until
    // the device answers; false means the gamepad mode cannot work.
    uhidAllowed: null,
    // The time this session's own input took to leave this computer. The
    // samples are the app's own, measured while the mirror runs.
    latency: new LatencyMeter(),
    screenSampleId: external == null && !audioOnly && !captureAudioOnly && !camera && !virtualDisplay ? randomUUID() : undefined,
    options: {
      ...normalizePreferences({ ...settings, ...request }),
      goLive: Boolean(outputs), audio, audioRoute: route, audioOnly, camera, virtualDisplay, flex, startApp, webcam, callCapture: Boolean(details),
      // The capture settings travel with the session, so the page can say
      // what is being recorded and the native flags can be built from them.
      capture: capture || undefined,
      viewOnly: external != null || request.viewOnly === true || audioOnly || captureAudioOnly || Boolean(camera),
      retryCount: recoveryActive ? request.retryCount : 0,
    },
  };
  sessions.set(id, session);
  try {
    if (recoveryActive) publish();
    if (recording) {
      if (details) {
        session.callEntry = await callManager.prepare(details, { ...target, key }, name);
        session.clock = Date.now();
        if (session.callEntry) session.options.record = path.join(session.callEntry.directory, trackName(session.callEntry, audioOnly ? 'media.m4a' : 'screen.mp4'));
      } else if (previousPlan && request.recordDirectory) {
        session.options.record = path.join(request.recordDirectory, 'reconnected-' + randomUUID() + (audioOnly ? '.m4a' : '.mp4'));
      } else session.options.record = await chooseRecording(name, audioOnly || captureAudioOnly, captureSource?.id);
      if (outputs && session.options.record) session.options.recordDirectory = path.dirname(session.options.record);
      if (!session.options.record) {
        sessions.delete(id);
        publish();
        return;
      }
    }
    if (external != null) {
      session.options.externalDisplay = selectedExternalDisplay(await externalDisplaysFor(target), external);
    }
    // The desktop mode is turned on before the mirror of it starts, because
    // the phone needs the freeform windows to lay the apps out.
    //
    // The phone reads the setting when the system starts, so the settings
    // are written here. A phone that already has the desktop mode on opens
    // straight away; a phone that has it off needs a restart, and the page
    // is told so.
    //
    // The restart is a step the user has to take, not a failure. It is
    // reported as a caution, because a caution is "the phone cannot do this
    // yet", and an error would read as "the app broke".
    if (desktop) {
      session.options.desktopMode = true;
      const before = await desktopModeState(target);
      if (!before.enabled) {
        for (const command of enableCommands()) {
          await adb([...adbTarget(target), 'shell', ...command]).catch(() => {});
        }
        sendNotice('The desktop mode is now switched on, but the phone has to restart before it can show it. Restart the phone, then open the desktop mode again.', 'caution', phoneOfTarget(target));
      }
    }
    const primary = { ...session.options };

    // The live stream is optional. When it is configured, the native client
    // pushes the device to the destination. A native client without stream
    // support ignores the option, so the mirror keeps working.
    let streamSettings;
    if (outputs) {
      const capabilities = await nativeCapabilities();
      if (!capabilities.has('stream-av-v2')) throw new Error('Update the mirror engine to use live streaming.');
      const formats = outputs.map(site => {
        const dest = normalizeStreamSettings({ ...settings.stream, ...site, video: settings.stream.video, audio: settings.stream.audio });
        dest.format = site.format || dest.format;
        if (dest.format === 'srt') dest.format = 'mpegts';
        if (!canStream(dest)) throw new Error(site.label + ' needs a valid destination and stream key.');
        if (!capabilities.has('stream-mux:' + dest.format) || !capabilities.has('stream-protocol:' + new URL(dest.url).protocol.slice(0,-1)))
          throw new Error(site.label + ' uses a protocol or format unavailable in this engine.');
        return dest;
      });
      if (settings.stream.audio && formats.some(d => d.format === 'whip') && formats.some(d => d.format !== 'whip')) {
        throw new Error('These destinations need different audio codecs. Choose compatible destinations or video only.');
      }
      streamSettings = { ...formats[0], additional: formats.slice(1), autoRetry: settings.stream.autoRetry };
      session.streamStatus = 'connecting';
      session.broadcastOutputs = outputs.map(site => ({ label: site.label, status: 'connecting' }));
      primary.codec = 'h264';
      primary.audioRoute = 'pc';
      primary.liveAudioCodec = streamSettings.format === 'whip' ? 'opus' : 'aac';
    }
    if (target.brand === 'Xiaomi' && !primary.viewOnly && !primary.virtualDisplay
      && (primary.mouse !== 'physical' || primary.keyboard !== 'physical')) {
      const permissions = await adb([...adbTarget(target), 'shell',
        'input keyevent 0 2>&1; if test -w /dev/uhid; then echo OMNICAST_UHID; fi'], { timeout: 2500 }).catch(() => '');
      if (inputDenied(permissions) && /^OMNICAST_UHID$/m.test(permissions)) {
        primary.mouse = 'physical';
        primary.keyboard = 'physical';
        session.physicalFallback = true;
      }
    }
    if (recording) {
      session.recordDirectory = session.callEntry?.directory || fs.mkdtempSync(path.join(path.dirname(session.options.record), '.omnicast-recording-'));
      session.recordOutput = path.join(session.recordDirectory, trackName(session.callEntry, audioOnly ? 'media.m4a' : 'screen.mp4'));
      primary.record = session.recordOutput;
    }
    if (audio === 'both') {
      const directory = session.recordDirectory;
      session.mix = { directory, ffmpeg, media: session.recordOutput, mic: path.join(directory, trackName(session.callEntry, 'mic.m4a')) };
      primary.audio = 'output';
      primary.record = session.mix.media;
    }
    if (audio === 'voip') {
      primary.audio = 'mic';
      const remoteAudio = path.join(session.recordDirectory, trackName(session.callEntry, 'remote-voice.wav'));
      try {
        session.far = await startVoipCapture({ adb, getTools, route: adbTarget(target), filename: remoteAudio, tags: trackTags(session.callEntry, 'remote-voice.wav') });
        session.farStartedAt = Date.now();
        session.far.done.then(result => {
          session.farResult = result;
          if (session.ending || session.stopping || sessions.get(session.id) !== session) return;
          session.options.captureWarning = 'Remote app audio stopped. Saving the available recording.';
          session.farResult = { code: result.code || -1, output: result.output || 'Remote audio ended before Stop was requested.' };
          session.stopping = true;
          session.mirror?.stop();
          session.mic?.stop();
          sendNotice(session.options.captureWarning, 'error', phoneOf(session));
          publish();
        }).catch(error => {
          session.farResult = { code: -1, output: error.message };
          if (!session.ending && !session.stopping) {
            session.options.captureWarning = 'Remote audio could not be saved. Saving available media.';
            session.stopping = true;
            session.mirror?.stop();
            publish();
          }
        });
      } catch (e) { session.farError = e.message; }
      if (ffmpeg && session.far) session.mix = { directory: session.recordDirectory, ffmpeg, media: session.recordOutput, mic: remoteAudio };
    }
    session.meters.push(await createMeter());
    if (audio === 'both') session.meters.push(await createMeter());
    if (session.stopping || quitting || (recoveryActive && !recoveryActive())) {
      session.far?.stop();
      if (session.callEntry) {
        session.callEntry.status = 'interrupted';
        session.callEntry.warnings = ['Capture was stopped during startup.'];
        await callManager.save(session.callEntry);
      }
      for (const meter of session.meters) meter.close();
      sessions.delete(id);
      publish();
      return;
    }
    const [primaryMeter, micMeter] = session.meters;
    session.primaryStartedAt = Date.now();

    // The control relay lets the OmniCast UI inject input. It is optional:
    // a native client without relay-v1 keeps working, it just does not get
    // the virtual keyboard.
    if (!audioOnly && !camera && !virtualDisplay && !primary.viewOnly) {
      const capabilities = await nativeCapabilities();
      if (capabilities.has('relay-v1')) {
        try {
          const relay = new RelayServer();
          await relay.listen();
          relay.onError = error => {
            log('Relay', error.message);
          };
          // The time an input takes to leave this computer, measured while
          // the mirror runs. The panel shows the reading, so the number is
          // this session's and not a figure from a bench.
          relay.onSent = ms => {
            session.latency.add(ms);
            // The panel is updated at the pace of the sessions, not at the
            // pace of the keys.
            //
            // The count of the reading cannot be used for that. It is the
            // size of the window the meter keeps, which stops at thirty, and
            // thirty is a multiple of five, so from the thirtieth key onward
            // every single write published the whole state. A held key or a
            // scroll sent one snapshot for each event.
            const now = Date.now();
            if (now - (session.lastLatencyPublish || 0) >= 1000) {
              session.lastLatencyPublish = now;
              publish();
            }
          };
          // The device -> host direction. The native client copies the raw
          // device messages back, and the clipboard reply is the one the app
          // asks for. The payload is the device message itself, not the
          // relay frame: the frame is the 4-byte length plus the payload.
          relay.onDeviceBytes = payload => {
            clipboardService.deliver(key, kind, payload);
            // The device reports once, when the mirror starts, whether it
            // lets the app open the UHID device. The gamepad mode needs it,
            // so the session says so when the answer is no.
            const allowed = parseUhidPermission(payload);
            if (allowed !== null && session.uhidAllowed !== allowed) {
              session.uhidAllowed = allowed;
              if (!allowed) {
                sendNotice('This phone does not allow a gamepad. The controller is not forwarded to it.', 'caution', phoneOf(session));
              }
              publish();
            }
          };
          session.relay = relay;
        } catch (error) {
          log('Relay', 'The control relay could not start: ' + error.message);
        }
      }
    }

    // The controller mapping is prepared before the client starts, because
    // the client reads the table once, at startup. The game that is running
    // on the phone decides the table, so a game without a profile leaves the
    // controller alone.
    if (!primary.viewOnly && !audioOnly && !camera) {
      const gameInput = await mappingTableFor(target, primary.startApp);
      if (gameInput) Object.assign(primary, gameInput);
    }

    const legacyReady = recording && !(await nativeCapabilities()).has('stream-av-v2');
    if (session.stopping || quitting || (recoveryActive && !recoveryActive())) throw new Error('Session startup was cancelled.');
    if (recoveryActive && requireDevice(key, kind).transport !== target.transport)
      throw new Error('The phone reconnected while opening the mirror.');
    session.mirror = childMirror([
      ...mirrorArgs(target.serial, name + (primary.externalDisplay ? ' · ' + primary.externalDisplay.name : '')
        + (desktop ? ' · Desktop mode' : '') + ' (' + transportName(kind) + ') · OmniCast', primary), ...primaryMeter.args,
    ], { recordingTags: trackTags(session.callEntry, audioOnly ? 'media.m4a' : 'screen.mp4'), legacyReady, disconnect: primaryMeter.close, onInputDenied: () => sendNotice(inputHelp(target), 'caution', phoneOfTarget(target)), deviceKey: audioOnly ? undefined : key,
      displayTarget: external == null && !audioOnly && !camera && !virtualDisplay ? target : undefined,
      relay: session.relay,
      onVideoReady: !recording && !outputs && !camera ? () => {
        if (session.stopping || session.ending || sessions.get(id) !== session) return;
        session.videoReadyAt = Date.now();
        if (recoveryActive) {
          sendNotice('Reconnected over ' + transportName(kind) + '.', 'info', phoneOf(session));
          log('Recovery', name + ' · reconnected over ' + transportName(kind));
        }
        publish();
      } : undefined,
      stream: streamSettings, onStreamStatus(index, status) {
        const item = session.broadcastOutputs?.[index];
        if (!item || session.stopping) return;
        if (status === 'live') session.options.retryCount = 0;
        item.status = status;
        session.streamStatus = session.broadcastOutputs.some(o => o.status === 'live') ? 'live' : status;
        if (status === 'failed') sendNotice(item.label + ' stopped receiving the stream.', 'error', phoneOf(session));
        publish();
      },
      // The desktop mode needs the number of the screen the client created,
      // because the app is started on that screen as a floating window.
      onDisplay: desktop ? displayId => {
        launchDesktopApp(target, primary.startApp, displayId).catch(error => {
          session.options.captureWarning = error.message;
          sendNotice(error.message, 'error', phoneOfTarget(target));
          publish();
        });
      } : undefined,
      onRecordStart: recording ? () => {
        clearTimeout(session.recordingStartupTimer);
        session.recordingStartedAt = Date.now();
        session.primaryStartedAt = session.recordingStartedAt;
        if (session.callEntry && !session.ending) {
          session.callEntry.recordingReadyAt = new Date().toISOString();
          session.callEntry.status = 'recording';
          callManager.save(session.callEntry).catch(e => sendNotice('Capture is running. Metadata save failed. ' + e.message, 'error', phoneOf(session)));
        }
        publish();
      } : undefined,
    });
    if (details && !session.recordingStartedAt) session.recordingStartupTimer = setTimeout(() => {
      if (session.ending || session.stopping || session.recordingStartedAt) return;
      session.options.captureWarning = 'The screen recorder did not become ready. Saving available audio.';
      session.stopping = true;
      session.mirror?.stop();
      session.far?.stop();
      sendNotice(session.options.captureWarning, 'error', phoneOf(session));
      publish();
    }, 30000);
    if (audio === 'both') {
      session.mic = childMirror([...mirrorArgs(target.serial, name + ' microphone', {
        audio: 'mic', audioOnly: true, viewOnly: true, record: session.mix.mic, callCapture: Boolean(details),
      }), ...micMeter.args], { recordingTags: trackTags(session.callEntry, 'mic.m4a'), legacyReady, disconnect: micMeter.close, onRecordStart: () => { session.micStartedAt = Date.now(); } });
    }
    session.mirror.done.then((result) => finishSession(session, result));
    await Promise.all([session.mirror.started, session.mic?.started]);
    if (!recording) session.primaryStartedAt = Date.now();

    if (saved.some((phone) => phone.key === key)) {
      writeSaved(saved.map((phone) => phone.key === key ? { ...phone, lastUsedAt: Date.now() } : phone));
    }
    log('Session', name + ' · opened over ' + transportName(kind));
  } catch (error) {
    if (session.callEntry && !session.mirror) {
      session.callEntry.status = 'failed';
      session.callEntry.warnings = [error.message];
      await callManager.save(session.callEntry).catch(() => {});
    }
    session.mirror?.stop();
    session.mic?.stop();
    session.far?.stop();
    if (!session.mirror) {
      session.relay?.close();
      for (const meter of session.meters) meter.close();
      sessions.delete(id);
    }
    publish();
    throw error;
  }
  publish();
  return true;
}

async function deviceInfo(key, kind) {
  const device = requireDevice(key, kind);
  const base = [...adbTarget(device), 'shell'];
  const [system, wifi, factory, subscriber] = await Promise.all([
    adb([...base, detailCommand]),
    adb([...base, 'cmd', 'wifi', 'status']).catch(() => ''),
    adb([...base, 'cmd', 'wifi', 'get-factory-mac-address']).catch(() => ''),
    adb([...base, 'dumpsys', 'iphonesubinfo']).catch(() => ''),
  ]);
  return {
    ...parseDetails(system, wifi, factory, subscriber),
    manufacturer: device.manufacturer || '',
    model: device.model,
    codename: device.codename || '',
    api: device.sdk || undefined,
    hardwareSerial: device.hardwareSerial,
  };
}

/**
 * The meters of a phone, read from the phone itself.
 *
 * The phone is asked once and every reading arrives together, so the numbers
 * on the page all belong to the same moment.
 */
async function deviceMeters(key, kind) {
  const device = requireDevice(key, kind);
  const output = await adb([...adbTarget(device), 'shell', meterCommand], { timeout: 7000 });
  const meters = parseMeters(output);
  // The rows are formatted here, so the page only shows them.
  return { meters, rows: meterSummary(meters), sampledAt: Date.now() };
}

/**
 * What the phone is able to do.
 *
 * The reading is kept for a while, because the answer of the phone does not
 * change while it stays connected, and asking again costs a shell call.
 */
async function deviceCapabilities(key, kind) {
  const device = requireDevice(key, kind);
  const cached = capabilityCache.get(device.key);
  if (cached && Date.now() - cached.at < CAPABILITY_TTL) return cached.value;
  const output = await adb([...adbTarget(device), 'shell', capabilityCommand], { timeout: 8000 });
  const value = parseCapabilities(output, {
    sdk: device.sdk,
    model: device.model,
    manufacturer: device.manufacturer,
    android: device.android,
  });
  const result = { capabilities: value, lines: capabilitySummary(value) };
  capabilityCache.set(device.key, { at: Date.now(), value: result });
  return result;
}

async function fileTransfer(key, kind, mode, folders, dropped, destinationFolder) {
  const target = adbTarget(requireDevice(key, kind));
  if (transfers.has(key)) throw new Error('Wait for this phone’s current file transfer to finish.');
  if (!['backup', 'send'].includes(mode)) throw new Error('Choose a file transfer action.');
  transfers.add(key);
  publish();
  // The result of the transfer is kept, so the panel can say what it cost.
  const remember = (result) => {
    if (!result || !Number.isFinite(result.ms)) return result;
    transferHistory.unshift({
      time: Date.now(),
      direction: result.direction || 'pull',
      bytes: result.bytes || 0,
      ms: result.ms,
      count: result.count || 0,
    });
    // The history is short. It is a reading of what happened lately, not a
    // record of everything.
    if (transferHistory.length > 20) transferHistory.length = 20;
    return result;
  };
  try {
    if (mode === 'send') {
      if (dropped !== undefined) {
        if (!Array.isArray(dropped) || !dropped.length) throw new Error('Drop files from your computer.');
        for (const file of dropped) {
          if (typeof file !== 'string' || !path.isAbsolute(file) || !(await fs.promises.stat(file)).isFile()) {
            throw new Error('Drop individual files from your computer.');
          }
        }
        return remember(await sendFiles(adb, target, dropped, destinationFolder));
      }
      const answer = await dialog.showOpenDialog(window, { title: 'Send files to Android', properties: ['openFile', 'multiSelections'] });
      if (answer.canceled) return;
      return remember(await sendFiles(adb, target, answer.filePaths));
    }
    const answer = await dialog.showOpenDialog(window, { title: 'Choose a destination for the phone backup', properties: ['openDirectory', 'createDirectory'] });
    if (answer.canceled) return;
    const result = await backupFiles(adb, target, answer.filePaths[0], folders);
    lastBackups.set(key, result.path);
    const { path: _path, ...status } = remember(result);
    return status;
  } finally {
    transfers.delete(key);
    publish();
  }
}

// The files that arrive on the phone are pulled to the computer.
//
// The phone is checked now and then, and the files that were not there at the
// last check are pulled into a folder of their own. The files that were
// pulled already are remembered, so a file that stays on the phone is not
// pulled over and over.
function autoPullFor(key) {
  let state = autoPullState.get(key);
  if (!state) {
    state = { seen: new Set(), lastFolder: '', lastRun: 0, running: false, arrivals: [], error: '' };
    autoPullState.set(key, state);
  }
  return state;
}

// The folder the pulled files land in.
//
// The chosen folder is used when there is one, and the downloads of the
// system otherwise, because that is where a file the user did not place
// belongs.
function autoPullDestination() {
  const chosen = settings.autoPull?.destination;
  if (chosen) return chosen;
  return app.getPath('downloads');
}

// The check of one phone.
//
// The phone that is not connected, or the phone whose folder was changed, is
// skipped: the files of the old folder are not pulled, because they were
// there before the change and not an arrival.
async function checkAutoPull(key, kind) {
  const options = settings.autoPull;
  if (!options?.enabled) return null;
  const state = autoPullFor(key);
  if (state.running) return null;
  const folder = options.folder;
  if (state.lastFolder && state.lastFolder !== folder) {
    // The folder was changed, so the files of the old one do not count as
    // arrivals any more.
    state.seen.clear();
  }
  state.lastFolder = folder;
  state.running = true;
  try {
    const target = adbTarget(requireDevice(key, kind));
    const result = await pullArrivals(adb, target, folder, autoPullDestination(), state.seen);
    if (!result) {
      state.error = '';
      state.lastRun = Date.now();
      return null;
    }
    if (result.pulled.length) {
      state.arrivals = [{ folder: result.folder, files: result.pulled, at: Date.now() }, ...state.arrivals].slice(0, 10);
      log('Info', 'Pulled ' + result.pulled.length + ' file(s) from ' + key + ': ' + result.pulled.join(', '));
    }
    state.error = result.failed.length ? 'Some files could not be pulled.' : '';
    state.lastRun = Date.now();
    return result;
  } catch (error) {
    state.error = error.message;
    state.lastRun = Date.now();
    return null;
  } finally {
    state.running = false;
    publish();
  }
}

// The check of every phone that is connected.
//
// The phones are checked one after the other, because the check uses the
// connection of the phone and a phone that is busy with another transfer is
// skipped.
async function checkAllAutoPull() {
  if (!settings.autoPull?.enabled || quitting) return;
  // An interval of zero means the phone is not checked on a timer. The
  // button that checks it by hand still works.
  if (!Number(settings.autoPull?.intervalSeconds)) return;
  for (const phone of groupDevices(connections, saved)) {
    const link = phone.connections.find((route) => route.state === 'device');
    if (!link) continue;
    if (transfers.has(phone.key)) continue;
    await checkAutoPull(phone.key, link.kind).catch(() => {});
  }
}

// The timer that checks the phones for arrived files.
//
// The timer is set again after every check, because the interval the user
// chose may be as long as an hour, and a timer that was set once would keep
// the old interval after the setting changed. An interval of zero means the
// phone is not checked on a timer at all.
let autoPullTimer;

function scheduleAutoPull() {
  if (autoPullTimer) {
    clearTimeout(autoPullTimer);
    autoPullTimer = undefined;
  }
  const seconds = Number(settings.autoPull?.intervalSeconds);
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  autoPullTimer = setTimeout(async () => {
    if (quitting || !settings.autoPull?.enabled) return scheduleAutoPull();
    await checkAllAutoPull().catch(() => {});
    scheduleAutoPull();
  }, seconds * 1000);
  autoPullTimer.unref();
}

function describeWireless(services) {
  return describeServices(services, connections, saved, openUsbWireless().snapshot());
}

async function wirelessServices() {
  if (!wirelessScan) {
    wirelessScan = adb(['mdns', 'services'], { timeout: 3500 }).then((output) => {
      nearbyWireless = parseServices(output);
      publish();
      return describeWireless(nearbyWireless);
    }).catch((error) => {
      nearbyWireless = [];
      publish();
      throw error;
    }).finally(() => { wirelessScan = undefined; });
  }
  return wirelessScan;
}

async function connectWireless(address, signal) {
  const result = await adb(['connect', validateAddress(address)], { timeout: 12_000, signal });
  if (!/^(already )?connected to\b/i.test(result)) throw new Error(result || 'Could not connect to the phone.');
  await discover();
}

async function pairWireless(address, secret) {
  if (pairingPromise) throw new Error('A wireless pairing request is already running.');
  pairingPromise = (async () => {
    let result;
    try { result = await adb(['pair', validateAddress(address)], { input: secret + '\n', timeout: 15_000 }); }
    catch { throw new Error('Pairing failed. Keep the pairing screen open and check that both devices share a network.'); }
    const guid = /\[guid=([^\]]+)\]/.exec(result)?.[1];
    if (!/Successfully paired/i.test(result)) throw new Error('The phone rejected the pairing request.');
    let addressForConnection;
    for (let attempt = 0; guid && attempt < 5; attempt++) {
      const services = await wirelessServices().catch(() => []);
      const endpoint = services.find(({ name, kind }) => name === guid && kind === 'adb-tls-connect')?.address;
      if (endpoint) {
        addressForConnection = endpoint;
        await connectWireless(endpoint).catch(() => {});
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    await discover();
    return { connected: Boolean(guid && connections.some((link) => link.kind === 'wifi' && link.state === 'device'
      && (link.serial === addressForConnection || link.serial.startsWith(guid + '._adb-tls-connect._tcp')))) };
  })();
  try { return await pairingPromise; }
  finally { pairingPromise = undefined; }
}

async function pollPairingQR(payload) {
  const { name, secret } = readAdbQR(payload);
  const services = await wirelessServices();
  const pairing = services.find((service) => service.kind === 'adb-tls-pairing' && service.name === name);
  if (!pairing) return null;
  return pairWireless(pairing.address, secret);
}

async function disconnectWireless(address) {
  const endpoint = validateAddress(address);
  const services = await wirelessServices();
  const name = services.find((service) => service.address === endpoint && service.kind === 'adb-tls-connect')?.name;
  const matches = connections.filter(({ serial, kind }) => kind === 'wifi'
    && (serial === endpoint || (name && serial.startsWith(name + '._adb-tls-connect._tcp'))));
  for (const target of matches) {
    const session = sessions.get(sessionID(target.key, 'wifi'));
    if (session) {
      session.stopping = true;
      session.mirror?.stop();
    }
    cancelRecovery(sessionID(target.key, 'wifi'));
    cancelRecovery(sessionID(target.key, 'wifi', 'desktop'));
    knownWireless.delete(target.key);
    await adb(['disconnect', target.serial]);
  }
  await discover();
}

async function runRecipe(key, kind, action) {
  if (!Object.hasOwn(actions, action)) throw new Error('Choose an available ADB action.');
  return setting([actions[action]], key, kind);
}

async function screenshot(key, kind) {
  const target = requireDevice(key, kind);
  const { canceled, filePath } = await dialog.showSaveDialog(window, {
    title: 'Save Android screenshot', defaultPath: path.join(app.getPath('pictures'), 'OmniCast-screenshot.png'),
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  });
  if (canceled || !filePath) return false;
  await fs.promises.writeFile(filePath, await screenBytes(target));
  return true;
}

async function screenBytes(target) {
  const { adb: executable, env } = platformTools ||= findTools(studioResources, { adbOnly: true });
  const bytes = await new Promise((resolve, reject) => {
    execFile(executable, [...adbTarget(target), 'exec-out', 'screencap', '-p'],
      { env, timeout: 8000, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, windowsHide: true },
      (error, stdout) => error ? reject(error) : resolve(stdout));
  });
  if (bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    throw new Error('Android did not return a screenshot.');
  }
  return bytes;
}

function groupTarget(key) {
  if (latestError) throw new Error(latestError);
  const target = preferredTarget(key);
  if (!target) throw new Error('Offline or awaiting debugging authorization.');
  return target;
}

async function groupAction(keys, action, active = () => true) {
  checkAction(action);
  return forGroup(keys, async key => {
    if (!active()) throw new Error('Group mirror stopped.');
    const target = groupTarget(key);
    if (action.type === 'text') await sendText(target, action.text);
    else if (action.type === 'key') await deviceControl(key, target.kind, action.key);
    else {
      // The size is looked up once and kept, because asking the phone for it
      // costs more than the gesture does.
      const size = await screenSizes.size(key, async () => {
        const displays = await adb([...adbTarget(target), 'shell',
          "dumpsys window displays | grep -E 'Display: mDisplayId=| cur=[0-9]+x[0-9]+'"]);
        return displaySize(displays);
      });
      if (!active()) throw new Error('Group mirror stopped.');
      // The relay is the fast path: the touch travels over the socket to the
      // native client and straight to the phone. The ADB path is the
      // fallback, for a follower that has no relay.
      const relay = groupMirror?.relays.get(key);
      if (relay?.connected) {
        for (const packet of gesturePackets(action, size)) relay.sendControl(packet);
      } else {
        await targetSetting(gestureArgs(action, size), target);
      }
    }
  });
}

function stopGroupMirror() {
  if (!groupMirror) return;
  const previous = groupMirror;
  groupMirror = undefined;
  previous.child?.stop();
  for (const child of previous.followers || []) child.stop();
  for (const relay of previous.relays?.values() || []) relay.close();
  previous.relays?.clear();
  // The sizes are forgotten, because a phone may have rotated while the
  // group was running.
  screenSizes.clear();
  publish();
}

async function startGroupMirror(keys, leader, columns) {
  keys = members(keys);
  if (!keys.includes(leader) || keys.length < 2) throw new Error('Choose a lead phone and at least one follower.');
  if (groupMirror || groupBusy || taskQueue?.busy() || liveWall.active()) throw new Error('Another group operation is running.');
  const target = groupTarget(leader);
  const group = { id: randomUUID(), keys, leader, followers: [], routes: new Map(), relays: new Map(), pending: 0, tail: Promise.resolve() };
  groupMirror = group;
  try {
    const capabilities = await nativeCapabilities();
    group.gestures = capabilities.has('group-gestures-v1');
    // The relay-only mode of the native client opens the device control
    // socket for the relay alone, so the follower can be driven from this
    // window without accepting any input of its own.
    group.relayCapable = capabilities.has('relay-v1');
    if (groupMirror !== group) return;
    // Where the sound of the wall is heard. On the "clients" route the
    // follower phones are the ones that make the sound, and this computer
    // stays quiet.
    //
    // The lead phone may be too old to duplicate the audio, in which case the
    // sound stays on it.
    const route = routeForPhone(normalizeAudioRoute(settings.audioRoute), target.sdk);
    const lead = leaderOptions(route, settings.audio);
    const follower = followerOptions(route);
    group.audioRoute = route;
    const followers = keys.filter(key => key !== leader);
    const display = require('electron').screen.getDisplayMatching(window.getBounds());
    const tiles = tileBounds(display.workArea, keys.length, columns, display.scaleFactor);
    function placement(index) {
      const {x,y,width,height} = tiles[index];
      return ['--window-x=' + x, '--window-y=' + y, '--window-width=' + width, '--window-height=' + height];
    }
    group.child = childMirror([...mirrorArgs(target.serial, 'Group lead · ' + target.title + ' · OmniCast',
      { ...lead, clipboard: false, viewOnly: !group.gestures }), '--no-mouse-hover', ...placement(0)], {
      deviceKey: leader, displayTarget: target, gestureToken: group.gestures ? randomUUID() : undefined,
      onInputDenied: () => { if (groupMirror === group) { stopGroupMirror(); sendNotice(inputHelp(target), 'caution'); } },
      onGesture(action) {
        if (groupMirror !== group) return;
        if (group.pending >= 8) {
          stopGroupMirror();
          logConnection('Group mirror stopped because followers fell behind. Check their screens before continuing.');
          return;
        }
        group.pending++;
        group.tail = group.tail.then(async () => {
          if (groupMirror !== group) return;
          const results = await groupAction(followers, action, () => groupMirror === group);
          if (groupMirror === group && window && !window.isDestroyed()) window.webContents.send('group-results', results);
        }).catch(error => logConnection(error.message)).finally(() => { group.pending--; });
      },
    });
    group.child.done.then(result => {
      if (groupMirror !== group) return;
      stopGroupMirror();
      if (result.code !== 0) logConnection('The lead mirror closed. Check the lead phone connection.', '', '', phoneForKey(leader) || target, target);
      publish();
    });
    await group.child.started;
    group.routes.set(leader, { kind: target.kind, transport: target.transport });
    const statuses = await forGroup(followers, async key => {
      if (groupMirror !== group) throw new Error('Wall stopped.');
      const route = groupTarget(key), index = followers.indexOf(key) + 1;
      // The follower is driven from this window, so its touches travel over
      // the relay instead of the slow ADB path. The relay needs the device
      // control socket, so the follower is opened with the relay alone: its
      // own window accepts no input.
      let relay;
      if (group.relayCapable) {
        try {
          relay = new RelayServer();
          await relay.listen();
          relay.onError = error => log('Relay', error.message);
          group.relays.set(key, relay);
        } catch (error) {
          log('Relay', 'The control relay could not start: ' + error.message);
          relay = undefined;
        }
      }
      const viewer = childMirror([...mirrorArgs(route.serial, (index + 1) + ' · ' + route.title + ' · OmniCast',
        { ...follower, size: '720', fps: '30', viewOnly: true, relayOnly: Boolean(relay) }), ...placement(index)],
        { deviceKey: key, displayTarget: route, relay });
      group.followers.push(viewer);
      viewer.done.then(({code}) => {
        group.routes.delete(key);
        group.relays.get(key)?.close();
        group.relays.delete(key);
        if (groupMirror === group) publish();
        if (groupMirror === group && code !== 0) logConnection('The mirror disconnected.', '', '', phoneForKey(key) || route, route);
      });
      await viewer.started;
      group.routes.set(key, { kind: route.kind, transport: route.transport });
    });
    if (groupMirror === group) {
      const failures = statuses.filter(row => !row.ok);
      for (const row of failures) logConnection(row.error, '', '', phoneForKey(row.key) || saved.find(d=>d.key===row.key), preferredTarget(row.key));
    }
    publish();
  } catch (error) {
    if (groupMirror === group) stopGroupMirror();
    throw error;
  }
}

async function batchDevices(keys, operation, pkg) {
  keys = members(keys);
  if (groupBusy || taskQueue?.busy()) throw new Error('Wait for the current group action.');
  if (!['install','setup','files','screens','launch','stop-app'].includes(operation)) throw new Error('Unknown batch operation.');
  if (['launch','stop-app'].includes(operation) && (typeof pkg !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+$/.test(pkg))) {
    throw new Error('Enter an Android package ID.');
  }
  groupBusy = true;
  try {
    let files, directory, setup;
    if (['install','setup','files','screens'].includes(operation)) {
      const options = operation === 'install' ? {title:'Install APKs on ' + keys.length + ' phones',properties:['openFile','multiSelections'],filters:[{name:'Android APK',extensions:['apk']}]}
        : operation === 'setup' ? {title:'Choose an OmniCast backup or setup folder',properties:['openDirectory']}
        : operation === 'files' ? {title:'Send files to ' + keys.length + ' phones',properties:['openFile','multiSelections']}
        : {title:'Save group screenshots',properties:['openDirectory','createDirectory']};
      const answer = await dialog.showOpenDialog(window,options);
      if (answer.canceled) return;
      files = answer.filePaths;
      if (operation === 'install') setup = { apks: files, folders: [] };
      if (operation === 'setup') {
        setup = await readSetup(files[0]);
        const confirm = await dialog.showMessageBox(window, {
          type: 'question', buttons: ['Cancel', 'Apply setup'], defaultId: 0, cancelId: 0,
          message: 'Apply this setup to ' + keys.length + ' selected Android phones?',
          detail: [
            'Apps to install or update: ' + (setup.apks.map(f => path.basename(f)).join(', ') || 'None'),
            'Shared folders: ' + (setup.folders.map(f => path.basename(f)).join(', ') || 'None'),
            'Files at matching paths will be replaced. File contents have not been verified against the original phone.'
          ].join('\n'),
        });
        if (confirm.response !== 1) return;
      }
      if (operation === 'screens') directory = await fs.promises.mkdtemp(path.join(files[0],'OmniCast-screens-'));
    }
    return await forGroup(keys, async key => {
      const target = groupTarget(key), route = adbTarget(target);
      if (setup) {
        if (transfers.has(key)) throw new Error('Another transfer is in progress.');
        transfers.add(key);
        try { return await applySetup(adb, route, setup); }
        finally { transfers.delete(key); }
      } else if (operation === 'files') {
        if (transfers.has(key)) throw new Error('Another transfer is in progress.');
        transfers.add(key);
        try { return (await sendFiles(adb, route, files)).destination; }
        finally { transfers.delete(key); }
      } else if (operation === 'screens') {
        const name = String(keys.indexOf(key)+1).padStart(2,'0') + '-' + (target.model || 'Android').replace(/[^a-zA-Z0-9_-]/g,'_') + '.png';
        await fs.promises.writeFile(path.join(directory,name), await screenBytes(target), {flag:'wx'});
        return path.join(directory,name);
      } else if (operation === 'launch') {
        const component = await resolveLauncher(adb, route, pkg);
        await targetSetting(['am','start','-n', "'" + component + "'"],target);
      } else await targetSetting(['am','force-stop',pkg],target);
    });
  } finally { groupBusy = false; publish(); }
}

async function startOtg(key) {
  if (otg) throw new Error('USB input mode is already running.');
  const device = connections.find((link) => link.key === key && link.kind === 'usb');
  const args = ['--otg', '--window-title=OmniCast USB input'];
  if (device) args.push('--serial', device.serial);
  if (settings.gamepad === 'uhid') args.push('--gamepad=aoa');
  else if (settings.gamepad === 'aoa') args.push('--gamepad=aoa');
  const child = childMirror(args);
  otg = child;
  child.done.then(({ code, output }) => {
    if (otg !== child) return;
    otg = undefined;
    if (code !== 0) logConnection(output.split(/\r?\n/).find((line) => line.includes('ERROR:')) ||
      'USB input closed. Check USB permissions and close other apps using the phone.', '', '', phoneForKey(key) || device, device || {kind:'usb'});
    publish();
  });
  await child.started;
  publish();
}

// An error that says the phone cannot do what was asked.
//
// It is not the same as a failure. A phone with no NFC radio cannot turn NFC
// on, and that is not the app breaking — it is the phone not having the
// function. The page shows this one with the caution sign, because the user
// can do nothing about it except understand it.
//
// The class lives in src/unsupported.cjs, because every module raises it and
// none of them may depend on the main process to do so.
//
// The error of a command that cannot be sent to a phone.
//
// The message is what the user reads, and the detail is the line the phone
// printed, which is kept for the log and the bug report.

// The messages that are allowed through while the app is locked.
//
// The lock is on the app, not on the page. The page asks for the state of
// the lock, gives the secret, and that is all it may do until the secret is
// right. Everything else — starting a mirror, reading a file, sending a
// keystroke to the phone — waits.
const LOCK_FREE_MESSAGES = new Set([
  'app-lock',
  'app-lock-unlock',
  'app-lock-reset',
  'app-lock-clear',
  'app-lock-now',
  'app-lock-biometric',
  'app-lock-biometric-unlock',
  'state',
  'renderer-fault',
  'quiet-failure',
]);

function handle(name, handler) {
  ipcMain.handle(name, async (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame?.url !== page) throw new Error('Unknown app window.');
    // While the app is locked, the page may ask for the state of the lock
    // and give the secret, and nothing else. A locked app that could still
    // start a mirror would not be locked at all.
    if (appLock && appLock.isLocked() && !LOCK_FREE_MESSAGES.has(name)) {
      if (inputPanel) closeInputPanel();
      return { ok: false, error: 'OmniCast is locked.', kind: 'lock' };
    }
    try { return { ok: true, result: await handler(...args) }; }
    catch (error) {
      // The kind travels with the message, so the page can show the right
      // sign: a caution for something the phone does not have, a cross for
      // something that broke.
      return { ok: false, error: error.message, kind: kindFor(error), detail: error?.detail || '' };
    }
  });
}

// The kind of a file, from its name.
//
// The phone needs a type to open a file, and the name is what carries it.
function mediaType(name) {
  const extension = String(name).split('.').pop().toLowerCase();
  const types = {
    mp4: 'video/mp4', mkv: 'video/x-matroska', webm: 'video/webm', avi: 'video/x-msvideo',
    mov: 'video/quicktime', m4v: 'video/x-m4v', '3gp': 'video/3gpp',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', opus: 'audio/opus',
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    bmp: 'image/bmp', heic: 'image/heic', svg: 'image/svg+xml', ico: 'image/x-icon',
    pdf: 'application/pdf', txt: 'text/plain', log: 'text/plain', md: 'text/markdown', csv: 'text/csv',
    json: 'application/json', xml: 'text/xml', html: 'text/html', htm: 'text/html',
    zip: 'application/zip', apk: 'application/vnd.android.package-archive',
  };
  return types[extension] || '*/*';
}

let hdmiShutdown;
let hdmiQuit = false;
let allowHdmiClose = false;
function finishHdmiBeforeClosing(event, quit) {
  if (allowHdmiClose || !hdmiRecorder.busy() || !window || window.isDestroyed()) return false;
  event.preventDefault();
  hdmiQuit ||= quit;
  if (hdmiShutdown) return true;
  const target = window;
  let timer;
  // A crashed renderer cannot acknowledge the flush. Always release the window.
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, 12000); });
  const flush = target.webContents.executeJavaScript('window.finishHdmiRecording()').catch(() => {});
  hdmiShutdown = Promise.race([flush, deadline]).finally(() => {
    clearTimeout(timer);
    allowHdmiClose = true;
    const shouldQuit = hdmiQuit;
    hdmiShutdown = undefined;
    hdmiQuit = false;
    if (shouldQuit) app.quit();
    else if (!target.isDestroyed()) target.close();
  });
  return true;
}

let reporter;
function openWindow() {
  window = new BrowserWindow({
    width: 1030, height: 760, minWidth: 745, minHeight: 580, show: false,
    backgroundColor: '#10191e', title: 'OmniCast',
    // The same mark the dock uses. It is the window's mark on the platforms
    // that show one, and on macOS it is the mark of the app itself.
    icon: findIcon(path.resolve(__dirname, '..'), studioResources) || undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  window.removeMenu();
  window.webContents.on('render-process-gone', (_event, details) => {
    hdmiRecorder.discard();
    if (['crashed', 'oom', 'abnormal-exit', 'launch-failed', 'integrity-failure'].includes(details.reason)) reporter.record('Renderer crash');
    closeInputPanel(); stopGroupMirror(); liveWall.stop(); stopAppleReceivers();
  });
  window.webContents.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) { hdmiRecorder.discard(); closeInputPanel(); stopGroupMirror(); liveWall.stop(); stopAppleReceivers(); }
  });
  window.on('close', event => finishHdmiBeforeClosing(event, false));
  window.on('closed', () => { hdmiRecorder.discard(); terminal.close(); closeInputPanel(); stopGroupMirror(); liveWall.stop(); stopAppleReceivers(); });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());

  // The theme is a stylesheet of custom properties, so it is put into the
  // page before the page draws itself. The background of the window is set
  // to the same colour, so the window does not flash a different shade while
  // the page loads.
  window.webContents.on('did-finish-load', () => applyTheme());
  applyTheme();

  // The version of the native client is asked for once the window is up. The
  // page already has the version of the app; this adds the client to it.
  void currentBuildInfo().then(() => publish());

  // A picture of the window, for the checks that look at the page.
  // The hook is registered before the page is loaded, so it cannot miss the
  // load that is already on its way.
  if (process.env.OMNICAST_SHOT) {
    window.webContents.once('did-finish-load', async () => {
      // The picture is taken before the smoke check quits the app, so the
      // wait is shorter than the one the smoke check uses.
      await new Promise((done) => setTimeout(done, 800));
      // A page can be opened before the picture is taken.
      if (process.env.OMNICAST_SHOT_PAGE) {
        await window.webContents.executeJavaScript(
          `document.querySelector('.tab[data-page="${process.env.OMNICAST_SHOT_PAGE}"]')?.click()`);
        await new Promise((done) => setTimeout(done, 600));
      }
      // A part of the page can be brought into view before the picture is
      // taken, so a section that is far down is visible.
      if (process.env.OMNICAST_SHOT_SCROLL) {
        await window.webContents.executeJavaScript(
          `document.querySelector(${JSON.stringify(process.env.OMNICAST_SHOT_SCROLL)})`
          + '?.scrollIntoView({block:"center"})');
        await new Promise((done) => setTimeout(done, 400));
      }
      try {
        // The capture fails when the window is not in front of the other
        // ones, so it is brought forward first.
        window.show();
        window.focus();
        await new Promise((done) => setTimeout(done, 400));
        const image = await window.webContents.capturePage();
        fs.writeFileSync(process.env.OMNICAST_SHOT, image.toPNG());
        console.log('SHOT ' + process.env.OMNICAST_SHOT);
      } catch (error) {
        console.log('SHOT_FAIL ' + error.message);
      }
    });
  }

  // A smoke check: the app is started with OMNICAST_SMOKE=<path>, the renderer
  // is asked whether the Downloads page is there, the answer is written to
  // that path, and the app quits.
  if (process.env.OMNICAST_SMOKE) {
    const report = (value) => {
      try {
        fs.writeFileSync(process.env.OMNICAST_SMOKE, JSON.stringify(value, null, 2));
      } catch { /* The report is on the console too. */ }
    };
    window.webContents.on('did-fail-load', (_e, code, description) => {
      report({ failed: true, code, description });
      app.quit();
    });
    window.webContents.once('did-finish-load', async () => {
      // The renderer draws after the load, so the check waits for it.
      // The wait is long enough for the picture hook to finish first.
      await new Promise((done) => setTimeout(done, process.env.OMNICAST_ROUTE_PROBE ? 5000 : 3200));
      try {
        const result = await window.webContents.executeJavaScript(`(() => {
          const page = document.querySelector('#page-downloads') || document.querySelector('[data-page="downloads"]');
          const form = document.getElementById('download-form');
          const url = document.getElementById('download-url');
          const add = document.getElementById('download-add');
          const paste = document.getElementById('download-paste');
          const list = document.getElementById('download-list');
          const tab = document.querySelector('.tab[data-page="downloads"]');
          const dialog = document.getElementById('download-format-dialog');
          const folder = document.getElementById('download-folder');
          const destination = document.getElementById('download-destination');
          return {
            page: Boolean(page), form: Boolean(form), url: Boolean(url),
            folder: Boolean(folder), destination: Boolean(destination),
            folderText: folder ? folder.textContent : '',
            add: Boolean(add), paste: Boolean(paste), list: Boolean(list), tab: Boolean(tab),
            dialog: Boolean(dialog),
            channels: ['downloadResolve', 'downloadAdd', 'downloadChange', 'downloadReveal',
              'downloadDestination', 'downloadDestinationCurrent']
              .every((name) => typeof window.omni?.[name] === 'function'),
            title: document.title,
          };
        })()`);
        report(result);
        console.log('SMOKE_REPORT ' + JSON.stringify(result));

        // The chooser is opened and the folder it returns is shown on the
        // page.
        if (process.env.OMNICAST_CHOOSE) {
          const chosen = await window.webContents.executeJavaScript(`(async () => {
            document.getElementById('download-destination').click();
            await new Promise((done) => setTimeout(done, 800));
            const field = document.getElementById('download-folder');
            return { text: field.textContent, title: field.title };
          })()`);
          report({ ...result, chosen });
          console.log('SMOKE_CHOOSE ' + JSON.stringify(chosen));
        }

        // The sound route is chosen on the Settings page and the choice is
        // checked to be remembered.
        if (process.env.OMNICAST_ROUTE_PROBE) {
          const route = await window.webContents.executeJavaScript(`(async () => {
            document.querySelector('.tab[data-page="settings"]').click();
            await new Promise((done) => setTimeout(done, 400));
            const field = document.querySelector('#settings-form select[name="audioRoute"]');
            const before = { found: Boolean(field), value: field?.value, hint: document.getElementById('sound-route-hint')?.textContent };
            field.value = 'clients';
            field.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise((done) => setTimeout(done, 200));
            const hint = document.getElementById('sound-route-hint')?.textContent;
            document.getElementById('settings-form').requestSubmit();
            await new Promise((done) => setTimeout(done, 900));
            return { ...before, hint, options: [...field.options].map((o) => o.value) };
          })()`);
          report({ ...result, route });
          console.log('ROUTE_PROBE ' + JSON.stringify(route));
          const saved = await window.webContents.executeJavaScript(
            `window.omni.settings().then((r) => r.result?.audioRoute)`);
          console.log('ROUTE_SAVED ' + JSON.stringify(saved));
        }
      } catch (error) {
        report({ error: error.message });
        console.log('SMOKE_FAIL ' + error.message);
        process.exitCode = 2;
      }
      setTimeout(() => app.quit(), 300);
    });
  }

  // The page is loaded last, so the hooks above are in place before the
  // load begins.
  window.loadURL(page);
}

// Whether this instance is the one that runs the app.
let isTheOnlyInstance = app.requestSingleInstanceLock();

if (!isTheOnlyInstance) {
  // Another instance is running: it is brought to the front by the
  // 'second-instance' event, and this one steps aside.
  //
  // The exception is a lock left behind by a crash. It is cleared, and this
  // instance takes it, so the app opens as it should.
  if (clearStaleLock(app.getPath('userData'))) {
    isTheOnlyInstance = app.requestSingleInstanceLock();
  }
  if (!isTheOnlyInstance) {
    // The app is not ready yet, so 'quit' would only be a request. The
    // process is ended here, or it would stay alive without a window.
    app.exit(0);
  }
}

if (isTheOnlyInstance) {
  app.on('second-instance', (_event, args) => {
    if (args.includes('--task-worker')) return;
    workerOnly = false;
    if (app.isReady() && (!window || window.isDestroyed())) return openWindow();
    if (window && !window.isDestroyed()) { window.restore(); window.focus(); }
  });
  app.whenReady().then(() => {
    streamSites = require('./stream-sites.cjs').createStreamSites(path.join(app.getPath('userData'), 'stream-sites.json'), require('electron').safeStorage);
    reporter = require('./issue-report.cjs').createReporter({
      dir: path.join(app.getPath('userData'), 'issue-reporting'), version: app.getVersion(), openExternal: url => shell.openExternal(url)
    });
    process.on('uncaughtExceptionMonitor', () => {
      reporter.record('Main process failure');
      log('Error', 'The main process hit an error it could not recover from.');
    });
    handle('issue-report', (action, title, body) => action === 'activity'
      ? events.slice(0, 20).map(event => [new Date(event.time).toISOString(), event.type, event.message].join(' · ')).join('\n')
      : reporter.handle(action, title, body));
    // The reports the reporter filed in this session, so the Logs page can
    // show the crashes on their own.
    handle('crash-reports', () => reporter.reports());
    // The renderer caught a fault. It is filed as a report and kept in the
    // list of failures, so the person sees it rather than losing it.
    handle('renderer-fault', (category, message) => {
      const kind = REPORT_CATEGORIES.has(category) ? category : 'Interface failure';
      reporter.record(kind);
      failures.unshift({ time: Date.now(), type: 'Error', message: String(message || kind), category: kind, filed: true });
      if (failures.length > 100) failures.pop();
      publish();
      return true;
    });
    stateFile = path.join(app.getPath('userData'), 'devices.json');
    catalogClient = createCatalogClient({
      resources: studioResources, folder: app.getPath('userData'), packaged: app.isPackaged,
      downloadUpdate: async () => (await download(catalogFetch, catalogUrl, 16 * 1024 * 1024)).data,
    });
    callManager = createCallManager({ app, dialog, trashItem: file => shell.trashItem(file), getWindow: () => window, adb, adbTarget, requireDevice, run, publish, localFFmpeg, localFFprobe });
    storageBrowser = createStorageBrowser({ adb, adbTarget, targetFor: groupTarget, getTools });
    receiptsFile = path.join(app.getPath('userData'), 'notification-read.json');
    if (fs.existsSync(receiptsFile)) {
      try {
        for (const [device, rows] of Object.entries(JSON.parse(fs.readFileSync(receiptsFile, 'utf8')))) {
          if (Array.isArray(rows)) notificationReceipts.set(device, rows.filter(row => Array.isArray(row)
            && /^[a-f0-9]{20}$/.test(row[0]) && Number.isFinite(row[1])));
        }
      } catch { /* Missing or unreadable receipts start with an unread feed. */ }
    }
    settingsFile = path.join(app.getPath('userData'), 'settings.json');
    try { settings = normalizePreferences(JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {}); }
    catch { /* New installations use the default settings. */ }
    // The lock is read after the settings, because the settings say whether
    // the lock is on and the file holds the secret.
    appLock = new AppLock({ file: path.join(app.getPath('userData'), 'app-lock.json') });
    appLock.load();
    // The choices of the lock live in the preferences, so that the page can
    // show them and so that a reset of the settings does not throw the
    // secret away.
    if (appLock.settings.enabled && settings.appLock) {
      appLock.settings.mode = settings.appLock.mode;
      appLock.settings.idleMinutes = settings.appLock.idleMinutes;
    }
    // A lock that is on but has no secret is not a lock: the app would ask
    // for something nobody knows. So the app starts unlocked, and the page
    // says the lock has to be set again.
    if (appLock.settings.enabled && !appLock.stored) {
      appLock.settings.enabled = false;
      log('Warning', 'The app lock was on but its secret was missing, so the lock was turned off.');
    }
    // In the launch mode the app asks for the secret every time it opens.
    // In the idle mode it asks when it has been left alone.
    appLock.unlocked = !(appLock.settings.enabled && appLock.settings.mode === 'launch');
    logFile = path.join(app.getPath('userData'), 'connection-log.json');
    try {
      const data = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      if (Array.isArray(data)) saved = data.filter((d) => typeof d?.key === 'string'
        && typeof d.name === 'string' && typeof d.model === 'string');
    } catch { /* An empty device list is the default. */ }
    try {
      const previous = JSON.parse(fs.readFileSync(logFile, 'utf8'));
      if (Array.isArray(previous)) events.push(...previous.slice(0, 100));
    } catch { /* A new install has no connection history. */ }
    // The table of the phone models is not read here. It is read when a phone
    // is found, and only one of the three places it can come from is read,
    // so that the work of reading it is not done twice.
    const studioPermission = (contents, permission, origin, details) =>
      (origin === 'omnicast://app' || origin === 'omnicast://app/') &&
      ((permission === 'fullscreen' && contents === window?.webContents) ||
        (permission === 'media' && details.mediaType === 'video'));
    const { session } = require('electron');
    session.defaultSession.setPermissionCheckHandler(studioPermission);
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
      callback(contents === window?.webContents && details.requestingUrl === page &&
        (permission === 'fullscreen' || (permission === 'media' && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'video')));
    });
    protocol.handle('omnicast', (request) => {
      const url = new URL(request.url);
      if (url.host === 'app') {
        if (vendors.has(url.pathname)) return net.fetch(pathToFileURL(vendors.get(url.pathname)).href);
        if (assets.has(url.pathname)) return net.fetch(pathToFileURL(path.join(__dirname, 'ui', url.pathname.slice(1))).href);
        const brandLogo = /^\/brands\/([a-z]+\.png)$/.exec(url.pathname)?.[1];
        if (brandLogo) {
          const file = path.join(__dirname, 'ui', 'brands', brandLogo);
          if (fs.existsSync(file)) return net.fetch(pathToFileURL(file).href);
        }
        const art = /^\/phone-art\/([a-z0-9_,().%-]+\.(?:png|jpe?g))$/i.exec(url.pathname);
        if (art) {
          const file = path.join(__dirname, 'phone-art', art[1]);
          if (fs.existsSync(file)) return net.fetch(pathToFileURL(file).href);
        }
        const filename = /^\/photos\/([a-f0-9]{64}\.png)$/.exec(url.pathname)?.[1];
        if (filename && fs.existsSync(photoPath(filename))) {
          return new Response(fs.readFileSync(photoPath(filename)), { headers: { 'content-type': 'image/png', 'cache-control': 'no-store' } });
        }
      }
      return new Response(null, { status: 404 });
    });
    handle('hdmi-video-access', () => process.platform === 'darwin'
      ? require('electron').systemPreferences.askForMediaAccess('camera') : true);
    handle('hdmi-record-start', () => {
      if (hdmiShutdown || quitting) throw new Error('Studio is closing.');
      allowHdmiClose = false;
      return hdmiRecorder.start();
    });
    handle('hdmi-record-chunk', hdmiRecorder.append);
    handle('hdmi-record-finish', (id, save) => hdmiRecorder.finish(id, save === true));
    handle('state', discover);
    // Clear the list of recent notices. The person asked for them to go.
    handle('connection-dismiss', id => {
      if (Number.isSafeInteger(id)) dismissedProblem = Math.max(dismissedProblem, Math.min(nextProblemId, id));
      publish(); return snapshot();
    });
    const logSections = {events, failures, connectionProblems};
    const {archive,readArchive} = require('./log-archive.cjs');
    const logFilters = [{name:'OmniCast log archive',extensions:['json']}];
    handle('logs-export', async () => {
      const content = JSON.stringify(archive(logSections),null,2);
      if (Buffer.byteLength(content) > 16*1024*1024) throw new Error('This history exceeds the 16 MiB archive limit.');
      const choice = await dialog.showSaveDialog(window,{title:'Export local logs',defaultPath:'omnicast-logs.json',filters:logFilters});
      if (choice.canceled) return false;
      await fs.promises.writeFile(choice.filePath,content,{mode:0o600});
      return true;
    });
    handle('logs-import', async () => {
      const choice = await dialog.showOpenDialog(window,{title:'Open OmniCast log archive',properties:['openFile'],filters:logFilters});
      return choice.canceled ? null : readArchive(choice.filePaths[0]);
    });
    handle('logs-delete', async (section, record) => {
      if (!['all',...Object.keys(logSections)].includes(section)) throw new Error('Unknown log category.');
      const title = record ? 'this log entry' : {all:'all local logs',events:'local events',failures:'local crash reports',connectionProblems:'local connection problems'}[section];
      const lists = section === 'all' ? Object.values(logSections) : [logSections[section]];
      const candidates = lists.flat();
      const selected = new Set(record ? candidates.filter(row => row.time === record.time && (section === 'connectionProblems'
        ? row.id === record.id : row.type === record.type && row.message === record.message && row.category === record.category)).slice(0,1) : candidates);
      if (!selected.size) return false;
      const choice = await dialog.showMessageBox(window,{type:'question',buttons:['Cancel','Delete'],defaultId:0,cancelId:0,message:'Delete '+title+'?',detail:record ? String(record.message || record.problem || '').slice(0,220) : 'This removes every entry currently in the selected category, including entries hidden by search filters.'});
      if (choice.response !== 1) return false;
      if (lists.includes(events)) {
        fs.writeFileSync(logFile+'.tmp',JSON.stringify(events.filter(row=>!selected.has(row))),{mode:0o600});
        fs.renameSync(logFile+'.tmp',logFile);
      }
      for (const list of lists) for (let i=list.length-1;i>=0;i--) if (selected.has(list[i])) list.splice(i,1);
      publish(); return true;
    });
    handle('notices-clear', () => {
      notices_ = [];
      publish();
      return true;
    });
    handle('restart-usb', () => {
      if (usbRestart) return usbRestart;
      usbRestart = (async () => {
        if (!usbModels.length || readDevices(await adb(['devices', '-l'])).length || sessions.size
          || process.env.ADB_SERVER_SOCKET || process.env.ANDROID_ADB_SERVER_ADDRESS) {
          throw new Error('Restart is available only for an idle local ADB server. Refresh the device list.');
        }
        await adb(['kill-server']);
        await adb(['start-server']);
        return discover();
      })().finally(() => { usbRestart = null; });
      return usbRestart;
    });
    handle('notification-refresh', refreshNotifications);
    handle('notification-previews', notificationPreviews);
    handle('notification-open-app', async (key, itemKey, updated) => {
      const target = preferredTarget(key);
      const item = notificationFeeds.get(key)?.items.find(row => row.key === itemKey && row.updated === updated);
      if (!target || !item) throw new Error('This notification is no longer available.');
      if (!/^\d+$/.test(item.user) || !/^[a-zA-Z0-9_.]+$/.test(item.packageName))
        throw new Error('Android did not provide a launchable app for this notification.');
      const route = adbTarget(target);
      const userArgs = ['--user', item.user];
      const component = await resolveLauncher(adb, route, item.packageName, userArgs);
      const out = await adb([...route, 'shell', 'am', 'start', '-W', ...userArgs, '-a', 'android.intent.action.MAIN',
        '-c', 'android.intent.category.LAUNCHER', '-n', "'" + component + "'"], {timeout:15000});
      if (!/^Status:\s*ok\s*$/im.test(out) || /^(?:Error|Exception)/im.test(out))
        throw new Error('Android did not confirm that the app opened. Unlock the phone and try again.');
    });
    handle('notification-read', (key, itemKey, updated) => {
      const feed = notificationFeeds.get(key);
      if (feed) {
        const next = feed.items.map(item => ({...item}));
        markNotificationsRead(next, itemKey, updated);
        saveNotificationReceipts(key, next);
        feed.items = next;
        publish();
      }
    });
    require('./storage-exchange.cjs').registerStorageExchange({ handle, ipcMain, app, clipboard: require('electron').clipboard,
      nativeImage: require('electron').nativeImage, run, getWindow: () => window, isLocked: () => Boolean(appLock?.isLocked()),
      page, storageBrowser, groupTarget, adbTarget, adb, upload: fileTransfer });
    handle('storage-scan', storageBrowser.scan);
    handle('storage-browse', storageBrowser.browse);
    handle('storage-folders', storageBrowser.folders);
    handle('storage-cancel', storageBrowser.cancel);
    handle('storage-mkdir', async (key, id, name) => {
      if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\/\\\x00-\x1f]/.test(name) || ['.', '..'].includes(name.trim()))
        throw new Error('Enter a folder name without slashes or control characters.');
      const folder = storageBrowser.directoryFor(key, id);
      const remote = folder.path + '/' + name.trim();
      const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
      await targetSetting(['mkdir', '--', quote(remote)], groupTarget(key));
      return remote;
    });
    handle('storage-download', async (key, id) => {
      const entry = storageBrowser.fileFor(key, id);
      const target = groupTarget(key);
      const answer = await dialog.showOpenDialog(window, { title: 'Choose download destination', properties: ['openDirectory', 'createDirectory'] });
      if (answer.canceled) return;
      const directory = await fs.promises.mkdtemp(path.join(answer.filePaths[0], 'OmniCast-download-'));
      const destination = path.join(directory, path.basename(entry.path));
      // A pull that fails used to leave the folder behind with part of a file
      // in it, and nothing named it, so repeating the download filled the
      // chosen folder with folders that would never be cleaned up. The folder
      // this download made is taken away with it when the pull does not
      // finish, and a file too large to be worth an hour of waiting is refused
      // before anything is copied.
      const limit = 8 * 1024 * 1024 * 1024;
      if (Number.isFinite(entry.size) && entry.size > limit)
        throw new Error('That file is ' + Math.round(entry.size / 1073741824) + ' GB, which is over the 8 GB download limit.');
      try {
        await adb([...adbTarget(target), 'pull', entry.path, destination], { timeout: 3600000 });
      } catch (error) {
        await fs.promises.rm(directory, { recursive: true, force: true }).catch(() => {});
        throw error;
      }
      shell.showItemInFolder(destination);
      return destination;
    });
    // Rename a file or a folder on the phone.
    handle('storage-rename', (key, id, name) => storageBrowser.rename(key, id, name));
    // Move a file or a folder into another folder on the phone.
    handle('storage-move', (key, id, destinationId) => storageBrowser.move(key, id, destinationId));
    // Delete a file or a folder on the phone, with its contents.
    handle('storage-delete', (key, id) => storageBrowser.remove(key, id));
    // Open a file on the phone, in whatever app the phone thinks owns it.
    //
    // The phone is asked with a view intent, so the file opens in the gallery,
    // the music player or the reader the user already uses. A phone that has
    // no app for the file says so rather than doing nothing.
    handle('storage-open-on-phone', async (key, id) => {
      const entry = storageBrowser.nodeFor(key, id);
      const target = groupTarget(key);
      // The path comes from the phone and is only checked to be a string. A
      // name on Android may hold a semicolon, and adb shell joins its words
      // with spaces and hands the result to the phone's shell, so a file
      // called "x.jpg; rm -rf /sdcard/DCIM" ran the second half as a command
      // of its own when the file was opened. The whole command is quoted as
      // one string instead, which is what every other handler here does, and
      // the shell sees a single argument.
      const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
      const answer = await adb([...adbTarget(target), 'shell',
        'am start -a android.intent.action.VIEW -d ' + quote('file://' + entry.path) + ' -t ' + quote(mediaType(entry.name))],
      { timeout: 30000 });
      if (/Error|Exception|Unable to resolve|ActivityNotFoundException/i.test(answer || ''))
        throw new Error('No app on the phone can open that file.');
      return entry.path;
    });
    // The path of a file or a folder, so the page can put it on the clipboard.
    handle('storage-path', (key, id) => storageBrowser.nodeFor(key, id).path);
    handle('project-link', name => {
      const links = { callvault:'https://github.com/madkongo/CallVault', shizu:'https://github.com/kitsumed/ShizuCallRecorder',
        socketsweep:'https://github.com/VishnuSrivatsava/SocketSweep' };
      if (!Object.hasOwn(links,name)) throw new Error('Unknown project.');
      return shell.openExternal(links[name]);
    });
    handle('call-detect', async (key, kind) => {
      const text = await adb([...adbTarget(requireDevice(key, kind)), 'shell', 'dumpsys', 'activity', 'activities']);
      const pkg = /(?:topResumedActivity|mResumedActivity)[^\n]*?\s([a-zA-Z][a-zA-Z0-9_.]+)\//.exec(text)?.[1] || '';
      return { package: pkg, app: pkg };
    });
    require('./calling-apps.cjs').registerCallingApps({ handle, run, shell, requireDevice, desktopModeApps, targetSetting });
    handle('call-edit', callManager.editDetails);
    handle('call-rename', callManager.renameFile);
    handle('call-trash', callManager.trash);
    handle('call-export', callManager.exportToPhone);
    handle('call-reveal', id => shell.showItemInFolder(path.join(callManager.entryFor(id).directory, 'call.json')));
    handle('call-open', (id, name) => {
      const entry = callManager.entryFor(id);
      if (!entry.files.some(f => f.name === name)) throw new Error('Choose a recorded media file.');
      const file = path.join(entry.directory, name);
      // A recording is played by VLC when VLC is installed, because it plays
      // every format a phone can produce and the system player does not. VLC
      // is started as a program of its own and nothing of it is bundled, so
      // its licence does not touch this app.
      if (player.isMedia(name) && player.open(file)) return '';
      return shell.openPath(file);
    });
    handle('external-display-tools', externalDisplayTools);
    handle('desktop-mode-state', async (key, kind) => {
      const target = requireDevice(key, kind);
      return desktopModeState(target);
    });
    handle('desktop-mode-apps', async (key, kind) => {
      const target = requireDevice(key, kind);
      return desktopModeApps(target);
    });
    handle('desktop-mode-toggle', async (key, kind, on) => {
      const target = requireDevice(key, kind);
      if (!supportsDesktopMode(target.sdk)) {
        // The phone is too old, so this is a caution and not a failure: the
        // popup says what the phone cannot do.
        throw unsupported(featureSupport.reasonFor(target.sdk, 'desktopMode'));
      }
      if (on) await enableDesktopMode(target);
      else await disableDesktopMode(target);
      return true;
    });
    handle('start', (key, kind, options) => startSession(key, kind, options || {}));
    // The mobile view: the phone screen in a window of its own.
    //
    // The desktop mode is a window of its own, and the phone screen is
    // another one, and the two are open at the same time. So this is not a
    // switch from one to the other: the desktop keeps running while the
    // phone screen is opened or brought to the front.
    handle('mobile-view', async (key, kind, options) => {
      requireDevice(key, kind);
      // The phone screen is the session without the desktop slot, so the
      // desktop mode is never mistaken for it.
      const id = sessionID(key, kind, '');
      const session = sessions.get(id);
      if (session && session.mirror) {
        // The window is already open, so it is brought to the front.
        const raised = await raiseMirror(session);
        return { opened: false, raised };
      }
      // The phone screen is not mirrored yet, so it is opened now, as a
      // window of its own, and the desktop mode keeps running.
      if (session) return { opened: false, opening: true };
      await startSession(key, kind, {
        ...normalizePreferences(options || {}), source: 'screen', audio: 'off', viewOnly: false,
      });
      return { opened: true, raised: true };
    });
    handle('cancel-recovery', requestId => {
      for (const [id, token] of recoveries) {
        if (token.requestId !== requestId || token.opening) continue;
        cancelRecovery(id);
        log('Recovery', token.name + ' · reconnect cancelled');
        publish();
        break;
      }
    });
    handle('stop', (key, kind, slot) => {
      const id = sessionID(key, kind, slot);
      // Stopping a paused session forgets it, so the row goes away for good
      // rather than coming back on the next refresh.
      pausedSessions.delete(id);
      cancelRecovery(id);
      const session = sessions.get(id);
      if (!session || session.finalizing) return;
      session.stopping = true;
      session.mirror?.stop();
      session.mic?.stop();
    });

    // Pause and resume a mirror.
    //
    // Pausing stops the mirror and puts the session aside instead of letting
    // it disappear, so the row stays with a Resume button on it. A recording
    // or a call capture is finished and saved on the way out, because a pause
    // ends that file: resuming starts a new one rather than pretending the
    // old one carried on.
    handle('pause-session', (key, kind, slot) => {
      const id = sessionID(key, kind, slot);
      const session = sessions.get(id);
      if (!session || session.finalizing) return false;
      pausedSessions.set(id, { key, kind, slot, options: { ...session.options }, name: session.name,
        desktop: session.desktop, pausedAt: Date.now() });
      cancelRecovery(id);
      session.stopping = true;
      session.pausing = true;
      session.mirror?.stop();
      session.mic?.stop();
      return true;
    });
    handle('resume-session', async (key, kind, slot) => {
      const id = sessionID(key, kind, slot);
      const paused = pausedSessions.get(id);
      if (!paused) throw new Error('That session is not paused.');
      if (sessions.has(id)) throw new Error('That session is already running.');
      pausedSessions.delete(id);
      // A recording or a capture must not silently resume: the file that was
      // being written is finished, so continuing would make a new file and
      // the person would not know.
      const options = { ...paused.options, record: '', capture: undefined, callCapture: undefined, goLive: false };
      try {
        await startSession(key, kind, options);
      } catch (error) {
        pausedSessions.set(id, paused);
        throw error;
      }
      return true;
    });

    handle('group-action', async (keys, action) => {
      if (groupBusy || taskQueue?.busy()) throw new Error('Wait for the active group operation to finish.');
      const group = groupMirror;
      if (group) {
        const targets = members(keys);
        if (targets.length !== group.keys.length || targets.some(key => !group.keys.includes(key))) {
          throw new Error('Stop the group mirror before changing its members.');
        }
      }
      groupBusy = true;
      try {
        if (!group) return await groupAction(keys, action);
        const job = group.tail.then(() => groupAction(keys, action, () => groupMirror === group));
        group.tail = job.catch(() => {});
        return await job;
      }
      finally { groupBusy = false; }
    });
    handle('wall-start', (id, keys, quality) => {
      if (groupMirror) throw new Error('Close the native group windows first.');
      return liveWall.start(id,keys,quality);
    });
    handle('ios-interfaces', () => appleReceiver().interfaces());
    handle('ios-pair',pairAppleTarget);
    handle('ios-stop',id=>iosReceivers.get(id)?.close());
    handle('rustdesk', (action, id) => require('./rustdesk.cjs').rustDesk(action, id));
    handle('power-action', async (key, kind, transport, mode, action) => {
      const args = power.powerArgs(mode, action);
      const target = connections.find(link => link.key === key && link.kind === kind && link.transport === transport && link.state === mode);
      const loader = kind === 'fastboot' && bootDevices.fastboot.find(link => link.serial === key && link.mode === mode);
      if (!target && !loader) throw new Error('The selected device changed. Refresh and try again.');
      const name = loader ? loader.serial : target.title + ' (' + target.serial + ')';
      if (action !== 'wake' && action !== 'safeMenu') {
        const result = await dialog.showMessageBox(window, {type:'question', buttons:['Cancel', power.labels[action]],
          defaultId:0, cancelId:0, message:power.labels[action] + ' on ' + name + '?',
          detail:'Active mirroring, recording and transfers may stop. Some modes require the physical buttons to exit.'});
        if (result.response !== 1) return false;
      }
      if (loader) {
        const { fastboot } = getTools();
        const live = await power.listFastboot(run, fastboot);
        if (!live.some(link => link.serial === key && link.mode === mode && link.actions.includes(action)))
          throw new Error('The fastboot device or mode changed. Refresh and try again.');
        await run(fastboot,['-s',key,...args], {timeout:8000});
      } else {
        const route = adbTarget(target);
        if (!connections.some(link => link.key === key && link.kind === kind && link.serial === target.serial && link.transport === transport && link.state === mode)
          || (await adb([...route,'get-serialno'])).trim() !== target.serial
          || (await adb([...route,'get-state'])).trim() !== mode) throw new Error('Android changed mode. Refresh and try again.');
        await adb([...route,...args], {timeout:8000});
      }
      log('Power', power.labels[action] + ' requested on ' + name);
      nextModeScan = 0;
      void discover();
      return true;
    });
    handle('remote-computer', (protocol, hostname, port) => require('./remote-computer.cjs').openRemoteComputer(protocol, hostname, port, {
      tempDir: app.getPath('temp'),
      async openVnc(uri) {
        const name = app.getApplicationNameForProtocol(uri);
        if (!name) throw new Error('Install a VNC viewer registered to open vnc:// addresses.');
        await shell.openExternal(uri);
        return name;
      },
      async openMacRdp(file) {
        try { await run('/usr/bin/open', ['-b', 'com.microsoft.rdc.macos', file]); }
        catch { throw new Error('Microsoft Windows App for macOS is required to open this RDP connection.'); }
      },
    }));
    handle('mobile-share-input', (id, epoch, command) => {
      const receiver = iosReceivers.get(id);
      if (!receiver) throw new Error('This phone share has ended.');
      return receiver.input(epoch, command);
    });
    handle('ios-ack',id=>iosReceivers.get(id)?.ack());
    handle('wall-keyboard',liveWall.keyboard);
    handle('wall-secondary', liveWall.secondary);
    handle('wall-stop', () => liveWall.stop());
    for (const [channel, fn] of [['wall-ack',liveWall.ack],['wall-input',liveWall.input],['wall-scroll',liveWall.scroll]]) {
      ipcMain.on(channel,(event,...args) => {
        if (event.sender === window?.webContents && event.senderFrame?.url === page) fn(...args);
      });
    }
    let taskQueueError;
    try {
      taskQueue = createTaskQueue({ file: path.join(app.getPath('userData'), 'group-tasks.json'), perform: groupAction, publish });
    } catch (e) {
      taskQueueError = 'Could not load group-tasks.json: ' + e.message;
      log('Error', taskQueueError);
    }
    handle('task-add', job => {
      if (!taskQueue) throw new Error(taskQueueError);
      return taskQueue.enqueue(job);
    });
    handle('task-change', (id, action) => {
      if (!taskQueue) throw new Error(taskQueueError);
      return taskQueue.manage(id, action);
    });
    let downloadsError;
    // The download manager is made when the app opens, but it is not asked
    // for until a download is wanted. Making it later means the file of the
    // downloads and the library that fetches them are read at that moment
    // and not at every start of the app.
    const openDownloads = () => {
      if (downloads || downloadsError) return downloads;
      try {
        const userData = app.getPath('userData');
        downloads = require('./downloads/index.cjs').createDownloads({
          file: path.join(userData, 'downloads.json'),
          root: path.join(userData, 'downloads'),
          run,
          ffmpeg: localFFmpeg(),
          ffprobe: localFFprobe(),
          ytDlp: localYtDlp(),
          publish,
          // The folder the files are saved in when the user did not choose one.
          defaultDirectory: settings.downloadDestination || app.getPath('downloads'),
        });
      } catch (e) {
        downloadsError = 'Could not load downloads.json: ' + e.message;
        log('Error', downloadsError);
      }
      return downloads;
    };
    if (fs.existsSync(path.join(app.getPath('userData'), 'downloads.json'))) openDownloads();
    handle('download-resolve', async url => {
      if (!openDownloads()) throw new Error(downloadsError);
      return downloads.resolve(url);
    });
    handle('download-add', async job => {
      if (!openDownloads()) throw new Error(downloadsError);
      // The folder that is in use is applied here, so a download always lands
      // where the user chose, even if the page was opened before the choice
      // was made.
      const directory = job?.directory || settings.downloadDestination || '';
      return downloads.add({ ...job, directory });
    });
    handle('download-destination', async () => {
      // The folder the downloads are saved in. It is remembered, so the
      // choice is not asked for again with every download.
      //
      // A check that cannot ask the user answers with a folder of its own,
      // instead of opening the chooser.
      if (process.env.OMNICAST_CHOOSE) {
        const chosen = process.env.OMNICAST_CHOOSE;
        await fs.promises.mkdir(chosen, { recursive: true });
        await saveSettings({ downloadDestination: chosen });
        return chosen;
      }
      const answer = await dialog.showOpenDialog(window, {
        title: 'Choose where the downloads are saved',
        defaultPath: settings.downloadDestination || app.getPath('downloads'),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (answer.canceled) return null;
      const directory = answer.filePaths[0];
      try {
        await fs.promises.mkdir(directory, { recursive: true });
      } catch (error) {
        throw new Error('That folder cannot be used: ' + error.message);
      }
      await saveSettings({ downloadDestination: directory });
      return directory;
    });
    handle('download-destination-current', () => settings.downloadDestination || '');
    handle('recording-destination', async () => {
      // The folder the recordings are saved in. It is remembered, so the
      // chooser is not opened with every recording.
      const answer = await dialog.showOpenDialog(window, {
        title: 'Choose where the recordings are saved',
        defaultPath: settings.recordingDestination || app.getPath('videos'),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (answer.canceled) return null;
      const directory = answer.filePaths[0];
      try {
        await fs.promises.mkdir(directory, { recursive: true });
      } catch (error) {
        throw new Error('That folder cannot be used: ' + error.message);
      }
      await saveSettings({ recordingDestination: directory });
      return directory;
    });
    handle('recording-destination-current', () => settings.recordingDestination || '');
    // A connection problem the page found. It goes to the Logs page with
    // the solution, and does not raise a popup.
    handle('quiet-failure', (problem, detail, key, kind) => logQuiet(problem, detail, key, kind));
    handle('download-batch', urls => {
      if (!openDownloads()) throw new Error(downloadsError);
      return downloads.addBatch(urls, settings.downloadDestination);
    });
    handle('download-queue', (action, value) => {
      if (!openDownloads()) throw new Error(downloadsError);
      downloads.queueAction(action, value);
    });
    handle('download-change', (id, action) => {
      if (!openDownloads()) throw new Error(downloadsError);
      return downloads.change(id, action);
    });
    handle('download-reveal', id => {
      if (!openDownloads()) throw new Error(downloadsError);
      const output = downloads.outputOf(id);
      if (!output) throw new Error('That download no longer exists.');
      shell.showItemInFolder(output);
      return true;
    });
    handle('sequence-file', async (mode, name, steps) => {
      if (mode === 'save') {
        validateSequence(name, steps);
        const choice = await dialog.showSaveDialog(window, { title: 'Export setup sequence', defaultPath: 'omnicast-sequence.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (!choice.canceled) await fs.promises.writeFile(choice.filePath, JSON.stringify({ name, steps }, null, 2), { mode: 0o600 });
      } else if (mode === 'open') {
        const choice = await dialog.showOpenDialog(window, { title: 'Import setup sequence', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
        if (choice.canceled) return;
        if ((await fs.promises.stat(choice.filePaths[0])).size > 1024 * 1024) throw new Error('Sequence file is too large.');
        const sequence = JSON.parse(await fs.promises.readFile(choice.filePaths[0], 'utf8'));
        validateSequence(sequence.name, sequence.steps);
        return { name: sequence.name, steps: sequence.steps };
      } else throw new Error('Unknown sequence file action.');
    });
    handle('group-batch', batchDevices);
    handle('catalog-export', async () => {
      // The catalogue of phone models, written out as a CSV that a person can
      // read. The mark of OmniCast goes into the head of the file, so that a
      // file that has travelled away from the app still says where it came
      // from.
      //
      // The list that the app is reading at this moment is the one that is
      // exported: the fetched one when it is there, and the one that comes
      // with the app otherwise. The export is of the catalogue and of nothing
      // else, so no phone and no person is in it.
      // The export is of the whole catalogue, so the table is read here if it
      // has not been read yet.
      const models = await catalogClient.request('size');
      if (!models) throw new Error('The catalogue of phone models is not ready yet.');
      const choice = await dialog.showSaveDialog(window, {
        title: 'Export the catalogue of phone models',
        defaultPath: 'omnicast-phone-catalog.csv',
        filters: [{ name: 'CSV', extensions: ['csv'] }],
      });
      if (choice.canceled || !choice.filePath) return { saved: false, models };
      const written = await catalogClient.request('export', { file: choice.filePath, version: app.getVersion() });
      return { saved: true, models: written.models, file: path.basename(choice.filePath) };
    });
    handle('group-health', keys => forGroup(keys, async key => {
      const power = await adb([...adbTarget(groupTarget(key)),'shell','dumpsys battery']);
      const level = /^\s*level:\s*(\d+)/m.exec(power);
      const scale = /^\s*scale:\s*(\d+)/m.exec(power);
      return level && Number(scale?.[1]) > 0 ? Math.round(100 * Number(level[1]) / Number(scale[1])) : null;
    }));
    handle('group-preview', async key => {
      const target = groupTarget(key);
      const image = nativeImage.createFromBuffer(await screenBytes(target));
      if (image.isEmpty()) throw new Error('Could not read the screen preview.');
      const { width, height } = image.getSize();
      return image.resize(width > height ? { width: 640 } : { height: 640 }).toJPEG(76);
    });
    handle('native-screen-sample', sampleNativeScreen);
    handle('group-start', startGroupMirror);
    handle('group-stop', stopGroupMirror);
    handle('talkback', async (key, kind, transport, action) => {
      const verify = () => {
        const target = requireDevice(key, kind);
        if (target.transport !== transport) throw new Error('The phone reconnected. Reopen TalkBack for its current connection.');
        return target;
      };
      const target = verify();
      const reply = await talkBackControl({ key, transport, verify, shell: args => targetSetting(args, target, { timeout: args[0] === 'input' ? 12000 : 6000 }) }, action);
      // The last known state is kept, so the button on the page can say
      // whether TalkBack is running or not.
      talkBackStates.set(key, reply?.report?.enabled === true);
      publish();
      return reply;
    });
    handle('check-display', async (key, kind) => {
      const target = kind === undefined ? groupTarget(key) : requireDevice(key, kind);
      const base = [...adbTarget(target), 'shell'];
      const result = await inspectDisplay(args => adb([...base, ...args], { timeout: 5000 }));
      if ((kind === undefined ? groupTarget(key) : requireDevice(key, kind)).transport !== target.transport) {
        throw new Error('The phone reconnected during the check. Check its screen again.');
      }
      return result;
    });
    handle('control', deviceControl);
    handle('control-state', deviceControlState);
    handle('hid-usb-list', () => scanUsbPhones(true));
    handle('phone-rescan', async () => { await Promise.all([discover(),scanUsbPhones(true)]); return snapshot(); });
    handle('hid-open', openInputPanel);
    handle('hid-report', sendInputPanel);
    handle('hid-close', closeInputPanel);
    handle('virtual-input', virtualInput);
    handle('virtual-key', virtualKey);
    handle('virtual-keyboard-layout', (type, options) => keyboardLayout(type, options));
    handle('clipboard-set', (key, kind, text) => clipboardService.set(key, kind, text, { paste: true }));
    handle('clipboard-push', (key, kind, text) => clipboardService.set(key, kind, text, { paste: false }));
    handle('clipboard-get', (key, kind) => clipboardService.get(key, kind));
    handle('quick-tiles', quickTiles);

    // The apps a phone can open, as shortcuts.
    //
    // The phone answers with package and activity names only, so the label is
    // worked out in installed-apps.cjs. A phone that does not answer is not an
    // error: the panel then says there is no list rather than showing nothing.
    handle('installed-apps', async (key, kind) => {
      const target = requireDevice(key, kind);
      const cached = installedAppCache.get(key);
      if (cached && Date.now() - cached.at < installedAppAge && cached.kind === kind) return cached.value;
      const listing = await adb([...adbTarget(target), 'shell', 'cmd', 'package', 'query-activities',
        '--brief', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER'],
      { timeout: 20000 }).catch(() => '');
      const value = { apps: parseApps(listing), known: listing.length > 0, at: Date.now(), kind };
      installedAppCache.set(key, value);
      return value;
    });

    // Open one of them.
    //
    // The package is checked here as well as in the page, because a caller is
    // not obliged to honour a schema, and it is passed as its own argument
    // rather than being built into a command line.
    handle('open-app', async (key, kind, pkg) => {
      const name = validPackage(pkg);
      if (!name) throw new Error('That is not an app on this phone.');
      const target = requireDevice(key, kind);
      const route = adbTarget(target);
      const component = await resolveLauncher(adb, route, name);
      if (!validComponent(component)) throw new Error('The phone did not name an activity to open.');
      const out = await adb([...route, 'shell', 'am', 'start', '-W', '-a', 'android.intent.action.MAIN',
        '-c', 'android.intent.category.LAUNCHER', '-n', "'" + component + "'"], { timeout: 15000 });
      if (!/^Status:\s*ok\s*$/im.test(out) || /^(?:Error|Exception)/im.test(out))
        throw new Error('Android did not confirm that the app opened. Unlock the phone and try again.');
      return component;
    });
    handle('quick-tile-click', clickQuickTile);
    handle('device-tiles', deviceTiles);
    handle('device-tile-states', deviceTileStates);
    handle('device-tile-click', clickDeviceTile);
    handle('info', deviceInfo);
    handle('meters', deviceMeters);
    handle('capabilities', deviceCapabilities);
    handle('file-transfer', (key, kind, mode, folders) => fileTransfer(key, kind, mode, folders));
    handle('drop-files', (key, kind, files) => fileTransfer(key, kind, 'send', undefined, files));
    handle('reveal-backup', (key) => { if (lastBackups.has(key)) shell.showItemInFolder(lastBackups.get(key)); });
    handle('auto-pull-check', (key, kind) => checkAutoPull(key, kind));
    handle('auto-pull-destination', async () => {
      // The folder the pulled files are saved in. It is remembered, so the
      // chooser is not opened with every pull.
      const answer = await dialog.showOpenDialog(window, {
        title: 'Choose where the pulled files are saved',
        defaultPath: settings.autoPull?.destination || app.getPath('downloads'),
        properties: ['openDirectory', 'createDirectory'],
      });
      if (answer.canceled) return null;
      const directory = answer.filePaths[0];
      try {
        await fs.promises.mkdir(directory, { recursive: true });
      } catch (error) {
        throw new Error('That folder cannot be used: ' + error.message);
      }
      await saveSettings({ autoPull: { ...settings.autoPull, destination: directory } });
      return directory;
    });
    handle('auto-pull-destination-current', () => settings.autoPull?.destination || '');
    handle('auto-pull-reveal', (key) => {
      const arrival = autoPullState.get(key)?.arrivals?.[0];
      if (!arrival) throw new Error('No file has arrived yet.');
      shell.showItemInFolder(arrival.folder);
      return true;
    });
    handle('photo', (key, useCatalog) => setPhoto(key, useCatalog));
    handle('phone-db', key => {
      const phone = groupDevices(connections, saved).find(device => device.key === key);
      if (!phone || !phone.model || phone.model === 'Android device') throw new Error('Select an identified model first.');
      const page = new URL('https://phonedb.net/index.php');
      page.search = new URLSearchParams({ m: 'device', s: 'list', search_exp: phone.model }).toString();
      return shell.openExternal(page.href);
    });
    handle('photo-credit', async (key, license) => {
      const { attribution } = snapshot().phones.find((phone) => phone.key === key) || {};
      if (!attribution) return;
      const address = new URL(license && attribution.licenseUrl ? attribution.licenseUrl : attribution.source);
      if (address.protocol === 'https:' && ['creativecommons.org', 'commons.wikimedia.org'].includes(address.hostname)) {
        await shell.openExternal(address.href);
      }
    });
    handle('pair', (address, code) => {
      if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('Enter the six digits shown on the phone.');
      return pairWireless(address, code);
    });
    handle('connect', address => connectWireless(address));
    handle('disconnect', disconnectWireless);
    handle('usb-wireless', (...args) => openUsbWireless().action(...args));
    handle('wireless-scan', wirelessServices);
    handle('wireless-qr-new', () => qrCredentials().payload);
    handle('wireless-qr-poll', pollPairingQR);
    handle('settings', async (options) => {
      // The stream settings that are already stored are merged with the new
      // ones, so a partial update does not lose them.
      const autoChanged = typeof options?.autoWirelessOnUsb === 'boolean' && settings.autoWirelessOnUsb !== options.autoWirelessOnUsb;
      if (options?.stream) {
        const platform = options.stream.platform || settings.stream.platform;
        const url = options.stream.url?.trim();
        if (url && (platform === 'cloudflare' || /[?@]/.test(url))) {
          privateStreamDestination = { platform, url };
          options = { ...options, stream: { ...options.stream, url: '' } };
        } else if (url || privateStreamDestination?.platform !== platform) privateStreamDestination = undefined;
      }
      // The lock's choices are merged over the ones already stored. The page
      // sends only the kind, the mode and the idle time, and a wholesale
      // replace wrote enabled:false and biometric:false into the file while
      // the lock itself was still on, so a later start read a file that said
      // the lock was off and a biometric that had been turned on was lost.
      if (options?.appLock) options = { ...options, appLock: { ...settings.appLock, ...options.appLock } };
      const updated = saveSettings(options || {});
      if (autoChanged && !workerOnly) openUsbWireless().preferenceChanged();
      // The choices of the lock are kept in the lock itself as well, so that
      // the page does not have to be open for the change to take effect.
      if (appLock && updated.appLock) {
        appLock.settings.mode = updated.appLock.mode;
        appLock.settings.idleMinutes = updated.appLock.idleMinutes;
        appLock.save();
      }
      // The agent follows the setting: turning it on starts it, turning it
      // off closes the port, and a new port restarts it.
      if ('agentEnabled' in (options || {}) || 'agentPort' in (options || {})) await applyAgentSetting();
      publish();
      return updated;
    });
    // The page's own controls for the agent. Starting and stopping go
    // through the setting, so there is one place that decides whether a port
    // is open. Resuming is deliberately separate and is never something an
    // agent can reach: only this window can do it.
    handle('agent-start', async () => {
      saveSettings({ agentEnabled: true });
      return applyAgentSetting();
    });
    handle('agent-stop-server', async () => {
      saveSettings({ agentEnabled: false });
      return applyAgentSetting();
    });
    handle('agent-resume', async () => {
      if (!agentServer) return agentStatus();
      agentServer.resume();
      publish();
      return agentStatus();
    });
    handle('agent-halt', async () => {
      if (!agentServer) return agentStatus();
      agentServer.stop('Stopped from the OmniCast window.', 'person');
      publish();
      return agentStatus();
    });
    // The configuration to paste into an MCP client. This is the one place
    // the token leaves the main process, and only the app's own window can
    // ask for it.
    handle('agent-config', () => (agentServer ? agentServer.clientConfig() : null));
    // Reading the state. This changes nothing, so the page can ask after a
    // save without any risk of starting something that was just turned off.
    handle('agent-status', () => agentStatus());
    handle('settings-defaults', async () => {
      // The defaults are written whole, so a setting that the page does not
      // know about is put back to what it was. The theme is one of them, so
      // the page goes back to the colours it was drawn with.
      streamKey = '';
      privateStreamDestination = undefined;
      // The lock is left as it is. Whether it is on and whether a biometric
      // opens it belong to the lock, which has its own way of turning them
      // off, and the comment at the top of the lock's start-up says a reset
      // of the settings must not throw the secret away. Writing the defaults
      // over them left the file saying the lock was off while the lock was
      // still on, and a biometric that had been turned on was lost.
      const updated = saveSettings({ ...defaults, appLock: settings.appLock, currentStream: settings.stream });
      applyTheme();
      // The defaults turn the agent off, so the port has to close with them.
      // Leaving it listening because the reset was not followed through would
      // leave the page saying off while the port was still open.
      await applyAgentSetting();
      publish();
      return updated;
    });
    handle('broadcast-site', (action, value) => {
      if (action === 'save') streamSites.save(value);
      else if (action === 'remove') streamSites.remove(value);
      else throw new Error('Choose a site action.');
      publish();
      return streamSites.list();
    });
    handle('broadcast-start', async () => {
      const selected = streamSites.list().filter(site => site.selected);
      if (!selected.length || selected.some(site => !site.device)) throw new Error('Assign a phone to every selected destination.');
      const keys = [...new Set(selected.map(site => site.device))];
      const phones = groupDevices(connections, saved);
      return Promise.all(keys.map(async key => {
        const phone = phones.find(p => p.key === key);
        const route = phone?.connections.find(c => c.kind === 'usb' && c.state === 'device') || phone?.connections.find(c => c.state === 'device');
        const name = phone?.name || phone?.title || 'Assigned phone';
        try {
          if (!route) throw new Error('Phone is disconnected.');
          const started = await startSession(key, route.kind, { goLive: true });
          return name + (started ? ' · started' : ' · cancelled');
        } catch (e) { return name + ' · ' + e.message; }
      }));
    });
    handle('broadcast-cancel-retry', id => {
      if (pendingBroadcasts.has(id)) { cancelRecovery(id); publish(); }
    });
    handle('stream-key', (key) => {
      // The stream key is never written to disk: it lives in memory only, and
      // it is passed to the mirror through the environment.
      streamKey = typeof key === 'string' ? key.trim() : '';
      streamKeyDestination = privateStreamDestination?.url || streamUrl(settings.stream);
      publish();
      return true;
    });
    // The lock of the app.
    //
    // Four things are done here: the state of the lock is asked for, a
    // secret is set, the secret is removed, and the app is locked again
    // without being closed.
    handle('app-lock', () => appLock.describe());
    handle('app-lock-recovery-code', secret => appLock.issueRecoveryCode(secret));
    handle('app-lock-reset', (code, pin) => {
      const problem = appLock.resetWithCode(code, pin);
      if (problem) throw new Error(problem);
      saveSettings({ appLock: { ...settings.appLock, enabled: true, kind: 'pin', biometric: false } });
      biometric.forgetCapability();
      publish();
      return true;
    });
    handle('app-lock-set', (secret, kind) => {
      const problem = appLock.setSecret(secret, kind);
      if (problem) return { ok: false, message: problem };
      // The choices of the lock are kept in the preferences as well, so that
      // the page shows them and a reset of the settings does not throw the
      // secret away.
      saveSettings({ appLock: { ...settings.appLock, enabled: true, kind: appLock.settings.kind } });
      // The computer is asked about its reader now that there is a lock for
      // it to open, and the answer is asked for again because the reader may
      // have been plugged in since the last time.
      biometric.forgetCapability();
      publish();
      return { ok: true, message: 'The lock is on.', state: appLock.describe() };
    });
    handle('app-lock-clear', (secret) => {
      const problem = appLock.clearSecret(secret);
      if (problem) return { ok: false, message: problem };
      saveSettings({ appLock: { ...settings.appLock, enabled: false } });
      biometric.forgetCapability();
      publish();
      return { ok: true, message: 'The lock is off.', state: appLock.describe() };
    });
    handle('app-lock-now', () => {
      const locked = appLock.lockNow();
      if (locked) closeInputPanel();
      publish();
      return { ok: locked, message: locked ? 'The app is locked.' : 'There is no lock to close.' };
    });
    // The secret is checked here and nowhere else, so that the page never
    // holds it and never decides whether it is right.
    handle('app-lock-unlock', (secret) => {
      const answer = appLock.matches(secret);
      publish();
      return { ok: answer.ok, message: answer.message, state: appLock.describe() };
    });
    // The biometric.
    //
    // The computer is asked what it can do before the option is offered, so
    // a machine with no fingerprint reader is never shown a button that
    // cannot work.
    handle('app-lock-biometric', () => biometricCapability());
    handle('app-lock-biometric-enable', () => enableBiometric());
    handle('app-lock-biometric-disable', () => {
      appLock.disableBiometric();
      saveSettings({ appLock: { ...settings.appLock, biometric: false } });
      // The computer may have been asked about its reader while the
      // biometric was being turned on, so the answer is asked for again.
      biometric.forgetCapability();
      publish();
      return { ok: true, message: 'The biometric is off.', state: appLock.describe() };
    });
    handle('app-lock-biometric-unlock', () => unlockWithBiometric());
    handle('capture-cameras', async (key, kind) => cameraList(requireDevice(key, kind)));
    handle('game-profiles', () => openGameProfiles().list());
    handle('game-profile', (packageName) => openGameProfiles().ensure(packageName));
    handle('game-profile-change', (packageName, changes) => openGameProfiles().update(packageName, changes || {}));
    handle('game-profile-remove', (packageName) => { openGameProfiles().remove(packageName); return true; });
    handle('game-profile-export', (packageName) => openGameProfiles().export(openGameProfiles().ensure(packageName)));
    handle('game-profile-import', (data) => openGameProfiles().adopt(data));
    handle('otg', startOtg);
    handle('otg-stop', () => otg?.stop());
    handle('bridge-devices', phoneBridges.listTargets);
    handle('bridge-details', phoneBridges.details);
    handle('terminal-start', async (key, kind, dimensions) => {
      if (kind === 'harmony') {
        await phoneBridges.checkTarget('harmony', key);
        return terminal.start({serial: key, title: key}, {hdc: phoneBridges.executable('hdc')});
      }
      const { cols, rows } = dimensions || {};
      return terminal.start(requireDevice(key, kind), {cols, rows});
    });
    handle('terminal-input', terminal.input);
    handle('terminal-stop', terminal.close);
    handle('adb-help', () => adb(['help']));
    handle('adb-recipe', runRecipe);
    handle('adb-screenshot', screenshot);
    handle('save', (key, name, auto) => {
      const phone = groupDevices(connections, saved).find((d) => d.key === key && d.canSave);
      if (!phone || typeof name !== 'string' || !name.trim() || name.trim().length > 48) throw new Error('Choose a phone and enter a name up to 48 characters.');
      const model = phoneProfile(phone);
      writeSaved([...saved.filter((d) => d.key !== key), {
        key, model: phone.model, title: model.title, style: model.style, brand: model.brand, retailBrand: model.retailBrand,
        codename: phone.connections.find(({ codename }) => codename)?.codename || phone.codename,
        name: name.trim(), auto: auto === true,
        addedAt: phone.addedAt || Date.now(),
        lastUsedAt: phone.lastUsedAt || [...sessions.values()].find((session) => session.key === key)?.clock || null,
      }]);
      if (connections.some((d) => d.key === key && d.kind === 'usb')) autoAttempts.add(key);
      publish();
    });
    handle('forget', (key) => {
      writeSaved(saved.filter((d) => d.key !== key));
      autoAttempts.delete(key);
      publish();
    });
    handle('reveal', () => { if (lastRecording) shell.showItemInFolder(lastRecording); });
    if (!workerOnly) openWindow();
    const timer = setInterval(async () => {
      if (quitting) return;
      await discover();
      if (!quitting && !groupBusy && !groupMirror) {
        try { await taskQueue?.tick(); } catch (e) { log('Error', 'Task queue: ' + e.message); }
      }
    }, 2_500);
    timer.unref();
    scheduleAutoPull();
    const refreshNearby = () => { if (!quitting) wirelessServices().catch(() => {}); };
    const notificationTimer = setInterval(() => {
      if (!quitting && !workerOnly) refreshNotifications();
      refreshNearby();
    }, 6500);
    notificationTimer.unref();
    discover().then(() => { if (!workerOnly) refreshNotifications(); });
    refreshNearby();
    app.on('activate', () => { if (!workerOnly && !BrowserWindow.getAllWindows().length) openWindow(); });
    // The idle lock.
    //
    // The lock has to engage even when the app is in the background, because
    // that is exactly the case it is for: the person walked away and the
    // computer was left alone. A timer checks every half minute, and the
    // moment the app is found to have been idle for too long, the page is
    // told to put the lock screen up.
    if (!workerOnly && appLock) {
      const idleTimer = setInterval(() => {
        if (!quitting && appLock.settings.enabled && appLock.settings.mode === 'idle' && appLock.isLocked()) {
          closeInputPanel();
          publish();
        }
      }, 30_000);
      idleTimer.unref();
      // The window is checked when it comes back to the front. A person who
      // leaves the app in the background and comes back to it has to give the
      // secret again, and they find out at once rather than after a delay.
      window.on('focus', () => {
        if (!quitting && appLock && appLock.isLocked()) publish();
      });
    }
    // The app ends when its last window ends.
    //
    // On macOS an app normally stays running with no window, and its icon
    // stays in the dock. That is the right behaviour for a text editor or a
    // music player, where the app has a reason to be alive without a window.
    //
    // OmniCast has no such reason. Everything it does happens in a window,
    // and the work it does in the background — the device discovery, the
    // file transfers, the live wall — is the work of the window that is
    // gone. So an app with no window is an app with nothing to do, and
    // leaving it running leaves a mark in the dock that the person has to
    // think about: is that still running?
    //
    // The worker is the exception. It runs without a window on purpose, to
    // do a task in the background, so it is never ended here.
    app.on('window-all-closed', () => {
      if (workerOnly) return;
      app.quit();
    });
    // An agent that was left on comes back with the app. The token is the
    // same one as before, so a client's configuration keeps working.
    if (settings.agentEnabled) applyAgentSetting().catch(() => {});
    app.on('before-quit', (event) => {
    closeInputPanel();
      // The port closes with the app, so nothing is left listening.
      agentServer?.close().catch(() => {});
      if (finishHdmiBeforeClosing(event, true)) return;
      nativeDisplayWatch.close();
      storageBrowser?.close();
      terminal.close();
      stopGroupMirror();
      liveWall.stop();
      stopAppleReceivers();
      otg?.stop();
      // The bundles of the mirrors live in the temporary folder of the
      // computer, so they are cleared when the app ends. Nothing is left
      // behind, and the computer forgets them.
      clearDockBundles();
      for (const id of recoveries.keys()) cancelRecovery(id);
      if (quitting || !sessions.size) return;
      event.preventDefault();
      quitting = true;
      for (const session of sessions.values()) {
        session.stopping = true;
        session.mirror?.stop();
        session.mic?.stop();
      }
      const wait = setInterval(() => {
        if (sessions.size) return;
        clearInterval(wait);
        app.quit();
      }, 150);
    });
  });
}
