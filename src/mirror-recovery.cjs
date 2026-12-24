'use strict';

const { setTimeout: sleep } = require('node:timers/promises');
const { groupDevices } = require('./devices.cjs');

// A missing device is not a failed engine launch. Allow time for the phone
// to enumerate, ask for authorization and return on a new USB transport.
const usbDelays = [650, 1400, 2300, 3200, 4000, 5000, 6000, 7500];
const networkDelays = [1000, 2000, 4000, 8000, 16000, 24000];

function videoReady(output) {
  return /\bTexture(?: \([^)\r\n]+\))?: [1-9]\d*x[1-9]\d*/.test(output);
}

function canRecover(session) {
  const options = session.options;
  return !session.stopping && options.retry && (!options.record || options.goLive)
    && !options.camera && !options.callCapture && options.audio !== 'mic'
    && !session.key.startsWith('connection:');
}

function retryPlan(session) {
  const network = Boolean(session.broadcastPlan || session.kind === 'wifi');
  const limit = network ? networkDelays.length : 3;
  // A process that repeatedly exits just after spawning must still stop.
  const stable = session.videoReadyAt != null && session.endedAt - session.videoReadyAt >= 10000;
  const used = stable ? 0 : session.options.retryCount || 0;
  return { used, limit, delays: network ? networkDelays : usbDelays };
}

function routeKinds(session) {
  const kinds = [session.kind];
  if (session.options.fallback) {
    if (session.kind === 'usb') kinds.push('wifi');
    if (session.kind === 'wifi' && (session.usbOrigin || session.broadcastPlan)) kinds.push('usb');
  }
  return kinds;
}

function shouldAutoOpen(key, sessions, recoveries) {
  // The saved-device shortcut opens a new muted mirror. Never let it take
  // over a recovery, lose existing settings or duplicate a Wi-Fi handoff.
  for (const item of recoveries.values()) if (item.key === key) return false;
  for (const session of sessions.values()) {
    if (session.key === key && !session.desktop && (session.kind === 'usb' || session.usbOrigin)) return false;
  }
  return true;
}

async function resumeMirror(session, { active, occupied, discover, wireless, launch, progress, signal, wait = sleep }) {
  const { used, limit, delays } = retryPlan(session);
  const kinds = routeKinds(session);
  let attempts = used;
  let pendingWireless;
  for (let i = 0; i < delays.length && attempts < limit; i++) {
    progress(i + 1, delays.length);
    await wait(delays[i], undefined, { signal });
    if (!active()) return 'cancelled';
    const links = await discover();
    if (!active()) return 'cancelled';
    const routes = groupDevices(links, []).find(phone => phone.key === session.key)?.connections || [];
    const route = kinds.map(kind => routes.find(r => r.kind === kind && r.state === 'device')).find(Boolean);
    if (occupied(session.kind) || (route && occupied(route.kind))) return 'occupied';
    if (!route) {
      // A slow mDNS/ADB connection must not block a returning USB device.
      if (kinds.includes('wifi') && !pendingWireless && !occupied('wifi')) {
        pendingWireless = wireless().catch(() => {}).finally(() => { pendingWireless = undefined; });
      }
      continue;
    }
    try {
      const opened = await launch(route, ++attempts);
      return opened && active() ? 'opening' : 'cancelled';
    } catch {
      if (!active()) return 'cancelled';
    }
  }
  return 'exhausted';
}

module.exports = { canRecover, resumeMirror, retryPlan, shouldAutoOpen, videoReady };
