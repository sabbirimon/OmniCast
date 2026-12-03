'use strict';

const power = require('./power.cjs');
const { rustDesk } = require('./rustdesk.cjs');
const { openRemoteComputer } = require('./remote-computer.cjs');
const { createUsbWireless } = require('./usb-wireless.cjs');
const { listExternalDisplays, selectedExternalDisplay } = require('./external-displays.cjs');
const { app, BrowserWindow, dialog, ipcMain, nativeImage, net, protocol, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { macUsbDebuggingModels, findTools, groupDevices, identityFor, mirrorArgs, readDevices, run, validateAddress } = require('./devices.cjs');
const { startVoipCapture } = require('./voip-capture.cjs');
const { createStorageBrowser } = require('./storage-browser.cjs');
const { createCallManager, callDetails } = require('./call-manager.cjs');
const { hasAudioTrack } = require('./recording.cjs');
const { markNotificationsRead, notificationAppName, notificationCommand, notificationsUnlocked, readNotifications, updateFeed } = require('./notifications.cjs');
const { controls, controlLibrary } = require('./controls.cjs');
const { defaults, normalizePreferences } = require('./preferences.cjs');
const { actions, createTerminal } = require('./terminal.cjs');
const { describeServices, parseServices, qrCredentials, readAdbQR } = require('./wireless.cjs');
const { createMeter } = require('./meter.cjs');
const { logo, profile } = require('./catalog.cjs');
const { catalogUrl, download, findImage, readCatalog } = require('./model-database.cjs');
const { detailCommand, parseDetails } = require('./device-info.cjs');
const { createTalkBackControl } = require('./talkback-control.cjs');
const talkBackControl = createTalkBackControl();
const { inspectDisplay } = require('./display-diagnostics.cjs');
const { createNativeDisplayWatch } = require('./native-display-watch.cjs');
const { createNativeScreenSampler, sampleScreenshot } = require('./native-screen-sample.cjs');
const { backupFiles, backupFolders, sendFiles } = require('./file-transfer.cjs');

const { createReceiver, interfaces: iosInterfaces } = require('./ios-receiver.cjs');
const { createTaskQueue, validateSequence } = require('./task-queue.cjs');
const { readSetup, applySetup } = require('./group-setup.cjs');
const { createLiveWall } = require('./live-wall.cjs');
const { checkAction, forGroup, gestureArgs, members, nativeGesture, tileBounds } = require('./group-control.cjs');

app.setName('OmniCast');
protocol.registerSchemesAsPrivileged([{ scheme: 'omnicast', privileges: { standard: true, secure: true } }]);
const page = 'omnicast://app/index.html';
const vendors = new Map([
  ['/xterm.js', require.resolve('@xterm/xterm')],
  ['/xterm.css', require.resolve('@xterm/xterm/css/xterm.css')],
  ['/fit.js', require.resolve('@xterm/addon-fit')],
  ['/jsqr.js', require.resolve('jsqr')],
  ['/qrcode.js', require.resolve('qrcode-generator')],
]);
const assets = new Set(['/index.html', '/styles.css', '/control-icons.svg', '/renderer.js', '/inter.woff2', '/sharp-mark.png', '/omnicast.png', '/adb-tools.js', '/adb-help.js', '/wireless-ui.js', '/group-ui.js', '/wall-handoff.js', '/talkback-ui.js', '/ios-ui.js', '/call-ui.js', '/storage-ui.js', '/external-display-ui.js', '/hdmi-input.js', '/issue-report.js']);
let window;
let tools;
const hdmiRecorder = require('./hdmi-recorder.cjs').createHdmiRecorder(async () => {
  const answer = await dialog.showSaveDialog(window, {
    title: 'Record HDMI video', defaultPath: 'OmniCast-HDMI.webm',
    filters: [{ name: 'WebM video', extensions: ['webm'] }],
  });
  return answer.canceled ? null : answer.filePath;
});
let stateFile;
let settingsFile;
let settings = { ...defaults };
let otg;
let pairingPromise;
const terminal = createTerminal({
  getTools,
  send(data) { if (window && !window.isDestroyed()) window.webContents.send('terminal-data', data); },
});
let logFile;
let saved = [];
let detected = [];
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
    if (!tools?.fastboot) tools = findTools(process.resourcesPath);
    const { fastboot } = tools;
    let scanError = '';
    const [loaders, usb] = await Promise.all([
      fastboot ? power.listFastboot(run, fastboot).catch(error => { scanError = error.message; return []; }) : [],
      power.usbModes(run).catch(() => []),
    ]);
    bootDevices = { fastboot: loaders, usb, hasFastboot: Boolean(fastboot), scanError };
    publish();
  } finally { modeScan = false; nextModeScan = Date.now() + 5000; }
}
let usbRestart;
let latestError = '';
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
const photoAttempts = new Set();
let modelIndex = new Map();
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
const lastBackups = new Map();
let nearbyWireless = [];
let wirelessScan;
const usbWireless = createUsbWireless({
  shell: (target, args) => targetSetting(args, target, { timeout: 5000 }),
  lookupCompanion: target => targetSetting(['am', 'broadcast', '--receiver-foreground',
    '-n', 'com.omnicast.mobile/tech.devline.scropy_ui.WirelessEndpointReceiver',
    '-a', 'com.omnicast.mobile.QUERY_TLS_ENDPOINT', '--es', 'serial', target.hardwareSerial], target, { timeout: 6500 }),
  adb, getRoutes: () => connections, services: () => nearbyWireless,
  auto: () => settings.autoWirelessOnUsb && !quitting, publish,
});
let groupMirror;
let groupBusy = false;
let taskQueue;
let workerOnly = process.argv.includes('--task-worker');
const nativeDisplayReports = new Map();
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
async function pairAppleTarget(address) {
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

function sendNotice(message, kind = 'info') {
  if (window && !window.isDestroyed()) window.webContents.send('notice', { message, kind });
}

function log(type, message) {
  events.unshift({ time: Date.now(), type, message });
  if (events.length > 100) events.pop();
  if (logFile) {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.writeFileSync(logFile + '.tmp', JSON.stringify(events), { mode: 0o600 });
      fs.renameSync(logFile + '.tmp', logFile);
    } catch { /* Retain the current session's log in memory if storage is unavailable. */ }
  }
}

