'use strict';

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const nameOf = (phone) => phone.name || phone.title || phone.model;
const routes = { usb: 'USB', wifi: 'Wi‑Fi', emulator: 'Emulator' };
const silhouettes = new Set(['aquos', 'galaxy', 'pixel', 'tablet', 'tv']);
const config = { audio: 'off', size: '1440', source: 'screen', keyboard: 'default', retry: true, fallback: true };
const advanced = { virtualDisplay: '', flex: false, startApp: '', webcam: '' };
const videoSizes = [['720', '720 px'], ['1080', '1080 px'], ['1440', '1440 px'], ['1920', '1920 px'], ['2560', '2560 px'], ['0', 'Original']];
const keyboardModes = [['default', 'Standard'], ['text', 'Text entry (composed characters)'], ['raw', 'Key events (games)'], ['physical', 'Physical keyboard (UHID)']];
let state = { phones: [], sessions: [], events: [], error: '', canMix: false, controlLibrary: [] };
let controlsTarget;
let previousSettings = '';
let expandedAdvanced = false;
let selected = localStorage.getItem('selected') || '';
let transport = '';
let detailReport = null;
let displayTarget;
let expandedInfo = false;
let saveTarget = '';
let backupTarget;
let noticeTimeout;
let stateShape = '';
const controlStates = new Map();
let controlCheck;
const deviceTiles = new Map();
let currentPage = 'devices';
let virtualTarget;
let virtualShift = false;
const nativeShortcuts = {
  Network: ['internet', 'wifi', 'mobileData', 'bluetooth', 'hotspot', 'airplane', 'vpn', 'nfc'],
  Device: ['display', 'darkTheme', 'nightLight', 'battery', 'doNotDisturb', 'sound', 'storage'],
  Privacy: ['privacy', 'location', 'accessibility', 'notificationsMenu', 'cast', 'developer'],
};
const pendingSessions = new Set();

function showNotice(message, kind = 'info') {
  const element = $('notice');
  element.textContent = message;
  element.className = 'notice' + (kind === 'error' ? ' error' : '');
  element.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { element.hidden = true; }, kind === 'error' ? 9_000 : 5_000);
}

async function invoke(promise) {
  try {
    const response = await promise;
    if (!response.ok) throw new Error(response.error);
    return response;
  } catch (error) {
    showNotice(error.message, 'error');
    return null;
  }
}

function current() {
  const phone = state.phones.find((item) => item.key === selected);
  const route = phone?.connections.find((item) => item.kind === transport);
  const active = state.sessions.find((item) => item.key === selected && item.kind === transport);
  return { phone, route, active };
}

const nativeHint = createNativeDarkHint({
  session: selectedScreenSession,
  sample: active => window.omni.nativeScreenSample(active.key, active.kind, active.screenTransport, active.screenSampleId),
  changed: paintNativeHint,
});
function selectedScreenSession() {
  if (currentPage !== 'devices' || document.hidden) return;
  const { route, active } = current();
  if (route?.state === 'device' && active?.state === 'running' && active.screenSampleId &&
      active.screenTransport === route.transport && !active.finalizing) return active;
}

function paintNativeHint() {
  const note = $('native-screen-hint');
  if (!note) return;
  const active = selectedScreenSession();
  const protectedWindow = active?.protectedScreen;
  const dark = active && nativeHint.dark(active.screenSampleId);
  note.hidden = !protectedWindow && !dark;
  if (note.hidden) return;
  const label = protectedWindow ? 'Android protects this window. You can listen to its accessible controls with TalkBack. Video resumes when you leave this window.'
    : 'The phone preview looks dark. If your mirror is blank too, check the phone display or listen with TalkBack.';
  const message = label + (active.panelOffAtStart ? ' To light the phone display, focus the mirror window and press left Alt + Shift + O.' : '');
  if (note.firstElementChild.textContent !== message) note.firstElementChild.textContent = message;
}

function displayRouteMatches(target) {
  return state.phones.find(phone => phone.key === target.key)?.connections.some(route =>
    route.state === 'device' && route.kind === target.kind && route.transport === target.transport);
}

function finishDisplayCheck(message, status) {
  $('display-check-result').textContent = message;
  $('display-check-r7').hidden = status !== 'protected' || !displayTarget?.isR7;
  $('display-check-talkback').hidden = status !== 'protected';
  const action = $('display-check-action');
  action.hidden = status !== 'asleep' && status !== 'protected';
  action.dataset.command = status === 'asleep' ? 'wake' : 'home';
  action.textContent = status === 'asleep' ? 'Wake this phone' : 'Home on this phone';
  $('display-check-again').disabled = !displayTarget;
}

async function runDisplayCheck(command) {
  const target = displayTarget;
  if (!target || !displayRouteMatches(target) || $('display-check-again').disabled) return;
  $('display-check-action').hidden = true;
  $('display-check-talkback').hidden = true;
  $('display-check-r7').hidden = true;
  $('display-check-again').disabled = true;
  $('display-check-result').textContent = 'Checking the main phone display…';
  const currentCheck = () => target === displayTarget && $('display-check').open && displayRouteMatches(target);
  try {
    if (command) {
      const action = await window.omni.control(target.key, target.kind, command);
      if (!currentCheck()) return;
      if (!action.ok) throw new Error(action.error);
      // Wake and Home return before Android finishes switching the focused window.
      await new Promise(resolve => setTimeout(resolve, 500));
      if (!currentCheck()) return;
    }
    const reply = await window.omni.checkDisplay(target.key, target.kind);
    if (!currentCheck()) return;
    if (!reply.ok) throw new Error(reply.error);
    finishDisplayCheck(reply.result.message, reply.result.status);
  } catch (error) {
    if (currentCheck()) finishDisplayCheck(error.message);
  }
}

function showDisplayCheck(key, kind) {
  const phone = state.phones.find(item => item.key === key);
  const route = (kind ? [kind] : ['usb', 'wifi', 'emulator']).map(choice =>
    phone?.connections.find(item => item.state === 'device' && item.kind === choice)).find(Boolean);
  if (!route) return showNotice('Reconnect the phone to check its screen.', 'error');
  displayTarget = { key, kind: route.kind, transport: route.transport, isR7: phone.title === 'AQUOS R7' };
  $('display-check-r7').open = false;
  $('display-check-target').textContent = nameOf(phone) + ' · ' + routes[route.kind];
  $('display-check-again').disabled = false;
  if (!$('display-check').open) $('display-check').showModal();
  void runDisplayCheck();
}

$('display-check-again').onclick = () => runDisplayCheck();
$('display-check-action').onclick = event => runDisplayCheck(event.currentTarget.dataset.command);
$('display-check-talkback').onclick = () => {
  const target = displayTarget;
  if (!target || !displayRouteMatches(target)) return;
  $('display-check').close();
  showTalkBack(target.key, target.kind);
};
$('display-check').addEventListener('close', () => { if (!$('display-check').open) displayTarget = undefined; });

function ensureSelection() {
  if (!state.phones.some((item) => item.key === selected) && state.phones.length) {
    selected = state.phones.find((item) => item.connections.some((link) => link.state === 'device'))?.key || state.phones[0].key;
  }
  const { phone } = current();
  if (!phone) return;
  const choices = phone.connections.map((item) => item.kind);
  if (!choices.includes(transport)) {
    transport = state.sessions.find((item) => item.key === selected && choices.includes(item.kind))?.kind
      || phone.connections.find((link) => link.state === 'device')?.kind || choices[0] || '';
  }
}

function silhouette(phone, large = false) {
  const fallback = '<span class="profile ' + (silhouettes.has(phone.style) ? phone.style : '') +
    (large ? ' large' : '') + '" aria-hidden="true"></span>';
  if (!phone.photo) return fallback;
  return '<span class="device-portrait">' + fallback + '<img class="product-photo' + (large ? ' large' : '') +
    '" data-device-photo src="' + esc(phone.photo) + '" alt="" loading="lazy"></span>';
}

function brandMark(phone) {
  const label = phone.retailBrand || phone.brand || '';
  if (phone.brandLogo) return '<span class="device-brand"><span class="brand-label">' + esc(label) +
    '</span><img data-brand-image class="brand-logo' + (phone.brand === 'Sharp' ? '' : ' manufacturer') +
    '" src="' + esc(phone.brandLogo) + '" alt="' + esc(label) + '"></span>';
  return label ? '<span class="brand-label">' + esc(label) + '</span>' : '';
}

document.addEventListener('load', event => {
  const img = event.target;
  if (!img.matches?.('[data-device-photo],[data-brand-image]')) return;
  if (img.naturalWidth) img.previousElementSibling.hidden = true;
}, true);
document.addEventListener('error', event => {
  const img = event.target;
  if (!img.matches?.('[data-device-photo],[data-brand-image]')) return;
  img.hidden = true;
  img.previousElementSibling.hidden = false;
}, true);

function deviceStatus(phone) {
  const names = phone.connections.map((item) => routes[item.kind]).filter(Boolean).join(' + ');
  if (!phone.connections.length) return 'Saved · disconnected';
  if (phone.connections.some((item) => item.state === 'device')) return names + (phone.saved ? ' · saved' : '');
  if (phone.connections.some((item) => item.state === 'unauthorized')) return names + ' · approve debugging';
  return names + ' · ' + (phone.connections[0]?.state || 'offline');
}

