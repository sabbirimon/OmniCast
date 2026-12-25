'use strict';

const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
// The sessions of a phone, and which of them the page is about. The rule is
// in a file of its own so that it can be proved by a test.
const sessionView = typeof require === 'function'
  ? require('./session-view.js')
  : window.omniSessionView;
const nameOf = (phone) => phone.name || phone.title || phone.model;
const routes = { usb: 'USB', wifi: 'Wi‑Fi', emulator: 'Emulator' };
const silhouettes = new Set(['aquos', 'galaxy', 'pixel', 'tablet', 'tv']);
// The options a mirror session owns. The panel builds its dropdowns from this
// list and launch sends exactly these keys, so a control that is not here is a
// control the mirror never hears about.
//
// The video settings are here because Settings already offers them and the
// engine already reads them, but the panel had no way to change them: they were
// in the preferences and absent from this list, so every mirror ran at whatever
// the saved defaults happened to be. A phone on a slow Wi-Fi link had no way to
// ask for fewer frames or a smaller bitrate before starting.
const mirrorDefaults = {
  audio: 'off', size: '1440', source: 'screen', keyboard: 'default', audioRoute: 'device', retry: true, fallback: true,
  fps: '0', bitRate: '8', codec: 'h264', decoder: 'auto',
};
const config = {...mirrorDefaults};
let mirrorPhone;
const advanced = { virtualDisplay: '', flex: false, startApp: '', webcam: '' };
// Where the sound of a mirror is heard. The source says what is heard; the
// route says where it is heard.
//
// The list and the hints are published by the main process, so the dropdown
// and the module that decides the command line can never disagree. The
// fallbacks below are only used before the first state arrives.
const defaultAudioRoutes = [['device', 'On the phone'], ['pc', 'On this computer'],
  ['clients', 'On the other phones'], ['device+pc', 'On the phone and this computer'], ['off', 'Nowhere (muted)']];
const defaultAudioRouteHints = {
  device: 'The phone plays its own sound. This computer stays quiet.',
  pc: 'The sound is played on this computer.',
  clients: 'The sound is taken from the phone and played on the other phones that are mirrored.',
  'device+pc': 'The phone keeps playing its own sound, and this computer plays it too.',
  off: 'The sound is not heard anywhere.',
};
const audioRoutes = () => state.audioRouteItems || defaultAudioRoutes;
const audioRouteHints = () => state.audioRouteHints || defaultAudioRouteHints;
// The themes the page offers. The list is published by the main process, so
// the dropdown and the module that decides the colours cannot disagree. The
// fallbacks below are only used before the first state arrives.
const defaultThemeAccents = [['mint', 'Mint green'], ['teal', 'Deep teal'], ['blue', 'Ocean blue'],
  ['indigo', 'Indigo'], ['violet', 'Violet'], ['magenta', 'Magenta'], ['rose', 'Rose'],
  ['amber', 'Amber'], ['lime', 'Lime'], ['slate', 'Slate grey']];
const defaultThemeContrasts = [['plain', 'Plain'], ['soft', 'Soft'], ['deep', 'Deep']];
const defaultThemeDensities = [['comfortable', 'Comfortable'], ['compact', 'Compact']];
const themeTable = () => state.themeTable || {};
const themeAccents = () => themeTable().accents || defaultThemeAccents;
const themeContrasts = () => themeTable().contrasts || defaultThemeContrasts;
const themeDensities = () => themeTable().densities || defaultThemeDensities;
const videoSizes = [['720', '720 px'], ['1080', '1080 px'], ['1440', '1440 px'], ['1920', '1920 px'], ['2560', '2560 px'], ['0', 'Original']];
// The live streaming platforms. The list comes from the main process, which
// publishes the presets of the streaming module, so the dropdown offers the
// platforms the module knows and never a stale copy of them.
const defaultStreamPlatforms = [['youtube', 'YouTube'], ['twitch', 'Twitch'], ['facebook', 'Facebook'],
  ['kick', 'Kick'], ['tiktok', 'TikTok LIVE'], ['restream', 'Restream'], ['streamlabs', 'Streamlabs'],
  ['trovo', 'Trovo'], ['x', 'X (Twitter)'], ['vimeo', 'Vimeo'],
  ['cloudflare', 'Cloudflare Stream (WHIP)'], ['custom', 'Custom RTMP or WHIP']];
const streamPlatforms = () => {
  const published = state.streamPlatforms;
  if (!Array.isArray(published) || !published.length) return defaultStreamPlatforms;
  return published.map((platform) => [platform.id, platform.label]);
};
// The platform presets, by their id, so the page can ask a platform about its
// ingest servers and about the note that explains it.
const streamPlatformById = (id) => (state.streamPlatforms || []).find((platform) => platform.id === id) || null;
// The custom sites the user saved, with their name, URL and container format.
const streamCustomSites = () => (Array.isArray(state.streamCustomSites) ? state.streamCustomSites : []);
const keyboardModes = [['default', 'Standard'], ['text', 'Text entry (composed characters)'], ['raw', 'Key events (games)'], ['physical', 'Physical keyboard (UHID)']];
let state = { phones: [], sessions: [], events: [], error: '', canMix: false, controlLibrary: [] };
let controlsTarget;
let previousSettings = '';
let expandedAdvanced = false;
let shortcutsOpen = false;
let selected = localStorage.getItem('selected') || '';
let transport = '';
let detailReport = null;
let displayTarget;
// The readings of the meters and the capabilities, per phone.
const performanceState = {};
const meterRequests = new Set();
const manualMeters = new Set();
function paintPerformance(key) {
  const {phone,route} = current();
  const panel = $('performance');
  if (panel && phone?.key === key) {
    const open = [...panel.querySelectorAll('details[open]')].map(d=>d.dataset.metric);
    const focus = panel.contains(document.activeElement) && document.activeElement?.dataset.action;
    panel.outerHTML = renderPerformance(phone, route);
    for (const d of $('performance').querySelectorAll('details')) d.open=open.includes(d.dataset.metric);
    if (focus) $('performance').querySelector('[data-action="'+focus+'"]')?.focus({preventScroll:true});
  }
}
let expandedInfo = false;
let saveTarget = '';
let backupTarget;
let noticeTimeout;
let stateShape = '';
// The shape of what the panels below the device list show. It is kept apart
// from stateShape, because the device list changes far more often than the
// logs and the notices do.
let panelShape = '';
const controlStates = new Map();
let controlCheck;
const deviceTiles = new Map();
// The quick settings tiles of each phone, grouped as the phone has them.
const deviceTileGroups = new Map();
// The apps each phone can open, and the ones the person has chosen to show.
const deviceApps = new Map();
const deviceAppFilter = new Map();
// The state of each switchable tile of each phone, so the panel can say which
// tiles are on.
const deviceTileStates = new Map();
let currentPage = 'devices';
let virtualTarget;
let virtualShift = false;
let virtualSymbols = false;
// The layer of the virtual keyboard that is open.
//
// The layer is asked for by name, so the page and the key table cannot drift
// apart. The letter layer is the one that is open to begin with.
let virtualLayer = 'letters';
const nativeShortcuts = {
  Network: ['internet', 'wifi', 'mobileData', 'bluetooth', 'hotspot', 'airplane', 'vpn', 'nfc'],
  Device: ['display', 'darkTheme', 'nightLight', 'battery', 'doNotDisturb', 'sound', 'storage'],
  Privacy: ['privacy', 'location', 'accessibility', 'notificationsMenu', 'cast', 'developer'],
};
const pendingSessions = new Set();
// How many apps are drawn before the list is cut. A phone can carry well over
// a hundred, and a grid of all of them is a wall rather than a control.
const APP_SHORTCUT_LIMIT = 24;

// Tell the user what happened.
//
// A failure is a popup that stays on the screen until it is closed, because a
// message that fades away is a message nobody reads. A success is a popup
// that fades on its own.
//
// The tag names the phone the message is about, so a person with several
// phones connected knows which one it was.
function showNotice(message, kind = 'info', detail = '', tag = '') {
  const popup = window.omniPopup;
  if (popup?.show) return popup.show(message, kind, detail, tag);
  // The popup module is not there yet, so the old line is used instead.
  const element = $('notice');
  if (!element) return;
  element.textContent = message;
  element.className = 'notice' + (kind === 'error' ? ' error' : '');
  element.hidden = false;
  clearTimeout(noticeTimeout);
  noticeTimeout = setTimeout(() => { element.hidden = true; }, kind === 'error' ? 9_000 : 5_000);
}

// Tell the user that something is not supported by this phone.
//
// Not every phone has every function, and a phone that does not have one must
// say so rather than doing nothing.
function showUnsupported(message, detail = '') {
  showNotice(message, 'caution', detail);
}

// What this phone cannot do.
//
// The main process publishes the answer, so the page does not have to know
// the Android versions itself, and the two cannot disagree. A button for a
// function the phone lacks stays enabled, and the person who presses it is
// told why, in a popup that says what is missing and what to do instead.
function missingFeature(phone, id) {
  return phone?.missing?.[id] || null;
}

// Tell the person that this phone cannot do what the button asks for.
//
// The popup carries the name of the phone, the reason and the technical line
// under it, so the person learns *which* phone cannot do it and *why*.
//
// The message is built by the main process, which knows the phone, so every
// warning says the same thing about the same phone.
function warnUnsupported(phone, id) {
  const feature = missingFeature(phone, id);
  if (!feature) return false;
  showUnsupported(feature.reason, feature.detail || '');
  return true;
}

// Send a request to the main process and show what happened.
//
// The main process says whether the phone simply does not have the function
// or whether something broke, and the popup shows the right sign for it: the
// caution triangle for a function the phone lacks, the cross for a real
// failure.
//
// A request that is made quietly — one the app makes on its own, without
// the person having asked for anything — does not raise a popup at all. The
// quiet flag says so: the problem is left for the Logs page.
async function invoke(promise, options = {}) {
  try {
    const response = await promise;
    if (!response.ok) {
      const failure = new Error(response.error);
      failure.kind = response.kind || 'error';
      failure.detail = response.detail || '';
      throw failure;
    }
    return response;
  } catch (error) {
    if (options.quiet) {
      // A quiet failure is a failure the app found on its own, so it does
      // not cover the app with a popup. The main process decides where it
      // belongs: a trouble with the phone goes to the connection panel,
      // where it carries its answer, and anything else goes to the events.
      void window.omni?.quietFailure?.(String(error.message || ''), error.detail || '', options.key, options.kind);
      return null;
    }
    showNotice(error.message, error.kind || 'error', error.detail || '');
    return null;
  }
}

// The old name for invoke, kept because it reads better at the call sites
// where the kind of failure matters.
const invokeKind = invoke;

function current() {
  // A phone can have two sessions: the phone screen, and the desktop mode.
  // The page shows the phone screen, and the desktop has its own button.
  //
  // The desktop mode is never the phone screen. When the desktop is the only
  // session that is open, the phone screen is not mirrored, and the button
  // that starts it stays ready to be pressed.
  return sessionView.selection(state, selected, transport);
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
  if (!route) return showNotice('Reconnect the phone to check its screen.', 'caution');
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

function requestValue(title, submit, value = '', choices) {
  const dialog = $('value-dialog');
  if (dialog.open) return Promise.resolve(null);
  const text = $('value-text'), select = $('value-choice');
  $('value-title').textContent = title;
  $('value-submit').textContent = submit;
  text.value = value;
  text.hidden = text.disabled = Boolean(choices);
  select.hidden = select.disabled = !choices;
  select.replaceChildren(...(choices || []).map(choice => new Option(choice)));
  dialog.returnValue = '';
  return new Promise(resolve => {
    const form = dialog.querySelector('form');
    form.onsubmit = event => {
      event.preventDefault();
      const answer = choices ? select.value : text.value;
      dialog.close();
      resolve(answer);
    };
    dialog.addEventListener('close', () => {
      if (!dialog.open) form.onsubmit = null;
      resolve(null);
    }, { once: true });
    dialog.showModal();
    if (choices) select.focus(); else { text.focus(); text.select(); }
  });
}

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
  const image = phone.photo ? '<img class="product-photo' + (large ? ' large' : '') +
    '" data-device-photo src="' + esc(phone.photo) + '" alt="">' : '';
  return '<span class="device-portrait' + (large ? ' large' : '') + '">' + fallback + image + '</span>';
}

function brandMark(phone) {
  const label = phone.retailBrand || phone.brand || '';
  if (phone.brandLogo) return '<span class="device-brand"><span class="brand-label">' + esc(label) +
    '</span><img data-brand-image class="brand-logo' + (phone.brand === 'Sharp' ? '' : ' manufacturer') +
    '" src="' + esc(phone.brandLogo) + '" alt="' + esc(label) + '"></span>';
  return label ? '<span class="brand-label">' + esc(label) + '</span>' : '';
}