function sessionID(key, kind) { return key + '|' + kind; }

function photoKey(model) {
  return createHash('sha256').update(model).digest('hex') + '.png';
}

function photoPath(filename) {
  return path.join(app.getPath('userData'), 'photos', filename);
}

const catalogFetch = (...args) => net.fetch(...args);

async function refreshModelIndex() {
  const file = path.join(app.getPath('userData'), 'google-play-devices.csv');
  try {
    modelIndex = readCatalog(fs.readFileSync(file));
    if (Date.now() - fs.statSync(file).mtimeMs < 7 * 24 * 60 * 60 * 1000) return;
  } catch { /* Built-in matches and on-device information are available immediately. */ }
  try {
    const { data } = await download(catalogFetch, catalogUrl, 16 * 1024 * 1024);
    modelIndex = readCatalog(data);
    await discovery;
    void discover();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(temporary, data, { mode: 0o600 });
    fs.renameSync(temporary, file);
  } catch { /* Keep the last usable index while offline. */ }
}

function phoneProfile(phone) {
  const route = phone.connections.find(({ state }) => state === 'device') || phone.connections[0];
  return route?.catalogPhoto ? route : profile(phone.model, {
    manufacturer: route?.manufacturer || phone.brand,
    form: route?.form || (['tablet', 'tv'].includes(phone.style) ? phone.style : ''),
    retailBrand: phone.retailBrand, device: phone.codename, marketingName: phone.title !== phone.model ? phone.title : '',
  }, modelIndex);
}

function phonePhotos(phone, model) {
  const custom = photoKey('device\n' + phone.key);
  const catalog = photoKey(['catalog', model.retailBrand, model.title, phone.model].join('\n'));
  const legacy = photoKey(phone.model);
  const image = [custom, catalog, legacy].find((name) => {
    try { return fs.statSync(photoPath(name)).size > 0 && !nativeImage.createFromPath(photoPath(name)).isEmpty(); }
    catch { return false; }
  });
  return { custom, catalog, image };
}