let notificationKey;
let notificationViewStamp;
let previews = new Map();
let selectedNotification;
let notificationScroll = 0;
let previewTimer;
let previewRequest;

function showDeviceNotifications(phone) {
  notificationKey = phone.key;
  notificationViewStamp = undefined;
  previews = new Map();
  $('notification-preview-status').textContent = '';
  $('device-notifications').showModal();
  updateNotificationView();
  invoke(window.omni.notificationRefresh());
  void loadNotificationPreviews();
  previewTimer = setInterval(loadNotificationPreviews, 6500);
}

function updateNotificationView() {
  for (const button of $('device-list').querySelectorAll('[data-notifications]')) {
    const phone = state.phones[Number(button.dataset.notifications)];
    if (!phone) continue;
    const online = phone.connections.some((route) => route.state === 'device');
    const unread = online ? state.notificationFeeds?.[phone.key]?.unread || 0 : 0;
    const badge = button.querySelector('.bell-badge');
    badge.hidden = unread === 0;
    badge.textContent = unread > 99 ? '99+' : unread;
    button.setAttribute('aria-label', 'Notifications for ' + nameOf(phone) + (unread ? ' · ' + unread + ' unread' : ''));
  }
  if (!$('device-notifications').open) return;
  const phone = state.phones.find((item) => item.key === notificationKey);
  const online = phone?.connections.some((route) => route.state === 'device');
  const feed = state.notificationFeeds?.[notificationKey];
  const rows = online ? feed?.items || [] : [];
  if (!online) {
    previews.clear();
    selectedNotification = undefined;
    previewRequest = undefined;
    $('notification-preview-status').textContent = '';
  }
  const stamp = JSON.stringify([online, feed, selectedNotification, [...previews]]);
  if (stamp === notificationViewStamp) return;
  notificationViewStamp = stamp;
  $('notification-title').textContent = phone ? nameOf(phone) + ' notifications' : 'Device notifications';
  $('notification-status').textContent = !online ? 'Reconnect the phone to receive notifications.'
    : !feed ? 'Checking Android notifications…'
    : feed.status === 'unsupported' ? 'This Android device does not expose notifications through ADB.'
    : feed.status === 'unavailable' ? 'Could not refresh notifications. Showing the last available entries.'
    : rows.length ? feed.active + ' active · ' + feed.unread + ' unread'
    : 'No active notifications.';
  $('notification-inbox').hidden = !!selectedNotification;
  $('notification-detail').hidden = !selectedNotification;
  if (selectedNotification) {
    const item = rows.find(row => row.key === selectedNotification.key && row.updated === selectedNotification.updated);
    const cached = item && previews.get(item.key);
    const preview = cached && cached.updated === item.updated ? cached : undefined;
    $('notification-title').textContent = 'Notification details';
    $('notification-open-app').disabled = !item || !preview;
    if (item) {
      const appName = preview?.appName || item.appName;
      const date = item.updated ? new Date(item.updated).toLocaleString([], {dateStyle:'medium', timeStyle:'short'}) : '';
      const body = preview?.detail || preview?.text;
      $('notification-detail-content').innerHTML = '<div class="notification-meta"><strong>' + esc(appName)
        + '</strong><time>' + esc(date) + '</time></div>' + (preview?.title ? '<h3>' + esc(preview.title) + '</h3>' : '')
        + '<p class="notification-full-message">' + esc(body || (preview ? 'The app provided no message text.' :
          $('notification-preview-status').textContent || 'Loading notification…')) + '</p>'
        + (preview?.subText && preview.subText !== body ? '<small>' + esc(preview.subText) + '</small>' : '');
    } else {
      $('notification-detail-content').textContent = 'This notification has changed or is no longer active.';
    }
    return;
  }
  $('notification-detail-content').replaceChildren();
  const focusedKey = document.activeElement?.dataset.notificationItem;
  $('notification-list').innerHTML = rows.map((item) => {
    const cached = previews.get(item.key);
    const preview = cached?.updated === item.updated ? cached : undefined;
    const time = item.updated ? new Date(item.updated).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
    const appName = preview?.appName || item.appName;
    const initials = appName.split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join('');
    return '<button type="button" class="notification-entry" data-notification-item="' + esc(item.key)
      + '" data-updated="' + item.updated + '" aria-controls="notification-detail">'
      + '<span class="notification-avatar" aria-hidden="true">' + esc(initials) + '</span><span class="notification-content">'
      + '<span class="notification-meta"><strong>' + esc(appName) + '</strong>'
      + (item.unread ? '<span class="notification-new">Unread</span>' : '')
      + (time ? '<time>' + esc(time) + '</time>' : '') + '</span>'
      + (preview?.title ? '<b>' + esc(preview.title) + '</b>' : '')
      + (preview?.text ? '<span class="notification-message">' + esc(preview.text) + '</span>' : '')
      + '</span>' + controlIcon('chevron-right') + '</button>';
  }).join('');
  if (focusedKey) $('notification-list').querySelector('[data-notification-item="' + CSS.escape(focusedKey) + '"]')?.focus({preventScroll:true});
  $('notification-previews').disabled = rows.length === 0;
  $('notification-read').disabled = !online || !feed?.unread;
}

function powerButtons(actions, serial) {
  return (actions || []).map(action => '<button type="button" class="button ' + (action === 'normal' ? 'primary' : action === 'off' ? 'danger' : 'secondary') + '" data-power="' + esc(action) + '"'
    + (serial ? ' data-loader="' + esc(serial) + '"' : '') + '>' + esc(state.powerLabels[action]) + '</button>').join('');
}

function renderList() {
  const connected = state.phones.filter((phone) => phone.connections.some((link) => link.state === 'device')).length;
  $('device-summary').textContent = connected + ' connected · ' + state.phones.filter((phone) => phone.saved).length + ' saved';
  const renderRow = (phone, index, kind) => {
    const link = phone.connections.find((item) => item.kind === kind);
    const available = link?.state === 'device';
    const status = link ? routes[kind] + (available ? '' : link.state === 'unauthorized' ? ' · approve debugging' : ' · ' + link.state) : deviceStatus(phone);
    return '<div class="device-choice"><button type="button" class="device-row" data-device="' + index + '" data-device-route="' + kind
      + '" aria-pressed="' + (phone.key === selected && transport === kind)
      + '">' + silhouette(phone) + '<span class="row-text"><strong>' + esc(nameOf(phone)) + '</strong><small>'
      + esc(status) + '</small></span><span class="dot ' + (available ? 'ready' : link ? 'warn' : '')
      + '" aria-hidden="true"></span></button><button type="button" class="device-bell icon-button" data-notifications="' + index
      + '" title="Device notifications"><span class="bell-glyph" aria-hidden="true"></span><span class="bell-badge" hidden></span></button></div>';
  };
  const rows = (kind) => state.phones.map((phone, index) => (kind
    ? phone.connections.some((link) => link.kind === kind) : !phone.connections.length) ? renderRow(phone, index, kind) : '').join('');
  const available = (state.nearbyWireless || []).map((service, index) => {
    if (service.connected) return '';
    const pairing = service.kind === 'adb-tls-pairing';
    return '<div class="session-row nearby-row"><div><strong>' + esc(service.title || (pairing ? 'Android pairing service' : 'Android device'))
      + '</strong><span>' + esc(service.address) + '</span></div><button type="button" class="link" data-nearby="' + index + '">'
      + (pairing ? 'Pair' : 'Connect') + '</button></div>';
  }).join('');
  const usb = rows('usb');
  let usbEmpty = '<p class="empty-side">No USB devices listed by ADB</p>';
  if (state.error) usbEmpty = '<p class="empty-side">USB scan failed. ' + esc(state.error) + '</p>';
  else if (state.usbModels?.length) {
    usbEmpty = '<p class="empty-side">macOS detects ' + esc(state.usbModels.join(', '))
      + ' over USB. ADB has no USB connection.</p>';
    if (!state.phones.some(phone => phone.connections.length) && !state.sessions.length) {
      usbEmpty += '<button type="button" class="link" id="restart-usb">Restart local ADB</button>';
    }
  }
  const boot = state.bootDevices;
  const toolHint = boot?.hasFastboot === false && !usb ? '<p class="empty-side">Install Android SDK Platform-Tools to detect devices in fastboot.</p>'
    : boot?.scanError ? '<p class="empty-side">Fastboot scan failed. ' + esc(boot.scanError) + '</p>' : '';
  const loaders = (boot?.fastboot || []).map(loader => '<div class="guide-card"><strong>' + esc(loader.mode + ' · ' + loader.serial)
    + '</strong><div class="action-row">' + powerButtons(loader.actions,loader.serial) + '</div></div>').join('');
  const passive = (boot?.usb || []).map(mode => '<p>' + esc(mode) + ' · USB detected. To exit, use the manufacturer’s restart procedure or restore tool.</p>').join('');
  const wireless = rows('wifi');
  const emulators = rows('emulator');
  const saved = rows('');
  $('device-list').innerHTML = '<section class="device-group"><h2>USB</h2>' + (usb || (loaders || passive ? '' : usbEmpty)) + loaders + passive + toolHint
    + '</section><section class="device-group"><div class="card-head"><h2>Wireless debugging</h2>'
    + '<button type="button" class="link" data-action="pair">Manage</button></div>'
    + (wireless || '') + available + (!wireless && !available ? '<p class="empty-side">No nearby devices advertising ADB</p>' : '')
    + '</section>' + (emulators ? '<section class="device-group"><h2>Emulators</h2>' + emulators + '</section>' : '')
    + (saved ? '<section class="device-group"><h2>Saved devices</h2>' + saved + '</section>' : '');
  updateNotificationView();
}