// A picture that arrives hides the icon it was standing in for, and a picture
// that fails puts the icon back. Not every picture has an icon beside it: a
// session row shows the picture on its own, so the sibling is optional and
// must not be assumed.
document.addEventListener('load', event => {
  const img = event.target;
  if (!img.matches?.('[data-device-photo],[data-brand-image]')) return;
  if (img.naturalWidth && img.previousElementSibling) img.previousElementSibling.hidden = true;
}, true);
document.addEventListener('error', event => {
  const img = event.target;
  if (!img.matches?.('[data-device-photo],[data-brand-image]')) return;
  img.hidden = true;
  if (img.previousElementSibling) img.previousElementSibling.hidden = false;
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

function limitedUsbRows() {
  return (state.usbPhones || []).filter(p=>!p.authorized).map(p=>'<div class="guide-card"><strong>'+esc(p.label)+'</strong><p>'
    +(p.kind === 'apple' ? 'Apple USB device detected. Screen sharing uses Wi-Fi.</p><button type="button" class="link" data-apple-setup>Open screen sharing' :
      'USB detected. Enable debugging and approve this computer for mirroring and file access.</p><button type="button" class="link" data-usb-input="'+esc(p.id)+'">Open USB input')
    +'</button></div>').join('');
}
function paintPhoneSetup() {
  if (!$('add-phone-dialog').open) return;
  const phones=state.phones.filter(p=>p.connections.some(c=>c.kind==='usb'));
  $('add-phone-results').innerHTML=phones.map(p=>'<p>'+esc(nameOf(p))+' · '+(p.connections.some(c=>c.kind==='usb' && c.state==='device')?'Ready':'Awaiting authorization or connection')+'</p>').join('')+limitedUsbRows();
  $('add-phone-status').textContent=$('add-phone-results').children.length?'Detected over USB':'No phone detected over USB. Check the cable and scan again.';
}
function renderList() {
  paintPhoneSetup();
  const connected = state.phones.filter((phone) => phone.connections.some((link) => link.state === 'device')).length;
  $('device-summary').textContent = connected + ' connected · ' + state.phones.filter((phone) => phone.saved).length + ' saved';
  const renderRow = (phone, index, kind) => {
    const link = phone.connections.find((item) => item.kind === kind);
    const available = link?.state === 'device';
    const status = link ? routes[kind] + (link.usbPath ? ' · path ' + link.usbPath : '') + (available ? '' : link.state === 'unauthorized' ? ' · approve debugging' : ' · ' + link.state) : deviceStatus(phone);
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
  $('device-list').innerHTML = '<section class="device-group"><h2>USB</h2>' + (usb || (loaders || passive || limitedUsbRows() ? '' : usbEmpty)) + loaders + passive + limitedUsbRows() + toolHint
    + '</section><section class="device-group"><div class="card-head"><h2>Wireless debugging</h2>'
    + '<button type="button" class="link" data-action="pair">Manage</button></div>'
    + (wireless || '') + available + (!wireless && !available ? '<p class="empty-side">No nearby devices advertising ADB</p>' : '')
    + '</section>' + (emulators ? '<section class="device-group"><h2>Emulators</h2>' + emulators + '</section>' : '')
    + (saved ? '<section class="device-group"><h2>Saved devices</h2>' + saved + '</section>' : '');
  updateNotificationView();
}

// The banner on the device list.
//
// A connection problem does not pop up over the app. It sits here, quietly,
// and it says how many there are. The person goes to the Logs page to read
// what went wrong and what to do about it.
function renderConnectionBanner() {
  const banner = $('connection-banner');
  if (!banner) return;
  const pending = (state.connectionProblems || []).filter(row=>row.id > (state.dismissedProblem || 0));
  const count = pending.length;
  const dismiss = $('dismiss-connection');
  dismiss.dataset.through = Math.max(0, ...pending.map(item => item.id));
  dismiss.textContent = count > 1 ? 'Dismiss all' : 'Dismiss';
  dismiss.title = 'Hide current alerts and keep the entries in Logs';
  banner.hidden = count === 0;
  if (!count) return;
  const row = pending.find(item => !item.connected) || pending[0];
  const when = new Date(row.time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
  $('connection-device').textContent = [row.deviceLabel || 'Device unknown', row.routeLabel].filter(Boolean).join(' · ');
  $('connection-reason').textContent = (row.summary || row.title) + ' · ' + when;
  $('connection-now').textContent = row.linkStatus || 'View details in Logs';
  $('connection-now').classList.toggle('link-ok', !!row.connected);
  banner.dataset.online = String(pending.every(item => item.connected));
  banner.querySelector('.connection-banner-icon').textContent = banner.dataset.online === 'true' ? '✓' : '!';
  const label = $('connection-banner-count');
  if (label) {
    label.textContent = count + (count === 1 ? ' connection alert' : ' connection alerts') + (count > 1 ? ' · View all' : '');
  }
}

// The notifications of the app.
//
// A notification says what happened, and it names the phone it was about, so
// a person with several phones connected knows which one it was.
//
// The popups come and go, so the list is here as well: a notification the
// person did not see when it arrived is still readable.
function renderNotifications() {
  const panel = $('notifications');
  if (!panel) return;
  const list = state.notices || [];
  panel.hidden = !list.length;
  const box = $('notifications-list');
  if (!box) return;
  if (!list.length) {
    box.replaceChildren();
    return;
  }
  box.innerHTML = list.map((entry) => {
    const phone = entry.phone
      ? '<span class="notice-tag" title="The phone this is about">' + esc(entry.phone) + '</span>'
      : '';
    const title = entry.title ? '<b>' + esc(entry.title) + '</b>' : '';
    const detail = entry.detail ? '<small>' + esc(entry.detail) + '</small>' : '';
    return '<div class="notice-row notice-row-' + esc(entry.kind) + '">'
      + '<div class="notice-meta"><time>' + esc(new Date(entry.time).toLocaleTimeString()) + '</time>'
      + phone + '</div><span class="notice-row-body">' + title
      + '<span>' + esc(entry.message) + '</span>' + detail + '</span></div>';
  }).join('');
}

// The engine the app is using.
//
// The panel is only shown when the app has fallen back to the older engine,
// because a mirror that opens with the older engine works, and the person
// using it should be told that it is the older one so that a fault is not
// blamed on the phone.
function renderEngineState() {
  const panel = $('log-engine-panel');
  if (!panel) return;
  const fallback = state.engineFallback;
  panel.hidden = !fallback;
  if (!fallback) return;
  const line = $('log-engine-state');
  if (!line) return;
  const version = fallback.version ? ' (version ' + fallback.version + ')' : '';
  line.textContent = 'The new engine did not work, so the engine that worked before'
    + version + ' is being used instead. ' + (fallback.reason || '');
}

function renderSessions() {
  const pending = state.pendingMirrors || [];
  // A paused session is not running, so it is not in state.sessions. It still
  // has to keep this card open, or pausing the only mirror would take away the
  // very row that lets it come back.
  const pausedSessions = state.paused || [];
  $('active-mirrors').hidden = !state.sessions.length && !pending.length && !pausedSessions.length;
  const list = $('pending-mirror-list');
  const focused = document.activeElement?.dataset.cancelRecovery;
  list.hidden = !pending.length;
  list.innerHTML = pending.map(item => {
    const label = item.name + (item.slot === 'desktop' ? ' · Desktop' : '');
    const status = routes[item.kind] + ' dropped · Check ' + item.check + ' of ' + item.total;
    return '<div class="session-row"><div class="session-retry"><strong>' + esc(label)
      + '</strong><span>Reconnecting…</span><span>' + esc(status) + '</span></div>'
      + '<button type="button" class="link" data-cancel-recovery="' + esc(item.requestId)
      + '" aria-label="Cancel reconnect for ' + esc(label) + '">Cancel</button></div>';
  }).join('');
  if (focused) [...list.querySelectorAll('button')].find(b => b.dataset.cancelRecovery === focused)?.focus({ preventScroll: true });
  $('active-mirror-list').innerHTML = state.sessions.map((session, index) => {
    const phone = state.phones.find((item) => item.key === session.key);
    const status = session.finalizing ? 'Saving' : session.protectedScreen ? 'Use phone screen' : session.streamStatus ? ({ live: 'Streaming', failed: 'Stream failed', connecting: 'Connecting stream', retrying: 'Reconnecting stream' }[session.streamStatus]) : session.recording ? (session.recordingReady ? 'Recording' : 'Starting recorder') : session.state === 'opening' ? 'Opening' : 'Live';
    const label = phone ? nameOf(phone) : 'Android device';
    // The desktop mode is a session of its own, so it says so, and it is
    // closed on its own.
    const kind = session.desktop ? 'Desktop mode' : routes[session.kind];
    // The picture of the phone, when one is known, so a row can be recognised
    // at a glance rather than read. It is decorative: the name beside it is
    // the label, so the image carries no alt text.
    const picture = phone?.photo
      ? '<img class="session-photo" data-device-photo src="' + esc(phone.photo) + '" alt="" aria-hidden="true">' : '';
    // The model, when it is something more than the name already says. A
    // phone with no name of its own shows its model here instead of nowhere.
    const model = phone && phone.model && phone.model !== 'Android device' && phone.model !== label
      ? phone.model : '';
    const facts = [kind, status, model].filter(Boolean).join(' · ');
    return '<div class="session-row' + (picture ? ' has-photo' : '') + '">' + picture
      + '<button type="button" class="link" data-inspect-session="' + index + '"><strong>'
      + esc(label) + '</strong><span>' + esc(facts) + '</span>' + sessionClock(session) + '</button>'
      // Pause puts the mirror down and keeps the row; Stop ends it for good.
      // Two buttons, because "stop for now" and "I am done" are different
      // intentions and one button cannot mean both.
      + '<button type="button" class="icon-button" data-pause-session="' + index + '" aria-label="Pause ' + esc(label + ' ' + kind)
      + '" title="Pause"' + (session.finalizing ? ' disabled' : '') + '>' + pauseIcon + '</button>'
      + '<button type="button" class="icon-button" data-stop-session="' + index + '" aria-label="Stop ' + esc(label + ' ' + kind)
      + '" title="Stop"' + (session.finalizing ? ' disabled' : '') + '>×</button></div>';
  }).join('')
  // The sessions a person has paused. They are not running, so a paused row
  // has no clock and no picture changing, only the name and a way back.
  + (state.paused || []).map((session) => {
    const label = session.name || session.key;
    const kind = session.desktop ? 'Desktop mode' : routes[session.kind] || session.kind;
    const was = session.recording ? 'Paused · recording saved' : 'Paused';
    return '<div class="session-row paused">'
      + '<button type="button" class="link" data-resume-session="' + esc(session.key) + '" data-resume-kind="' + esc(session.kind)
      + '" data-resume-slot="' + esc(session.slot || '') + '"><strong>' + esc(label) + '</strong><span>'
      + esc(kind + ' · ' + was) + '</span></button>'
      + '<button type="button" class="icon-button" data-resume-session="' + esc(session.key) + '" data-resume-kind="' + esc(session.kind)
      + '" data-resume-slot="' + esc(session.slot || '') + '" aria-label="Resume ' + esc(label + ' ' + kind)
      + '" title="Resume">' + playIcon + '</button>'
      + '<button type="button" class="icon-button" data-forget-session="' + esc(session.key) + '" data-forget-kind="' + esc(session.kind)
      + '" data-forget-slot="' + esc(session.slot || '') + '" aria-label="Stop ' + esc(label + ' ' + kind)
      + '" title="Stop">×</button></div>';
  }).join('');
}

// The play triangle. It is nudged right of centre because a triangle's visual
// centre is not its geometric one: centred by its box it looks too far left.
const playIcon = '<svg class="play-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">'
  + '<path d="M5 2.6v10.8a.6.6 0 0 0 .92.5l8.2-5.4a.6.6 0 0 0 0-1L5.92 2.1A.6.6 0 0 0 5 2.6z" fill="currentColor"/></svg>';

// Two bars, drawn rather than typed, so the control reads as pause and not
// as a letter. It is sized to sit with the × beside it.
const pauseIcon = '<svg class="pause-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">'
  + '<rect x="3.5" y="2.5" width="3.2" height="11" rx="1" fill="currentColor"/>'
  + '<rect x="9.3" y="2.5" width="3.2" height="11" rx="1" fill="currentColor"/></svg>';

function selectElement(label, key, values, disabled = false) {
  return '<label>' + label + '<select data-config="' + key + '"' + (disabled ? ' disabled' : '') + '>'
    + values.map(([value, title]) => '<option value="' + value + '"' + (String(config[key]) === value ? ' selected' : '') + '>'
      + title + '</option>').join('') + '</select></label>';
}

function phoneDBLink(phone) {
  return phone.model && phone.model !== 'Android device'
    ? '<button type="button" class="link" data-action="phoneDB">View model on PhoneDB ↗</button>' : '';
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
    + (phone.photo ? '<div class="action-row photo-actions"><button type="button" class="link" data-action="localPhoto">Change device photo</button>' + phoneDBLink(phone) + '</div>' : '')
    + (credit ? '<p class="capture-note">Device image by ' + esc(credit.author || 'Wikimedia Commons') + ' · '
      + '<button type="button" class="link" data-action="imageLicense">' + esc(credit.license) + '</button> · '
      + '<button type="button" class="link" data-action="imageSource">Source ↗</button></p>' : '') + '</details>';
}

// Each phone's reusable launch choices are local to this Studio profile.
function phoneChoices(section, key) {
  if (!key) return null;
  try { return JSON.parse(localStorage.getItem('choices:'+section+':'+key)); }
  catch { return null; }
}
function savePhoneChoices(section, key, values) {
  if (!key) return;
  const slot = 'choices:'+section+':'+key;
  if (values) localStorage.setItem(slot, JSON.stringify(values));
  else localStorage.removeItem(slot);
}
function restoreSelect(select, value) {
  if ([...select.options].some(option => option.value === value)) select.value = value;
}

function selectMirrorPreferences(key) {
  if (mirrorPhone === key) return;
  mirrorPhone = key;
  const saved = phoneChoices('mirror', key);
  for (const [name, fallback] of Object.entries(mirrorDefaults)) {
    config[name] = saved?.options?.[name] ?? state.settings?.[name] ?? fallback;
  }
  for (const name of Object.keys(advanced)) advanced[name] = saved?.advanced?.[name] ?? (name === 'flex' ? false : '');
}

function rememberMirror() {
  const checkbox = $('mirror-remember');
  if (!mirrorPhone || !checkbox) return;
  const options = Object.fromEntries(Object.keys(mirrorDefaults).map(name => [name, config[name]]));
  savePhoneChoices('mirror', mirrorPhone, checkbox.checked ? {options, advanced: {...advanced}} : null);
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

// The live streaming helpers.
//
// The platform presets come from the main process, so the page and the
// streaming module cannot disagree about which platforms exist, what their
// ingest URLs are and how their credential is carried.

// The note of the chosen platform.
function streamPlatformNote() {
  const platform = streamPlatformById(state.settings?.stream?.platform);
  return platform?.note || '';
}

// The ingest servers of the chosen platform.
//
// The first server is the one the preset holds, so the list is only shown
// when the platform really has more than one.
function streamServers() {
  const platform = streamPlatformById(state.settings?.stream?.platform);
  const servers = Array.isArray(platform?.servers) ? platform.servers : [];
  return servers.filter((server) => server && server.url);
}

// The picker of the ingest server.
//
// It is filled in by the page when the platform changes, because the list
// depends on the platform and the page knows which one is chosen.
function streamServerField() {
  const servers = streamServers();

  return '<label>Ingest server<select name="streamServer">' + servers.map((server, index) =>
    '<option value="' + esc(server.url) + '"' + (server.url === (state.settings?.stream?.url || servers[0]?.url) ? ' selected' : '') + '>'
    + esc(server.label || server.url) + '</option>').join('') + '</select></label>';
}

// The placeholder of the destination URL.
//
// It says what the chosen platform wants, so the field explains itself.
function streamUrlPlaceholder(platformId = state.settings?.stream?.platform) {
  const platform = streamPlatformById(platformId);
  if (!platform) return 'rtmp://host/app';
  if (platform.credential === 'urlSecret') return 'Paste the whole WHIP URL';
  if (platform.id === 'custom') return 'rtmp://host/app';
  return platform.url || 'rtmp://host/app';
}

// The saved custom sites.
//
// Each site is a row with its name, its URL and its container format, and a
// button that removes it. The key of a site is never stored, so there is no
// field for one here: the stream key field above is used for whichever site
// is chosen.
function streamCustomSiteFields() {
  const sites = streamCustomSites();
  if (!sites.length) return '';
  return '<fieldset class="custom-sites"><legend>Saved sites</legend>'
    + sites.map((site, index) => '<div class="custom-site">'
      + '<label>Name<input name="siteName' + index + '" type="text" value="' + esc(site.name) + '" autocomplete="off"></label>'
      + '<label>URL<input name="siteUrl' + index + '" type="text" value="' + esc(site.url) + '" autocomplete="off" spellcheck="false"></label>'
      + '<label>Format<select name="siteFormat' + index + '">'
      + ['flv', 'whip', 'mpegts', 'hls', 'srt'].map((format) =>
        '<option value="' + format + '"' + (site.format === format ? ' selected' : '') + '>' + format.toUpperCase() + '</option>').join('')
      + '</select></label>'
      + '<button type="button" class="button secondary" data-stream-site-remove="' + index + '">Remove</button>'
      + '</div>').join('')
    + '</fieldset>';
}

// Rebuild the streaming part of the card for a platform.
//
// The servers and the note depend on the platform, so the fields of the
// platform that was chosen are replaced by the fields of the new one.
function refreshStreamPlatform() {
  const form = $('settings-form');
  if (!form) return;
  const platform = form.elements.streamPlatform?.value || 'youtube';

  // The server picker is rebuilt in place of the old one.
  const oldServer = form.elements.streamServer;
  if (oldServer) {
    const picker = document.createElement('select');
    picker.name = 'streamServer';
    const servers = (streamPlatformById(platform)?.servers || []).filter((server) => server && server.url);
    for (const server of servers) {
      const option = document.createElement('option');
      option.value = server.url;
      option.textContent = server.label || server.url;
      picker.append(option);
    }
    oldServer.replaceWith(picker);
  }

  // The note of the platform explains what it wants.
  const note = $('stream-platform-note');
  if (note) note.textContent = streamPlatformById(platform)?.note || '';

  // The placeholder of the URL field says what the platform expects.
  const urlField = form.elements.streamUrl;
  if (urlField) urlField.placeholder = streamUrlPlaceholder(platform);
}

function filterSettings() {
  const words = $('settings-find').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const sections = document.querySelectorAll('#settings-form > section, #settings > .about-app, #settings > .settings-feature, #issue-form');
  let shown = 0;
  for (const section of sections) {
    const text = section.textContent.toLowerCase();
    section.hidden = !words.every(word => text.includes(word));
    if (!section.hidden) shown++;
  }
  const status = $('settings-matches');
  status.hidden = !words.length;
  status.textContent = shown ? shown + ' matching section' + (shown === 1 ? '' : 's') : 'No matching settings. Try another word or clear the search.';
}
function revealSettingsCard(card) {
  if (card?.hidden) {
    $('settings-find').value = '';
    filterSettings();
  }
}
$('settings-find').addEventListener('input',filterSettings);
// The panel for letting an outside program drive the phones.
//
// It is off until a person turns it on, because it opens a port that can tap,
// type and open apps with no further asking. The page shows the state the main
// process reports rather than the state of the form, so it cannot say "off"
// while the port is listening.
function agentSection() {
  const agent = state.agent || { enabled: false, listening: false, stopped: false, actions: 0 };
  const port = state.settings?.agentPort || 8765;
  const rows = [];
  if (agent.listening) {
    rows.push('<p class="agent-line"><strong>Listening</strong> on ' + esc(agent.url || ('http://127.0.0.1:' + agent.port + '/mcp')) + ' · ' + agent.actions + ' action(s) taken.</p>');
    if (agent.stopped) {
      rows.push('<p class="agent-line agent-stopped"><strong>Stopped.</strong> ' + esc(agent.reason || '') + ' Every action is refused until you resume it.</p>');
    }
    rows.push('<div class="action-row">'
      + (agent.stopped
        ? '<button type="button" class="button primary" data-agent-resume>Resume agent</button>'
        : '<button type="button" class="button secondary" data-agent-halt>Stop agent now</button>')
      + '<button type="button" class="button secondary" data-agent-config>Show connection details</button>'
      + '<button type="button" class="button secondary" data-agent-off>Turn off</button></div>');
  } else if (agent.error) {
    rows.push('<p class="agent-line agent-stopped"><strong>Could not start.</strong> ' + esc(agent.error) + '</p>');
  }
  return '<section class="guide-card" id="agent-control"><h2>Agent control</h2>'
    + '<p>Let an AI agent or a script drive your phones the way a person does: it reads the screen as a numbered list of controls, then taps, types and swipes. Any MCP client can connect, such as Claude Code or Cursor.</p>'
    + '<p><strong>It acts without asking you.</strong> It can send messages, make payments and delete things. The only guard is the stop button here, and the agent cannot clear it — once stopped, it stays stopped until you resume it.</p>'
    + check('Let an agent drive the phones', 'agentEnabled')
    + '<div class="options"><label>Port<input name="agentPort" type="number" min="1024" max="65535" step="1" value="' + esc(port) + '"></label></div>'
    + '<p>It listens on this computer only, never on the network, and every call needs a token kept in a file only you can read. Password fields on the phone are never listed for it to see or type into.</p>'
    + rows.join('')
    + '<pre class="agent-config" id="agent-config" hidden></pre>'
    + '</section>';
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
    + themeSection()
    + appLockSection()
    + '<section class="guide-card"><h2>Video quality</h2><div class="options">'
    + choices('Resolution limit', 'size', videoSizes)
    + choices('Frame rate limit', 'fps', [['0', 'Automatic'], ...[15, 30, 60, 90, 120].map((n) => [String(n), n + ' fps'])])
    + choices('Video codec', 'codec', [['h264', 'H.264'], ['h265', 'H.265 (HEVC)'], ['av1', 'AV1']])
    + choices('Video bitrate', 'bitRate', [2, 4, 8, 12, 16, 24].map((n) => [String(n), n + ' Mb/s']))
    + choices('Video decoding', 'decoder', [['auto', 'Automatic (prefer hardware)'], ['hardware', 'Hardware acceleration'], ['software', 'Software decoding']])
    + '</div>'
    + '<p>Available codecs and frame rates depend on the phone encoder.</p></section>'
    + '<section class="guide-card"><h2>Input and clipboard</h2><div class="options">'
    + choices('On-screen input connection','hidTransport',[['adb','ADB · USB or Wi-Fi'],['usb','Direct USB · without debugging']])
    + choices('Keyboard', 'keyboard', keyboardModes)
    + choices('Mouse', 'mouse', [['default', 'Direct pointer'], ['touch', 'Touch gestures (ignore hover)'], ['physical', 'Physical mouse (UHID)']])
    + choices('Right-click in mirror', 'rightClick', [['auto', 'Mouse mode default'], ['forward', 'Send right-click to Android'], ['back', 'Back'], ['home', 'Home'], ['panels', 'Notifications · double-right-click for Quick Settings']])
    + '</div><p>Double-click or double-tap your trackpad to send two taps. Hold for a long press, or drag to swipe. Use a secondary click (usually two fingers on a trackpad) for the right-click action.</p>'
    + choices('Gamepad', 'gamepad', [['off', 'Do not forward the gamepad'], ['uhid', 'Forward it as a USB gamepad'], ['aoa', 'Forward it over the accessory protocol']])
    + check('Sync clipboard with Android', 'clipboard')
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
    + '<section class="guide-card" id="sound-management"><h2>Sound management</h2><div class="options">'
    + choices('Sound goes to','audioRoute',audioRoutes()) + '</div>'
    + '<p id="sound-route-hint">' + esc(audioRouteHints()[saved.audioRoute] || audioRouteHints().device) + '</p>'
    + '<p>The source says what is heard: the phone media sound, the phone microphone, or both. The route says where it is heard: on the phone itself, on this computer, on the other phones that are mirrored in a group wall, on the phone and this computer together, or nowhere at all. On the “other phones” route this computer stays quiet and the follower phones make the sound. The “phone and this computer” route needs Android 13 or newer; on an older phone the sound stays on the phone.</p></section>'
    + '<section class="guide-card"><h2>Call capture defaults</h2><div class="options">'
    + choices('Default cellular calling route','callingRoute',[['phone','Phone dialer'],['system','System calling app'], ...(state.platform === 'win32' ? [['native','Built-in Windows Bluetooth']] : [])])
    + choices('Capture mode','callMode',[['video','Screen + audio'],['audio','Audio only']]) + '</div>'
    + check('Also copy finished calls to the source phone','callCopyToPhone')
    + '<p>Choose the call audio source in Call capture. Capture support varies by Android version and app.</p></section>'
    + '<section class="guide-card"><div class="card-head"><h2>Live streaming</h2><button type="button" class="button secondary" data-broadcast-manager>Sites &amp; credentials</button></div><div class="options">'
    + '<label>Platform<select name="streamPlatform">' + streamPlatforms().map(([value, title]) => '<option value="' + value + '"' + (saved.stream?.platform === value ? ' selected' : '') + '>' + title + '</option>').join('') + '</select></label>'
    + streamServerField()
    + '<label>Stream key<input name="streamKey" type="password" autocomplete="off" spellcheck="false" placeholder="' + (state.streamKeyReady ? 'Key set for this session' : 'Enter stream key') + '"></label>'
    + '<label>Destination URL<input name="streamUrl" value="' + esc(saved.stream?.url || '') + '" type="text" autocomplete="off" spellcheck="false" placeholder="' + esc(state.privateStreamReady ? 'Private destination set for this session' : streamUrlPlaceholder()) + '"></label>'
    + '</div>'
    + '<label>Stream tracks<select name="streamTracks">' + [['both','Video + device audio'],['video','Video only'],['audio','Audio only']].map(([id,label])=>'<option value="'+id+'"'+(id===(saved.stream?.video === false ? 'audio' : saved.stream?.audio === false ? 'video' : 'both') ? ' selected' : '')+'>'+label+'</option>').join('') + '</select></label>'
    + '<label class="checkbox"><input type="checkbox" name="clearStreamKey">Clear session key when saving</label>'
    + '<label class="checkbox"><input type="checkbox" name="streamRetry"' + (saved.stream?.autoRetry ? ' checked' : '') + '> Retry dropped broadcasts and reconnect the source phone</label>'
    + '<label class="checkbox"><input type="checkbox" name="streamCopy"' + (saved.stream?.localCopy ? ' checked' : '') + '> Record a local copy while live</label>'
    + '<p id="stream-platform-note">' + esc(streamPlatformNote()) + '</p>'
    + streamCustomSiteFields()
    + '<p>Save your destination, then choose Go live on the Devices page. A private endpoint or stream key lasts for this app session.</p></section>'
    + agentSection()
    + autoPullSection()
    + advancedFlagsSection()
    + '<div class="settings-save action-row"><span id="settings-status" role="status">Saved defaults</span><button class="button primary" type="submit">Save settings</button>'
    + '<button class="button secondary" id="restore-settings" type="button">Restore defaults</button></div>';
  themeSwatches();
  // The kind of the secret decides whether the grid of dots is shown or the
  // field of digits is, so the card is put right after it is built.
  applyLockKind();
  filterSettings();
}

// The swatches of the accent colours.
//
// Each swatch shows the colour itself, so the choice is made by looking. The
// chosen one is marked, and clicking a swatch picks that accent.
function themeSwatches() {
  const box = $('theme-swatches');
  if (!box) return;
  const colors = themeTable().accentColors || {};
  const chosen = $('theme-accent')?.value || state.settings?.theme?.accent;
  box.replaceChildren(...themeAccents().map(([value, title]) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'theme-swatch';
    swatch.dataset.accent = value;
    swatch.title = title;
    swatch.setAttribute('aria-label', title);
    // Every swatch says whether it is the chosen one, so the state is read
    // from the button and not only seen.
    swatch.setAttribute('aria-pressed', value === chosen ? 'true' : 'false');
    swatch.style.background = colors[value] || 'var(--mint)';
    return swatch;
  }));
}

// Show the theme the user is choosing, before it is saved.
//
// The colours are put into the page as a style element, so the page shows the
// choice at once. The saved theme comes back when the settings are saved.
function previewTheme() {
  const accent = $('theme-accent')?.value;
  const contrast = $('settings-form').elements.themeContrast?.value;
  const density = $('settings-form').elements.themeDensity?.value;
  if (!accent) return;
  const style = document.getElementById('theme-preview') || document.createElement('style');
  style.id = 'theme-preview';
  const colors = themeTable().accentColors || {};
  const backdrops = { plain: ['#10191e', '#142127'], soft: ['#121b20', '#18242a'], deep: ['#0a1013', '#0e161a'] };
  const texts = { plain: ['#edf4f3', '#a5b6bb'], soft: ['#e8f0ee', '#9dadb2'], deep: ['#e2ecec', '#93a4a9'] };
  const backdrop = backdrops[contrast] || backdrops.plain;
  const text = texts[contrast] || texts.plain;
  const color = colors[accent] || colors.mint || '#94edca';
  style.textContent = ':root{--bg:' + backdrop[0] + ';--panel:' + backdrop[1]
    + ';--text:' + text[0] + ';--muted:' + text[1] + ';--mint:' + color + ';--accent:' + color
    + ';--radius:' + (density === 'compact' ? '10px' : '14px') + '}';
  if (!style.isConnected) document.head.appendChild(style);
  // The variables are also set on the element itself, because the stylesheet
  // the main process adds comes after this one and would otherwise win.
  const root = document.documentElement;
  for (const [name, value] of Object.entries({
    '--bg': backdrop[0], '--panel': backdrop[1], '--text': text[0], '--muted': text[1],
    '--mint': color, '--accent': color, '--radius': density === 'compact' ? '10px' : '14px',
  })) root.style.setProperty(name, value);
  // The density is an attribute, because a whole rule depends on it.
  root.dataset.density = density === 'compact' ? 'compact' : 'comfortable';
  themeSwatches();
}

// The section of the settings that chooses the look of the page.
//
// The choices are read from the table the main process publishes, so the page
// can only offer an accent the module knows. The accent is shown as a colour
// next to its name, so the choice is made by looking rather than by reading.
function themeSection() {
  const saved = state.settings?.theme || {};
  const accentChoices = themeAccents().map(([value, title]) =>
    '<option value="' + value + '"' + (saved.accent === value ? ' selected' : '') + '>' + title + '</option>').join('');
  const contrastChoices = themeContrasts().map(([value, title]) =>
    '<option value="' + value + '"' + (saved.contrast === value ? ' selected' : '') + '>' + title + '</option>').join('');
  const densityChoices = themeDensities().map(([value, title]) =>
    '<option value="' + value + '"' + (saved.density === value ? ' selected' : '') + '>' + title + '</option>').join('');
  return '<section class="guide-card" id="theme-settings"><h2>Appearance</h2><div class="options">'
    + '<label>Accent colour<select name="themeAccent" id="theme-accent">' + accentChoices + '</select></label>'
    + '<label>Background<select name="themeContrast">' + contrastChoices + '</select></label>'
    + '<label>Row spacing<select name="themeDensity">' + densityChoices + '</select></label>'
    + '</div>'
    + '<div class="theme-swatches" id="theme-swatches" role="group" aria-label="Accent colour"></div>'
    + '<p>The accent colour is used by the buttons, the links and the highlights. The background decides how much light the page has. Compact rows fit more of a phone list on the screen.</p></section>';
}

// The section of the settings that holds the lock of the app.
//
// The lock is set and removed here, and the choices of it — whether it is a
// PIN or a pattern, and when it asks — are saved with the rest of the
// settings.
//
// The secret is never in the form. It is typed into the field, sent to the
// main process, and forgotten: the main process holds the hash of it, and
// the page never sees the hash.
//
// A pattern is drawn, not typed, so there is a grid of nine dots here too.
// The drawn pattern is held in the page until the button is pressed, and it
// is sent as the dots it touches.
function appLockSection() {
  const saved = state.settings?.appLock || {};
  const lock = state.appLock || {};
  const kinds = state.appLockKinds || ['pin', 'pattern'];
  const modes = state.appLockModes || ['launch', 'idle'];
  const minutes = state.appLockIdleMinutes || [1, 2, 5, 10, 15, 30, 60];
  const kindChoices = kinds.map((kind) => '<option value="' + kind + '"'
    + (saved.kind === kind ? ' selected' : '') + '>'
    + (kind === 'pattern' ? 'Pattern' : 'PIN') + '</option>').join('');
  const modeChoices = modes.map((mode) => '<option value="' + mode + '"'
    + (saved.mode === mode ? ' selected' : '') + '>'
    + (mode === 'idle' ? 'After the app has been left alone' : 'Every time the app is opened') + '</option>').join('');
  const minuteChoices = minutes.map((minute) => '<option value="' + minute + '"'
    + (Number(saved.idleMinutes) === minute ? ' selected' : '') + '>'
    + (minute < 60 ? minute + ' minute' + (minute === 1 ? '' : 's') : minute / 60 + ' hour' + (minute === 60 ? '' : 's'))
    + '</option>').join('');
  const on = lock.enabled || saved.enabled;
  // The biometric is only offered where the computer can do one. A machine
  // with no fingerprint reader is not shown a button that cannot work.
  const bio = state.appLockBiometric || { available: false, label: '' };
  const bioOn = Boolean(bio.available && lock.biometric);
  const canSetBiometric = Boolean(bio.available) && !bioOn;
  return '<section class="guide-card" id="app-lock-settings"><h2>App lock</h2>'
    + '<p>' + (on
      ? 'OmniCast is locked. The lock asks for your secret before it shows the phones, and nothing else works until it does.'
      : 'OmniCast is not locked. Anyone who finds the app open on your computer can mirror your phone and use it.') + '</p>'
    + '<div class="options">'
    + '<label>Secret<select name="appLockKind">' + kindChoices + '</select></label>'
    + '<label>Ask for it<select name="appLockMode">' + modeChoices + '</select></label>'
    + '<label>After being left alone for<select name="appLockIdleMinutes">' + minuteChoices + '</select></label>'
    + '</div>'
    + '<label id="app-lock-secret-label">PIN<input name="appLockSecret" type="password" inputmode="numeric" autocomplete="new-password" spellcheck="false" placeholder="'
    + (on ? 'Give the secret again to change it' : 'Four to eight digits') + '"></label>'
    // The pattern is drawn on a grid of nine dots, the way an Android phone
    // is unlocked. It is shown only when the pattern is chosen.
    + '<div id="app-lock-pattern" class="app-lock-pattern" hidden>'
    + '<svg id="app-lock-pattern-lines" class="lock-pattern-lines" viewBox="0 0 300 300" aria-hidden="true">'
    + '<line id="app-lock-pattern-tail" x1="0" y1="0" x2="0" y2="0" stroke="currentColor" stroke-width="4" stroke-linecap="round" opacity="0"></line>'
    + '</svg>'
    + '<div id="app-lock-pattern-dots" class="lock-pattern-dots" role="group" aria-label="The dots of the pattern"></div>'
    + '<p class="lock-note" id="app-lock-pattern-note">Draw the pattern to set it.</p>'
    + '</div>'
    + '<div class="action-row">'
    + '<button type="button" class="button primary" id="app-lock-set">' + (on ? 'Change PIN or pattern' : 'Turn the lock on') + '</button>'
    + (on ? '<button type="button" class="button secondary" id="app-lock-recovery">Generate recovery code</button>' : '')
    + (on ? '<button type="button" class="button secondary" id="app-lock-now">Lock it now</button>' : '')
    + (on ? '<button type="button" class="button danger" id="app-lock-clear">Turn the lock off</button>' : '')
    + '</div>'
    + (bio.available
      ? '<div class="action-row" id="app-lock-biometric-row">'
        + '<button type="button" class="button secondary" id="app-lock-biometric-toggle">'
        + (bioOn ? 'Turn ' + bio.label + ' off' : 'Use ' + bio.label + ' as well') + '</button>'
        + '<p class="lock-note">' + (bioOn
          ? bio.label + ' opens the lock as well as the secret.'
          : 'This computer can use ' + bio.label + '. It will open the lock as well as the secret.') + '</p>'
        + '</div>'
      : '')
    + '<p id="app-lock-status" role="status" aria-live="polite"></p>'
    + '<p>A PIN is four to eight digits. A pattern is drawn on a grid of nine dots and has to touch at least four of them. The secret is not written down: what is kept is a hash of it, stretched so that a list of every four-digit PIN would take too long to try.</p>'
    + '<p>To reset a forgotten PIN or pattern offline, generate a recovery code while unlocked and store it somewhere safe.</p>'
    + '</section>';
}

// The pattern that is drawn in the settings.
//
// The dots are the same nine dots of the unlock screen, and the shape is
// held in the page until the button is pressed. It is sent as the dots it
// touches, the way the unlock screen sends it.
const lockPattern = {
  dots: [],
  drawing: false,
};

// The places of the nine dots, as a share of the size of the pad.
const LOCK_PATTERN_PLACES = [
  [1 / 6, 1 / 6], [1 / 2, 1 / 6], [5 / 6, 1 / 6],
  [1 / 6, 1 / 2], [1 / 2, 1 / 2], [5 / 6, 1 / 2],
  [1 / 6, 5 / 6], [1 / 2, 5 / 6], [5 / 6, 5 / 6],
];

// The dot in the middle of a straight line between two dots.
function lockSkippedDot(from, to) {
  const a = LOCK_PATTERN_PLACES[from];
  const b = LOCK_PATTERN_PLACES[to];
  for (let index = 0; index < 9; index += 1) {
    if (index === from || index === to) continue;
    const c = LOCK_PATTERN_PLACES[index];
    const onLine = Math.abs((a[0] + b[0]) / 2 - c[0]) < 1e-6 && Math.abs((a[1] + b[1]) / 2 - c[1]) < 1e-6;
    if (onLine) return index;
  }
  return null;
}

// Draw the pattern of the settings.
function drawLockPattern() {
  const holder = $('app-lock-pattern-dots');
  const lines = $('app-lock-pattern-lines');
  const tail = $('app-lock-pattern-tail');
  if (!holder || !lines) return;
  if (!holder.children.length) {
    holder.replaceChildren(...Array.from({ length: 9 }, (_, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lock-pattern-dot';
      button.dataset.dot = String(index);
      button.setAttribute('aria-label', 'Dot ' + (index + 1));
      const mark = document.createElement('i');
      button.append(mark);
      return button;
    }));
  }
  for (const line of [...lines.querySelectorAll('line[data-leg]')]) line.remove();
  for (let index = 1; index < lockPattern.dots.length; index += 1) {
    const from = LOCK_PATTERN_PLACES[lockPattern.dots[index - 1]];
    const to = LOCK_PATTERN_PLACES[lockPattern.dots[index]];
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    line.setAttribute('data-leg', '1');
    line.setAttribute('x1', String(from[0] * 300));
    line.setAttribute('y1', String(from[1] * 300));
    line.setAttribute('x2', String(to[0] * 300));
    line.setAttribute('y2', String(to[1] * 300));
    line.setAttribute('stroke', 'currentColor');
    line.setAttribute('stroke-width', '4');
    line.setAttribute('stroke-linecap', 'round');
    lines.append(line);
  }
  if (tail) {
    if (lockPattern.drawing && lockPattern.dots.length) {
      const last = LOCK_PATTERN_PLACES[lockPattern.dots[lockPattern.dots.length - 1]];
      tail.setAttribute('x1', String(last[0] * 300));
      tail.setAttribute('y1', String(last[1] * 300));
      tail.setAttribute('opacity', '1');
    } else {
      tail.setAttribute('opacity', '0');
    }
  }
  for (const dot of holder.children) {
    dot.classList.toggle('on', lockPattern.dots.includes(Number(dot.dataset.dot)));
  }
}

// Show the pattern pad when the pattern is chosen, and hide it otherwise.
function applyLockKind() {
  const form = $('settings-form');
  const kind = form?.elements.appLockKind?.value || 'pin';
  const panel = $('app-lock-pattern');
  const field = form?.elements.appLockSecret;
  const label = $('app-lock-secret-label');
  const isPattern = kind === 'pattern';
  if (panel) panel.hidden = !isPattern;
  if (label) label.hidden = isPattern;
  if (field) field.hidden = isPattern;
  if (!isPattern) {
    lockPattern.dots = [];
    lockPattern.drawing = false;
  }
  drawLockPattern();
}

// The dot the pointer is over, or nothing.
//
// The unlock screen has nine dots as well, and they carry the same mark, so
// the grid of the settings is named here. A dot of the lock screen is never
// taken for a dot of the settings.
function lockDotAt(event) {
  const dot = event.target.closest('#app-lock-pattern-dots [data-dot]');
  if (!dot) return null;
  const index = Number(dot.dataset.dot);
  if (!Number.isInteger(index) || index < 0 || index > 8) return null;
  return index;
}

// The pattern of the settings is drawn the way the one of the unlock screen
// is drawn: the pointer goes down on a dot, and the dots it passes over are
// put in the shape.
document.addEventListener('pointerdown', (event) => {
  const holder = $('app-lock-pattern-dots');
  if (!holder || holder.hidden) return;
  if (!holder.contains(event.target)) return;
  const index = lockDotAt(event);
  if (index === null) return;
  event.preventDefault();
  lockPattern.drawing = true;
  lockPattern.dots = [index];
  drawLockPattern();
  holder.setPointerCapture?.(event.pointerId);
});

document.addEventListener('pointermove', (event) => {
  if (!lockPattern.drawing) return;
  const index = lockDotAt(event);
  if (index === null || lockPattern.dots.includes(index)) return;
  const last = lockPattern.dots[lockPattern.dots.length - 1];
  const skipped = lockSkippedDot(last, index);
  if (skipped !== null && !lockPattern.dots.includes(skipped)) lockPattern.dots.push(skipped);
  lockPattern.dots.push(index);
  drawLockPattern();
});

document.addEventListener('pointerup', (event) => {
  if (!lockPattern.drawing) return;
  lockPattern.drawing = false;
  const index = lockDotAt(event);
  if (index !== null && !lockPattern.dots.includes(index)) lockPattern.dots.push(index);
  drawLockPattern();
  const note = $('app-lock-pattern-note');
  if (note) {
    note.textContent = lockPattern.dots.length < 4
      ? 'Draw a pattern of at least four dots.'
      : 'The pattern touches ' + lockPattern.dots.length + ' dots.';
  }
});

// Do the thing the person asked for with the lock.
//
// The secret is read from the field, sent to the main process, and the field
// is emptied straight away: the secret does not stay in the page.
//
// The choices of the lock — the kind and when it asks — are saved with the
// rest of the settings, so that they take effect even if the app is closed.
async function appLockAction(which) {
  const form = $('settings-form');
  const status = $('app-lock-status');
  const field = form?.elements.appLockSecret;
  const kind = form?.elements.appLockKind?.value || 'pin';
  const say = (text) => { if (status) status.textContent = text; };

  if (which === 'app-lock-now') {
    const answer = await invoke(window.omni.appLockNow());
    say(answer?.result?.message || '');
    return;
  }

  if (which === 'app-lock-biometric') {
    const lock = state.appLock || {};
    const answer = lock.biometric
      ? await invoke(window.omni.appLockBiometricDisable())
      : await invoke(window.omni.appLockBiometricEnable());
    say(answer?.result?.message || '');
    if (answer) settingsForm();
    return;
  }

  if (which === 'app-lock-clear') {
    // The secret has to be given before the lock is turned off, so that a
    // locked app cannot be unlocked by asking for the settings. The pattern
    // is drawn on the grid, so it is read from there.
    const secret = kind === 'pattern'
      ? lockPattern.dots.join('-')
      : (field ? field.value : '');
    if (!secret || (kind === 'pattern' && lockPattern.dots.length < 4)) {
      say(kind === 'pattern'
        ? 'Draw your pattern first, then turn the lock off.'
        : 'Type your secret first, then turn the lock off.');
      return;
    }
    const answer = await invoke(window.omni.appLockClear(secret));
    if (!answer) { say('That is not the right secret.'); return; }
    if (field) field.value = '';
    lockPattern.dots = [];
    drawLockPattern();
    say(answer.result?.message || 'The lock is off.');
    await saveAppLockChoices();
    return;
  }

  // The secret is set.
  const secret = kind === 'pattern'
    ? lockPattern.dots.join('-')
    : (field ? field.value : '');
  if (kind === 'pattern' && lockPattern.dots.length < 4) {
    say('Draw a pattern of at least four dots first.');
    return;
  }
  if (kind !== 'pattern' && !secret) { say('Type a secret first.'); return; }
  const answer = await invoke(window.omni.appLockSet(secret, kind));
  if (!answer) { say('That secret cannot be used.'); return; }
  if (field) field.value = '';
  lockPattern.dots = [];
  drawLockPattern();
  say(answer.result?.message || 'The lock is on.');
  await saveAppLockChoices();
}

// Save the choices of the lock, without the secret.
//
// The secret is not one of them: it was already sent, and it never sits in
// the form.
async function saveAppLockChoices() {
  const form = $('settings-form');
  if (!form) return;
  await invoke(window.omni.settings({
    appLock: {
      kind: form.elements.appLockKind?.value || 'pin',
      mode: form.elements.appLockMode?.value || 'launch',
      idleMinutes: Number(form.elements.appLockIdleMinutes?.value) || 5,
    },
  }));
  settingsForm();
}

// Put the preview away.
//
// The preview sets the colours on the root element itself, so it is seen
// straight away. The saved theme is put there by the main process, so the
// preview has to go when the settings come back.
function clearThemePreview() {
  const root = document.documentElement;
  for (const name of ['--bg', '--panel', '--text', '--muted', '--mint', '--accent', '--radius']) {
    root.style.removeProperty(name);
  }
  const style = document.getElementById('theme-preview');
  if (style) style.remove();
}

// The section of the settings that pulls the files of the phone.
//
// The files that arrive in the watched folder of the phone are pulled to this
// computer. The watched folder is one of the folders the main process
// publishes, so the page can only offer a folder the phone really has.
function autoPullSection() {
  const saved = state.settings?.autoPull || {};
  const folders = state.autoPull?.folders || [];
  const options = folders.map(folder => '<option value="' + folder + '"' + (saved.folder === folder ? ' selected' : '') + '>' + folder + '</option>').join('');
  // The intervals are published by the main process, so the page offers the
  // ones the module accepts. The last one is not a time but the choice not to
  // check the phone at all.
  const intervals = state.autoPull?.intervals || [10, 20, 30, 60, 120, 1800, 3600];
  const chosen = Number(saved.intervalSeconds);
  const intervalOptions = intervals.map(seconds => '<option value="' + seconds + '"'
    + (chosen === seconds ? ' selected' : '') + '>' + (state.autoPull?.intervalLabels?.[seconds]
      || (seconds < 60 ? seconds + ' seconds' : seconds / 60 + ' minutes')) + '</option>').join('')
    + '<option value="0"' + (chosen === 0 ? ' selected' : '') + '>Never</option>';
  return '<section class="guide-card" id="auto-pull"><h2>Files from the phone</h2><div class="options">'
    + '<label>Watched folder<select name="autoPullFolder">' + options + '</select></label>'
    + '<label>Check every<select name="autoPullInterval">' + intervalOptions + '</select></label></div>'
    + '<label class="checkbox"><input name="autoPullEnabled" type="checkbox"' + (saved.enabled ? ' checked' : '') + '> Pull new files to this computer</label>'
    + '<p>The files that arrive in the watched folder of the phone are copied to this computer, into a folder of their own. A file that is already on the phone is not pulled again. <strong>Never</strong> turns the timed check off; the button that checks the phone by hand still works.</p></section>';
}

// The Advanced section of the settings.
//
// The flags are built from the table the main process publishes, so the page
// can only offer the options the native client knows. Every flag is a
// separate field, so the form reads them back by name.
function advancedFlagsSection() {
  const table = state.advancedFlagTable || [];
  const saved = state.settings?.advancedFlags || {};
  if (!table.length) return '';
  const toggles = table.filter(flag => !flag.choices && !flag.free);
  const pickers = table.filter(flag => flag.choices);
  const fields = table.filter(flag => flag.free);
  const part = (title, body, note) => body ? '<h3>' + title + '</h3>' + body + (note ? '<p>' + note + '</p>' : '') : '';
  const toggle = (flag) => '<label class="checkbox"><input name="flag:' + esc(flag.id) + '" type="checkbox"'
    + (saved[flag.id] ? ' checked' : '') + '> ' + esc(flag.label) + '</label>';
  const picker = (flag) => '<label>' + esc(flag.label) + '<select name="flag:' + esc(flag.id) + '">'
    + flag.choices.map((choice) => '<option value="' + esc(choice.value) + '"'
      + (saved[flag.id] === choice.value ? ' selected' : '') + '>' + esc(choice.label) + '</option>').join('')
    + '</select></label>';
  const field = (flag) => '<label>' + esc(flag.label) + '<input name="flag:' + esc(flag.id) + '" type="text" value="'
    + esc(saved[flag.id] || '') + '" placeholder="Not set" spellcheck="false" autocomplete="off"></label>';
  return '<section class="guide-card" id="advanced-flags"><h2>Advanced mirror options</h2>'
    + part('Behaviour', toggles.map(toggle).join(''), 'These are the options of the mirror engine itself.')
    + part('Engine', pickers.map(picker).join(''), '')
    + part('Values', '<div class="options">' + fields.map(field).join('') + '</div>', '')
    + '<p>The camera options only apply to a camera mirror, the sound options only when the mirror has sound, and the virtual display name only when the mirror creates a new display. A value that the engine refuses is left out and the mirror starts with its own default.</p></section>';
}

function mirrorShortcuts() {
  const names = { lctrl: 'Left Ctrl', rctrl: 'Right Ctrl', lalt: 'Left Alt', ralt: 'Right Alt',
    lsuper: 'Left Super', rsuper: 'Right Super' };
  const mod = names[state.settings?.advancedFlags?.shortcutMod] || 'Left Alt or Left Super';
  const keys = [['F', 'Toggle fullscreen'], ['G', 'Show actual pixels'], ['W', 'Fit window to picture'],
    ['← / →', 'Rotate picture'], ['Z', 'Pause display'], ['Shift + Z', 'Resume display'], ['Shift + R', 'Reset video capture']];
  return '<details id="mirror-shortcuts"' + (shortcutsOpen ? ' open' : '') + '><summary>Mirror window shortcuts</summary><p>Focus the mirror and hold <strong>' + mod
    + '</strong> while pressing a key. Super is Command on macOS and the Windows key on Windows.</p><dl class="mirror-shortcuts">'
    + keys.map(([key, action]) => '<div><dt><kbd>' + key + '</kbd></dt><dd>' + action + '</dd></div>').join('') + '</dl></details>';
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

  // The quick settings of the connected phone.
  //
  // The phone is asked which tiles it has, and only those are offered. A
  // phone with no NFC radio has no NFC tile, and a phone without a camera
  // has no camera tile, so the panel matches the phone instead of offering
  // everything and failing on half of it.
  const own = deviceTileGroups.get(current().phone?.key);
  const states = deviceTileStates.get(current().phone?.key);
  const tileRows = own?.length
    ? own.map((group) => '<h3 class="shortcut-group">' + esc(group.name) + '</h3><div class="pad">'
      + group.tiles.map((tile) => tileButton(tile, disabled, states)).join('') + '</div>').join('')
    : '';

  const onCount = states ? Object.values(states).filter(Boolean).length : 0;
  const knownCount = states ? Object.keys(states).length : 0;

  return '<section class="card"><div class="card-head"><h2>Quick Settings</h2>'
    + (own?.length
      ? '<span class="capture-note">Tiles this phone has'
        + (knownCount ? ' · ' + onCount + ' on' : '') + '</span>'
      : '') + '</div>'
    + (tileRows || '<p class="capture-note">Asking the phone which quick settings it has…</p>')
    + Object.entries(nativeShortcuts).map(([group, buttons]) => '<h3 class="shortcut-group">' + group + '</h3><div class="pad">'
      + buttons.map((id) => catalog.get(id)).filter(Boolean).map((control) => controlButton(control, disabled)).join('')
      + '</div>').join('')
    + '<div class="action-row device-tools"><button type="button" class="button secondary" data-key="quickSettings"'
    + disabled + '>Open Android tiles</button><button type="button" class="link" data-action="loadTiles"' + disabled
    + '>Load pinned app tiles</button></div>'
    + (customTiles ? '<h3 class="shortcut-group">Pinned app tiles</h3><div class="pad">' + customTiles + '</div>'
      : tiles ? '<p class="capture-note">No app tiles are pinned for this Android user.</p>' : '')
    + '<p class="capture-note">Open Android tiles for device-specific and installed app shortcuts such as Flashlight, Camera access, and Quick Share.</p>'
    + appShortcutsSection(disabled) + '</section>';
}

// The apps of the connected phone, as buttons that open them.
//
// The list comes from the phone, so it matches whatever is installed rather
// than a fixed set that would be wrong on half the phones. With a hundred and
// sixty apps on a phone a full grid is unusable, so it is shown as a search
// box over a short list: the filter is applied as the person types and the
// list is capped, with a note saying how many more there are.
function appShortcutsSection(disabled) {
  const key = current().phone?.key;
  const apps = deviceApps.get(key);
  const filter = (deviceAppFilter.get(key) || '').trim();
  if (!apps) {
    return '<h3 class="shortcut-group">Apps</h3><div class="action-row device-tools">'
      + '<button type="button" class="button secondary" data-action="loadApps"' + disabled + '>Load installed apps</button></div>';
  }
  if (!apps.known) {
    return '<h3 class="shortcut-group">Apps</h3>'
      + '<p class="capture-note">The phone did not list its apps. Unlock it and try again.</p>';
  }
  if (!apps.apps.length) {
    return '<h3 class="shortcut-group">Apps</h3>'
      + '<p class="capture-note">This phone has no launchable apps.</p>';
  }
  const needle = filter.toLowerCase();
  const matched = needle
    ? apps.apps.filter(app => app.label.toLowerCase().includes(needle) || app.package.toLowerCase().includes(needle))
    : apps.apps;
  const shown = matched.slice(0, APP_SHORTCUT_LIMIT);
  const rows = shown.map(app => '<button type="button" class="button secondary app-shortcut" data-open-app="'
    + esc(app.package) + '" title="' + esc(app.package) + '"' + disabled + '>' + esc(app.label) + '</button>').join('');
  const more = matched.length - shown.length;
  return '<h3 class="shortcut-group">Apps</h3>'
    + '<div class="app-filter"><label>Find an app<input type="search" data-app-filter value="' + esc(filter)
    + '" placeholder="Search ' + apps.apps.length + ' apps"' + disabled + '></label></div>'
    + (rows ? '<div class="pad app-pad">' + rows + '</div>' : '<p class="capture-note">No app matches that.</p>')
    + (more > 0 ? '<p class="capture-note">' + more + ' more app' + (more === 1 ? '' : 's')
      + (needle ? ' match. Keep typing to narrow it.' : ' not shown. Search to find one.') + '</p>' : '')
    + '<p class="capture-note">Opening an app takes the phone away from the mirror until you come back.</p>';
}

// A quick settings tile of the connected phone.
//
// The tile is switched with the phone's own command, so the phone behaves
// exactly as it would when the tile is pulled down on the phone itself.
//
// A tile the app has no safe command for is shown as a plain note rather
// than a button, so a person is never offered a control that does nothing.
//
// A tile whose state the phone has answered carries that state, so the panel
// says which tiles are on instead of making the user pull the shade down to
// find out.
function tileButton(tile, disabled, states) {
  const known = states && tile.spec in states;
  const on = known && states[tile.spec];
  if (!tile.switchable) {
    return '<span class="button secondary tile-readonly" title="'
      + esc(tile.label) + ' is on the phone\'s own quick settings">' + controlIcon(tile.icon)
      + '<span>' + esc(tile.label) + '</span></span>';
  }
  const state = known ? (on ? ' · on' : ' · off') : '';
  return '<button type="button" class="button secondary tile-button'
    + (known ? (on ? ' is-on' : ' is-off') : '') + '"'
    + ' data-device-tile="' + esc(tile.spec) + '"'
    + ' aria-pressed="' + (known ? String(on) : 'false') + '"'
    + ' title="' + esc(tile.label) + (known ? ' — ' + (on ? 'on' : 'off') : '') + '"' + disabled + '>'
    + controlIcon(tile.icon) + '<span>' + esc(tile.label) + state + '</span></button>';
}

// The virtual keyboard.
//
// The keys are sent to the phone as they are pressed, through the control
// relay, so the text appears in the Android field as the user types. The
// text field of the dialog is a preview of what was typed.
//
// The layout comes from the main process, which builds it from the key
// table, so the page and the native client always agree on the key ids.
function showVirtualInput(type, phone, route) {
  if (route?.state !== 'device') return;
  virtualTarget = { key: phone.key, kind: route.kind, type };
  virtualShift = false;
  virtualSymbols = false;
  virtualLayer = 'letters';
  const dial = type === 'dial';
  $('virtual-title').textContent = dial ? 'Phone dial pad' : 'Virtual keyboard';
  $('virtual-hint').textContent = dial
    ? 'Type a number, then open the phone’s dialer to review it.'
    : 'Focus a text field on Android, then type. Every key is sent as you press it.';
  $('virtual-field-label').firstChild.textContent = dial ? 'Phone number ' : 'Text ';
  $('virtual-field').value = '';
  $('virtual-field').inputMode = dial ? 'tel' : 'text';
  $('virtual-field').maxLength = dial ? 45 : 256;
  $('virtual-field').readOnly = !dial;
  $('virtual-submit').textContent = dial ? 'Open in dialer' : 'Copy to clipboard';
  $('virtual-submit').className = dial ? 'button primary' : 'button secondary';
  renderVirtualKeys();
  $('virtual-dialog').showModal();
}

// Draw the keys of the keyboard.
//
// The layout is asked for from the main process, which holds the key table.
// The layer says which keys are open, so the switcher is drawn from the
// names the main process knows and not from a list typed out here.
async function renderVirtualKeys() {
  const dial = virtualTarget?.type === 'dial';
  const reply = await invoke(window.omni.virtualKeyboardLayout(virtualTarget?.type || 'text', {
    layer: virtualLayer,
    symbols: virtualSymbols,
    shifted: virtualShift,
  }));
  if (!reply) return;
  const rows = reply.result?.rows || [];
  const key = (id, label, modifiers, text) => '<button type="button" class="button secondary" data-virtual="' + esc(id)
    + '"' + (modifiers?.length ? ' data-modifiers="' + esc(modifiers.join(',')) + '"' : '')
    + (text ? ' data-text="' + esc(text) + '"' : '') + '>' + esc(label) + '</button>';
  $('virtual-keys').className = dial ? 'virtual-keys dial-keys' : 'virtual-keys';
  $('virtual-keys').innerHTML = rows.map((row) => '<div>' + row
    .map(entry => key(entry.id, entry.label, entry.modifiers, entry.text)).join('') + '</div>').join('')
    + '<div class="virtual-tools">'
    + (dial ? '' : key('__shift', virtualShift ? 'ABC' : '⇧') + key('__symbols', virtualSymbols ? '123' : '?123') + key('space', 'Space', [], ' '))
    + key('backspace', '⌫') + (dial ? key('plus', '+', [], '+') : key('enter', 'Enter'))
    + '</div>'
    + (dial ? '' : layerSwitcher());
}

// The row of buttons that choose the layer.
//
// The names are the ones the main process knows, so a layer that is added
// there shows up here without a second list to keep in step.
function layerSwitcher() {
  const names = state.virtualLayers || [];
  if (!names.length) return '';
  const labels = {
    letters: 'ABC',
    symbols: '?123',
    numbers: '123',
    navigation: 'Move',
    functions: 'F1-12',
  };
  return '<div class="virtual-layers">' + names.map(name =>
    '<button type="button" class="button secondary" data-virtual-layer="' + esc(name) + '"'
    + ' aria-pressed="' + (virtualLayer === name ? 'true' : 'false') + '">'
    + esc(labels[name] || name) + '</button>').join('') + '</div>';
}

// Press a key of the virtual keyboard.
//
// The two layer keys are handled here, because they only change the layout.
// Every other key is sent to the phone as it is pressed, through the control
// relay when there is one and through the ADB fallback otherwise.
async function pressVirtualKey(button) {
  const id = button.dataset.virtual;
  if (!virtualTarget) return;
  if (id === '__shift') {
    virtualShift = !virtualShift;
    renderVirtualKeys();
    return;
  }
  if (id === '__symbols') {
    virtualSymbols = !virtualSymbols;
    virtualShift = false;
    // The symbol toggle is the older way of asking for the symbol layer, so
    // the layer follows it and the switcher stays true to what is on screen.
    virtualLayer = virtualSymbols ? 'symbols' : 'letters';
    renderVirtualKeys();
    return;
  }
  const modifiers = (button.dataset.modifiers || '').split(',').filter(Boolean);
  const target = virtualTarget;
  const field = $('virtual-field');
  if (target.type === 'dial') {
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? start;
    if (id === 'backspace') field.setRangeText('', start === end ? Math.max(0, start - 1) : start, end, 'end');
    else if (button.dataset.text && field.value.length - (end - start) < field.maxLength) field.setRangeText(button.dataset.text, start, end, 'end');
    field.focus();
    return;
  }
  const reply = await invokeKind(window.omni.virtualKey(target.key, target.kind, id, modifiers));
  if (!reply || target !== virtualTarget) return;
  // The shift modifier is sticky: it applies to one letter and then clears.
  const shiftCleared = virtualShift && Boolean(button.dataset.text);
  if (shiftCleared) {
    virtualShift = false;
    renderVirtualKeys();
  }
  if (virtualTarget.type !== 'dial') {
    // The preview mirrors what was typed on the phone, so it holds the
    // character the key makes and not the label the key shows.
    const text = id === 'backspace' ? null : button.dataset.text;
    if (id === 'backspace') {
      const start = field.selectionStart ?? field.value.length;
      const end = field.selectionEnd ?? start;
      field.setRangeText('', start === end ? Math.max(0, start - 1) : start, end, 'end');
    } else if (text && field.value.length < field.maxLength) {
      const start = field.selectionStart ?? field.value.length;
      const end = field.selectionEnd ?? start;
      field.setRangeText(text, start, end, 'end');
    }
    field.focus();
  }
}

function otgButton() {
  return '<button type="button" class="button secondary" data-action="' + (state.otg ? 'stopOtg' : 'otg')
    + '" aria-pressed="' + (state.otg ? 'true' : 'false') + '">'
    + controlIcon('usb') + (state.otg ? 'Stop USB input' : 'USB input without debugging') + '</button>';
}

// The clipboard section of the phone controls.
//
// The clipboard travels over the control relay, so it needs a live session
// that carries one. Without it the buttons are shown as unavailable rather
// than hidden, so the feature is discoverable.
function renderClipboard(phone, route) {
  const ready = route?.state === 'device';
  const active = state.sessions.find((item) => item.key === phone.key && item.kind === route?.kind);
  const usable = Boolean(ready && active?.hasRelay);
  const off = usable ? '' : ' disabled';
  const reason = !ready ? 'Connect the phone to use the clipboard.'
    : !active ? 'Start a mirror session to use the clipboard.'
    : !active.hasRelay ? 'This session has no control relay, so the clipboard is unavailable.'
    : '';
  return '<div class="clipboard-block"><h3 class="shortcut-group">Clipboard</h3>'
    + '<div class="action-row">'
    + '<button type="button" class="button secondary" data-action="clipboardPush"' + off + '>Send computer clipboard</button>'
    + '<button type="button" class="button secondary" data-action="clipboardGet"' + off + '>Read phone clipboard</button>'
    + '</div>'
    + '<label class="clipboard-text">Type and send<input id="clipboard-text" type="text" maxlength="4096"'
    + (usable ? '' : ' disabled') + ' placeholder="Text to paste on the phone"></label>'
    + '<div class="action-row"><button type="button" class="button secondary" data-action="clipboardSend"' + off + '>Send and paste</button></div>'
    + (reason ? '<p class="capture-note">' + esc(reason) + '</p>' : '')
    + '<p class="capture-note">The clipboard travels between this computer and the phone. It is never written to a log or a file.</p>'
    + '</div>';
}

// The files that arrive on the phone.
//
// The phone is checked now and then, and the files that were not there at the
// last check are pulled to this computer. The section shows the folder that
// is watched, where the pulled files land, and what arrived last.
function renderAutoPull(phone, route) {
  const ready = route?.state === 'device';
  const autoPull = state.autoPull || {};
  const phoneState = autoPull.phones?.[phone.key];
  const arrivals = phoneState?.arrivals || [];
  const last = arrivals[0];
  const enabled = autoPull.enabled;
  // How often the phone is checked. The interval may be as long as an hour,
  // and it may be zero, which means the phone is not checked on a timer.
  const seconds = Number(autoPull.intervalSeconds);
  const interval = autoPull.intervalLabels?.[seconds]
    || (seconds < 60 ? seconds + ' seconds' : seconds / 60 + ' minutes');
  const timing = seconds > 0
    ? 'New files are pulled every ' + esc(interval) + '.'
    : 'The phone is not checked on a timer. Use “Pull new files now” to pull them.';
  return '<div class="auto-pull-block"><h3 class="shortcut-group">Files from the phone</h3>'
    + '<div class="action-row">'
    + '<button type="button" class="button secondary" data-action="autoPullCheck"' + (ready ? '' : ' disabled') + '>Pull new files now</button>'
    + '<button type="button" class="link" data-action="autoPullDestination">Choose destination</button>'
    + (last ? '<button type="button" class="link" data-action="autoPullReveal">Show pulled files</button>' : '')
    + '</div>'
    + '<p class="capture-note">' + (enabled
      ? 'Watching ' + esc(autoPull.folder) + ' on the phone. ' + timing
      : 'Pulling files from the phone is off. Turn it on in the settings.') + '</p>'
    + (last ? '<p class="capture-note" role="status">Last pulled: ' + esc((last.files || []).join(', ')) + '</p>' : '')
    + (phoneState?.error ? '<p class="capture-note" role="status">' + esc(phoneState.error) + '</p>' : '')
    + '</div>';
}

// What the transfers that have finished cost.
//
// A transfer that feels slow can be slow because of the phone, the cable or
// the app, and the numbers are what tell them apart. The rows carry no file
// name and no path, so nothing here can point at one file.
function renderTransferHistory() {
  const rows = state.transferRows || [];
  if (!rows.length) return '';
  const totals = state.transferTotals || {};
  const list = rows.map(row => '<li><span>' + esc(row.direction) + '</span>'
    + '<span>' + esc(row.text) + '</span></li>').join('');
  return '<details class="transfer-history"><summary>Recent transfers'
    + (totals.size ? ' · ' + esc(totals.size) + ' in ' + esc(totals.time) : '') + '</summary>'
    + '<ul>' + list + '</ul>'
    + (totals.rate ? '<p class="capture-note">Average ' + esc(totals.rate) + ' across ' + totals.count + ' transfers.</p>' : '')
    + '</details>';
}

// Send the clipboard of this computer to the phone, without pasting it.
// The user can then paste it on the phone where they want it.
async function pushComputerClipboard(phone, route) {
  let text;
  try { text = await navigator.clipboard.readText(); }
  catch { showNotice('The computer clipboard could not be read. Allow clipboard access, or type the text below.', 'caution'); return; }
  if (!text) { showNotice('The computer clipboard is empty.', 'caution'); return; }
  const reply = await invokeKind(window.omni.clipboardPush(phone.key, route.kind, text));
  if (reply) showNotice('The computer clipboard is now on the phone. Paste it where you want it.', 'success');
}

// Read the clipboard of the phone and put it on the clipboard of this
// computer.
async function readPhoneClipboard(phone, route) {
  const reply = await invokeKind(window.omni.clipboardGet(phone.key, route.kind));
  if (!reply) return;
  const text = reply.result ?? '';
  if (!text) { showNotice('The phone clipboard is empty.', 'caution'); return; }
  try { await navigator.clipboard.writeText(text); }
  catch { showNotice('The phone clipboard was read, but this computer refused it. Allow clipboard access.', 'caution'); return; }
  showNotice('The phone clipboard is now on the computer.', 'success');
}

// Send a typed text to the phone and paste it into the focused field.
async function sendClipboardText(phone, route) {
  const field = $('clipboard-text');
  const text = field?.value || '';
  if (!text.trim()) { showNotice('Type the text to send to the phone.', 'caution'); return; }
  const reply = await invokeKind(window.omni.clipboardSet(phone.key, route.kind, text));
  if (!reply) return;
  field.value = '';
  showNotice('The text was pasted on the phone.', 'success');
}

function renderDetail() {
  const focusedOption = document.activeElement?.dataset.config;
  const advancedField = document.activeElement?.dataset.advanced;
  const { phone, route, active, desktop } = current();
  selectMirrorPreferences(phone?.key);
  if (!phone) {
    $('device-detail').innerHTML = '<div class="empty"><img class="empty-mark" src="omnicast.png" alt=""><h1>Connect a phone</h1>'
      + '<p>Choose Add phone to scan USB, pair Android over Wi-Fi, or set up Apple screen sharing.</p>'
      + '<div class="action-row"><button type="button" class="button primary" data-page="setup">Open setup guide</button>'
      + '<button type="button" class="button secondary" data-action="pair">Connect over Wi‑Fi</button>' + otgButton() + '</div></div>';
    updateControlHighlights();
    return;
  }
  const openMetrics = $('performance')?.dataset.phone===phone.key ? [...$('performance').querySelectorAll('[data-metric][open]')].map(d=>d.dataset.metric) : [];
  const ready = route?.state === 'device';
  const disabled = ready ? '' : ' disabled';
  const lock = Boolean(active);
  const canStart = ready && !lock && !pendingSessions.has(phone.key + '|' + route.kind) ? '' : ' disabled';
  const total = state.sessions.filter((item) => item.key === phone.key);
  // The buttons say what they do next, so the user can tell from the label
  // alone whether the feature is already on.
  const desktopSession = Boolean(desktop);
  const talkBackOn = Boolean(state.talkBack?.[phone.key]);
  const connections = phone.connections.map((item) => '<option value="' + item.kind + '"' + (item.kind === transport ? ' selected' : '') + '>'
    + esc(routes[item.kind] || item.kind) + (item.usbPath ? ' · path ' + esc(item.usbPath) : '') + (item.state === 'device' ? '' : ' · ' + esc(item.state)) + '</option>').join('');
  const usbRoute = phone.connections.find(link => link.kind === 'usb' && link.state === 'device');
  const assisted = usbRoute && state.usbWireless?.find(item => item.key === phone.key && item.transport === usbRoute.transport);
  const wirelessHint = usbRoute ? '<div class="usb-wifi-shortcut"><button type="button" class="link" data-action="usbWireless">Set up Wi-Fi over USB</button>'
    + (assisted?.connected ? '<span>Wi-Fi connected</span>' : assisted?.address ? '<span>TLS connect · ' + esc(assisted.address) + '</span>' : '')
    + '</div>' : '';
  const routeSelect = connections ? '<label>Connection <select id="route">' + connections + '</select></label>' : '';
  let live = total.map((item) => '<button type="button" class="chip active" data-route="' + esc(item.kind) + '">'
    + esc(routes[item.kind]) + ' · ' + (item.finalizing ? 'Finishing' : item.recording ? 'Recording' : 'Live') + '</button>').join('');
  if (active?.externalDisplay) live += '<span class="chip active">' + esc(active.externalDisplay) + '</span>';
  // The desktop mode is a session of its own, so it has its own chip.
  if (desktop) live += '<span class="chip active">Desktop mode</span>';
  if (active?.recordingReady && !active.finalizing) live += sessionClock(active);
  // Where the sound is being heard. Without this a person watching a mirror
  // cannot tell whether the sound is on the phone, on this computer, on both,
  // or nowhere at all, and the choice is only visible before a mirror starts.
  const soundRoute = active?.audio === 'off' ? '' : active?.audioRoute;
  if (soundRoute && soundRoute !== 'off') {
    const label = (audioRoutes().find(item => item[0] === soundRoute) || [])[1];
    if (label) live += '<span class="chip active">Sound: ' + esc(label) + '</span>';
  }
  if (active?.micActive) live += '<span class="chip capture">● Mic active</span>';
  if (active?.cameraActive) live += '<span class="chip capture">● Camera active</span>';
  if (active?.keepActive) live += '<span class="chip active">Keep awake</span>';
  const handoff = active?.screenSampleId ? '<div id="native-screen-hint" hidden><p role="status"></p>'
    + '<button type="button" class="button secondary" data-action="talkBack">Listen with TalkBack</button></div>' : '';
  const accessHint = route?.state === 'unauthorized'
    ? '<p class="capture-note">Unlock the phone and tap <strong>Allow USB debugging</strong>. <button type="button" class="link" data-page="setup">Setup guide ↗</button></p>' : '';
  const audioItems = [['off', 'Muted'], ['output', 'Phone media sound'], ['mic', 'Phone microphone']];
  audioItems.push(['both', 'Media + mic (recording)']);
  // The route says where the sound is heard. It only makes sense when
  // something is heard at all, so it is hidden while the sound is muted.
  const routeChoice = config.audio === 'off' ? '' : selectElement('Sound goes to', 'audioRoute', audioRoutes(), lock);
  const routeNote = config.audio === 'off' ? '' : '<p class="capture-note">' + esc(audioRouteHints()[config.audioRoute] || audioRouteHints().device) + '</p>';
  const connectionHint = transport === 'wifi' ? '<p class="capture-note">Changing Wi‑Fi on the phone can close this connection.</p>' : '';
  const xiaomiInput = ready && phone.brand === 'Xiaomi' ? '<p class="capture-note">If MIUI blocks the phone buttons, open Developer options, enable <strong>USB debugging (Security settings)</strong>, then restart the phone and reconnect. <button class="link" type="button" data-key="developer">Open Developer options ↗</button></p>' : '';

  $('device-detail').innerHTML = '<div class="detail-top"><div class="detail-id">' + silhouette(phone, true) + '<div>' + brandMark(phone) + '<h1>' + esc(nameOf(phone))
    + '</h1><p>' + esc(phone.model + ' · ' + deviceStatus(phone)) + '</p></div></div><div class="toolbar">'
    + (phone.canSave ? '<button type="button" class="button secondary" data-action="save">' + (phone.saved ? 'Edit saved device' : 'Save device') + '</button>' : '')
    + (phone.saved ? '<button type="button" class="link" data-action="forget">Forget</button>' : '') + '</div></div>'
    + (phone.photo ? '' : '<div class="device-photo-options"><span>Using a device icon</span>'
      + (phone.photoState === 'offline' ? '<span class="photo-why">The model photo needs an internet connection. Connect to the internet and it is fetched on its own.</span>'
        : phone.photoState === 'none' ? '<span class="photo-why">No free photo of this model was found. You can choose one from your computer.</span>' : '')
      + (phone.catalogPhoto ? '<button type="button" class="link" data-action="productPhoto">' + (phone.photoState ? 'Try again' : 'Find model photo') + '</button>' : '')
      + '<button type="button" class="link" data-action="localPhoto">Choose photo…</button>' + phoneDBLink(phone) + '</div>')
    + '<section class="card"><div class="card-head"><h2>Mirror &amp; record</h2><div id="live-badges" class="toolbar">' + live + '</div></div>'
    + (!connections && !total.length ? '<div class="mirror-offline"><p>Reconnect this phone over USB or Wi-Fi to mirror or record.</p>'
      + '<div class="action-row"><button type="button" class="button primary" data-page="setup">Open setup guide</button>'
      + '<button type="button" class="button secondary" data-action="pair">Connect over Wi-Fi</button>'
      + '<button type="button" class="link" data-page="calls">Call capture &amp; library</button></div></div>'
      : handoff + accessHint + '<div class="options">' + routeSelect
    + selectElement('Picture', 'source', [['screen', 'Phone screen'], ['back', 'Rear camera'], ['front', 'Front camera']], lock)
    + selectElement('Sound', 'audio', audioItems, lock)
    + routeChoice
    + selectElement('Resolution limit', 'size', videoSizes, lock)
    + selectElement('Frame rate limit', 'fps', [['0', 'Automatic'], ...[15, 30, 60, 90, 120].map((n) => [String(n), n + ' fps'])], lock)
    + selectElement('Video codec', 'codec', [['h264', 'H.264'], ['h265', 'H.265 (HEVC)'], ['av1', 'AV1']], lock)
    + selectElement('Video bitrate', 'bitRate', [2, 4, 8, 12, 16, 24].map((n) => [String(n), n + ' Mb/s']), lock)
    + selectElement('Video decoding', 'decoder', [['auto', 'Automatic (prefer hardware)'], ['hardware', 'Hardware acceleration'], ['software', 'Software decoding']], lock)
    + selectElement('Keyboard input', 'keyboard', keyboardModes, lock)
    + '</div>'
    + '<label class="checkbox"><input type="checkbox" id="mirror-remember"' + (phoneChoices('mirror', phone.key) ? ' checked' : '') + '> Remember mirror options for this phone</label>'
    + (active?.physicalFallback ? '<p class="capture-note">Physical mouse and keyboard are active because MIUI blocked standard input. Press Alt or Command to release the pointer.</p>' : '')
    + (active?.uhidAllowed === false ? '<p class="capture-note">This phone does not allow a USB gamepad, so the controller is not forwarded to it. The rest of the mirror keeps working.</p>' : '')
    + (config.audio === 'both' && !state.canMix ? '<p class="capture-note">Install FFmpeg and reopen OmniCast to mix phone media and microphone.</p>' : '')
    + (config.audio === 'mic' || config.audio === 'both' || config.source !== 'screen' ? '<p class="capture-note">Starting this session will use the selected phone microphone or camera.</p>' : '')
    + routeNote
    + '<div class="action-row">'
    + (active
      ? '<button type="button" class="button danger" data-action="stop"' + (active.finalizing ? ' disabled' : '') + '>'
        + (active.finalizing ? 'Saving recording…' : active.recording ? 'Stop &amp; save' : 'Stop mirror') + '</button>'
      : '<button type="button" class="button primary" data-action="mirror"' + canStart + '>Mirror &amp; Control</button>'
        + '<button type="button" class="button secondary" data-action="view"' + canStart + '>View only</button>'
        + '<button type="button" class="button secondary" data-action="record"' + canStart + '>Record video</button>'
        + '<button type="button" class="button secondary" data-action="recordAudio"' + canStart + '>Record audio</button>')
    + '<button type="button" class="button secondary" data-broadcast-manager>Broadcast panel</button>'
    + (!active ? '<button type="button" class="button secondary" data-action="goLive"' + canStart + '>Go live</button>' : '')
    + '<button type="button" class="button secondary" data-page="calls">Call capture &amp; library</button>'
    + '<button type="button" class="button secondary" data-key="clearRecents" title="Clear visible recent apps on this phone"' + disabled + '>Close all apps</button>'
    + '<button type="button" class="button secondary" data-action="externalDisplay"' + disabled + '>External display</button>'
    // The button says what it does next, so the user can tell from the label
    // whether the desktop mode is already open.
    //
    // The button is not greyed out when the phone is too old for the desktop
    // mode: it stays ready to be pressed, and the press says why the phone
    // cannot do it. A grey button says "no" without saying why.
    + '<button type="button" class="button secondary" data-action="desktopMode" data-feature="desktopMode"' + disabled
    + ' aria-pressed="' + (desktopSession ? 'true' : 'false') + '">'
    + (desktopSession ? 'Close desktop mode' : 'Desktop mode') + '</button>'
    // The mobile view is a window of its own, and the desktop mode is
    // another one. The two are open at the same time, so the button is only
    // there when the desktop mode is on: that is when the phone screen has
    // a window of its own to be opened in, or to be brought to the front.
    //
    // The button is never greyed out. Whether the phone screen is already
    // mirrored is decided by the app, and the press opens the window or
    // brings it to the front. A grey button would say "no" without saying
    // why, and the answer is never "no".
    + (desktopSession
      ? '<button type="button" class="button secondary" data-action="mobileView">Mobile view</button>'
      : '')
    + '<button type="button" class="button secondary" data-action="checkDisplay"' + disabled + '>Check screen</button>'
    + '<button type="button" class="button secondary" data-action="talkBack"' + disabled
    + ' aria-pressed="' + (talkBackOn ? 'true' : 'false') + '">'
    + (talkBackOn ? 'Stop TalkBack' : 'Start TalkBack') + '</button>'
    + '</div>' + launchOptions(lock) + mirrorShortcuts() + '<div class="options recording-options">'
    + '<label class="checkbox"><input type="checkbox" data-config="retry"' + (config.retry ? ' checked' : '') + '> Retry unexpected drops</label>'
    + '<label class="checkbox"><input type="checkbox" data-config="fallback"' + (config.fallback ? ' checked' : '') + '> Fall back from USB to Wi‑Fi</label></div>'
    + wirelessHint + '<p id="transfer">' + esc(rateText(active)) + '</p>' + renderElapsed(active) + renderSessionStats(active)
    + '<div class="recording-destination"><span id="recording-folder">Choose where recordings are saved</span>'
    + '<button type="button" class="link" id="recording-destination">Change</button></div>') + '</section>'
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
    + '<section class="card phone-controls"><div class="card-head"><h2>Phone controls</h2><button class="link" type="button" data-action="customize">' + controlIcon('list-filter') + 'Customize controls</button></div>' + connectionHint + xiaomiInput
    + '<div class="pad">' + controlsFor(phone.key).map((control) => controlButton(control, disabled)).join('') + '</div>'
    + '<div class="action-row device-tools"><button type="button" class="button secondary" data-action="virtualHid"' + disabled + '>' + controlIcon('keyboard') + 'Virtual keyboard &amp; mouse</button>'
    + '<button type="button" class="button secondary" data-action="keyboard"' + disabled + '>' + controlIcon('keyboard') + 'Android key input</button>'
    + '<button type="button" class="button secondary" data-action="dial"' + disabled + '>' + controlIcon('grip') + 'Dial pad</button>'
    + '<button type="button" class="button secondary" data-page="adb-tools">' + controlIcon('square-terminal') + 'ADB tools</button>' + otgButton() + '</div>'
    + renderClipboard(phone, route)
    + renderInfo(phone, route) + '</section>' + renderPerformance(phone, route)
    + '<section class="card" id="file-drop"><div class="card-head"><h2>Files &amp; backup</h2></div>'
    + '<p class="capture-note">Drop files here to send them to Downloads, or back up shared folders to this computer.</p><div class="action-row">'
    + '<button type="button" class="button secondary" data-action="backup"' + (state.transfers?.includes(phone.key) ? ' disabled' : disabled) + '>Back up folders</button>'
    + '<button type="button" class="button secondary" data-action="sendFiles"' + (state.transfers?.includes(phone.key) ? ' disabled' : disabled) + '>Send files to phone</button>'
    + (state.lastBackups?.includes(phone.key) ? '<button type="button" class="link" data-action="revealBackup">Show backup</button>' : '') + '</div>'
    + renderAutoPull(phone, route)
    + renderTransferHistory()
    + (state.transfers?.includes(phone.key) ? '<p class="capture-note" role="status">Transferring files…</p>' : '') + '</section>' + renderShortcuts(disabled);
  updateControlHighlights();
  for (const dial of $('performance')?.querySelectorAll('[data-metric]') || []) dial.open=openMetrics.includes(dial.dataset.metric);
  paintNativeHint();
  $('mirror-shortcuts')?.addEventListener('toggle', event => { shortcutsOpen = event.target.open; });
  $('advanced-capture')?.addEventListener('toggle', (event) => { expandedAdvanced = event.target.open; });
  const info = $('device-detail').querySelector('.device-info');
  info?.addEventListener('toggle', () => { expandedInfo = info.open; });
  if (focusedOption) $('device-detail').querySelector('[data-config="' + focusedOption + '"]')?.focus({ preventScroll: true });
  if (advancedField) $('device-detail').querySelector('[data-advanced="' + advancedField + '"]')?.focus({ preventScroll: true });
}

// The performance panel of a phone.
//
// The meters say how the phone is doing right now, and the capabilities say
// what it is able to do. The readings are fetched from the phone when the
// panel is opened, and then refreshed on a timer while it stays open.
//
// The words come from the main process, so the page only shows them and the
// numbers can be tested without a phone.
function renderPerformance(phone, route) {
  const key = phone.key;
  const offline = !route || route.state !== 'device';
  const reading = performanceState[key];
  const meters = reading?.meters;
  const capabilities = reading?.capabilities;
  const rows = meters?.rows || [];
  const capabilities_ = capabilities?.lines || [];
  const battery=meters?.meters?.battery;
  const measured = [...(meters?.meters?.extra?.facts || []), ...(battery?.health?[{title:'Battery health',text:battery.health}]:[]), ...measuredRows(key)];
  const live = !manualMeters.has(key);
  const time = meters?.sampledAt;
  const last = time ? 'Last sample '+new Date(time).toLocaleTimeString() : 'Waiting for a sample';
  const unavailable = [
    ['Wi-Fi signal',/^wifi$/],['4G LTE signal',/^cell/],['5G NR signal',/^nr/],['Motion or environmental sensor sample',/^(acceleration|rotation|ambient|air)$/]
  ].filter(([,ids])=>!rows.some(row=>ids.test(row.id))).map(([label])=>label);
  return '<section class="card performance-panel" id="performance" data-phone="'+esc(key)+'">'
    + '<div class="card-head"><h2>Hardware performance</h2><div class="action-row">'
    + '<button type="button" class="button secondary" aria-pressed="'+live+'" data-action="toggleMeters"'+(offline?' disabled':'')+'>'+controlIcon('radio-tower')+(live?'Live · 5 s':'Manual')+'</button>'
    + '<button type="button" class="button secondary" data-action="refreshMeters"' + (offline ? ' disabled' : '') + '>'+controlIcon('refresh-cw')+'Read now</button></div></div>'
    + '<p class="sample-time">'+esc(offline ? 'Offline · '+last : last)+(reading?.error?' · '+esc(reading.error):'')+'</p>'
    + '<div class="gauge-grid">' + rows.map(row=>meterRow(row,reading.history)).join('') + '</div>'
    + (!rows.length ? '<p class="capture-note">Connect an authorized phone to read its hardware sensors.</p>' : '')
    + (rows.length ? '<p class="capture-note">Readings depend on the sensors and network interfaces Android exposes. Select a gauge for its scale and recent samples.</p>' : '')
    + (time && unavailable.length ? '<p class="capture-note">No current reading for '+esc(unavailable.join(' · '))+'.</p>' : '')
    + (measured.length ? '<h3 class="capability-head">What was measured</h3><dl class="measured-list">'
      + measured.map(line => '<dt>' + esc(line.title) + '</dt><dd' + (line.good === false ? ' class="warn"' : '') + '>'
        + esc(line.text) + '</dd>').join('') + '</dl>' : '')
    + (capabilities_.length ? '<h3 class="capability-head">What this phone can do</h3><dl class="capability-list">'
      + capabilities_.map(line => '<dt>' + esc(line.title) + '</dt><dd' + (line.good === false ? ' class="warn"' : '') + '>'
        + esc(line.text) + '</dd>').join('') + '</dl>' : '')
    + (reading && !capabilities_.length
      ? '<p class="capture-note">The capabilities are read the first time.</p>' : '')
    + '</section>';
}

// What the app has actually measured about this phone.
//
// The meters above say how the phone is doing now. These lines say what the
// mirror itself negotiated and what the phone reports about itself right now,
// so the panel carries facts rather than claims.
//
// A line is left out when the app has not measured it, so an empty section
// never shows a placeholder.
function measuredRows(key) {
  const lines = [];
  const add = (title, text, good) => { if (text) lines.push({ title, text, good }); };

  // The state of the quick settings tiles, as the phone reports it right now.
  const states = deviceTileStates.get(key);
  if (states) {
    const on = Object.entries(states).filter(([, value]) => value);
    const known = Object.keys(states).length;
    if (known) {
      add('Quick settings on', on.length
        ? on.map(([spec]) => tileLabel(spec)).join(' · ')
        : 'none of them are on', on.length > 0);
    }
  }

  // What the mirror negotiated with the phone.
  const session = state.sessions.find((item) => item.key === key && item.state === 'running');
  if (session) {
    const options = session.options || {};
    if (options.size) add('Resolution limit', String(options.size).replace('x', ' × '), true);
    if (Number(options.fps) > 0) add('Frame rate limit', options.fps + ' fps', true);
    if (options.codec) add('Requested codec', String(options.codec).toUpperCase(), true);
    if (options.decoder) add('Decoder preference', String(options.decoder), true);
  }
  return lines;
}

// The name of a quick settings tile, as the panel shows it.
function tileLabel(spec) {
  const groups = deviceTileGroups.get(current().phone?.key) || [];
  for (const group of groups) {
    const tile = group.tiles.find((item) => item.spec === spec);
    if (tile) return tile.label;
  }
  return spec;
}

// One meter of the panel.
//
// The bar is the share of the meter, and the note says what the number means
// in words, so the bar is not the only thing the user has to read.
function meterRow(meter, history = []) {
  const id = meter.id;
  const percent = Math.max(0, Math.min(100, Number(meter.percent) || 0));
  const family = /wifi|cell|nr/.test(id) ? 'network' : /battery|voltage/.test(id) ? 'power'
    : id === 'memory' || id === 'storage' ? id : id === 'cpu' ? 'cpu' : 'sensor';
  const readings = history.flatMap(sample=>{
    const row=sample.rows.find(r=>r.id===id);
    return row ? [{value:row.value,percent:row.percent,time:sample.time}] : [];
  });
  const points = readings.map((r,i) => (readings.length===1?50:i*100/(readings.length-1)).toFixed(1)+','+(26-Math.max(0,Math.min(100,r.percent))*.24).toFixed(1)).join(' ');
  const source = {cpu:'Two /proc/stat CPU time samples',memory:'/proc/meminfo',storage:'Android data volume',power:'Android battery service',sensor:'Android thermal or sensor service',network:'Android radio or Wi-Fi service'}[family];
  const scale = meter.scale || (id==='temperature'?'0–50 °C':id.startsWith('sensor-')?'0–100 °C':'0–100%');
  const icon = {cpu:'sliders-horizontal',memory:'gallery-horizontal-end',storage:'hard-drive',power:'battery-charging',sensor:'circle-dot',network:'signal'}[family];
  return '<details class="gauge-card tone-'+family+'" data-metric="'+esc(id)+'"><summary>'
    + '<span class="gauge-name">'+controlIcon(icon)+esc(meter.label)+'</span>'
    + '<span class="dial-face" style="--angle:'+(percent*2.4)+'deg;--previous-angle:'+((readings.at(-2)?.percent ?? percent)*2.4)+'deg"><i class="dial-needle"></i></span>'
    + '<strong>'+esc(meter.value)+'</strong><small>'+esc(meter.note || '')+'</small>'
    + '<svg class="metric-trend" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polyline points="'+points+'"/></svg></summary>'
    + '<div class="gauge-detail"><b>Scale</b> '+esc(scale)+'<br><b>Source</b> '+esc(source)
    + (readings.length ? '<br><b>Recent samples</b><ul>'+readings.slice(-4).map(r=>'<li><time>'+esc(new Date(r.time).toLocaleTimeString())+'</time> '+esc(r.value)+'</li>').join('')+'</ul>':'')+'</div></details>';
}

// Read the quick settings tiles of a phone.
//
// The phone is asked which tiles it has, so the panel offers the ones this
// phone really has and leaves the rest out. The answer is kept, because the
// tiles do not change while a phone stays connected.
async function refreshDeviceTiles(key, kind) {
  if (deviceTileGroups.has(key)) return;
  const answer = await invoke(window.omni.deviceTiles(key, kind));
  if (!answer) return;
  deviceTileGroups.set(key, answer.result?.groups || []);
  if (current().phone?.key === key) renderDetail();
}

// Read which of the phone's quick settings tiles are on.
//
// The phone is asked once for all of them, and the answer is put on the
// buttons. The reading is repeated on a timer while the panel is open, so a
// tile that was switched on the phone itself shows as on here too.
async function refreshDeviceTileStates(key, kind) {
  // The reading happens on a timer without the person having asked, so a
  // failure is written to the Logs page rather than raised as a popup.
  const answer = await invoke(window.omni.deviceTileStates(key, kind), { key, kind, quiet: true });
  if (!answer || !answer.result) return;
  if (JSON.stringify(deviceTileStates.get(key)) === JSON.stringify(answer.result)) return;
  deviceTileStates.set(key, answer.result);
  if (current().phone?.key === key) renderDetail();
}

// Read the meters and the capabilities of a phone.
//
// The readings are put into the panel and the panel is drawn again, so the
// numbers on the page come from the phone itself.
async function refreshMeters(key, kind, options = {}) {
  if (meterRequests.has(key)) return;
  meterRequests.add(key);
  const previous = performanceState[key] || {};
  try {
    const readings = await invoke(window.omni.meters(key, kind), { key, kind, quiet:options.quiet});
    if (!readings) {
      performanceState[key]={...previous,error:'Sample unavailable. Showing the last reading.'};
      return;
    }
    const sample = readings.result;
    const time = sample.sampledAt || Date.now();
    const history = (previous.history || []).filter(r=>time-r.time<120000).slice(-23);
    history.push({time,rows:sample.rows || []});
    performanceState[key]={meters:sample,capabilities:previous.capabilities,history};
    paintPerformance(key);
    if (!previous.capabilities || !options.quiet) {
      const answer=await invoke(window.omni.capabilities(key,kind),{ key, kind, quiet:options.quiet});
      if (answer) performanceState[key].capabilities=answer.result;
    }
  } finally { meterRequests.delete(key);paintPerformance(key); }
}

// Keep the live readings of the panel up to date.
//
// The meters and the state of the quick settings tiles are read again while
// the panel is open, so the numbers on the page are the phone's numbers now
// rather than the ones from when the panel was opened. A phone that is not
// connected is left alone.
//
// The panel is read every few seconds rather than every second, because each
// reading is a shell call to the phone and the numbers do not change that
// fast.
let liveReadingBusy = false;

async function refreshLiveReadings(key, kind) {
  if (liveReadingBusy) return;
  liveReadingBusy = true;
  try {
    if (!manualMeters.has(key)) await refreshMeters(key, kind, { quiet: true });
    await refreshDeviceTileStates(key, kind);
  } finally {
    liveReadingBusy = false;
  }
}

function rateText(session) {
  if (!session) return 'Transfer rate appears when mirroring starts.';
  if (session.state === 'opening') return 'Opening the mirror…';
  const format = (bits) => bits >= 1e6 ? (bits / 1e6).toFixed(2) + ' Mb/s' : (bits / 1e3).toFixed(1) + ' kb/s';
  return routes[session.kind] + ' transfer · ↓ ' + format(session.down) + ' · ↑ ' + format(session.up);
}

// The elapsed time of a running session, shown on its own.
//
// The statistics panel holds the same number, but that panel is folded away,
// so the time would never be seen. This is the time the mirror has been up,
// and it is always there while the mirror runs.
function renderElapsed(session) {
  if (!session || session.state !== 'running' || typeof session.startedAt !== 'number') return '';
  return '<p class="elapsed"><span class="elapsed-label">Mirror up for</span>'
    + '<b id="elapsed-clock" data-elapsed-started="' + session.startedAt + '">'
    + elapsedText(Date.now() - session.startedAt) + '</b></p>';
}

// The elapsed time, as "m:ss", or as "h:mm:ss" past an hour.
function elapsedText(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value) => String(value).padStart(2, '0');
  return hours ? hours + ':' + pad(minutes) + ':' + pad(seconds) : minutes + ':' + pad(seconds);
}

// The statistics panel of a live session.
//
// The rows are formatted by the main process, so the page only shows them.
// The elapsed time is counted here, once a second, because the main process
// publishes the state on a change and a timer must not wait for that.
function renderSessionStats(session) {
  if (!session) return '';
  const rows = session.stats || [];
  if (!rows.length) return '';
  const body = rows.map((row) => '<div class="stat-row"><span>' + esc(row.label) + '</span>'
    + '<b data-stat="' + esc(row.label) + '">' + esc(row.value) + '</b></div>').join('');
  return '<details class="session-stats"' + (session.state === 'running' ? ' open' : '') + '><summary>Session statistics</summary>'
    + '<div class="stat-list">' + body + '</div></details>';
}

// Count the elapsed time of the live sessions, once a second.
//
// The main process publishes the start of a session, so the page can count
// on its own and does not have to ask for a new state every second.
function sessionClock(session) {
  const recording = Boolean(session.recordingReady);
  const start = recording ? session.recordingStartedAt : session.startedAt;
  if (!Number.isFinite(start) || session.finalizing || (session.recording && !recording)) return '';
  return '<span class="session-clock' + (recording ? ' recording-clock' : '') + '">'
    + (recording ? '<strong>● REC</strong> ' : '') + '<time role="timer" aria-label="'
    + (recording ? 'Recording' : 'Mirror') + ' elapsed time" data-elapsed-started="' + start + '">'
    + elapsedText(Date.now() - start) + '</time></span>';
}

function startStatsTicker() {
  setInterval(() => {
    const now = Date.now();
    for (const clock of document.querySelectorAll('[data-elapsed-started]')) {
      clock.textContent = elapsedText(now - Number(clock.dataset.elapsedStarted));
    }
    const cell = document.querySelector('[data-stat="Elapsed"]');
    const active = current().active;
    if (cell && active?.startedAt) cell.textContent = elapsedText(now - active.startedAt);
  }, 1000);
}

// The Logs page.
//
// The two lists answer two different questions, so they have their own
// filters. The events say what the app was doing; the failures say what went
// wrong and can be turned into a report.
//
// The rules that say what a failure is come from the main process, in the
// state, so the page and the main process can never disagree about it.
const logFilters = {
  events: { search: '', kind: '', failuresOnly: false },
  reports: { search: '', kind: '' },
};

// The rules, with a safe answer when the state has not arrived yet.
function logRules() {
  return state.logRules || { failureTypes: ['Error'], failureWords: [], reportCategories: [] };
}

// Is this event a failure?
function logFailure(event) {
  const rule = logRules();
  if (!event) return false;
  if ((rule.failureTypes || []).includes(String(event.type || ''))) return true;
  const message = String(event.message || '').toLowerCase();
  return (rule.failureWords || []).some((word) => message.includes(word));
}

// The kinds of event in the list, with how many of each there are.
//
// The page builds the filter from this, so the choices are the ones the log
// actually holds rather than a list written out by hand.
function logEventKinds(events) {
  const counts = new Map();
  for (const event of events || []) {
    if (!event) continue;
    const type = String(event.type || 'Event');
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

// The categories of report in the list.
function logReportKinds(reports) {
  const counts = new Map();
  for (const report of reports || []) {
    if (!report) continue;
    const category = String(report.category || 'Failure');
    counts.set(category, (counts.get(category) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

let importedLogs;
$('dismiss-connection').onclick = async () => {
  const reply=await invoke(window.omni.dismissConnection(Number($('dismiss-connection').dataset.through)));
  if (reply) applyState(reply.result);
};
$('logs-export').onclick = async () => {
  const reply = await invoke(window.omni.logsExport());
  if (reply?.result) $('logs-status').textContent = 'Local logs exported.';
};
$('logs-import').onclick = async () => {
  const reply = await invoke(window.omni.logsImport());
  if (reply?.result) {
    importedLogs = reply.result; $('logs-status').textContent = 'Viewing an imported log archive.';
    $('logs-local').hidden = false; $('logs-delete').disabled = true; renderLogs();
  }
};
$('logs-local').onclick = () => {
  importedLogs = undefined; $('logs-local').hidden = true; $('logs-delete').disabled = false;
  $('logs-status').textContent = 'Viewing local logs.'; renderLogs();
};
$('logs-delete').onclick = async () => {
  const reply = await invoke(window.omni.logsDelete($('logs-section').value));
  if (reply?.result) $('logs-status').textContent = 'Selected local logs deleted.';
};
function renderLogs() {
  const source = importedLogs || state;
  const removeButton = (section,row) => importedLogs ? '' : '<button type="button" class="link log-record-delete" data-log-section="'+section+'" data-log-row="'+source[section].indexOf(row)+'">Delete entry…</button>';
  const events = source.events || [];
  const reports = source.failures || [];
  const problems = source.connectionProblems || [];

  // The kinds in the filter are the kinds the log actually holds, so the
  // choices never offer something that is not there.
  const eventKinds = logEventKinds(events);
  const kindSelect = $('log-event-kind');
  if (kindSelect) {
    const wanted = logFilters.events.kind;
    kindSelect.innerHTML = '<option value="">Every kind</option>'
      + eventKinds.map((entry) => '<option value="' + esc(entry.type) + '">' + esc(entry.type)
        + ' · ' + entry.count + '</option>').join('');
    kindSelect.value = eventKinds.some((entry) => entry.type === wanted) ? wanted : '';
    if (kindSelect.value !== wanted) logFilters.events.kind = '';
  }

  const reportKinds = logReportKinds(reports);
  const reportSelect = $('log-report-kind');
  if (reportSelect) {
    const wanted = logFilters.reports.kind;
    reportSelect.innerHTML = '<option value="">Every kind</option>'
      + reportKinds.map((entry) => '<option value="' + esc(entry.category) + '">' + esc(entry.category)
        + ' · ' + entry.count + '</option>').join('');
    reportSelect.value = reportKinds.some((entry) => entry.category === wanted) ? wanted : '';
    if (reportSelect.value !== wanted) logFilters.reports.kind = '';
  }

  // The events list.
  const needle = logFilters.events.search.trim().toLowerCase();
  const shownEvents = events.filter((event) => {
    if (!event) return false;
    if (logFilters.events.kind && String(event.type || '') !== logFilters.events.kind) return false;
    if (logFilters.events.failuresOnly && !logFailure(event)) return false;
    if (!needle) return true;
    return String(event.type || '').toLowerCase().includes(needle)
      || String(event.message || '').toLowerCase().includes(needle);
  });
  const list = $('log-list');
  if (list) {
    list.innerHTML = shownEvents.length ? shownEvents.map((event) => '<div class="log-row'
      + (logFailure(event) ? ' error' : '') + '"><time>' + esc(new Date(event.time).toLocaleTimeString())
      + '</time><b>' + esc(event.type) + '</b><span>' + esc(event.message) + '</span>'+removeButton('events',event)+'</div>').join('')
      : '<p class="log-empty">' + (events.length ? 'No event matches these filters.' : 'Connection events will appear here.') + '</p>';
  }
  const eventSummary = $('log-event-summary');
  if (eventSummary) {
    eventSummary.textContent = !events.length ? 'No events yet.'
      : shownEvents.length === events.length
        ? events.length + (events.length === 1 ? ' event.' : ' events.')
        : shownEvents.length + ' of ' + events.length + ' events.';
  }

  // The failures list.
  const reportNeedle = logFilters.reports.search.trim().toLowerCase();
  const shownReports = reports.filter((report) => {
    if (!report) return false;
    if (logFilters.reports.kind && String(report.category || '') !== logFilters.reports.kind) return false;
    if (!reportNeedle) return true;
    return String(report.title || '').toLowerCase().includes(reportNeedle)
      || String(report.message || '').toLowerCase().includes(reportNeedle)
      || String(report.category || '').toLowerCase().includes(reportNeedle);
  });
  const reportList = $('log-reports');
  if (reportList) {
    reportList.innerHTML = shownReports.length ? shownReports.map((report) => {
      const title = report.title || report.category || 'Failure';
      const message = report.message || '';
      return '<div class="log-row error report-row"><time>' + esc(new Date(report.time).toLocaleTimeString())
        + '</time><b>' + esc(report.category || 'Failure') + '</b><span>' + esc(message)
        + '</span><button type="button" class="button secondary report-file" data-report="' + esc(title)
        + '" data-report-body="' + esc(message) + '">File a report</button>'+removeButton('failures',report)+'</div>';
    }).join('')
      : '<p class="log-empty">' + (reports.length ? 'No report matches these filters.' : 'No bug or crash reports yet.') + '</p>';
  }
  const reportSummary = $('log-report-summary');
  if (reportSummary) {
    reportSummary.textContent = !reports.length ? 'No bug or crash reports yet.'
      : shownReports.length === reports.length
        ? reports.length + (reports.length === 1 ? ' report.' : ' reports.')
        : shownReports.length + ' of ' + reports.length + ' reports.';
  }

  // The failures-only box says how many failures are in the events, so the
  // person knows there is something to look at before they click it.
  const failuresOnly = $('log-failures-only');
  if (failuresOnly && failuresOnly.parentElement) {
    const count = events.filter((event) => logFailure(event)).length;
    failuresOnly.parentElement.title = count + (count === 1 ? ' failure in the events.' : ' failures in the events.');
  }

  // The connection problems. They are the only troubles the person is shown
  // on this page, and each one carries the answer as well as the problem,
  // so a row is read and acted on without leaving the app.
  const connectionList = $('log-connections');
  if (connectionList) {
    connectionList.innerHTML = problems.length ? problems.map((problem) => {
      const title = problem.title || 'The connection failed';
      const what = problem.problem || title;
      const answer = problem.solution || '';
      return '<div class="connection-row ' + esc(problem.kind || 'caution') + '">'
        + '<time>' + esc(new Date(problem.time || Date.now()).toLocaleTimeString()) + '</time>'
        + '<div class="connection-body"><b>' + esc(title) + '</b>'
        + '<span class="link-name">' + esc([problem.deviceLabel || 'Device unknown', problem.routeLabel].filter(Boolean).join(' · ')) + '</span>'
        + '<span class="connection-what">' + esc(what) + '</span>'
        + (problem.linkStatus ? '<span class="' + (problem.connected ? 'link-ok' : '') + '">' + esc(problem.linkStatus) + '</span>' : '')
        + (answer ? '<span class="connection-fix">' + esc(answer) + '</span>' : '')
        + (problem.detail && problem.detail !== what
          ? '<span class="connection-detail">' + esc(problem.detail) + '</span>' : '')
        + '</div>'+removeButton('connectionProblems',problem)+'</div>';
    }).join('')
      : '<p class="log-empty">No connection problems.</p>';
  }
  const connectionSummary = $('log-connection-summary');
  if (connectionSummary) {
    connectionSummary.textContent = !problems.length ? 'No connection problems.'
      : problems.length + (problems.length === 1 ? ' connection problem.' : ' connection problems.');
  }
}

// The two filters of the Logs page.
//
// Each list has its own filter, because they answer different questions.
// The search boxes are typed into, the kind boxes are picked from, and the
// failures box narrows the events to the ones that went wrong.
$('log-event-search')?.addEventListener('input', (event) => {
  logFilters.events.search = event.target.value;
  renderLogs();
});
$('log-event-kind')?.addEventListener('change', (event) => {
  logFilters.events.kind = event.target.value;
  renderLogs();
});
$('log-failures-only')?.addEventListener('change', (event) => {
  logFilters.events.failuresOnly = event.target.checked;
  renderLogs();
});
$('log-event-clear')?.addEventListener('click', () => {
  logFilters.events = { search: '', kind: '', failuresOnly: false };
  if ($('log-event-search')) $('log-event-search').value = '';
  if ($('log-event-kind')) $('log-event-kind').value = '';
  if ($('log-failures-only')) $('log-failures-only').checked = false;
  renderLogs();
});
$('log-report-search')?.addEventListener('input', (event) => {
  logFilters.reports.search = event.target.value;
  renderLogs();
});
$('log-report-kind')?.addEventListener('change', (event) => {
  logFilters.reports.kind = event.target.value;
  renderLogs();
});
$('log-report-clear')?.addEventListener('click', () => {
  logFilters.reports = { search: '', kind: '' };
  if ($('log-report-search')) $('log-report-search').value = '';
  if ($('log-report-kind')) $('log-report-kind').value = '';
  renderLogs();
});

// A failure in the reports list can be turned into a report.
//
// The report form is filled in with what is known, so the person does not
// have to write it out again. The form lives on the Settings page, so the
// page goes there too.
$('log-reports')?.addEventListener('click', (event) => {
  const button = event.target.closest('.report-file');
  if (!button) return;
  const title = button.dataset.report || 'Failure';
  const body = button.dataset.reportBody || '';
  const form = $('issue-form');
  if (form) {
    const titleField = form.elements.namedItem('title');
    const logsField = form.elements.namedItem('logs');
    if (titleField) titleField.value = title;
    if (logsField && !logsField.value.trim()) logsField.value = body;
  }
  setPage('settings');
  revealSettingsCard($('issue-form'));
  const heading = $('issue-form')?.querySelector('h2');
  heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  showNotice('The report is ready. Review it and publish it.');
});

// What this build is. The one line goes in the corner of the window and the
// full list goes in the About card, so a report can say which build it came
// from without anyone having to ask.
function renderBuild() {
  const build = state.build || {};
  const label = build.label || '';
  const engine = build.engine ? ' · ' + build.engine : '';
  const short = $('build-label');
  if (short) {
    short.textContent = label ? label + engine : '';
    short.title = label + engine ? label + engine + ' — click to see the details' : '';
  }
  const full = $('build-label-full');
  if (full) full.textContent = label + engine;
  // The About card says what the app is, in the same words the page and the
  // package file use.
  const description = $('build-description');
  if (description) description.textContent = build.description || '';
  const lines = $('build-lines');
  if (lines) {
    lines.innerHTML = (build.lines || []).map(([name, value]) => '<dt>' + esc(name)
      + '</dt><dd>' + esc(value) + '</dd>').join('');
  }
}

// The export of the catalogue of phone models.
//
// The button asks the main process to write the file, and the status line
// says what came of it. The file itself names OmniCast in its head, so it
// carries its own mark wherever it goes.
$('catalog-export')?.addEventListener('click', async () => {
  const button = $('catalog-export');
  const status = $('catalog-export-status');
  button.disabled = true;
  status.textContent = 'Writing the catalogue…';
  const reply = await invoke(window.omni.catalogExport());
  button.disabled = false;
  if (!reply) {
    status.textContent = 'The catalogue was not written.';
    return;
  }
  const answer = reply.result || {};
  status.textContent = answer.saved
    ? 'Wrote ' + answer.models.toLocaleString() + ' models to ' + answer.file + '.'
    : 'The catalogue was not written.';
});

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
  const previousPhones = state.phones;
  state = { ...state, ...next };
  renderNativeGroupHandoff();
  // The lock of the app. The page does not decide whether the app is
  // locked: the main process holds the secret, so it is the only one that
  // can say so. The screen is put up, or taken down, from what it says.
  window.omniLock?.render(state.appLock);
  if (displayTarget && !displayRouteMatches(displayTarget)) {
    displayTarget = undefined;
    finishDisplayCheck('The phone disconnected. Reopen Check screen after it reconnects.');
  }
  const connected = phone => phone.connections.some(link => link.state === 'device');
  if (!state.phones.some(phone => phone.key === selected && connected(phone))) {
    const arrived = state.phones.find(phone => connected(phone)
      && !previousPhones.some(previous => previous.key === phone.key && connected(previous)));
    if (arrived) { selected = arrived.key; transport = ''; }
  }
  ensureSelection();
  const nextSettings = JSON.stringify(state.settings);
  if (nextSettings !== previousSettings) {
    previousSettings = nextSettings;
    Object.assign(config, state.settings);
    mirrorPhone = undefined;
    settingsForm();
    // The density is an attribute on the root element, because a whole rule
    // of the stylesheet depends on it.
    document.documentElement.dataset.density = state.settings?.theme?.density === 'compact' ? 'compact' : 'comfortable';
    // The preview is done: the saved theme comes from the main process, so
    // the values the page set on the element are no longer needed.
    clearThemePreview();
  }
  const usbBadges = state.usbWireless?.map(({key, transport, address, connected}) => [key, transport, address, connected]);
  // The statistics of a session are left out of the shape. Their elapsed row
  // is counted from the clock, so the shape changed once a second while any
  // mirror ran, and with it the whole panel below was rebuilt: the label that
  // shows where recordings are saved, the text being typed into the clipboard
  // box and any menu that was open were all thrown away every two and a half
  // seconds. The ticker above already writes the elapsed time into the panel
  // it finds, so nothing is lost by leaving the rows out here.
  const shape = JSON.stringify([state.phones, state.bootDevices, usbBadges, state.sessions.map(({ down, up, stats, ...item }) => item), state.canMix, state.settings,
    state.error, state.usbPhones, state.usbModels, state.otg, state.controlLibrary, state.nearbyWireless, state.transfers, state.lastBackups,
    state.transferRows, state.pendingMirrors]);
  if (shape !== stateShape) {
    stateShape = shape;
    renderList();
    renderSessions();
    renderDetail();
  } else if ($('transfer')) $('transfer').textContent = rateText(current().active);
  $('footer-status').textContent = state.error || (state.pendingMirrors?.length ? 'Reconnecting…' : state.sessions.length
    ? state.sessions.length + (state.sessions.length === 1 ? ' session open' : ' sessions open')
    : 'Ready · USB and local Wi‑Fi');
  $('recording').hidden = !state.lastRecording;
  // The panels below are redrawn only when what they show has changed.
  //
  // The state arrives every two and a half seconds, and most of the time
  // nothing has changed at all. These panels used to be redrawn on every
  // arrival, which cost a redraw of the log list and of the two filters in
  // it. A filter that is open while the state arrives is closed by the
  // redraw, because the list of choices is rebuilt from the start.
  //
  // The filters are not part of this test on purpose: a person who changes a
  // filter has the panel redrawn by the handler of the filter, so a filter
  // that is chosen by hand is never left showing the wrong list.
  const panels = JSON.stringify([state.build, state.events, state.failures, state.connectionProblems, state.dismissedProblem,
    state.engineFallback, state.notices, state.downloads, state.downloadParallel, state.notificationFeeds,
    state.groupMirror, state.nativeDisplayReports, importedLogs ? 1 : 0,
    // The notification badges are drawn per phone, and a phone that comes
    // online or goes offline changes them without the feeds changing.
    state.phones?.map((phone) => [phone.key, phone.connections?.map((route) => route.state)])]);
  if (panels !== panelShape) {
    panelShape = panels;
    renderBuild();
    renderLogs();
    renderConnectionBanner();
    renderEngineState();
    renderNotifications();
    renderDownloads();
    updateNotificationView();
  }
  document.dispatchEvent(new Event('omni-selection'));
  // The quick settings of the connected phone are asked for once, the first
  // time the phone is shown, so the panel offers the tiles this phone has.
  const { phone, route } = current();
  if (phone && route?.state === 'device' && !deviceTileGroups.has(phone.key)) {
    void refreshDeviceTiles(phone.key, route.kind);
  }
}

for (const button of document.querySelectorAll('[data-donate-open]')) {
  button.addEventListener('click', () => document.getElementById('donation-dialog').showModal());
}
document.getElementById('donation-about').addEventListener('click', () => {
  document.getElementById('donation-dialog').close();
  setPage('settings');
  const title = document.getElementById('about-app-title');
  revealSettingsCard(title.closest('.about-app'));
  title.scrollIntoView({block:'start'});
  title.focus({preventScroll:true});
});

const navIcons = {devices:'monitor',groups:'network',storage:'hard-drive',captures:'camera',calls:'mic',downloads:'arrow-down','adb-tools':'square-terminal',logs:'list-filter',settings:'settings'};
for (const tab of document.querySelectorAll('.tab')) tab.insertAdjacentHTML('afterbegin',controlIcon(navIcons[tab.dataset.page]));
function setPage(page) {
  // Game control and the setup guide are sections of Settings now, not pages
  // of their own. A link that still names one has to open Settings and go to
  // the section, or it would ask for a page that is no longer there and show
  // nothing at all.
  const section = document.getElementById(page);
  const target = section && !section.classList.contains('page') ? 'settings' : page;
  const changed = currentPage !== target;
  currentPage = target;
  for (const item of document.querySelectorAll('main.page')) item.hidden = item.id !== target;
  for (const tab of document.querySelectorAll('.tab')) {
    if (tab.dataset.page === target) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  updateControlHighlights();
  if (target === 'settings' && section && !section.classList.contains('page')) {
    // A search could be hiding the very section the link points at, so the
    // search is cleared before scrolling to it.
    if ($('settings-find').value) { $('settings-find').value = ''; filterSettings(); }
    requestAnimationFrame(() => {
      section.scrollIntoView({ block: 'start' });
      const heading = section.querySelector('h2');
      if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
    });
  } else if (changed) window.scrollTo(0, 0);
  document.dispatchEvent(new Event('omni-selection'));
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
  // Only the options a mirror owns are sent.
  //
  // config is the whole of the preferences copied in from the state, and the
  // preferences always carry a capture section. Sending that section asked
  // the main process for a camera capture, and the main process refuses to
  // start a live broadcast when a capture is asked for, so Go live failed
  // every time with a message about the phone screen. rememberMirror already
  // builds the options this way, and this is the same list.
  const options = Object.fromEntries(Object.keys(mirrorDefaults).map(name => [name, config[name]]));
  await invoke(window.omni.start(phone.key, route.kind, { ...options, ...special, record, goLive: action === 'goLive', viewOnly: action === 'view' || action === 'goLive' }));
  pendingSessions.delete(id);
  renderDetail();
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  if (button.dataset.logSection && !importedLogs) {
    const section=button.dataset.logSection;
    const record=state[section]?.[Number(button.dataset.logRow)];
    if (!record) return;
    const reply=await invoke(window.omni.logsDelete(section,record));
    if (reply?.result) $('logs-status').textContent='Local log entry deleted.';
    return;
  }
  if (button.id === 'add-phone' || button.id === 'add-phone-scan') {
    if (!$('add-phone-dialog').open) $('add-phone-dialog').showModal();
    paintPhoneSetup();
    $('add-phone-scan').disabled = true;
    $('add-phone-status').textContent = 'Scanning USB…';
    try {
      const result = await window.omni.phoneRescan();
      if (result.ok) { applyState(result.result); paintPhoneSetup(); }
      else $('add-phone-status').textContent = result.error;
    } finally { $('add-phone-scan').disabled = false; }
    return;
  }
  if (button.id === 'add-phone-wifi') {
    $('add-phone-dialog').close();
    openUsbWireless();
    selectWirelessMethod('pair');
    $('wifi-address').focus();
    return;
  }
  if (button.hasAttribute('data-apple-setup')) {
    if ($('add-phone-dialog').open) $('add-phone-dialog').close();
    setPage('groups'); $('apple-pair').open = true; $('apple-pair').scrollIntoView({block:'center'}); return;
  }
  if (button.dataset.usbInput) {
    if ($('add-phone-dialog').open) $('add-phone-dialog').close();
    window.omniHid.open(null,null,button.dataset.usbInput); return;
  }
  if (button.dataset.page) return setPage(button.dataset.page);
  if (button.dataset.close) return $(button.dataset.close).close();
  if (button.dataset.notifications !== undefined) {
    const phone = state.phones[Number(button.dataset.notifications)];
    if (phone) showDeviceNotifications(phone);
    return;
  }
  if (button.dataset.cancelRecovery) return invoke(window.omni.cancelRecovery(button.dataset.cancelRecovery));
  if (button.dataset.stopSession !== undefined) {
    const session = state.sessions[Number(button.dataset.stopSession)];
    // The slot names the window, so the desktop mode is closed on its own
    // and the phone screen keeps running.
    if (session) await invoke(window.omni.stop(session.key, session.kind, session.slot));
    return;
  }
  // Pause keeps the row and the settings; Stop ends the session for good.
  if (button.dataset.pauseSession !== undefined) {
    const session = state.sessions[Number(button.dataset.pauseSession)];
    if (!session) return;
    const done = await invoke(window.omni.pauseSession(session.key, session.kind, session.slot));
    if (done) showNotice('Paused ' + (session.name || session.key) + '. The row stays until you stop it.', 'success');
    return;
  }
  if (button.dataset.resumeSession !== undefined) {
    const { resumeSession: key, resumeKind: kind, resumeSlot: slot } = button.dataset;
    const done = await invoke(window.omni.resumeSession(key, kind, slot));
    if (done) showNotice('Resumed. It starts a new mirror, not the old one.', 'success');
    return;
  }
  if (button.dataset.forgetSession !== undefined) {
    const { forgetSession: key, forgetKind: kind, forgetSlot: slot } = button.dataset;
    await invoke(window.omni.stop(key, kind, slot));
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
    await pressVirtualKey(button);
    return;
  }
  if (button.dataset.virtualLayer !== undefined) {
    // The layer is asked for by name, so the page cannot ask for a layer the
    // key table does not have.
    virtualLayer = button.dataset.virtualLayer;
    virtualSymbols = virtualLayer === 'symbols';
    virtualShift = false;
    renderVirtualKeys();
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
    fields.gamepad.value = 'uhid';
    fields.keepActive.checked = true;
    fields.screenOff.checked = false;
    $('settings-status').textContent = 'Gaming preset filled · save to apply';
    showNotice('Gaming defaults filled in. Click Save settings to apply them.');
    return;
  }
  if (button.id === 'restore-settings') {
    const result = await invoke(window.omni.settingsDefaults());
    if (result) {
      Object.assign(config, result.result);
      settingsForm();
      renderDetail();
      document.documentElement.dataset.density = result.result?.theme?.density === 'compact' ? 'compact' : 'comfortable';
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
  // Clear the list of notifications. The person asked for them to go.
  if (button.id === 'notifications-clear') {
    const result = await invoke(window.omni.clearNotices());
    if (result) applyState(result.result);
    return;
  }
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
  // A button for a function this phone does not have says so, rather than
  // doing nothing. The button is not greyed out, so the person who presses
  // it is told what is missing and what to do instead.
  if (button.dataset.feature && phone && warnUnsupported(phone, button.dataset.feature)) return;
  if (action === 'externalDisplay' && phone && route) return showExternalDisplay(phone, route);
  if (action === 'desktopMode' && phone && route) {
    // The button closes the desktop mode when it is already open, so the
    // desktop window and the phone screen are closed one by one.
    const open = state.sessions.find(item => item.key === phone.key && item.kind === route.kind && item.desktop);
    if (open) return invoke(window.omni.stop(phone.key, route.kind, 'desktop'));
    return showDesktopMode(phone, route);
  }
  if (action === 'mobileView' && phone && route) {
    // The phone screen is a window of its own, and so is the desktop mode,
    // and the two are open at the same time. So this does not close the
    // desktop: it opens the phone screen, or brings its window to the
    // front when it is already open.
    const reply = await invokeKind(window.omni.mobileView(phone.key, route.kind, {
      ...config,
    }));
    if (reply?.result?.opening) showNotice('The phone screen is opening.');
    else if (reply?.result?.opened) showNotice('The phone screen is open in a window of its own.', 'success');
    else if (reply?.result && reply.result.raised === false) {
      showNotice('The phone screen is mirrored. Use the dock to bring its window to the front.', 'caution');
    }
    renderDetail();
    return;
  }
  if (action === 'checkDisplay' && phone && route) return showDisplayCheck(phone.key, route.kind);
  if (action === 'toggleMeters' && phone && route) {
    if (manualMeters.has(phone.key)) { manualMeters.delete(phone.key); void refreshMeters(phone.key,route.kind); }
    else manualMeters.add(phone.key);
    return paintPerformance(phone.key);
  }
  if (action === 'refreshMeters' && phone && route) return refreshMeters(phone.key, route.kind);
  if (action === 'talkBack' && phone && route?.state === 'device') return showTalkBack(phone.key, route.kind);
  if (action === 'otg') return invoke(window.omni.otg(phone?.key));
  if (action === 'stopOtg') return invoke(window.omni.stopOtg());
  if (!phone) return;
  if (action === 'loadTiles' && route?.state === 'device') {
    const result = await invokeKind(window.omni.quickTiles(phone.key, route.kind));
    if (result) {
      deviceTiles.set(phone.key, result.result);
      if (current().phone?.key === phone.key) renderDetail();
    }
    return;
  }
  if (action === 'loadApps' && route?.state === 'device') {
    const result = await invokeKind(window.omni.installedApps(phone.key, route.kind));
    if (result) {
      deviceApps.set(phone.key, result.result);
      if (current().phone?.key === phone.key) renderDetail();
    }
    return;
  }
  // Opening an app is not a toggle, so it says what it did rather than
  // quietly taking the phone away from the mirror.
  if (button.dataset.openApp && route?.state === 'device') {
    const answer = await invokeKind(window.omni.openApp(phone.key, route.kind, button.dataset.openApp));
    if (answer) showNotice('Opened ' + button.textContent.trim() + ' on the phone.', 'success');
    return;
  }
  if (button.dataset.tile !== undefined && route?.state === 'device') {
    const component = deviceTiles.get(phone.key)?.[Number(button.dataset.tile)];
    if (component) await invokeKind(window.omni.clickQuickTile(phone.key, route.kind, component));
    return;
  }
  if (button.dataset.deviceTile && route?.state === 'device') {
    const answer = await invokeKind(window.omni.clickDeviceTile(phone.key, route.kind, button.dataset.deviceTile));
    if (!answer) showNotice('The phone did not answer that one.', 'caution');
    else showNotice((answer.result?.on ? 'Turned on the ' : 'Turned off the ')
      + button.textContent.trim().replace(/\s·\s(on|off)$/, '') + ' on the phone.', 'success');
    // The state of the tiles is read again at once, so the button shows what
    // the phone really did rather than what was asked for.
    void refreshDeviceTileStates(phone.key, route.kind);
    return;
  }
  if (action === 'customize') return editControls(phone.key);
  if (action === 'virtualHid') return window.omniHid.open([phone.key]);
  if (action === 'keyboard' || action === 'dial') return showVirtualInput(action === 'dial' ? 'dial' : 'text', phone, route);
  if (action === 'clipboardPush') return pushComputerClipboard(phone, route);
  if (action === 'clipboardGet') return readPhoneClipboard(phone, route);
  if (action === 'clipboardSend') return sendClipboardText(phone, route);
  if (button.dataset.key && route) {
    const previous = controlStates.get(phone.key) || {};
    const result = await invokeKind(window.omni.control(phone.key, route.kind, button.dataset.key, previous.shade));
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
  if (['mirror', 'view', 'record', 'recordAudio', 'goLive'].includes(action)) return launch(action);
  if (action === 'stop') return invoke(window.omni.stop(phone.key, transport));
  if (action === 'save') {
    saveTarget = phone.key;
    $('save-name').value = nameOf(phone);
    $('save-auto').checked = Boolean(phone.auto);
    return $('save-dialog').showModal();
  }
  if (action === 'forget') return invoke(window.omni.forget(phone.key));
  if (action === 'revealBackup') return invoke(window.omni.revealBackup(phone.key));
  if (action === 'autoPullCheck' && route?.state === 'device') {
    const reply = await invokeKind(window.omni.autoPullCheck(phone.key, route.kind));
    const result = reply?.result;
    if (result?.pulled?.length) showNotice('Pulled ' + result.pulled.length + ' file(s): ' + result.pulled.join(', ') + '.', 'success');
    else if (result?.failed?.length) showNotice('Some files could not be pulled.', 'caution', result.failed.join(', '));
    else showNotice('No new files on the phone.');
    return;
  }
  if (action === 'autoPullDestination') {
    const reply = await invoke(window.omni.autoPullDestination());
    if (reply?.result) showNotice('The pulled files are saved in ' + reply.result + '.');
    return;
  }
  if (action === 'autoPullReveal') return invoke(window.omni.autoPullReveal(phone.key));
  if (action === 'sendFiles' && route?.state === 'device') {
    const reply = await invokeKind(window.omni.fileTransfer(phone.key, route.kind, 'send'));
    if (reply?.result) showNotice('Sent ' + reply.result.count + ' file(s) to ' + reply.result.destination + '.', 'success');
    return;
  }
  if (action === 'backup' && route?.state === 'device') {
    backupTarget = { key: phone.key, kind: route.kind };
    $('backup-folders').innerHTML = state.backupFolders.map((folder) => '<label class="checkbox"><input type="checkbox" name="folder" value="'
      + esc(folder) + '"' + (['DCIM', 'Pictures', 'Download'].includes(folder) ? ' checked' : '') + '> ' + esc(folder) + '</label>').join('');
    $('backup-dialog').showModal();
    return;
  }
  if (action === 'phoneDB') return invoke(window.omni.phoneDB(phone.key));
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
  const reply = await invokeKind(window.omni.dropFiles(phone.key, route.kind, [...event.dataTransfer.files]));
  if (reply?.result) showNotice('Sent ' + reply.result.count + ' file(s) to ' + nameOf(phone) + ' · ' + reply.result.destination, 'success');
});

$('backup-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const folders = new FormData(event.currentTarget).getAll('folder');
  if (!backupTarget || !folders.length) return showNotice('Choose at least one folder.', 'caution');
  const { key, kind } = backupTarget;
  $('backup-dialog').close();
  const reply = await invokeKind(window.omni.fileTransfer(key, kind, 'backup', folders));
  if (!reply?.result) return;
  const { copied, unavailable, failed } = reply.result;
  const message = copied.length ? 'Copied ' + copied.join(', ') + '.' : 'No folders were copied.';
  showNotice(message + (unavailable.length ? ' Unavailable · ' + unavailable.join(', ') + '.' : '')
    + (failed.length ? ' Interrupted · ' + failed.join(', ') + '. Partial backup kept.' : ''),
  failed.length || unavailable.length ? 'caution' : 'success', 'Copy only. File contents have not been verified against the phone.');
});

document.addEventListener('change', (event) => {
  const field = event.target;
  if (field.id === 'route') return setTransport(field.value);
  if (field.form?.id === 'settings-form' && field.checked && ['keepActive', 'screenOff'].includes(field.name)) {
    field.form.elements[field.name === 'keepActive' ? 'screenOff' : 'keepActive'].checked = false;
  }
  if (field.id === 'mirror-remember') rememberMirror();
  if (field.dataset.config) {
    config[field.dataset.config] = field.type === 'checkbox' ? field.checked : field.value;
    rememberMirror();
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
  // The route explains itself, so the sentence follows the choice.
  if (event.target.name === 'audioRoute') {
    const hint = $('sound-route-hint');
    const hints = audioRouteHints();
    if (hint) hint.textContent = hints[event.target.value] || hints.device;
  }
  // The theme is shown as it is chosen, so the person sees the colour before
  // the settings are saved.
  if (['themeAccent', 'themeContrast', 'themeDensity'].includes(event.target.name)) previewTheme();
  // The platform carries its own servers and its own note, so the card is
  // rebuilt when the platform changes.
  if (event.target.name === 'streamPlatform') {
    event.target.form.elements.streamUrl.value = '';
    refreshStreamPlatform();
  }
  if (event.target.name === 'streamServer') event.target.form.elements.streamUrl.value = event.target.value;
  // The kind of the secret decides whether the grid of dots is shown or the
  // field of digits is.
  if (event.target.name === 'appLockKind') applyLockKind();
});
$('settings-form').addEventListener('click', event => {
  // The lock of the app. The secret is typed into the field and sent to the
  // main process, which holds the hash of it. The page never keeps it.
  if (event.target.closest('#app-lock-recovery')) {
    const secret = state.appLock?.kind === 'pattern' ? lockPattern.dots.join('-') : ($('settings-form').elements.appLockSecret?.value || '');
    window.omniLock.issueCode(secret);
    return;
  }
  const lockButton = event.target.closest('#app-lock-set, #app-lock-clear, #app-lock-now, #app-lock-biometric-toggle');
  if (lockButton) {
    void appLockAction(lockButton.id);
    return;
  }
  // A saved site is removed with its own button, so a site cannot be lost by
  // a stray keystroke in another field.
  const removeSite = event.target.closest('[data-stream-site-remove]');
  if (removeSite) {
    const list = removeSite.closest('.custom-sites');
    removeSite.closest('.custom-site').remove();
    if (!list.querySelector('.custom-site')) list.remove();
    $('settings-status').textContent = 'Unsaved changes';
    return;
  }
  // A swatch is a colour, and clicking it picks that accent.
  const swatch = event.target.closest('[data-accent]');
  if (swatch) {
    const picker = $('theme-accent');
    if (picker) {
      picker.value = swatch.dataset.accent;
      previewTheme();
      $('settings-status').textContent = 'Unsaved changes';
    }
    return;
  }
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
  // The form is kept, because the browser clears event.currentTarget once
  // the dispatch is over, and the handler waits for the save to finish.
  const form = event.currentTarget;
  const values = Object.fromEntries([...form.elements].filter((field) => field.name).map((field) =>
    [field.name, field.type === 'checkbox' ? field.checked : field.value]));

  // The stream key never reaches the preferences file: it is handed to the
  // main process, which keeps it in memory only.
  const streamKey = values.streamKey || '';
  delete values.streamKey;
  values.stream = { platform: values.streamPlatform || 'youtube' };
  values.stream.audio = values.streamTracks !== 'video';
  values.stream.video = values.streamTracks !== 'audio';
  values.stream.autoRetry = values.streamRetry;
  values.stream.localCopy = values.streamCopy;
  delete values.streamRetry;
  delete values.streamCopy;
  delete values.streamTracks;
  delete values.streamPlatform;

  // The destination URL of the stream. A typed URL wins, and the ingest
  // server is used when the URL field is empty.
  const streamUrl = (values.streamUrl || '').trim() || (values.streamServer || '');
  delete values.streamUrl;
  delete values.streamServer;
  values.stream.url = streamUrl;
  values.stream.format = '';

  // The saved custom sites are gathered from their own fields, so the name,
  // the URL and the format of a site cannot mix with the other settings.
  const customSites = [];
  for (const [name, value] of Object.entries(values)) {
    const match = /^site(Name|Url|Format)(\d+)$/.exec(name);
    if (!match) continue;
    const index = Number(match[2]);
    const site = customSites[index] || { name: '', url: '', format: '' };
    site[match[1] === 'Name' ? 'name' : match[1] === 'Url' ? 'url' : 'format'] = value;
    customSites[index] = site;
    delete values[name];
  }
  values.stream.customSites = customSites.filter((site) => site.name && site.url);

  // The advanced flags are gathered from the fields that carry the "flag:"
  // prefix, so a new flag needs no change here.
  const advancedFlags = {};
  for (const [name, value] of Object.entries(values)) {
    if (!name.startsWith('flag:')) continue;
    advancedFlags[name.slice(5)] = value;
    delete values[name];
  }
  values.advancedFlags = advancedFlags;

  // The auto pull settings are gathered from their own fields, so the folder
  // and the interval of the phone do not mix with the other settings.
  values.autoPull = {
    enabled: Boolean(values.autoPullEnabled),
    folder: values.autoPullFolder || 'Download',
    // Zero means the phone is not checked on a timer, so the zero must not
    // be turned into the default.
    intervalSeconds: Number(values.autoPullInterval) || 0,
    // The folder that was chosen is kept, and it is not part of the form.
    destination: state.settings?.autoPull?.destination || '',
  };
  delete values.autoPullEnabled;
  delete values.autoPullFolder;
  delete values.autoPullInterval;

  // The look of the page is gathered from its own fields, so the colours do
  // not mix with the other settings.
  values.theme = {
    accent: values.themeAccent || 'mint',
    contrast: values.themeContrast || 'plain',
    density: values.themeDensity || 'comfortable',
  };
  delete values.themeAccent;
  delete values.themeContrast;
  delete values.themeDensity;

  // The lock of the app. The choices are saved; the secret is not one of
  // them, so the field is thrown away. The secret was already sent to the
  // main process, which holds the hash of it.
  values.appLock = {
    kind: values.appLockKind || 'pin',
    mode: values.appLockMode || 'launch',
    idleMinutes: Number(values.appLockIdleMinutes) || 5,
  };
  delete values.appLockKind;
  delete values.appLockMode;
  delete values.appLockIdleMinutes;
  delete values.appLockSecret;

  // The agent. Only the switch and the port are settings; the buttons act
  // straight away through their own calls, so they are not form fields.
  values.agentEnabled = Boolean(values.agentEnabled);
  values.agentPort = Number(values.agentPort) || 8765;

  const result = await invoke(window.omni.settings(values));
  if (result) {
    if (streamKey || values.clearStreamKey) {
      const keyResult = await invoke(window.omni.streamKey(values.clearStreamKey ? '' : streamKey));
      if (!keyResult) {
        $('settings-status').textContent = 'Preferences saved. The session key could not be updated.';
        return;
      }
      form.elements.clearStreamKey.checked = false;
    }
    const keyField = form.elements.streamKey;
    if (keyField) keyField.value = '';
    Object.assign(config, result.result);
    renderDetail();
    // The save may have started or stopped the port, so the panel is redrawn
    // from the state the main process reports rather than from the form.
    // This only reads: it must never turn the agent on, or saving with the
    // switch off would start it anyway.
    const agentNow = await invoke(window.omni.agentStatus().catch(() => null));
    if (agentNow) state.agent = agentNow;
    $('settings-status').textContent = 'Settings saved';
    showNotice('Settings saved. They apply to the next mirror.');
  }
});

// The agent buttons act at once and then redraw from what the main process
// says, so the page can never show a state the port is not actually in.
//
// Stop is deliberately not a form field: it has to work while the form is
// unsaved, because the moment a person wants it is not the moment to ask them
// to press Save first.
document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-agent-resume], [data-agent-halt], [data-agent-config], [data-agent-off]');
  if (!button) return;
  const kind = button.dataset.agentResume ? 'resume' : button.dataset.agentHalt ? 'halt' : button.dataset.agentConfig ? 'config' : 'off';
  button.disabled = true;
  try {
    if (kind === 'config') {
      const box = $('agent-config');
      const config = await invoke(window.omni.agentConfig());
      if (!config) { showNotice('Turn the agent on first, then show the details.'); return; }
      box.textContent = JSON.stringify(config, null, 2);
      box.hidden = false;
      return;
    }
    const status = await invoke(window.omni[{
      resume: 'agentResume', halt: 'agentHalt', off: 'agentStopServer',
    }[kind]]());
    if (status) {
      state.agent = status;
      // Turning it off must also untick the box, or the page would offer to
      // start something the main process has just closed.
      const toggle = document.querySelector('#agent-control input[name="agentEnabled"]');
      if (toggle && kind === 'off') toggle.checked = false;
      settingsForm();
      showNotice({
        resume: 'Agent resumed. It can act on the phones again.',
        halt: 'Agent stopped. It cannot act again until you resume it.',
        off: 'Agent turned off and the port is closed.',
      }[kind]);
    }
  } finally { button.disabled = false; }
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
  if (field.dataset.advanced) {
    advanced[field.dataset.advanced] = field.type === 'checkbox' ? field.checked : field.value.trim();
    rememberMirror();
    return;
  }
  // The app search filters as the person types. The list is redrawn rather
  // than patched, so the count under it and the buttons stay in step; the
  // caret is put back where it was, because redrawing a field loses it.
  if (field.dataset.appFilter !== undefined) {
    const key = current().phone?.key;
    if (!key) return;
    deviceAppFilter.set(key, field.value);
    const caret = field.selectionStart;
    renderDetail();
    const again = document.querySelector('[data-app-filter]');
    if (again) { again.focus({ preventScroll: true }); again.setSelectionRange(caret, caret); }
  }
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
  if (type === 'text') {
    try { await navigator.clipboard.writeText($('virtual-field').value); showNotice('Copied to the computer clipboard.', 'success'); }
    catch { showNotice('Clipboard access is unavailable.', 'caution'); }
    button.disabled = false;
    return;
  }
  const result = await invoke(window.omni.virtualInput(key, kind, type, $('virtual-field').value));
  button.disabled = false;
  if (result) {
    showNotice(type === 'dial' ? 'Opened the Android dialer.' : 'Text sent.');
    $('virtual-field').value = '';
  }
});
$('virtual-dialog').addEventListener('close', () => {
  if (!$('virtual-dialog').open) { virtualTarget = null; $('virtual-field').value = ''; }
});
setInterval(refreshControls, 3000);
// The live readings of the device panel: the meters of the phone and the
// state of its quick settings tiles.
setInterval(() => {
  if (currentPage !== 'devices' || document.hidden) return;
  const { phone, route } = current();
  if (!phone || route?.state !== 'device') return;
  void refreshLiveReadings(phone.key, route.kind);
}, 5000);
startStatsTicker();
document.addEventListener('omni-selection', nativeHint.refresh);
document.addEventListener('visibilitychange', nativeHint.refresh);
setInterval(nativeHint.refresh, 2000);
window.omni.onState(applyState);
window.omni.onNotice((entry) => showNotice(entry.message, entry.kind, entry.detail || '', entry.phone || ''));
renderDetail();
invoke(window.omni.state()).then((result) => { if (result) applyState(result.result); });

// The folder the downloads are saved in, as it was left the last time.
invoke(window.omni.downloadDestinationCurrent()).then((result) => {
  if (result && result.ok && result.result) {
    downloadDirectory = result.result;
    showDownloadDestination();
  }
});

// The folder the recordings are saved in, as it was left the last time.
invoke(window.omni.recordingDestinationCurrent()).then((result) => {
  if (result && result.ok && result.result) {
    recordingDirectory = result.result;
    showRecordingDestination();
  }
});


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


// ── Downloads ────────────────────────────────────────────────────────────────
//
// The download queue. The state comes with the main snapshot, so the list is
// redrawn whenever the snapshot changes.

const downloadStatusLabels = {
  queued: 'Waiting',
  running: 'Downloading',
  paused: 'Paused',
  merging: 'Merging the audio and the video',
  done: 'Finished',
  error: 'Failed',
  cancelled: 'Stopped',
  interrupted: 'Interrupted',
};

function formatBytes(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) { size /= 1024; ++unit; }
  return (size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1)) + ' ' + units[unit];
}

function renderDownloads() {
  const container = $('download-list');
  if (!container) return;
  const jobs = state.downloads || [];
  const active = jobs.filter(job => ['running', 'merging'].includes(job.status)).length;
  const queued = jobs.filter(job => job.status === 'queued').length;
  $('download-summary').textContent = jobs.length ? active + ' active · ' + queued + ' queued · ' + jobs.filter(job => job.status === 'done').length + ' finished' : '';
  $('download-parallel').value = String(state.downloadParallel || 5);
  $('download-pause-all').disabled = !(active + queued);
  $('download-resume-all').disabled = !jobs.some(job => ['interrupted','paused'].includes(job.status));

  if (!jobs.length) {
    container.innerHTML = '<p class="capture-note">No download yet. Paste a video link above to begin.</p>';
    return;
  }

  container.innerHTML = jobs.map(job => {
    const percent = job.status === 'done' ? 100 : job.size > 0 ? Math.min(100, Math.round(job.received / job.size * 100)) : null;
    const waiting = percent === null && job.status === 'running';
    const progress = '<progress class="download-progress" aria-label="Download progress" max="100"'
      + (waiting ? '' : ' value="' + (percent || 0) + '"') + '></progress>';
    const received = formatBytes(job.received);
    const total = formatBytes(job.size);
    const amount = received && total ? received + ' of ' + total : received || total;
    const speed = job.speed > 0 ? formatBytes(job.speed) + '/s' : '';
    const seconds = job.speed > 0 && job.size > job.received ? Math.ceil((job.size - job.received) / job.speed) : 0;
    const remaining = seconds ? (seconds < 60 ? seconds + ' s' : Math.ceil(seconds / 60) + ' min') + ' left' : '';
    const detail = [amount, speed, remaining, job.url].filter(Boolean).join(' · ');

    let actions = '';
    if (['queued','running','merging'].includes(job.status)) {
      actions += '<button type="button" class="button secondary" data-download-action="pause" data-download-id="' + esc(job.id) + '">Pause</button>';
      actions += '<button type="button" class="button secondary" data-download-action="stop" data-download-id="' + esc(job.id) + '">Stop</button>';
    } else if (job.status === 'paused' || job.status === 'interrupted' || job.status === 'error') {
      actions += '<button type="button" class="button primary" data-download-action="resume" data-download-id="' + esc(job.id) + '">Resume</button>';
      if (job.status === 'error') {
        actions += '<button type="button" class="button secondary" data-download-action="retry" data-download-id="' + esc(job.id) + '">Start over</button>';
      }
    } else if (job.status === 'cancelled') {
      actions += '<button type="button" class="button secondary" data-download-action="retry" data-download-id="' + esc(job.id) + '">Try again</button>';
    }
    if (job.status === 'done') {
      actions += '<button type="button" class="button secondary" data-download-action="reveal" data-download-id="' + esc(job.id) + '">Show in folder</button>';
    }
    actions += '<button type="button" class="button secondary" data-download-action="remove" data-download-id="' + esc(job.id) + '">Remove</button>';

    const note = job.error ? '<p class="capture-note download-error">' + esc(job.error) + '</p>' : '';

    return '<article class="download-card">'
      + '<div class="download-head"><h3>' + esc(job.title || job.url) + '</h3>'
      + '<span class="download-status">' + esc(downloadStatusLabels[job.status] || job.status) + '</span></div>'
      + progress
      + '<p class="capture-note">' + esc(detail) + '</p>'
      + note
      + '<div class="action-row">' + actions + '</div>'
      + '</article>';
  }).join('');
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-download-action]');
  if (!button) return;
  const action = button.dataset.downloadAction;
  const id = button.dataset.downloadId;
  button.disabled = true;
  if (action === 'reveal') {
    await invoke(window.omni.downloadReveal(id));
  } else {
    await invoke(window.omni.downloadChange(id, action));
  }
  button.disabled = false;
});

// The format picker.
let downloadPick = null;

// The folder the downloads are saved in.
//
// It is empty when nothing was chosen, and the manager then saves the file
// in the folder of the system.
let downloadDirectory = '';

/**
 * Show the folder the downloads are saved in.
 *
 * The full path is shown in the title of the field, and only the name of the
 * folder is written on the page, so a long path does not break the layout.
 */
function showDownloadDestination() {
  const field = $('download-folder');
  if (downloadDirectory) {
    const parts = downloadDirectory.split(/[\\/]/).filter(Boolean);
    field.textContent = parts.at(-1) || downloadDirectory;
    field.title = downloadDirectory;
  } else {
    field.textContent = 'Downloads folder';
    field.title = '';
  }
}

$('download-destination').onclick = async () => {
  try {
    const reply = await window.omni.downloadDestination();
    if (!reply.ok) {
      showNotice(reply.error, 'error');
      return;
    }
    // Nothing was chosen: the folder that was in use stays.
    if (!reply.result) return;
    downloadDirectory = reply.result;
    showDownloadDestination();
  } catch (error) {
    showNotice(error.message, 'error');
  }
};

// The folder the recordings are saved in.
//
// It is empty when nothing was chosen, and the chooser is then asked for
// every recording.
let recordingDirectory = '';

/**
 * Show the folder the recordings are saved in.
 *
 * The full path is shown in the title of the field, and only the name of the
 * folder is written on the page, so a long path does not break the layout.
 */
function showRecordingDestination() {
  const field = $('recording-folder');
  if (!field) return;
  if (recordingDirectory) {
    const parts = recordingDirectory.split(/[\\/]/).filter(Boolean);
    field.textContent = 'Recordings go to ' + (parts.at(-1) || recordingDirectory);
    field.title = recordingDirectory;
  } else {
    field.textContent = 'Choose where recordings are saved';
    field.title = '';
  }
}

document.addEventListener('click', async event => {
  if (!event.target.closest('#recording-destination')) return;
  try {
    const reply = await window.omni.recordingDestination();
    if (!reply.ok) {
      showNotice(reply.error, 'error');
      return;
    }
    // Nothing was chosen: the folder that was in use stays.
    if (!reply.result) return;
    recordingDirectory = reply.result;
    showRecordingDestination();
  } catch (error) {
    showNotice(error.message, 'error');
  }
});

function fillFormatSelect(select, formats, placeholder) {
  select.innerHTML = '';
  select.disabled = !formats.length;
  if (!formats.length) {
    const option = document.createElement('option');
    option.value = '';
    option.textContent = placeholder;
    select.append(option);
    return;
  }
  select.disabled = false;
  for (const format of formats) {
    const option = document.createElement('option');
    option.value = format.id;
    option.textContent = format.label;
    select.append(option);
  }
}

$('download-form').onsubmit = async event => {
  event.preventDefault();
  if ($('download-add').disabled) return;
  const links = [...new Set($('download-url').value.trim().split(/\s+/).filter(Boolean))];
  if (!links.length) return;
  if (links.some(link => !URL.canParse(link) || !/^https?:\/\//i.test(link))) {
    $('download-status').textContent = 'Enter a full HTTP or HTTPS link on each line.';
    return;
  }
  const url = links[0];
  $('download-status').textContent = 'Looking at the link…';
  $('download-add').disabled = true;
  try {
    if (links.length > 1) {
      const batch = await window.omni.downloadBatch(links);
      if (!batch.ok) throw new Error(batch.error);
      $('download-status').textContent = batch.result + ' links added to the queue.';
      $('download-url').value = '';
      return;
    }
    const reply = await window.omni.downloadResolve(url);
    if (!reply.ok) {
      $('download-status').textContent = reply.error;
      showNotice(reply.error, 'error');
      return;
    }
    const resolved = reply.result;
    downloadPick = { url, directory: downloadDirectory, resolved };

    if (resolved.direct) {
      // A direct media link has no quality to choose.
      const added = await window.omni.downloadAdd({ url, directory: downloadPick.directory });
      if (!added.ok) {
        $('download-status').textContent = added.error;
        showNotice(added.error, 'error');
        return;
      }
      $('download-status').textContent = 'Added to the queue.';
      $('download-url').value = '';
      return;
    }

    $('download-format-title').textContent = resolved.title + ' · ' + resolved.videos.length + ' video qualities';
    fillFormatSelect($('download-video-format'), resolved.videos, 'No video');
    fillFormatSelect($('download-audio-format'), resolved.audios, 'No audio track');
    $('download-video-format').value = resolved.suggested.video || '';
    $('download-audio-format').value = resolved.suggested.audio || '';
    updateDownloadTracks();
    $('download-format-status').textContent = '';
    $('download-format-dialog').showModal();
  } catch (error) {
    $('download-status').textContent = error.message;
  } finally {
    $('download-add').disabled = false;
  }
};

function updateDownloadTracks() {
  if (!downloadPick) return;
  const video = downloadPick.resolved.videos.find(format => format.id === $('download-video-format').value);
  const separate = Boolean(video?.videoOnly && downloadPick.resolved.audios.length);
  $('download-merge').disabled = !separate;
  $('download-merge').checked = separate;
  $('download-audio-format').disabled = !downloadPick.resolved.audios.length || Boolean(video && !separate);
}

$('download-parallel').onchange = event => invoke(window.omni.downloadQueue('parallel', Number(event.target.value)));
$('download-pause-all').onclick = () => invoke(window.omni.downloadQueue('pause'));
$('download-resume-all').onclick = () => invoke(window.omni.downloadQueue('resume'));
$('download-video-format').onchange = updateDownloadTracks;
$('download-merge').onchange = () => { $('download-audio-format').disabled = !$('download-merge').checked; };
$('download-format-form').onsubmit = async event => {
  event.preventDefault();
  const button = $('download-format-confirm');
  if (!downloadPick || button.disabled) return;
  const videoFormat = $('download-video-format').value || null;
  const audioFormat = $('download-audio-format').disabled ? null : $('download-audio-format').value || null;
  const pick = downloadPick;
  button.disabled = true;
  try {
    const reply = await window.omni.downloadAdd({ url: pick.url, title: pick.resolved.title,
      directory: pick.directory, videoFormat, audioFormat, merge: $('download-merge').checked });
    if (!reply.ok) throw new Error(reply.error);
    if ($('download-format-dialog').open) $('download-format-dialog').close();
    $('download-status').textContent = 'Added to the queue.';
    $('download-url').value = '';
    downloadPick = null;
  } catch (error) {
    $('download-format-status').textContent = error.message;
  } finally { button.disabled = false; }
};

$('download-paste').onclick = async () => {
  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      $('download-url').value = text.trim();
      $('download-url').focus();
    }
  } catch {
    showNotice('The clipboard could not be read. Paste the link with the keyboard.', 'caution');
  }
};