function mirrorIconDirectory(key, defaultDirectory) {
  if (!key) return;
  const phone = groupDevices(connections, saved).find((device) => device.key === key);
  if (!phone) return;
  const { image } = phonePhotos(phone, phoneProfile(phone));
  if (!image) return;
  let directory;
  try {
    const photo = nativeImage.createFromPath(photoPath(image));
    if (photo.isEmpty()) return;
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
    directory = fs.mkdtempSync(path.join(app.getPath('temp'), 'omnicast-icon-'));
    const png = nativeImage.createFromBitmap(icon, { width: size, height: size }).toPNG();
    fs.writeFileSync(path.join(directory, 'scrcpy.png'), png);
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
  try { fs.rmSync(directory, { recursive: true, force: true }); }
  catch { /* Leave temporary files for the OS to clean up if removal fails. */ }
}

async function setPhoto(key, useCatalog, automatic = false) {
  const phone = groupDevices(connections, saved).find((device) => device.key === key);
  if (!phone) throw new Error('Select a phone first.');
  const model = phoneProfile(phone);
  const paths = phonePhotos(phone, model);
  let data;
  let attribution;
  if (useCatalog === true) {
    if (!model.catalogPhoto) throw new Error('Identify this model before looking up its photo.');
    const limit = 5 * 1024 * 1024;
    let product = model.photo && await download(catalogFetch, model.photo, limit).catch(() => null);
    if (!product || !/^image\/(?:png|jpeg|webp)\b/i.test(product.contentType)) {
      attribution = await findImage(catalogFetch, model.title, model.retailBrand);
      if (!attribution) throw new Error('No verified photo is available for this model. You can choose a photo in Device information.');
      product = await download(catalogFetch, attribution.url, limit);
    }
    if (!/^image\/(?:png|jpeg|webp)\b/i.test(product.contentType)) throw new Error('The catalog returned an unsupported image.');
    data = product.data;
  } else {
    const answer = await dialog.showOpenDialog(window, {
      title: 'Choose a device photo', properties: ['openFile'],
      filters: [{ name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (answer.canceled) return;
    const filename = answer.filePaths[0];
    if (fs.statSync(filename).size > 10 * 1024 * 1024) throw new Error('Choose a photo smaller than 10 MB.');
    data = fs.readFileSync(filename);
  }
  const image = nativeImage.createFromBuffer(data);
  if (image.isEmpty()) throw new Error('OmniCast could not read that photo.');
  const filename = photoPath(useCatalog ? paths.catalog : paths.custom);
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  try {
    fs.writeFileSync(filename, image.resize({ width: 320, quality: 'good' }).toPNG(),
      { mode: 0o600, flag: automatic ? 'wx' : 'w' });
  } catch (error) {
    if (automatic && error.code === 'EEXIST') return;
    throw error;
  }
  if (attribution) {
    const { source, license, licenseUrl, author } = attribution;
    fs.writeFileSync(filename + '.json', JSON.stringify({ source, license, licenseUrl, author }), { mode: 0o600 });
  }
  publish();
}

function loadCatalogPhotos() {
  for (const phone of groupDevices(connections, saved)) {
    const model = phoneProfile(phone);
    const { catalog, image } = phonePhotos(phone, model);
    if (!model.catalogPhoto || photoAttempts.has(catalog) || image) continue;
    photoAttempts.add(catalog);
    setPhoto(phone.key, true, true).catch(() => { /* The manual button can retry when the network returns. */ });
  }
}

function snapshot() {
  return {
    phones: groupDevices(connections, saved).map((phone) => {
      const model = phoneProfile(phone);
      const { catalog, image } = phonePhotos(phone, model);
      let attribution;
      if (image === catalog) {
        try { attribution = JSON.parse(fs.readFileSync(photoPath(catalog) + '.json', 'utf8')); }
        catch { /* Manufacturer photos and pre-existing uploads need no Commons credit. */ }
      }
      return {
        ...phone, title: model.title, style: model.style, brand: model.brand, retailBrand: model.retailBrand,
        brandLogo: logo(model.brand), catalogPhoto: model.catalogPhoto, attribution,
        photo: image ? '/photos/' + image : '',
        connections: phone.connections.map(({ serial, hardwareSerial, photo: manufacturerImage, ...connection }) => ({ ...connection, powerActions: power.actionsFor(connection.state) })),
      };
    }),
    bootDevices, powerLabels: power.labels,
    usbModels,
    notificationFeeds: Object.fromEntries([...notificationFeeds].map(([key, feed]) => [
      key, { ...feed, active: feed.items.length, items: feed.items.map(item => ({...item, appName:notificationAppName(item.packageName)})), unread: feed.items.filter((item) => item.unread).length },
    ])),
    sessions: [...sessions.values()].map(({ key, kind, clock, options, finalizing, meters = [], mirror, physicalFallback, recordingStartedAt, screenSampleId, target }) => {
      const tracks = meters.map((meter) => meter.stats());
      return {
        key, kind, clock, keepActive: !options.viewOnly && options.keepActive, recording: Boolean(options.record), callCapture: Boolean(options.callCapture), recordingReady: Boolean(recordingStartedAt), captureWarning: options.captureWarning || '', audio: options.audio, camera: options.camera, finalizing, physicalFallback,
        externalDisplay: options.externalDisplay?.name || (options.virtualDisplay ? 'Virtual display · ' + options.virtualDisplay : undefined),
        protectedScreen: !options.externalDisplay && !options.camera && !options.audioOnly && !options.virtualDisplay && nativeDisplayReports.has(key),
        screenSampleId, screenTransport: screenSampleId ? target.transport : undefined,
        panelOffAtStart: !options.viewOnly && !options.virtualDisplay && options.screenOff,
        state: finalizing ? 'finishing' : !mirror ? 'opening' : 'running',
        micActive: tracks[options.audio === 'both' ? 1 : 0]?.live && ['mic', 'both', 'voip'].includes(options.audio),
        cameraActive: tracks[0]?.live && Boolean(options.camera),
        down: tracks.reduce((sum, rate) => sum + rate.down, 0),
        up: tracks.reduce((sum, rate) => sum + rate.up, 0),
      };
    }),
    nativeDisplayReports: Object.fromEntries(nativeDisplayReports),
    ...(callManager?.snapshot() || {}), tasks: taskQueue?.list() || [], error: latestError, lastRecording: lastRecording ? path.basename(lastRecording) : '',
    groupMirror: groupMirror ? { id: groupMirror.id, leader: groupMirror.leader, keys: groupMirror.keys,
      gestures: groupMirror.gestures, routes: Object.fromEntries(groupMirror.routes) } : null,
    transfers: [...transfers], lastBackups: [...lastBackups.keys()], backupFolders,
    usbWireless: usbWireless.snapshot(),
    nearbyWireless: describeWireless(nearbyWireless).map(({ name, ...service }) => service),
    canMix: Boolean(localFFmpeg()), events, controlLibrary, settings, platform: process.platform, otg: Boolean(otg),
  };
}

function publish() {
  if (window && !window.isDestroyed()) window.webContents.send('state', snapshot());
}

function localFFmpeg() {
  const suffix = process.platform === 'win32' ? '.exe' : '';
  const paths = [
    process.env.FFMPEG,
    path.join(process.resourcesPath, 'tools', 'ffmpeg' + suffix),
    ...[...(process.env.PATH || '').split(path.delimiter), '/usr/local/bin', '/opt/homebrew/bin', '/usr/bin']
      .filter(Boolean).map((dir) => path.join(dir, 'ffmpeg' + suffix)),
  ];
  return paths.find((candidate) => {
    try { fs.accessSync(candidate, fs.constants.X_OK); return true; } catch { return false; }
  });
}

function getTools() {
  return tools ||= findTools(process.resourcesPath);
}

function adb(args, options) {
  const { adb: executable, env } = getTools();
  return run(executable, args, { env, ...options });
}

async function discover() {
  void scanBootModes().catch(() => {});
  if (discovery) return discovery;
  discovery = (async () => {
    try {
      detected = readDevices(await adb(['devices', '-l']));
      if (detected.some(device => device.kind === 'usb')) {
        usbModels = [];
        lastUsbProbe = 0;
      } else if (process.platform === 'darwin' && Date.now() - lastUsbProbe > 5000) {
        lastUsbProbe = Date.now();
        const registry = await run('/usr/sbin/ioreg', ['-r', '-c', 'IOUSBHostInterface', '-d', '1', '-w0', '-l'])
          .catch(() => '');
        usbModels = macUsbDebuggingModels(registry);
      }
      const identitySlot = device => JSON.stringify([device.transport, device.serial]);
      const live = new Set(detected.map(identitySlot));
      for (const transport of identityCache.keys()) {
        if (!live.has(transport)) identityCache.delete(transport);
      }
      connections = await Promise.all(detected.map(async (device) => {
        let info = identityCache.get(identitySlot(device));
        if (!info && device.state === 'device') {
          try {
            const [, serial, manufacturer, sdk, form, model, codename, retailBrand, marketingName, androidName] = (await adb(
              [...adbTarget(device), 'shell', 'echo OMNICAST; getprop ro.serialno; getprop ro.product.manufacturer; getprop ro.build.version.sdk; getprop ro.build.characteristics; getprop ro.product.model; getprop ro.product.device; getprop ro.product.brand; getprop ro.product.marketname; settings get global device_name'],
              { timeout: 2_500 },
            )).split(/\r?\n/);
            const identity = identityFor(device, serial);
            info = { ...identity, hardwareSerial: serial && identity.key === 'serial:' + serial ? serial : '',
              manufacturer: manufacturer || '', sdk: Number(sdk) || 0,
              deviceName: androidName && androidName !== 'null' ? androidName.trim().slice(0, 128) : '',
              form, model: model?.trim() || device.model, codename, retailBrand, marketingName };
            if (serial || sdk) identityCache.set(identitySlot(device), info);
          } catch { /* A device can disconnect while it is being detected. */ }
        }
        const model = info?.model || device.model;
        return { ...device, ...(info || identityFor(device)), model,
          ...profile(model, { ...info, device: info?.codename }, modelIndex), sdk: info?.sdk || 0 };
      }));
      const liveLinks = new Map(groupDevices(connections, []).flatMap((phone) => phone.connections.map((connection) => [
        phone.key + '|' + connection.kind, { title: phone.title, kind: connection.kind, state: connection.state },
      ])));
      for (const [id, link] of knownLinks) if (!liveLinks.has(id)) log('Disconnected', link.title + ' · ' + transportName(link.kind));
      for (const [id, link] of liveLinks) {
        if (knownLinks.get(id)?.state !== link.state) log('Connection', link.title + ' · ' + transportName(link.kind) + ' · ' + link.state);
      }
      knownLinks = liveLinks;
      for (const link of connections) {
        if (link.kind === 'wifi' && link.state === 'device') knownWireless.set(link.key, link.serial);
      }
      if (!workerOnly && !quitting) usbWireless.sync();
      loadCatalogPhotos();
      latestError = '';
      const usb = new Set(connections.filter((device) => device.kind === 'usb' && device.state === 'device').map((d) => d.key));
      for (const key of autoAttempts) if (!usb.has(key)) autoAttempts.delete(key);
      for (const phone of saved) {
        if (workerOnly || !phone.auto || !usb.has(phone.key) || autoAttempts.has(phone.key) || sessions.has(sessionID(phone.key, 'usb'))) continue;
        autoAttempts.add(phone.key);
        startSession(phone.key, 'usb', { ...settings, audio: 'off' }).catch((error) => sendNotice(error.message, 'error'));
      }
    } catch (error) {
      if (latestError !== error.message) log('Error', 'Device detection failed. ' + error.message);
      latestError = error.message;
      tools = null;
    } finally {
      discovery = null;
      publish();
    }
    return snapshot();
  })();
  return discovery;
}

function transportName(kind) {
  return { usb: 'USB', wifi: 'Wi‑Fi', emulator: 'Emulator' }[kind] || 'Connection';
}

function requireDevice(key, kind) {
  const target = groupDevices(connections, saved).find((device) => device.key === key)
    ?.connections.find((device) => device.kind === kind && device.state === 'device');
  if (!target) throw new Error('That connection is unavailable. Reconnect the phone and approve debugging.');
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

async function virtualInput(key, kind, type, text) {
  if (type === 'dial') {
    if (typeof text !== 'string' || !/^[0-9*#+]{1,45}$/.test(text)) throw new Error('Enter a phone number or dial code.');
    const number = encodeURIComponent(text).replaceAll('*', '%2A');
    return setting(['am', 'start', '-a', 'android.intent.action.DIAL', '-d', 'tel:' + number], key, kind);
  }
  if (type !== 'text') throw new Error('Unknown input type.');
  return sendText(requireDevice(key, kind), text);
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
    throw new Error('Android does not expose this control on the selected phone.');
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

function childMirror(args, { disconnect, onInputDenied, onRecordStart, deviceKey, displayTarget, gestureToken, onGesture } = {}) {
  const { scrcpy, env } = getTools();
  let command = scrcpy;
  if (process.platform === 'win32') {
    command = path.join(process.resourcesPath, 'tools', 'mirror-host.exe');
    args = [scrcpy, ...args];
  }
  const directory = mirrorIconDirectory(deviceKey, env.SCRCPY_ICON_DIR || path.dirname(scrcpy));
  let child;
  try {
    child = spawn(command, args, {
      env: { ...env, ...(directory && { SCRCPY_ICON_DIR: directory }), OMNICAST_GROUP_TOKEN: gestureToken || '' },
      windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    });
  } catch (error) {
    removeMirrorIconDirectory(directory);
    throw error;
  }
  let output = '';
  let reportedInput = false;
  let reportedRecording = false;
  const append = (chunk) => {
    output = (output + chunk.toString()).slice(-8_000);
    if (onRecordStart && !reportedRecording && /Recording started to /i.test(output)) {
      reportedRecording = true;
      onRecordStart();
    }
    if (onInputDenied && !reportedInput && inputDenied(output)) {
      reportedInput = true;
      onInputDenied();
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
      resolve({ code, output });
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

async function chooseRecording(phone, audioOnly) {
  const ext = audioOnly ? 'm4a' : 'mp4';
  const safeName = phone.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'android';
  const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  const file = await dialog.showSaveDialog(window, {
    title: audioOnly ? 'Save audio recording' : 'Save screen recording',
    defaultPath: path.join(app.getPath('videos'), safeName + '-' + stamp + '.' + ext),
    filters: [{ name: audioOnly ? 'M4A audio' : 'MP4 video', extensions: [ext] }],
  });
  if (file.canceled || !file.filePath) return null;
  if (file.filePath.toLowerCase().endsWith('.' + ext)) return file.filePath;
  const withExtension = file.filePath + '.' + ext;
  if (fs.existsSync(withExtension)) throw new Error('Choose the existing filename exactly to confirm that it can be replaced.');
  return withExtension;
}

async function finishSession(session, result) {
  if (sessions.get(session.id) !== session) return;
  session.ending = true;
  clearTimeout(session.recordingStartupTimer);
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
  if (session.callEntry) {
    session.finalizing = true;
    publish();
    try {
      const media = await callManager.finish(session, result);
      if (media) lastRecording = media;
      sendNotice(media ? 'Call capture saved. Review audio in the call library.' : 'Call capture failed. Open the call library for details.', media ? 'success' : 'error');
    } catch (e) { sendNotice('Call media remains in ' + session.callEntry.directory + '. Metadata could not be finalized. ' + e.message, 'error'); }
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
      sendNotice('Saved ' + path.basename(lastRecording), 'success');
    } catch (error) {
      log('Error', session.name + ' · recording could not be finalized');
      const where = session.recordDirectory ? ' Source files: ' + session.recordDirectory : '';
      const detail = error.code === 'ENOENT' && reported ? reported : error.message;
      sendNotice('Could not finish the recording. ' + detail + where, 'error');
    }
  } else if (unexpected) {
    sendNotice(reported || 'The mirror disconnected. Reconnect the phone to start again.', 'error');
  }
  sessions.delete(session.id);
  publish();
  if (unexpected && session.options.retry && !session.options.record
    && !session.options.camera && session.options.audio !== 'mic' && !quitting) {
    recoverSession(session).catch((error) => log('Error', error.message));
  }
}

async function reconnectKnownWireless(key) {
  const previous = knownWireless.get(key);
  if (!previous) return;
  if (previous.includes('._adb-tls-connect._tcp')) {
    const name = previous.split('._adb-tls-connect._tcp')[0];
    const services = await wirelessServices().catch(() => []);
    const match = services.find((service) => service.name === name && service.kind === 'adb-tls-connect');
    if (match) await connectWireless(match.address).catch(() => {});
    return;
  }
  await connectWireless(previous).catch(() => {});
}

async function recoverSession(session) {
  if ((session.options.retryCount || 0) >= 3) return;
  const token = Symbol();
  recoveries.set(session.id, token);
  for (let attempt = session.options.retryCount || 0; attempt < 3; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, [650, 1_600, 3_200][attempt]));
    if (quitting || recoveries.get(session.id) !== token || sessions.has(session.id)) return;
    await discover();
    let routes = groupDevices(connections, []).find((phone) => phone.key === session.key)?.connections || [];
    if ((session.kind === 'wifi' || (session.kind === 'usb' && session.options.fallback))
      && !routes.some((route) => route.state === 'device' && (route.kind === session.kind || route.kind === 'wifi'))) {
      await reconnectKnownWireless(session.key);
      if (quitting || recoveries.get(session.id) !== token || sessions.has(session.id)) return;
      routes = groupDevices(connections, []).find((phone) => phone.key === session.key)?.connections || [];
    }
    if (session.kind === 'usb' && session.options.fallback && sessions.has(sessionID(session.key, 'wifi'))) {
      log('Recovery', session.name + ' · existing Wi‑Fi mirror is still available');
      recoveries.delete(session.id);
      publish();
      return;
    }
    const preferred = routes.find((route) => route.state === 'device' && route.kind === session.kind);
    const fallback = session.kind === 'usb' && session.options.fallback
      ? routes.find((route) => route.state === 'device' && route.kind === 'wifi') : null;
    const route = preferred || fallback;
    if (!route) continue;
    recoveries.delete(session.id);
    try {
      await startSession(session.key, route.kind, { ...session.options, retryCount: attempt + 1 });
      sendNotice(session.name + ' reconnected over ' + transportName(route.kind) + '.');
      log('Recovery', session.name + ' · reconnected over ' + transportName(route.kind));
      publish();
      return;
    } catch {
      recoveries.set(session.id, token);
    }
  }
  recoveries.delete(session.id);
  log('Recovery', session.name + ' · retry limit reached');
  publish();
}

function externalDisplaysFor(target) {
  return listExternalDisplays(args => adb([...adbTarget(target), 'shell', ...args]));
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

async function startSession(key, kind, request) {
  const target = requireDevice(key, kind);
  const id = sessionID(key, kind);
  if (sessions.has(id)) throw new Error('This connection already has an open session.');
  recoveries.delete(id);
  const name = saved.find((phone) => phone.key === key)?.name || target.title || target.model;
  const audio = ['off', 'output', 'mic', 'both', 'voice-call', 'voice-call-uplink', 'voice-call-downlink', 'voip'].includes(request.audio) ? request.audio : 'off';
  const audioOnly = request.record === 'audio';
  const camera = !audioOnly && ['front', 'back'].includes(request.source) ? request.source : '';
  const recording = audioOnly || request.record === 'video';
  const dimensions = typeof request.virtualDisplay === 'string' && /^(\d{3,4})x(\d{3,4})$/.exec(request.virtualDisplay);
  const virtualDisplay = !audioOnly && !camera && dimensions
    && dimensions.slice(1).every((dimension) => Number(dimension) >= 240 && Number(dimension) <= 4096) ? dimensions[0] : '';
  if (request.virtualDisplay && !virtualDisplay) throw new Error('Use a virtual display size such as 720x1280 with the phone screen source.');
  const flex = Boolean(virtualDisplay && request.flex === true);
  if (flex && request.viewOnly) throw new Error('Use Mirror & Control for a flex display.');
  const startApp = virtualDisplay && typeof request.startApp === 'string' ? request.startApp.trim() : '';
  if (startApp && (!/^[a-zA-Z][a-zA-Z0-9_]*(?:\.[a-zA-Z0-9_]+)+$/.test(startApp) || request.viewOnly)) {
    throw new Error('Enter an Android package name and use Mirror & Control to launch it on a virtual display.');
  }
  const webcam = process.platform === 'linux' && !audioOnly && !flex && typeof request.webcam === 'string'
    && /^\/dev\/video\d{1,3}$/.test(request.webcam) ? request.webcam : '';
  if (request.webcam && !webcam) throw new Error('Choose a Linux loopback device such as /dev/video2. Flex displays need a fixed-size source to use a webcam sink.');
  if (audioOnly && audio === 'off') throw new Error('Choose an audio source for an audio-only recording.');
  if (audio !== 'off' && target.sdk > 0 && target.sdk < 30) throw new Error('Audio forwarding needs Android 11 or later.');
  if (camera && target.sdk > 0 && target.sdk < 31) throw new Error('Camera mirroring needs Android 12 or later.');
  if (audio === 'both' && !recording) throw new Error('Choose screen or audio recording to mix media and microphone.');
  if (audio === 'voip' && target.sdk < 34) throw new Error('App-call voice loopback requires Android 14 or later. Choose another available source on this phone.');
  const ffmpeg = ['both','voip'].includes(audio) ? localFFmpeg() : null;
  if (audio === 'both' && !ffmpeg) throw new Error('Install FFmpeg and reopen OmniCast to mix phone audio with its microphone.');
  const external = request.externalDisplay;
  if (external != null && (audioOnly || camera || request.virtualDisplay || request.callCapture || request.webcam)) {
    throw new Error('Choose an external display for a screen mirror or video recording.');
  }
  if (request.externalTransport != null && request.externalTransport !== target.transport) {
    throw new Error('The connection changed. Reopen the display source.');
  }
  const details = request.callCapture ? callDetails({ ...request.callCapture, audio, mode: audioOnly ? 'audio' : 'video' }) : null;
  if (details && (!recording || camera || virtualDisplay)) throw new Error('Call capture uses the phone screen or audio.');
  const session = {
    key, id, kind, target, name, clock: Date.now(), stopping: false, finalizing: false, meters: [],
    screenSampleId: external == null && !audioOnly && !camera && !virtualDisplay ? randomUUID() : undefined,
    options: {
      ...normalizePreferences({ ...settings, ...request }),
      audio, audioOnly, camera, virtualDisplay, flex, startApp, webcam, callCapture: Boolean(details),
      viewOnly: external != null || request.viewOnly === true || audioOnly || Boolean(camera),
      retryCount: Number.isInteger(request.retryCount) ? Math.max(0, Math.min(request.retryCount, 3)) : 0,
    },
  };
  sessions.set(id, session);
  try {
    if (recording) {
      if (details) {
        session.callEntry = await callManager.prepare(details, { ...target, key }, name);
        session.clock = Date.now();
        if (session.callEntry) session.options.record = path.join(session.callEntry.directory, audioOnly ? 'media.m4a' : 'screen.mp4');
      } else session.options.record = await chooseRecording(name, audioOnly);
      if (!session.options.record) {
        sessions.delete(id);
        publish();
        return;
      }
    }
    if (external != null) {
      session.options.externalDisplay = selectedExternalDisplay(await externalDisplaysFor(target), external);
    }
    const primary = { ...session.options };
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
      session.recordOutput = path.join(session.recordDirectory, audioOnly ? 'media.m4a' : 'screen.mp4');
      primary.record = session.recordOutput;
    }
    if (audio === 'both') {
      const directory = session.recordDirectory;
      session.mix = { directory, ffmpeg, media: session.recordOutput, mic: path.join(directory, 'mic.m4a') };
      primary.audio = 'output';
      primary.record = session.mix.media;
    }
    if (audio === 'voip') {
      primary.audio = 'mic';
      const remoteAudio = path.join(session.recordDirectory, 'remote-voice.wav');
      try {
        session.far = await startVoipCapture({ adb, getTools, route: adbTarget(target), filename: remoteAudio });
        session.farStartedAt = Date.now();
        session.far.done.then(result => {
          session.farResult = result;
          if (session.ending || session.stopping || sessions.get(session.id) !== session) return;
          session.options.captureWarning = 'Remote app audio stopped. Saving the available recording.';
          session.farResult = { code: result.code || -1, output: result.output || 'Remote audio ended before Stop was requested.' };
          session.stopping = true;
          session.mirror?.stop();
          session.mic?.stop();
          sendNotice(session.options.captureWarning, 'error');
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
    if (session.stopping || quitting) {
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
    session.mirror = childMirror([
      ...mirrorArgs(target.serial, name + (primary.externalDisplay ? ' · ' + primary.externalDisplay.name : '') + ' (' + transportName(kind) + ') · OmniCast', primary), ...primaryMeter.args,
    ], { disconnect: primaryMeter.close, onInputDenied: () => sendNotice(inputHelp(target), 'error'), deviceKey: audioOnly ? undefined : key,
      displayTarget: external == null && !audioOnly && !camera && !virtualDisplay ? target : undefined,
      onRecordStart: recording ? () => {
        clearTimeout(session.recordingStartupTimer);
        session.recordingStartedAt = Date.now();
        session.primaryStartedAt = session.recordingStartedAt;
        if (session.callEntry && !session.ending) {
          session.callEntry.recordingReadyAt = new Date().toISOString();
          session.callEntry.status = 'recording';
          callManager.save(session.callEntry).catch(e => sendNotice('Capture is running. Metadata save failed. ' + e.message, 'error'));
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
      sendNotice(session.options.captureWarning, 'error');
      publish();
    }, 30000);
    if (audio === 'both') {
      session.mic = childMirror([...mirrorArgs(target.serial, name + ' microphone', {
        audio: 'mic', audioOnly: true, viewOnly: true, record: session.mix.mic, callCapture: Boolean(details),
      }), ...micMeter.args], { disconnect: micMeter.close });
    }
    session.mirror.done.then((result) => finishSession(session, result));
    await Promise.all([session.mirror.started, session.mic?.started]);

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
      for (const meter of session.meters) meter.close();
      sessions.delete(id);
    }
    publish();
    throw error;
  }
  publish();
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

async function fileTransfer(key, kind, mode, folders, dropped) {
  const target = adbTarget(requireDevice(key, kind));
  if (transfers.has(key)) throw new Error('Wait for this phone’s current file transfer to finish.');
  if (!['backup', 'send'].includes(mode)) throw new Error('Choose a file transfer action.');
  transfers.add(key);
  publish();
  try {
    if (mode === 'send') {
      if (dropped !== undefined) {
        if (!Array.isArray(dropped) || !dropped.length) throw new Error('Drop files from your computer.');
        for (const file of dropped) {
          if (typeof file !== 'string' || !path.isAbsolute(file) || !(await fs.promises.stat(file)).isFile()) {
            throw new Error('Drop individual files from your computer.');
          }
        }
        return await sendFiles(adb, target, dropped);
      }
      const answer = await dialog.showOpenDialog(window, { title: 'Send files to Android', properties: ['openFile', 'multiSelections'] });
      if (answer.canceled) return;
      return await sendFiles(adb, target, answer.filePaths);
    }
    const answer = await dialog.showOpenDialog(window, { title: 'Choose a destination for the phone backup', properties: ['openDirectory', 'createDirectory'] });
    if (answer.canceled) return;
    const result = await backupFiles(adb, target, answer.filePaths[0], folders);
    lastBackups.set(key, result.path);
    const { path: _path, ...status } = result;
    return status;
  } finally {
    transfers.delete(key);
    publish();
  }
}

function describeWireless(services) {
  return describeServices(services, connections, saved, usbWireless.snapshot());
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

async function connectWireless(address) {
  const result = await adb(['connect', validateAddress(address)], { timeout: 12_000 });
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
    recoveries.delete(sessionID(target.key, 'wifi'));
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
  const { adb: executable, env } = getTools();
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
      const displays = await adb([...adbTarget(target), 'shell',
        "dumpsys window displays | grep -E 'Display: mDisplayId=| cur=[0-9]+x[0-9]+'"]);
      if (!active()) throw new Error('Group mirror stopped.');
      await targetSetting(gestureArgs(action, displays), target);
    }
  });
}

function stopGroupMirror() {
  if (!groupMirror) return;
  const previous = groupMirror;
  groupMirror = undefined;
  previous.child?.stop();
  for (const child of previous.followers || []) child.stop();
  publish();
}

async function startGroupMirror(keys, leader, columns) {
  keys = members(keys);
  if (!keys.includes(leader) || keys.length < 2) throw new Error('Choose a lead phone and at least one follower.');
  if (groupMirror || groupBusy || taskQueue?.busy() || liveWall.active()) throw new Error('Another group operation is running.');
  const target = groupTarget(leader);
  const group = { id: randomUUID(), keys, leader, followers: [], routes: new Map(), pending: 0, tail: Promise.resolve() };
  groupMirror = group;
  try {
    const { scrcpy, env } = getTools();
    const capabilities = await run(scrcpy, ['--omnicast-capabilities'], { env }).catch(() => '');
    group.gestures = capabilities.split(/\r?\n/).includes('group-gestures-v1');
    if (groupMirror !== group) return;
    const followers = keys.filter(key => key !== leader);
    const area = require('electron').screen.getDisplayMatching(window.getBounds()).workArea;
    const tiles = tileBounds(area, keys.length, columns);
    function placement(index) {
      const {x,y,width,height} = tiles[index];
      return ['--window-x=' + x, '--window-y=' + y, '--window-width=' + width, '--window-height=' + height];
    }
    group.child = childMirror([...mirrorArgs(target.serial, 'Group lead · ' + target.title + ' · OmniCast',
      { audio: 'off', clipboard: false, viewOnly: !group.gestures }), '--no-mouse-hover', ...placement(0)], {
      deviceKey: leader, displayTarget: target, gestureToken: group.gestures ? randomUUID() : undefined,
      onInputDenied: () => { if (groupMirror === group) { stopGroupMirror(); sendNotice(inputHelp(target), 'error'); } },
      onGesture(action) {
        if (groupMirror !== group) return;
        if (group.pending >= 8) {
          stopGroupMirror();
          sendNotice('Group mirror stopped because followers fell behind. Check their screens before continuing.', 'error');
          return;
        }
        group.pending++;
        group.tail = group.tail.then(async () => {
          if (groupMirror !== group) return;
          const results = await groupAction(followers, action, () => groupMirror === group);
          if (groupMirror === group && window && !window.isDestroyed()) window.webContents.send('group-results', results);
        }).catch(error => sendNotice(error.message, 'error')).finally(() => { group.pending--; });
      },
    });
    group.child.done.then(result => {
      if (groupMirror !== group) return;
      stopGroupMirror();
      if (result.code !== 0) sendNotice('The lead mirror closed. Check the lead phone connection.', 'error');
      publish();
    });
    await group.child.started;
    group.routes.set(leader, { kind: target.kind, transport: target.transport });
    const statuses = await forGroup(followers, async key => {
      if (groupMirror !== group) throw new Error('Wall stopped.');
      const route = groupTarget(key), index = followers.indexOf(key) + 1;
      const viewer = childMirror([...mirrorArgs(route.serial, (index + 1) + ' · ' + route.title + ' · OmniCast',
        {audio:'off',size:'720',fps:'30',viewOnly:true}), ...placement(index)], { deviceKey: key, displayTarget: route });
      group.followers.push(viewer);
      viewer.done.then(({code}) => {
        group.routes.delete(key);
        if (groupMirror === group) publish();
        if (groupMirror === group && code !== 0) sendNotice(route.title + ' mirror disconnected.', 'error');
      });
      await viewer.started;
      group.routes.set(key, { kind: route.kind, transport: route.transport });
    });
    if (groupMirror === group) {
      const failures = statuses.filter(row => !row.ok);
      if (failures.length) sendNotice(failures.map(row => row.key + ' · ' + row.error).join(' / '), 'error');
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
            'Files at matching paths in these folders will be replaced.'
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
        const component = (await adb([...route,'shell','cmd','package','resolve-activity','--brief','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER',pkg])).split(/\r?\n/).at(-1);
        if (!/^[a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+$/.test(component) || !component.startsWith(pkg+'/')) throw new Error('No launcher activity on this phone.');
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
  if (settings.gamepad) args.push('--gamepad=aoa');
  const child = childMirror(args);
  otg = child;
  child.done.then(({ code, output }) => {
    if (otg !== child) return;
    otg = undefined;
    if (code !== 0) sendNotice(output.split(/\r?\n/).find((line) => line.includes('ERROR:')) ||
      'USB input closed. Check USB permissions and close other apps using the phone.', 'error');
    publish();
  });
  await child.started;
  publish();
}

function handle(name, handler) {
  ipcMain.handle(name, async (event, ...args) => {
    if (event.sender !== window?.webContents || event.senderFrame?.url !== page) throw new Error('Unknown app window.');
    try { return { ok: true, result: await handler(...args) }; }
    catch (error) { return { ok: false, error: error.message }; }
  });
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
    icon: path.join(__dirname, 'ui', 'omnicast.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true },
  });
  window.removeMenu();
  window.webContents.on('render-process-gone', (_event, details) => {
    hdmiRecorder.discard();
    if (['crashed', 'oom', 'abnormal-exit', 'launch-failed', 'integrity-failure'].includes(details.reason)) reporter.record('Renderer crash');
    stopGroupMirror(); liveWall.stop(); stopAppleReceivers();
  });
  window.webContents.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) { hdmiRecorder.discard(); stopGroupMirror(); liveWall.stop(); stopAppleReceivers(); }
  });
  window.on('close', event => finishHdmiBeforeClosing(event, false));
  window.on('closed', () => { hdmiRecorder.discard(); terminal.close(); stopGroupMirror(); liveWall.stop(); stopAppleReceivers(); });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.once('ready-to-show', () => window.show());
  window.loadURL(page);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, args) => {
    if (args.includes('--task-worker')) return;
    workerOnly = false;
    if (app.isReady() && (!window || window.isDestroyed())) return openWindow();
    if (window && !window.isDestroyed()) { window.restore(); window.focus(); }
  });
  app.whenReady().then(() => {
    reporter = require('./issue-report.cjs').createReporter({
      dir: path.join(app.getPath('userData'), 'issue-reporting'), version: app.getVersion(), openExternal: url => shell.openExternal(url)
    });
    process.on('uncaughtExceptionMonitor', () => reporter.record('Main process failure'));
    handle('issue-report', (action, title, body) => action === 'activity'
      ? events.slice(0, 20).map(event => [new Date(event.time).toISOString(), event.type, event.message].join(' · ')).join('\n')
      : reporter.handle(action, title, body));
    if (app.dock) app.dock.setIcon(nativeImage.createFromPath(path.join(__dirname, 'ui', 'omnicast.png')));
    stateFile = path.join(app.getPath('userData'), 'devices.json');
    callManager = createCallManager({ app, dialog, getWindow: () => window, adb, adbTarget, requireDevice, run, publish, localFFmpeg });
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
    void refreshModelIndex();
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
      const out = await adb([...adbTarget(target), 'shell', 'am', 'start', '--user', item.user, '-a',
        'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-p', item.packageName]);
      if (/error|exception|unable to resolve/i.test(out)) throw new Error('Android could not open this app on the phone.');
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
    handle('storage-scan', storageBrowser.scan);
    handle('storage-browse', storageBrowser.browse);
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
      await adb([...adbTarget(target), 'pull', entry.path, destination], { timeout: 3600000 });
      shell.showItemInFolder(destination);
      return destination;
    });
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
    handle('call-export', callManager.exportToPhone);
    handle('call-reveal', id => shell.showItemInFolder(path.join(callManager.entryFor(id).directory, 'call.json')));
    handle('call-open', (id, name) => {
      const entry = callManager.entryFor(id);
      if (!entry.files.some(f => f.name === name)) throw new Error('Choose a recorded media file.');
      return shell.openPath(path.join(entry.directory, name));
    });
    handle('external-display-tools', externalDisplayTools);
    handle('start', (key, kind, options) => startSession(key, kind, options || {}));
    handle('stop', (key, kind) => {
      const id = sessionID(key, kind);
      recoveries.delete(id);
      const session = sessions.get(id);
      if (!session || session.finalizing) return;
      session.stopping = true;
      session.mirror?.stop();
      session.mic?.stop();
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
    handle('ios-interfaces',iosInterfaces);
    handle('ios-pair',pairAppleTarget);
    handle('ios-stop',id=>iosReceivers.get(id)?.close());
    handle('rustdesk', (action, id) => rustDesk(action, id));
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
    handle('remote-computer', (protocol, hostname, port) => openRemoteComputer(protocol, hostname, port, {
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
      return talkBackControl({ key, transport, verify, shell: args => targetSetting(args, target, { timeout: args[0] === 'input' ? 12000 : 6000 }) }, action);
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
    handle('virtual-input', virtualInput);
    handle('quick-tiles', quickTiles);
    handle('quick-tile-click', clickQuickTile);
    handle('info', deviceInfo);
    handle('file-transfer', (key, kind, mode, folders) => fileTransfer(key, kind, mode, folders));
    handle('drop-files', (key, kind, files) => fileTransfer(key, kind, 'send', undefined, files));
    handle('reveal-backup', (key) => { if (lastBackups.has(key)) shell.showItemInFolder(lastBackups.get(key)); });
    handle('photo', (key, useCatalog) => setPhoto(key, useCatalog));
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
    handle('connect', connectWireless);
    handle('disconnect', disconnectWireless);
    handle('usb-wireless', usbWireless.action);
    handle('wireless-scan', wirelessServices);
    handle('wireless-qr-new', () => qrCredentials().payload);
    handle('wireless-qr-poll', pollPairingQR);
    handle('settings', (options) => {
      const updated = normalizePreferences(options || {});
      fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
      fs.writeFileSync(settingsFile + '.tmp', JSON.stringify(updated, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(settingsFile + '.tmp', settingsFile);
      const autoChanged = settings.autoWirelessOnUsb !== updated.autoWirelessOnUsb;
      settings = updated;
      if (autoChanged && !workerOnly) usbWireless.preferenceChanged();
      publish();
      return settings;
    });
    handle('otg', startOtg);
    handle('otg-stop', () => otg?.stop());
    handle('terminal-start', (key, kind) => terminal.start(requireDevice(key, kind)));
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
    const refreshNearby = () => { if (!quitting) wirelessServices().catch(() => {}); };
    const notificationTimer = setInterval(() => {
      if (!quitting && !workerOnly) refreshNotifications();
      refreshNearby();
    }, 6500);
    notificationTimer.unref();
    discover().then(() => { if (!workerOnly) refreshNotifications(); });
    refreshNearby();
    app.on('activate', () => { if (!workerOnly && !BrowserWindow.getAllWindows().length) openWindow(); });
    app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
    app.on('before-quit', (event) => {
      if (finishHdmiBeforeClosing(event, true)) return;
      nativeDisplayWatch.close();
      storageBrowser?.close();
      terminal.close();
      stopGroupMirror();
      liveWall.stop();
      stopAppleReceivers();
      otg?.stop();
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