function renderSessions() {
  $('active-mirrors').hidden = state.sessions.length === 0;
  $('active-mirror-list').innerHTML = state.sessions.map((session, index) => {
    const phone = state.phones.find((item) => item.key === session.key);
    const status = session.finalizing ? 'Saving' : session.protectedScreen ? 'Use phone screen' : session.recording ? 'Recording' : session.state === 'opening' ? 'Opening' : 'Live';
    const label = phone ? nameOf(phone) : 'Android device';
    return '<div class="session-row"><button type="button" class="link" data-inspect-session="' + index + '"><strong>'
      + esc(label) + '</strong><span>' + esc(routes[session.kind] + ' · ' + status) + '</span></button>'
      + '<button type="button" class="icon-button" data-stop-session="' + index + '" aria-label="Stop ' + esc(label + ' ' + routes[session.kind])
      + '"' + (session.finalizing ? ' disabled' : '') + '>×</button></div>';
  }).join('');
}

function selectElement(label, key, values, disabled = false) {
  return '<label>' + label + '<select data-config="' + key + '"' + (disabled ? ' disabled' : '') + '>'
    + values.map(([value, title]) => '<option value="' + value + '"' + (String(config[key]) === value ? ' selected' : '') + '>'
      + title + '</option>').join('') + '</select></label>';
}

function renderInfo(phone, route) {
  const detailInfo = route?.state === 'device' && detailReport?.key === phone.key
    && detailReport.transport === route.transport ? detailReport.result : null;
  const date = (value) => value ? new Date(value).toLocaleString() : '—';
  const gib = (value) => value === undefined ? '' : (value / 1024 ** 2).toFixed(1) + ' GiB';
  const fields = [
    ['Product name', phone.title], ['Model code', phone.model], ['Brand', phone.retailBrand || phone.brand],
    ['Added', date(phone.addedAt)], ['Last used', date(phone.lastUsedAt)],
  ];
  if (detailInfo) fields.push(
    ['Manufacturer', detailInfo.manufacturer], ['Codename', detailInfo.codename],
    ['Android', [detailInfo.android, detailInfo.api && 'API ' + detailInfo.api].filter(Boolean).join(' · ')],
    ['Build', detailInfo.build], ['Security patch', detailInfo.security],
    ['Chipset', [detailInfo.socVendor, detailInfo.soc].filter(Boolean).join(' ') || detailInfo.board],
    ['CPU', [detailInfo.cpuCount && detailInfo.cpuCount + ' cores', detailInfo.architecture].filter(Boolean).join(' · ')],
    ['Android-visible RAM', gib(detailInfo.ramKiB)],
    ['Data partition', detailInfo.dataTotalKiB ? gib(detailInfo.dataFreeKiB) + ' free of ' + gib(detailInfo.dataTotalKiB) : ''],
    ['Display', [detailInfo.display?.replace('x', ' × '), detailInfo.density && detailInfo.density + ' dpi'].filter(Boolean).join(' · ')],
    ['Battery', [detailInfo.battery && detailInfo.battery + '%', detailInfo.temperature !== undefined && detailInfo.temperature + ' °C'].filter(Boolean).join(' · ')],
    ['Device serial', detailInfo.hardwareSerial || 'Unavailable'],
    ['IMEI', detailInfo.imeis?.join(' · ') || 'See About phone'],
    ['Current Wi‑Fi MAC', detailInfo.wifiMac ? detailInfo.wifiMac + (parseInt(detailInfo.wifiMac.slice(0, 2), 16) & 2 ? ' (locally assigned)' : '') : 'Unavailable over ADB'],
    ['Factory Wi‑Fi MAC', detailInfo.factoryWifiMac || 'See About phone'],
    ['Wi‑Fi frequency', detailInfo.frequency ? detailInfo.frequency + ' MHz' : ''],
    ['Wi‑Fi link rate', detailInfo.wifiSpeed ? detailInfo.wifiSpeed + ' Mb/s' : ''],
  );
  const credit = phone.attribution;
  return '<details class="device-info"' + (expandedInfo ? ' open' : '') + '><summary>Device information</summary><dl class="facts">'
    + fields.filter(([, value]) => value).map(([key, value]) => '<dt>' + esc(key) + '</dt><dd>' + esc(value) + '</dd>').join('')
    + '</dl><div class="action-row"><button type="button" class="link" data-action="info"'
    + (!route || route.state !== 'device' ? ' disabled' : '') + '>Read device details</button><button type="button" class="link" data-key="about"'
    + (!route || route.state !== 'device' ? ' disabled' : '') + '>Find identifiers in About phone ↗</button></div>'
    + '<div class="action-row photo-actions">'
    + (phone.catalogPhoto && !phone.photo ? '<button type="button" class="link" data-action="productPhoto">Find a model photo</button>' : '')
    + '<button type="button" class="link" data-action="localPhoto">Choose a device photo</button></div>'
    + (credit ? '<p class="capture-note">Device image by ' + esc(credit.author || 'Wikimedia Commons') + ' · '
      + '<button type="button" class="link" data-action="imageLicense">' + esc(credit.license) + '</button> · '
      + '<button type="button" class="link" data-action="imageSource">Source ↗</button></p>' : '') + '</details>';
}

function controlsFor(key) {
  try {
    const selected = JSON.parse(localStorage.getItem('controls:' + key));
    if (Array.isArray(selected)) return state.controlLibrary.filter((control) => selected.includes(control.id));
  } catch { /* Use standard buttons if local storage is unavailable. */ }
  return state.controlLibrary.filter((control) => control.standard);
}

function editControls(key) {
  controlsTarget = key;
  const selected = new Set(controlsFor(key).map(({ id }) => id));
  const groups = Map.groupBy(state.controlLibrary, ({ group }) => group);
  $('controls-library').innerHTML = [...groups].map(([group, controls]) =>
    '<fieldset><legend>' + esc(group) + '</legend>' + controls.map(({ id, label, icon, standard }) =>
      '<label class="checkbox"><input type="checkbox" value="' + esc(id) + '" data-standard="' + standard + '"'
      + (selected.has(id) ? ' checked' : '') + '>' + controlIcon(icon) + esc(label) + '</label>'
    ).join('') + '</fieldset>').join('');
  $('controls-dialog').showModal();
}

function settingsForm() {
  const saved = state.settings;
  if (!saved) return;
  const choices = (label, key, items) => '<label>' + label + '<select name="' + key + '">'
    + items.map(([value, title]) => '<option value="' + value + '"' + (saved[key] === value ? ' selected' : '') + '>' + title + '</option>').join('')
    + '</select></label>';
  const check = (label, key) => '<label class="checkbox"><input name="' + key + '" type="checkbox"'
    + (saved[key] ? ' checked' : '') + '> ' + label + '</label>';
  $('settings-form').innerHTML =
    '<section class="guide-card settings-presets"><div><h2>Quick presets</h2><p>Fill the form for your workflow, then save.</p></div><div class="action-row"><button type="button" class="button secondary" data-preset="balanced">Balanced</button><button type="button" class="button secondary" data-preset="compact">Low bandwidth</button><button type="button" class="button secondary" data-preset="quality">High quality</button><button type="button" class="button secondary" id="gaming-settings">Gaming</button></div></section>'
    + '<section class="guide-card"><h2>Display and power</h2>'
    + check('Keep Android display awake during a mirror', 'keepActive')
    + check('Turn off the phone display when mirroring starts', 'screenOff')
    + check('Show physical touches on the phone', 'showTouches')
    + check('Open mirrors in fullscreen', 'fullscreen')
    + '<p>Keep awake prevents idle sleep in Mirror &amp; Control over USB or Wi‑Fi. Choose screen-off mirroring if you want the physical screen dark.</p></section>'
    + '<section class="guide-card"><h2>Video quality</h2><div class="options">'
    + choices('Resolution limit', 'size', videoSizes)
    + choices('Frame rate limit', 'fps', [['0', 'Automatic'], ...[30, 60, 90, 120].map((n) => [String(n), n + ' fps'])])
    + choices('Video codec', 'codec', [['h264', 'H.264'], ['h265', 'H.265 (HEVC)'], ['av1', 'AV1']])
    + choices('Video bitrate', 'bitRate', [2, 4, 8, 12, 16, 24].map((n) => [String(n), n + ' Mb/s']))
    + choices('Video decoding', 'decoder', [['auto', 'Automatic (prefer hardware)'], ['hardware', 'Hardware acceleration'], ['software', 'Software decoding']])
    + '</div>'
    + '<p>Available codecs and frame rates depend on the phone encoder.</p></section>'
    + '<section class="guide-card"><h2>Input and clipboard</h2><div class="options">'
    + choices('Keyboard', 'keyboard', keyboardModes)
    + choices('Mouse', 'mouse', [['default', 'Direct pointer'], ['touch', 'Touch gestures (ignore hover)'], ['physical', 'Physical mouse (UHID)']])
    + choices('Right-click in mirror', 'rightClick', [['auto', 'Mouse mode default'], ['forward', 'Send right-click to Android'], ['back', 'Back'], ['home', 'Home'], ['panels', 'Notifications · double-right-click for Quick Settings']])
    + '</div><p>Double-click or double-tap your trackpad to send two taps. Hold for a long press, or drag to swipe. Use a secondary click (usually two fingers on a trackpad) for the right-click action.</p>' + check('Forward connected gamepads', 'gamepad') + check('Sync clipboard with Android', 'clipboard')
    + '<p>Use physical keyboard and mouse for Android games with native input. Alt, Super, or Command releases a captured pointer.</p></section>'
    + '<section class="guide-card"><h2>Remote support</h2>' + choices('Default connection method','remoteProtocol',[['rustdesk','Device ID (RustDesk)'],['rdp','Remote Desktop (RDP)'],['vnc','Screen Sharing (VNC)']])
    + '<p>Manage your one-time password, approval prompts and session permissions in the RustDesk host.</p><button type="button" class="button secondary" data-support-host>Open host settings</button></section>'
    + '<section class="guide-card"><h2>Connection recovery</h2>' + check('Retry unexpected drops', 'retry')
    + check('Set up wireless debugging when an authorized phone connects by USB', 'autoWirelessOnUsb')
    + check('Fall back from USB to Wi‑Fi', 'fallback') + '<p>Android 11+ may ask you to approve this Wi-Fi network or pair this computer. Wi-Fi fallback uses an authorized wireless connection.</p></section>'
    + '<section class="guide-card"><h2>Group wall defaults</h2><div class="options">'
    + choices('Stream quality','wallQuality',[['compact','Compact · 480p / 10 fps'],['balanced','Balanced · 720p / 20 fps'],['detailed','Detailed · 1080p / 30 fps']])
    + choices('Columns','wallColumns',[['0','Auto'],...['2','3','4','6','8'].map(n=>[n,n])])
    + '</div>' + check('Sync touch to the selected group','wallSync') + check('Shift + double-click a live tile for full screen', 'wallZoomGesture') + '<p>These defaults apply when the wall is idle. Each tile can be controlled individually when sync is off.</p></section>'
    + '<section class="guide-card"><h2>Call capture defaults</h2><div class="options">'
    + choices('Capture mode','callMode',[['video','Screen + audio'],['audio','Audio only']]) + '</div>'
    + check('Also copy finished calls to the source phone','callCopyToPhone')
    + '<p>Choose the call audio source in Call capture. Capture support varies by Android version and app.</p></section>'
    + '<div class="settings-save action-row"><span id="settings-status" role="status">Saved defaults</span><button class="button primary" type="submit">Save settings</button>'
    + '<button class="button secondary" id="restore-settings" type="button">Restore defaults</button></div>';

}

function launchOptions(locked) {
  const disabled = locked ? ' disabled' : '';
  const input = (label, option, placeholder) => '<label>' + label + '<input data-advanced="' + option + '" value="'
    + esc(advanced[option]) + '" placeholder="' + placeholder + '"' + disabled + '></label>';
  return '<details id="advanced-capture"' + (expandedAdvanced ? ' open' : '') + '><summary>Advanced capture</summary>'
    + '<div class="options">' + input('Virtual display size', 'virtualDisplay', '720x1280')
    + input('App package on virtual display', 'startApp', 'org.videolan.vlc')
    + '<label class="checkbox"><input type="checkbox" data-advanced="flex"' + (advanced.flex ? ' checked' : '') + disabled
    + '> Resize virtual display with window</label>'
    + (state.platform === 'linux' ? input('V4L2 loopback output', 'webcam', '/dev/video2') : '')
    + '</div><p>Enter a size to create a separate display. Flex mode needs Mirror &amp; Control.</p></details>';
}

function controlIcon(name) {
  return '<svg class="control-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
    + '<use href="control-icons.svg#' + esc(name) + '"></use></svg>';
}

function controlButton(control, disabled, group = false) {
  const { id, icon, label } = control;
  const { phone } = current();
  const status = group ? undefined : controlStates.get(phone.key);
  const pressed = id === 'mute' ? status?.muted : ['notifications', 'quickSettings'].includes(id) ? status?.shade : undefined;
  return '<button type="button" class="button secondary" data-' + (group ? 'group-key' : 'key') + '="' + esc(id) + '"' + disabled
    + (pressed !== undefined && pressed !== null ? ' aria-pressed="' + pressed + '"' : '')
    + '>' + controlIcon(icon) + '<span>' + esc(label) + '</span>' + '</button>';
}

function updateControlHighlights() {
  const { phone, route } = current();
  const status = controlStates.get(phone?.key);
  $('android-nav').hidden = currentPage !== 'devices' || !phone;
  for (const button of $('android-nav').querySelectorAll('button')) button.disabled = route?.state !== 'device';
  for (const name of ['mute', 'notifications', 'quickSettings']) {
    const pressed = name === 'mute' ? status?.muted : status?.shade;
    for (const button of document.querySelectorAll('[data-key="' + name + '"]')) {
      if (pressed === undefined || pressed === null) button.removeAttribute('aria-pressed');
      else button.setAttribute('aria-pressed', String(pressed));
    }
  }
}

async function refreshControls() {
  const { phone, route } = current();
  if (controlCheck || route?.state !== 'device' || currentPage !== 'devices' || document.hidden) return;
  const lastShadeClick = controlStates.get(phone.key)?.shadeChangedAt || 0;
  controlCheck = window.omni.controlState(phone.key, route.kind);
  try {
    const result = await controlCheck;
    if (result.ok) {
      const previous = controlStates.get(phone.key) || {};
      const settled = Date.now() - lastShadeClick > 450 && lastShadeClick === (previous.shadeChangedAt || 0);
      controlStates.set(phone.key, { ...previous, muted: result.result.muted,
        shade: settled ? result.result.shade ?? previous.shade : previous.shade });
      updateControlHighlights();
    }
  } catch { /* The selected connection might have closed. */ }
  finally { controlCheck = undefined; }
}

function renderShortcuts(disabled) {
  const catalog = new Map(state.controlLibrary.map((control) => [control.id, control]));
  const tiles = deviceTiles.get(current().phone?.key);
  const customTiles = tiles?.map((component, index) => {
    const service = component.split(/[/.]/).pop();
    const label = service.replace(/(?:Qs)?Tile(?:Service)?$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2');
    return '<button type="button" class="button secondary" data-tile="' + index + '" title="' + esc(component) + '"'
      + disabled + '>' + esc(label || service) + '</button>';
  }).join('') || '';
  return '<section class="card"><div class="card-head"><h2>Quick Settings</h2></div>'
    + Object.entries(nativeShortcuts).map(([group, buttons]) => '<h3 class="shortcut-group">' + group + '</h3><div class="pad">'
      + buttons.map((id) => catalog.get(id)).filter(Boolean).map((control) => controlButton(control, disabled)).join('')
      + '</div>').join('')
    + '<div class="action-row device-tools"><button type="button" class="button secondary" data-key="quickSettings"'
    + disabled + '>Open Android tiles</button><button type="button" class="link" data-action="loadTiles"' + disabled
    + '>Load pinned app tiles</button></div>'
    + (customTiles ? '<h3 class="shortcut-group">Pinned app tiles</h3><div class="pad">' + customTiles + '</div>'
      : tiles ? '<p class="capture-note">No app tiles are pinned for this Android user.</p>' : '')
    + '<p class="capture-note">Open Android tiles for device-specific and installed app shortcuts such as Flashlight, Camera access, and Quick Share.</p></section>';
}

function showVirtualInput(type, phone, route) {
  if (route?.state !== 'device') return;
  virtualTarget = { key: phone.key, kind: route.kind, type };
  virtualShift = false;
  const dial = type === 'dial';
  $('virtual-title').textContent = dial ? 'Phone dial pad' : 'Virtual keyboard';
  $('virtual-hint').textContent = dial ? 'Enter a number, then open the phone’s dialer to review it.'
    : 'Focus a text field on Android, then send the text. The built-in keypad supports ASCII.';
  $('virtual-field-label').firstChild.textContent = dial ? 'Phone number ' : 'Text ';
  $('virtual-field').value = '';
  $('virtual-field').inputMode = dial ? 'tel' : 'text';
  $('virtual-field').maxLength = dial ? 45 : 256;
  $('virtual-submit').textContent = dial ? 'Open in dialer' : 'Send text';
  renderVirtualKeys();
  $('virtual-dialog').showModal();
}

function renderVirtualKeys() {
  const dial = virtualTarget.type === 'dial';
  const rows = dial ? ['123', '456', '789', '*0#', '+']
    : ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '.,!?@-_'];
  const key = (value, label) => '<button type="button" class="button secondary" data-virtual="' + esc(value)
    + '">' + esc(label ?? value) + '</button>';
  $('virtual-keys').className = dial ? 'virtual-keys dial-keys' : 'virtual-keys';
  $('virtual-keys').innerHTML = rows.map((row) => '<div>' + [...row].map((letter) => key(virtualShift ? letter.toUpperCase() : letter)).join('') + '</div>').join('')
    + '<div>' + (dial ? '' : key('shift', virtualShift ? 'Lowercase' : 'Shift') + key(' ', 'Space')) + key('erase', '⌫ Clear last') + '</div>';
}

function otgButton() {
  return '<button type="button" class="button secondary" data-action="' + (state.otg ? 'stopOtg' : 'otg') + '">'
    + controlIcon('usb') + (state.otg ? 'Stop USB input' : 'USB input without debugging') + '</button>';
}

function renderDetail() {
  const focusedOption = document.activeElement?.dataset.config;
  const advancedField = document.activeElement?.dataset.advanced;
  const { phone, route, active } = current();
  if (!phone) {
    $('device-detail').innerHTML = '<div class="empty"><img class="empty-mark" src="omnicast.png" alt=""><h1>Connect an Android device</h1>'
      + '<p>Use a USB data cable, or pair an Android 11+ phone over Wi‑Fi. Turn on debugging on the phone to start.</p>'
      + '<div class="action-row"><button type="button" class="button primary" data-page="setup">Open setup guide</button>'
      + '<button type="button" class="button secondary" data-action="pair">Connect over Wi‑Fi</button>' + otgButton() + '</div></div>';
    updateControlHighlights();
    return;
  }
  const ready = route?.state === 'device';
  const disabled = ready ? '' : ' disabled';
  const lock = Boolean(active);
  const canStart = ready && !lock && !pendingSessions.has(phone.key + '|' + route.kind) ? '' : ' disabled';
  const total = state.sessions.filter((item) => item.key === phone.key);
  const connections = phone.connections.map((item) => '<option value="' + item.kind + '"' + (item.kind === transport ? ' selected' : '') + '>'
    + esc(routes[item.kind] || item.kind) + (item.state === 'device' ? '' : ' · ' + esc(item.state)) + '</option>').join('');
  const usbRoute = phone.connections.find(link => link.kind === 'usb' && link.state === 'device');
  const assisted = usbRoute && state.usbWireless?.find(item => item.key === phone.key && item.transport === usbRoute.transport);
  const wirelessHint = usbRoute ? '<div class="usb-wifi-shortcut"><button type="button" class="link" data-action="usbWireless">Set up Wi-Fi over USB</button>'
    + (assisted?.connected ? '<span>Wi-Fi connected</span>' : assisted?.address ? '<span>TLS connect · ' + esc(assisted.address) + '</span>' : '')
    + '</div>' : '';
  const routeSelect = connections ? '<label>Connection <select id="route">' + connections + '</select></label>' : '<p>Reconnect this saved device to open a mirror.</p>';
  let live = total.map((item) => '<button type="button" class="chip active" data-route="' + esc(item.kind) + '">'
    + esc(routes[item.kind]) + ' · ' + (item.finalizing ? 'Finishing' : item.recording ? 'Recording' : 'Live') + '</button>').join('');
  if (active?.externalDisplay) live += '<span class="chip active">' + esc(active.externalDisplay) + '</span>';
  if (active?.recording) live += '<span class="chip record">● Recording</span>';
  if (active?.micActive) live += '<span class="chip capture">● Mic active</span>';
  if (active?.cameraActive) live += '<span class="chip capture">● Camera active</span>';
  if (active?.keepActive) live += '<span class="chip active">Keep awake</span>';
  const handoff = active?.screenSampleId ? '<div id="native-screen-hint" hidden><p role="status"></p>'
    + '<button type="button" class="button secondary" data-action="talkBack">Listen with TalkBack</button></div>' : '';
  const accessHint = route?.state === 'unauthorized'
    ? '<p class="capture-note">Unlock the phone and tap <strong>Allow USB debugging</strong>. <button type="button" class="link" data-page="setup">Setup guide ↗</button></p>' : '';
  const audioItems = [['off', 'Muted'], ['output', 'Phone media sound'], ['mic', 'Phone microphone']];
  audioItems.push(['both', 'Media + mic (recording)']);
  const connectionHint = transport === 'wifi' ? '<p class="capture-note">Changing Wi‑Fi on the phone can close this connection.</p>' : '';
  const xiaomiInput = ready && phone.brand === 'Xiaomi' ? '<p class="capture-note">If MIUI blocks the phone buttons, open Developer options, enable <strong>USB debugging (Security settings)</strong>, then restart the phone and reconnect. <button class="link" type="button" data-key="developer">Open Developer options ↗</button></p>' : '';

  $('device-detail').innerHTML = '<div class="detail-top"><div class="detail-id">' + silhouette(phone, true) + '<div>' + brandMark(phone) + '<h1>' + esc(nameOf(phone))
    + '</h1><p>' + esc(phone.model + ' · ' + deviceStatus(phone)) + '</p></div></div><div class="toolbar">'
    + (phone.catalogPhoto && !phone.photo ? '<button type="button" class="link" data-action="productPhoto">Load product photo</button>' : '')
    + (phone.canSave ? '<button type="button" class="button secondary" data-action="save">' + (phone.saved ? 'Edit saved device' : 'Save device') + '</button>' : '')
    + (phone.saved ? '<button type="button" class="link" data-action="forget">Forget</button>' : '') + '</div></div>'
    + '<section class="card power-card"><h2>Power &amp; boot modes</h2>'
    + '<div class="action-row">' + powerButtons(route?.powerActions.filter(action => ['wake','off','restart','normal'].includes(action))) + '</div>'
    + (route?.powerActions.some(action => ['safeMenu','recovery','loader','fastbootd'].includes(action))
      ? '<h3>Boot options</h3><div class="action-row">' + powerButtons(route.powerActions.filter(action => ['safeMenu','recovery','loader','fastbootd'].includes(action))) + '</div>' : '')
    + (route?.state === 'recovery' || route?.state === 'sideload' ? '<p>If Android declines the command, select <strong>Reboot system now</strong> in recovery. Exit sideload first if required.</p>' : '')
    + '<details><summary>Power on or force restart with buttons</summary><p>' + (phone.title === 'AQUOS R7'
      ? 'Hold Power until SHARP appears. If the R7 is frozen, hold Power and Volume Up for at least 8 seconds to turn it off, then hold Power to start it.'
      : 'Hold the device’s physical power button to start it. A forced hardware restart uses the manufacturer’s button combination.')
    + '</p></details>' + (state.bootDevices?.hasFastboot === false ? '<p>Install Android SDK Platform-Tools on this computer for fastboot detection and control.</p>' : '')
    + '</section>'
    + '<section class="card"><div class="card-head"><h2>Mirror &amp; record</h2><div id="live-badges" class="toolbar">' + live + '</div></div>'
    + handoff + accessHint + '<div class="options">' + routeSelect
    + selectElement('Picture', 'source', [['screen', 'Phone screen'], ['back', 'Rear camera'], ['front', 'Front camera']], lock)
    + selectElement('Sound', 'audio', audioItems, lock)
    + selectElement('Resolution limit', 'size', videoSizes, lock)
    + selectElement('Keyboard input', 'keyboard', keyboardModes, lock)
    + '</div>'
    + (active?.physicalFallback ? '<p class="capture-note">Physical mouse and keyboard are active because MIUI blocked standard input. Press Alt or Command to release the pointer.</p>' : '')
    + (config.audio === 'both' && !state.canMix ? '<p class="capture-note">Install FFmpeg and reopen OmniCast to mix phone media and microphone.</p>' : '')
    + (config.audio === 'mic' || config.audio === 'both' || config.source !== 'screen' ? '<p class="capture-note">Starting this session will use the selected phone microphone or camera.</p>' : '')
    + '<div class="action-row">'
    + (active
      ? '<button type="button" class="button danger" data-action="stop"' + (active.finalizing ? ' disabled' : '') + '>'
        + (active.finalizing ? 'Saving recording…' : active.recording ? 'Stop &amp; save' : 'Stop mirror') + '</button>'
      : '<button type="button" class="button primary" data-action="mirror"' + canStart + '>Mirror &amp; Control</button>'
        + '<button type="button" class="button secondary" data-action="view"' + canStart + '>View only</button>'
        + '<button type="button" class="button secondary" data-action="record"' + canStart + '>Record video</button>'
        + '<button type="button" class="button secondary" data-action="recordAudio"' + canStart + '>Record audio</button>')
    + '<button type="button" class="button secondary" data-page="calls">Call capture &amp; library</button>'
    + '<button type="button" class="button secondary" data-key="clearRecents" title="Clear visible recent apps on this phone"' + disabled + '>Close all apps</button>'
    + '<button type="button" class="button secondary" data-action="externalDisplay"' + disabled + '>External display</button>'
    + '<button type="button" class="link" data-action="checkDisplay"' + disabled + '>Check screen</button>'
    + '<button type="button" class="button secondary" data-action="talkBack"' + disabled + '>Start TalkBack</button>'
    + '</div>' + launchOptions(lock) + '<div class="options recording-options">'
    + '<label class="checkbox"><input type="checkbox" data-config="retry"' + (config.retry ? ' checked' : '') + '> Retry unexpected drops</label>'
    + '<label class="checkbox"><input type="checkbox" data-config="fallback"' + (config.fallback ? ' checked' : '') + '> Fall back from USB to Wi‑Fi</label></div>'
    + wirelessHint + '<p id="transfer">' + esc(rateText(active)) + '</p></section>'
    + '<section class="card phone-controls"><div class="card-head"><h2>Phone controls</h2><button class="link" type="button" data-action="customize">' + controlIcon('list-filter') + 'Customize controls</button></div>' + connectionHint + xiaomiInput
    + '<div class="pad">' + controlsFor(phone.key).map((control) => controlButton(control, disabled)).join('') + '</div>'
    + '<div class="action-row device-tools"><button type="button" class="button secondary" data-action="keyboard"' + disabled + '>' + controlIcon('keyboard') + 'Virtual keyboard</button>'
    + '<button type="button" class="button secondary" data-action="dial"' + disabled + '>' + controlIcon('grip') + 'Dial pad</button>'
    + '<button type="button" class="button secondary" data-page="adb-tools">' + controlIcon('square-terminal') + 'ADB tools</button>' + otgButton() + '</div>'
    + renderInfo(phone, route) + '</section><section class="card" id="file-drop"><div class="card-head"><h2>Files &amp; backup</h2></div>'
    + '<p class="capture-note">Drop files here to send them to Downloads, or back up shared folders to this computer.</p><div class="action-row">'
    + '<button type="button" class="button secondary" data-action="backup"' + (state.transfers?.includes(phone.key) ? ' disabled' : disabled) + '>Back up folders</button>'
    + '<button type="button" class="button secondary" data-action="sendFiles"' + (state.transfers?.includes(phone.key) ? ' disabled' : disabled) + '>Send files to phone</button>'
    + (state.lastBackups?.includes(phone.key) ? '<button type="button" class="link" data-action="revealBackup">Show backup</button>' : '') + '</div>'
    + (state.transfers?.includes(phone.key) ? '<p class="capture-note" role="status">Transferring files…</p>' : '') + '</section>' + renderShortcuts(disabled);
  updateControlHighlights();
  paintNativeHint();
  $('advanced-capture')?.addEventListener('toggle', (event) => { expandedAdvanced = event.target.open; });
  const info = $('device-detail').querySelector('.device-info');
  info?.addEventListener('toggle', () => { expandedInfo = info.open; });
  if (focusedOption) $('device-detail').querySelector('[data-config="' + focusedOption + '"]')?.focus({ preventScroll: true });
  if (advancedField) $('device-detail').querySelector('[data-advanced="' + advancedField + '"]')?.focus({ preventScroll: true });
}

function rateText(session) {
  if (!session) return 'Transfer rate appears when mirroring starts.';
  if (session.state === 'opening') return 'Opening the mirror…';
  const format = (bits) => bits >= 1e6 ? (bits / 1e6).toFixed(2) + ' Mb/s' : (bits / 1e3).toFixed(1) + ' kb/s';
  return routes[session.kind] + ' transfer · ↓ ' + format(session.down) + ' · ↑ ' + format(session.up);
}

function renderLogs() {
  $('log-list').innerHTML = state.events.length ? state.events.map((event) => '<div class="log-row'
    + (event.type === 'Error' ? ' error' : '') + '"><time>' + esc(new Date(event.time).toLocaleTimeString())
    + '</time><b>' + esc(event.type) + '</b><span>' + esc(event.message) + '</span></div>').join('')
    : '<p class="log-empty">Connection events will appear here.</p>';
}

let nativeGroupStamp;
function renderNativeGroupHandoff() {
  const groupHandoff = $('group-native-handoff');
  const group = state.groupMirror;
  const targets = (group?.keys || []).flatMap(key => {
    const route = group.routes?.[key];
    if (!route || state.nativeDisplayReports?.[key]?.status !== 'protected' || !displayRouteMatches({ key, ...route })) return [];
    return [{ key, ...route, label: nameOf(state.phones.find(item => item.key === key)) }];
  });
  const stamp = JSON.stringify([group?.id, targets]);
  if (stamp === nativeGroupStamp) return;
  nativeGroupStamp = stamp;
  groupHandoff.hidden = !targets.length;
  groupHandoff.replaceChildren();
  if (!targets.length) return;
  groupHandoff.append('Android protects these screens. Choose a phone to listen with TalkBack. ');
  for (const target of targets) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button secondary';
    button.textContent = 'TalkBack · ' + target.label;
    button.onclick = () => {
      if (state.groupMirror?.id === group.id && displayRouteMatches(target)) showTalkBack(target.key, target.kind);
    };
    groupHandoff.append(button);
  }
}

function applyState(next) {
  state = { ...state, ...next };
  renderNativeGroupHandoff();
  if (displayTarget && !displayRouteMatches(displayTarget)) {
    displayTarget = undefined;
    finishDisplayCheck('The phone disconnected. Reopen Check screen after it reconnects.');
  }
  ensureSelection();
  const nextSettings = JSON.stringify(state.settings);
  if (nextSettings !== previousSettings) {
    previousSettings = nextSettings;
    Object.assign(config, state.settings);
    settingsForm();
  }
  const usbBadges = state.usbWireless?.map(({key, transport, address, connected}) => [key, transport, address, connected]);
  const shape = JSON.stringify([state.phones, state.bootDevices, usbBadges, state.sessions.map(({ down, up, ...item }) => item), state.canMix, state.settings,
    state.error, state.usbModels, state.otg, state.controlLibrary, state.nearbyWireless, state.transfers, state.lastBackups]);
  if (shape !== stateShape) {
    stateShape = shape;
    renderList();
    renderSessions();
    renderDetail();
  } else if ($('transfer')) $('transfer').textContent = rateText(current().active);
  $('footer-status').textContent = state.error || (state.sessions.length
    ? state.sessions.length + (state.sessions.length === 1 ? ' session open' : ' sessions open')
    : 'Ready · USB and local Wi‑Fi');
  $('recording').hidden = !state.lastRecording;
  renderLogs();
  updateNotificationView();
  document.dispatchEvent(new Event('omni-selection'));
}

for (const button of document.querySelectorAll('[data-donate-open]')) {
  button.addEventListener('click', () => document.getElementById('donation-dialog').showModal());
}
document.getElementById('donation-about').addEventListener('click', () => {
  document.getElementById('donation-dialog').close();
  setPage('settings');
  const title = document.getElementById('about-app-title');
  title.scrollIntoView({block:'start'});
  title.focus({preventScroll:true});
});

function setPage(page) {
  currentPage = page;
  updateControlHighlights();
  document.dispatchEvent(new Event('omni-selection'));
  for (const item of document.querySelectorAll('main.page')) item.hidden = item.id !== page;
  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.page === page) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
}

function setTransport(kind) {
  transport = kind;
  detailReport = null;
  renderList();
  renderDetail();
  document.dispatchEvent(new Event('omni-selection'));
}

async function launch(action) {
  const { phone, route } = current();
  if (!phone || route?.state !== 'device') return;
  const id = phone.key + '|' + route.kind;
  if (pendingSessions.has(id)) return;
  pendingSessions.add(id);
  renderDetail();
  const record = action === 'record' ? 'video' : action === 'recordAudio' ? 'audio' : '';
  const special = record === 'audio' ? {} : config.source !== 'screen' ? { webcam: advanced.webcam } : advanced;
  await invoke(window.omni.start(phone.key, route.kind, { ...config, ...special, record, viewOnly: action === 'view' }));
  pendingSessions.delete(id);
  renderDetail();
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  if (button.dataset.page) return setPage(button.dataset.page);
  if (button.dataset.close) return $(button.dataset.close).close();
  if (button.dataset.notifications !== undefined) {
    const phone = state.phones[Number(button.dataset.notifications)];
    if (phone) showDeviceNotifications(phone);
    return;
  }
  if (button.dataset.stopSession !== undefined) {
    const session = state.sessions[Number(button.dataset.stopSession)];
    if (session) await invoke(window.omni.stop(session.key, session.kind));
    return;
  }
  if (button.dataset.inspectSession !== undefined) {
    const session = state.sessions[Number(button.dataset.inspectSession)];
    if (session) {
      selected = session.key;
      localStorage.setItem('selected', selected);
      setTransport(session.kind);
      renderList();
    }
    return;
  }
  if (button.dataset.device !== undefined) {
    const phone = state.phones[Number(button.dataset.device)];
    selected = phone.key;
    localStorage.setItem('selected', selected);
    transport = button.dataset.deviceRoute || '';
    detailReport = null;
    expandedInfo = false;
    ensureSelection();
    document.dispatchEvent(new Event('omni-selection'));
    renderList();
    renderDetail();
    return;
  }
  if (button.dataset.virtual !== undefined) {
    const key = button.dataset.virtual;
    const field = $('virtual-field');
    if (key === 'shift') {
      virtualShift = !virtualShift;
      renderVirtualKeys();
    } else {
      const start = field.selectionStart ?? field.value.length;
      const end = field.selectionEnd ?? start;
      if (key === 'erase') field.setRangeText('', start === end ? Math.max(0, start - 1) : start, end, 'end');
      else if (field.value.length - (end - start) < field.maxLength) field.setRangeText(key, start, end, 'end');
      field.focus();
    }
    return;
  }
  if (button.dataset.route) return setTransport(button.dataset.route);
  if (button.dataset.action === 'usbWireless') {
    openUsbWireless(current().phone?.key);
    return;
  }
  if (button.dataset.nearby !== undefined) {
    const service = state.nearbyWireless?.[Number(button.dataset.nearby)];
    if (!service) return;
    openUsbWireless(current().phone?.key);
    selectWirelessMethod(service.kind === 'adb-tls-pairing' ? 'pair' : 'connect', service.address);
    return;
  }
  if (button.id === 'wireless' || button.dataset.action === 'pair') {
    openUsbWireless(current().phone?.key);
    return;
  }
  if (button.id === 'gaming-settings') {
    const fields = $('settings-form').elements;
    fields.fps.value = '60';
    fields.codec.value = 'h264';
    fields.bitRate.value = '8';
    fields.keyboard.value = 'physical';
    fields.mouse.value = 'physical';
    fields.gamepad.checked = true;
    fields.keepActive.checked = true;
    fields.screenOff.checked = false;
    $('settings-status').textContent = 'Gaming preset filled · save to apply';
    showNotice('Gaming defaults filled in. Click Save settings to apply them.');
    return;
  }
  if (button.id === 'restore-settings') {
    const result = await invoke(window.omni.settings({}));
    if (result) {
      Object.assign(config, result.result);
      settingsForm();
      renderDetail();
      showNotice('Default settings restored.');
    }
    return;
  }
  if (['controls-all', 'controls-clear', 'controls-default'].includes(button.id)) {
    for (const input of $('controls-library').querySelectorAll('input')) {
      input.checked = button.id === 'controls-all' || (button.id === 'controls-default' && input.dataset.standard === 'true');
    }
    return;
  }
  if (button.id === 'restart-usb') {
    button.disabled = true;
    try {
      const reply = await invoke(window.omni.restartUsb());
      if (reply) applyState(reply.result);
    } finally { button.disabled = false; }
    return;
  }
  if (button.id === 'refresh') {
    void window.omni.wirelessScan();
    const result = await invoke(window.omni.state());
    if (result) applyState(result.result);
    return;
  }
  if (button.id === 'recording') return invoke(window.omni.reveal());
  const { phone, route } = current();
  if (button.dataset.power) {
    const loader = state.bootDevices?.fastboot.find(link => link.serial === button.dataset.loader);
    if (button.hasAttribute('data-loader') && !loader) return;
    if (!loader && !route) return;
    const args = loader ? [loader.serial,'fastboot',loader.serial,loader.mode] : [phone.key,route.kind,route.transport,route.state];
    if (button.dataset.power === 'safeMenu') {
      const r7 = phone?.model === 'A202SH' || phone?.title === 'AQUOS R7';
      const help = $('safe-mode-help');
      $('safe-mode-steps').textContent = r7
        ? 'On the R7, press Power and Volume Up together, then touch and hold Power off and tap OK. Safe mode turns on airplane mode. After restarting normally, you may need to turn airplane mode off.'
        : 'Open the device’s power menu, then touch and hold Power off. If a safe mode prompt appears, confirm on the device. Steps vary by manufacturer.';
      $('safe-mode-menu').hidden = !r7;
      $('safe-mode-menu').onclick = async () => {
        if (await invoke(window.omni.powerAction(...args,'safeMenu'))) showNotice('On the R7, touch and hold Power off and tap OK.');
      };
      help.showModal();
      return;
    }
    button.disabled = true;
    try {
      const response = await invoke(window.omni.powerAction(...args,button.dataset.power));
      if (response?.result) showNotice('Device command sent. Watch the device list for its next state.');
    } finally { button.disabled = false; }
    return;
  }
  const action = button.dataset.action;
  if (action === 'externalDisplay' && phone && route) return showExternalDisplay(phone, route);
  if (action === 'checkDisplay' && phone && route) return showDisplayCheck(phone.key, route.kind);
  if (action === 'talkBack' && phone && route?.state === 'device') return showTalkBack(phone.key, route.kind);
  if (action === 'otg') return invoke(window.omni.otg(phone?.key));
  if (action === 'stopOtg') return invoke(window.omni.stopOtg());
  if (!phone) return;
  if (action === 'loadTiles' && route?.state === 'device') {
    const result = await invoke(window.omni.quickTiles(phone.key, route.kind));
    if (result) {
      deviceTiles.set(phone.key, result.result);
      if (current().phone?.key === phone.key) renderDetail();
    }
    return;
  }
  if (button.dataset.tile !== undefined && route?.state === 'device') {
    const component = deviceTiles.get(phone.key)?.[Number(button.dataset.tile)];
    if (component) await invoke(window.omni.clickQuickTile(phone.key, route.kind, component));
    return;
  }
  if (action === 'customize') return editControls(phone.key);
  if (action === 'keyboard' || action === 'dial') return showVirtualInput(action === 'dial' ? 'dial' : 'text', phone, route);
  if (button.dataset.key && route) {
    const previous = controlStates.get(phone.key) || {};
    const result = await invoke(window.omni.control(phone.key, route.kind, button.dataset.key, previous.shade));
    if (button.dataset.key === 'clearRecents' && result) showNotice('Recent apps cleared on ' + nameOf(phone) + '.');
    if (result?.result?.muted !== undefined) {
      controlStates.set(phone.key, { ...controlStates.get(phone.key), muted: result.result.muted });
    }
    if (result?.result?.shade !== undefined) {
      controlStates.set(phone.key, { ...controlStates.get(phone.key), shade: result.result.shade, shadeChangedAt: Date.now() });
    }
    updateControlHighlights();
    await refreshControls();
    return;
  }
  if (['mirror', 'view', 'record', 'recordAudio'].includes(action)) return launch(action);
  if (action === 'stop') return invoke(window.omni.stop(phone.key, transport));
  if (action === 'save') {
    saveTarget = phone.key;
    $('save-name').value = nameOf(phone);
    $('save-auto').checked = Boolean(phone.auto);
    return $('save-dialog').showModal();
  }
  if (action === 'forget') return invoke(window.omni.forget(phone.key));
  if (action === 'revealBackup') return invoke(window.omni.revealBackup(phone.key));
  if (action === 'sendFiles' && route?.state === 'device') {
    const reply = await invoke(window.omni.fileTransfer(phone.key, route.kind, 'send'));
    if (reply?.result) showNotice('Sent ' + reply.result.count + ' file(s) to ' + reply.result.destination + '.');
    return;
  }
  if (action === 'backup' && route?.state === 'device') {
    backupTarget = { key: phone.key, kind: route.kind };
    $('backup-folders').innerHTML = state.backupFolders.map((folder) => '<label class="checkbox"><input type="checkbox" name="folder" value="'
      + esc(folder) + '"' + (['DCIM', 'Pictures', 'Download'].includes(folder) ? ' checked' : '') + '> ' + esc(folder) + '</label>').join('');
    $('backup-dialog').showModal();
    return;
  }
  if (action === 'imageSource' || action === 'imageLicense') return invoke(window.omni.photoCredit(phone.key, action === 'imageLicense'));
  if (action === 'productPhoto' || action === 'localPhoto') {
    const result = await invoke(window.omni.photo(phone.key, action === 'productPhoto'));
    if (result) {
      stateShape = '';
      const refreshed = await invoke(window.omni.state());
      if (refreshed) applyState(refreshed.result);
    }
    return;
  }
  if (action === 'info' && route) {
    const result = await invoke(window.omni.info(phone.key, route.kind));
    if (result && selected === phone.key && current().route?.transport === route.transport) {
      detailReport = { key: phone.key, transport: route.transport, result: result.result };
      expandedInfo = true;
      renderDetail();
    }
  }
});

document.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  const zone = $('file-drop');
  const over = currentPage === 'devices' && zone?.contains(event.target) && current().route?.state === 'device';
  zone?.classList.toggle('drag-over', Boolean(over));
  event.dataTransfer.dropEffect = over ? 'copy' : 'none';
});
document.addEventListener('dragleave', event => {
  const zone = $('file-drop');
  if (zone && !zone.contains(event.relatedTarget)) zone.classList.remove('drag-over');
});
document.addEventListener('drop', async event => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  const zone = $('file-drop');
  zone?.classList.remove('drag-over');
  const { phone, route } = current();
  if (currentPage !== 'devices' || !zone?.contains(event.target) || route?.state !== 'device') return;
  const reply = await invoke(window.omni.dropFiles(phone.key, route.kind, [...event.dataTransfer.files]));
  if (reply?.result) showNotice('Sent ' + reply.result.count + ' file(s) to ' + nameOf(phone) + ' · ' + reply.result.destination);
});

$('backup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const folders = new FormData(event.currentTarget).getAll('folder');
  if (!backupTarget || !folders.length) return showNotice('Choose at least one folder.', 'error');
  const { key, kind } = backupTarget;
  $('backup-dialog').close();
  const reply = await invoke(window.omni.fileTransfer(key, kind, 'backup', folders));
  if (!reply?.result) return;
  const { copied, unavailable, failed } = reply.result;
  const message = copied.length ? 'Copied ' + copied.join(', ') + '.' : 'No folders were copied.';
  showNotice(message + (unavailable.length ? ' Unavailable · ' + unavailable.join(', ') + '.' : '')
    + (failed.length ? ' Interrupted · ' + failed.join(', ') + '. Partial backup kept.' : ''), failed.length ? 'error' : 'info');
});

document.addEventListener('change', (event) => {
  const field = event.target;
  if (field.id === 'route') return setTransport(field.value);
  if (field.form?.id === 'settings-form' && field.checked && ['keepActive', 'screenOff'].includes(field.name)) {
    field.form.elements[field.name === 'keepActive' ? 'screenOff' : 'keepActive'].checked = false;
  }
  if (field.dataset.config) {
    config[field.dataset.config] = field.type === 'checkbox' ? field.checked : field.value;
    if (field.type !== 'checkbox') renderDetail();
  }
});

$('notification-read').addEventListener('click', () => invoke(window.omni.notificationRead(notificationKey)));
$('notification-list').addEventListener('click', event => {
  const card = event.target.closest('[data-notification-item]');
  if (!card) return;
  const key = card.dataset.notificationItem;
  notificationScroll = $('notification-list').scrollTop;
  selectedNotification = {key, updated:Number(card.dataset.updated)};
  $('notification-app-status').textContent = '';
  updateNotificationView();
  $('notification-back').focus();
  void loadNotificationPreviews();
  void invoke(window.omni.notificationRead(notificationKey, key, Number(card.dataset.updated)));
});
function backToNotifications() {
  const key = selectedNotification?.key;
  selectedNotification = undefined;
  updateNotificationView();
  $('notification-list').scrollTop = notificationScroll;
  const card = key && $('notification-list').querySelector('[data-notification-item="' + CSS.escape(key) + '"]');
  (card || $('notification-previews')).focus({preventScroll:true});
}
$('notification-back').addEventListener('click', backToNotifications);
$('device-notifications').addEventListener('cancel', event => {
  if (selectedNotification) {
    event.preventDefault();
    backToNotifications();
  }
});
$('notification-open-app').addEventListener('click', async () => {
  const selection = selectedNotification;
  if (!selection) return;
  const status = $('notification-app-status');
  status.textContent = 'Opening app…';
  try {
    const reply = await window.omni.notificationOpenApp(notificationKey, selection.key, selection.updated);
    if (selection === selectedNotification) status.textContent = reply.ok ? 'App opened on the phone.' : reply.error;
  } catch (error) {
    if (selection === selectedNotification) status.textContent = error.message;
  }
});
async function loadNotificationPreviews() {
  if (previewRequest || !notificationKey || !$('device-notifications').open) return;
  if (!state.phones.find(phone => phone.key === notificationKey)?.connections.some(route => route.state === 'device')) return;
  const request = {};
  previewRequest = request;
  const status = $('notification-preview-status');
  let result;
  try { result = await window.omni.notificationPreviews(notificationKey); }
  catch (error) { result = { ok: false, error: error.message }; }
  if (previewRequest !== request) return;
  previewRequest = undefined;
  previews = new Map((result.ok ? result.result : []).map(item => [item.key, item]));
  status.textContent = result.ok ? '' : result.error;
  updateNotificationView();
}
$('notification-previews').addEventListener('click', loadNotificationPreviews);
$('device-notifications').addEventListener('close', () => {
  clearInterval(previewTimer);
  previewRequest = undefined;
  selectedNotification = undefined;
  notificationKey = undefined;
  notificationViewStamp = undefined;
  previews.clear();
  $('notification-list').replaceChildren();
  $('notification-detail-content').replaceChildren();
});

document.addEventListener('click', event => {
  const project = event.target.closest('button[data-project]')?.dataset.project;
  if (project) void invoke(omni.openProject(project));
});
$('settings-form').addEventListener('input', event => {
  if (!event.target.name) return;
  $('settings-status').textContent = 'Unsaved changes';
  const fields = $('settings-form').elements;
  if (event.target.name === 'keepActive' && fields.keepActive.checked) fields.screenOff.checked = false;
  if (event.target.name === 'screenOff' && fields.screenOff.checked) fields.keepActive.checked = false;
});
$('settings-form').addEventListener('click', event => {
  const preset = event.target.closest('[data-preset]')?.dataset.preset;
  if (!preset) return;
  const values = {
    balanced: { size:'1440',fps:'30',bitRate:'8',codec:'h264',decoder:'auto',wallQuality:'balanced' },
    compact: { size:'720',fps:'30',bitRate:'2',codec:'h264',decoder:'auto',wallQuality:'compact' },
    quality: { size:'1920',fps:'60',bitRate:'16',codec:'h264',decoder:'auto',wallQuality:'detailed' },
  }[preset];
  for (const [key,value] of Object.entries(values)) $('settings-form').elements[key].value = value;
  $('settings-status').textContent = 'Preset filled · save to apply';
});
$('settings-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const values = Object.fromEntries([...event.currentTarget.elements].filter((field) => field.name).map((field) =>
    [field.name, field.type === 'checkbox' ? field.checked : field.value]));
  const result = await invoke(window.omni.settings(values));
  if (result) {
    Object.assign(config, result.result);
    renderDetail();
    $('settings-status').textContent = 'Settings saved';
    showNotice('Settings saved. They apply to the next mirror.');
  }
});

$('controls-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const controls = [...$('controls-library').querySelectorAll('input:checked')].map((input) => input.value);
  localStorage.setItem('controls:' + controlsTarget, JSON.stringify(controls));
  $('controls-dialog').close();
  renderDetail();
  document.dispatchEvent(new Event('omni-selection'));
});

document.addEventListener('input', (event) => {
  const field = event.target;
  if (field.dataset.advanced) advanced[field.dataset.advanced] = field.type === 'checkbox' ? field.checked : field.value.trim();
});

$('save-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const result = await invoke(window.omni.save(saveTarget, $('save-name').value, $('save-auto').checked));
  if (result) {
    $('save-dialog').close();
    showNotice('Device saved.');
  }
});

$('virtual-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const { key, kind, type } = virtualTarget;
  const button = $('virtual-submit');
  button.disabled = true;
  const result = await invoke(window.omni.virtualInput(key, kind, type, $('virtual-field').value));
  button.disabled = false;
  if (result) {
    showNotice(type === 'dial' ? 'Opened the Android dialer.' : 'Text sent.');
    $('virtual-field').value = '';
  }
});
$('virtual-dialog').addEventListener('close', () => { $('virtual-field').value = ''; });
setInterval(refreshControls, 3000);
document.addEventListener('omni-selection', nativeHint.refresh);
document.addEventListener('visibilitychange', nativeHint.refresh);
setInterval(nativeHint.refresh, 2000);
window.omni.onState(applyState);
window.omni.onNotice(({ message, kind }) => showNotice(message, kind));
renderDetail();
invoke(window.omni.state()).then((result) => { if (result) applyState(result.result); });


let computerDialogEpoch = 0;
function renderComputerMethod() {
  const epoch = ++computerDialogEpoch;
  const protocol = $('computer-protocol').value;
  const byId = protocol === 'rustdesk';
  $('computer-id-panel').hidden = !byId;
  $('computer-host-label').hidden = byId;
  $('computer-port-label').hidden = byId;
  $('computer-host').disabled = $('computer-port').disabled = byId;
  $('computer-partner').disabled = !byId;
  $('computer-status').textContent = '';
  $('computer-port').value = protocol === 'rdp' ? 3389 : 5900;
  $('computer-submit').textContent = byId ? 'Connect by ID' : 'Open remote client';
  if (byId) {
    $('computer-local-id').textContent = 'Reading ID…';
    window.omni.rustDesk('id').then(reply => {
      if (epoch === computerDialogEpoch) $('computer-local-id').textContent = reply.ok ? reply.result : reply.error;
    }).catch(() => { if (epoch === computerDialogEpoch) $('computer-local-id').textContent = 'Open RustDesk to see your ID.'; });
  }
}
$('computer-open').onclick = () => {
  $('computer-protocol').value = state.settings?.remoteProtocol || 'rustdesk';
  renderComputerMethod();
  $('remote-computer').showModal();
  ($('computer-partner').disabled ? $('computer-host') : $('computer-partner')).focus();
};
$('computer-protocol').onchange = renderComputerMethod;
document.addEventListener('click', async event => {
  if (event.target.closest('[data-support-host]')) await invoke(window.omni.rustDesk('host'));
});
$('computer-form').onsubmit = async event => {
  event.preventDefault();
  const protocol = $('computer-protocol').value;
  $('computer-submit').disabled = true;
  try {
    const reply = protocol === 'rustdesk' ? await window.omni.rustDesk('connect',$('computer-partner').value)
      : await window.omni.remoteComputer(protocol,$('computer-host').value,$('computer-port').value);
    $('computer-status').textContent = reply.ok ? reply.result : reply.error;
  } catch (error) { $('computer-status').textContent = error.message; }
  finally { $('computer-submit').disabled = false; }
};
