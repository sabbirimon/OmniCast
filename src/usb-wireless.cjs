'use strict';

const { isIP, createConnection } = require('node:net');
const { readDevices } = require('./devices.cjs');

// Only public connection metadata. Pairing codes and private ADB keys stay on Android.
const probeCommand = [
  'echo enabled=$(settings get global adb_wifi_enabled)',
  'echo supported=$(cmd adb is-wifi-supported 2>/dev/null)',
  'echo guid=$(getprop persist.adb.wifi.guid)',
  'echo port=$(getprop service.adb.tls.port)',
  'echo wlan=$(getprop wifi.interface)',
  'cmd wifi status 2>/dev/null | grep -oE "IP: /?[^, ]+"',
  'ip -o addr show up scope global',
].join('; ');

function ipAddress(value) {
  if (isIP(value) === 4 && !/^(?:0|127|169\.254|22[4-9]|23\d|24\d|25[0-5])\./.test(value)) return value;
  if (isIP(value) === 6 && !value.includes('%') && !/^(?:::|fe[89ab]|ff)/i.test(value)) return new URL('http://[' + value + ']').hostname.slice(1, -1);
  return '';
}

function guidName(value) {
  return typeof value === 'string' && /^[a-z\d_.-]{4,128}$/i.test(value) && !/^(?:unknown|null)$/i.test(value) ? value : '';
}

function tlsPort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port <= 65535 && port !== 5555 ? port : null;
}

function probe(raw, target, services, routes) {
  const lines = raw.split(/\r?\n/);
  const fields = Object.fromEntries(lines.filter(line => /^(?:wlan|guid|port|supported|enabled)=/.test(line))
    .map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1).trim()]));
  const primaryIp = new Set(lines.filter(line => line.startsWith('IP: ')).map(line => ipAddress(line.slice(4).replace(/^\//, ''))).filter(Boolean));
  const ips = new Set();
  for (const line of lines) {
    const addr = /^\s*\d+:\s+([^@\s]+)(?:@[^\s]+)?\s+inet6?\s+([^/\s]+)\/\d+/.exec(line);
    if (!addr || /\b(?:tentative|dadfailed|deprecated)\b/.test(line)) continue;
    const ip = ipAddress(addr[2]);
    if (ip && (/^(?:wlan|wifi|swlan)\d+$/.test(addr[1]) || addr[1] === fields.wlan || primaryIp.has(ip))) ips.add(ip);
  }
  const addresses = [...ips].sort((a, b) => isIP(a) - isIP(b));
  const hardware = target.hardwareSerial;
  const peers = routes.filter(link => hardware && link.hardwareSerial === hardware && link.kind === 'wifi' && link.state === 'device');
  const connectedName = peers.map(link => /^(.*)\._adb-tls-connect\._tcp\.?$/.exec(link.serial)?.[1]).find(guidName);
  let guid = guidName(fields.guid) || connectedName || '';
  const port = tlsPort(fields.port);
  let service;
  for (const item of services) {
    if (item.kind !== 'adb-tls-connect' || !guidName(item.name)) continue;
    const parts = /^(?:\[([^\]]+)\]|([^:]+)):(\d+)$/.exec(item.address);
    if (!parts || !ips.has(ipAddress(parts[1] || parts[2])) || !tlsPort(parts[3])) continue;
    if (port && port !== Number(parts[3])) continue;
    if (guid ? item.name !== guid : !(hardware && item.name.startsWith('adb-' + hardware + '-')
      && /^[a-zA-Z\d]+$/.test(item.name.slice(('adb-' + hardware + '-').length)))) continue;
    guid = item.name;
    service = { address: item.address, port: Number(parts[3]) };
    break;
  }
  const enabled = fields.enabled === '1';
  const activePort = enabled ? port || service?.port || null : null;
  const host = addresses[0];
  const address = activePort && host ? service?.address || (isIP(host) === 6 ? '[' + host + ']' : host) + ':' + activePort : '';
  return {
    eligible: target.sdk >= 30 && fields.supported !== 'false',
    enabled, guid, ips: addresses, port: activePort, address,
    connected: peers.some(link => link.serial === address || link.serial === guid + '._adb-tls-connect._tcp' ||
      link.serial === guid + '._adb-tls-connect._tcp.'),
  };
}

function summarize(data, connectError) {
  if (!data.eligible) return ['unsupported', 'Secure wireless debugging requires a supported Android 11 or later phone.'];
  if (data.connected) return ['connected', 'Android has authorized a wireless connection to this computer.'];
  if (!data.enabled) return ['off', 'Wireless debugging is off. Unlock the phone and approve its network prompt if requested.'];
  if (!data.ips.length) return ['waiting', 'Join a Wi-Fi network on the phone, then refresh.'];
  if (!data.address) return ['waiting', 'Waiting for the secure connection port. Check Wireless debugging on the phone and approve this Wi-Fi network.'];
  if (connectError) return ['ready', connectError];
  return ['ready', 'Secure connection details are available. New clients can pair using the code shown on the phone.'];
}

const unreachable = 'Studio could not reach the phone’s wireless port. Connect both devices to a network that allows them to reach each other, then refresh. USB mirroring works without Wi-Fi.';
function connectionError(detail) {
  if (/authenticat|unauthorized|not paired|pairing/i.test(detail)) {
    return 'Android needs to authorize this computer. Use Pair device with pairing code in Wireless debugging, then retry.';
  }
  if (/timed? ?out|did not respond in time|unreachable|no route|refused|failed to connect|cannot connect|could not connect/i.test(detail)) return unreachable;
  return 'Wireless connection failed. Refresh the phone’s Wireless debugging screen and check the displayed address and port.';
}

async function connectVerified(adb, target, data, current) {
  if (!current()) throw new Error('The USB connection changed. Refresh the phone.');
  if (!target.hardwareSerial || !data.enabled || !data.address) throw new Error('The phone has not supplied a verified secure endpoint and hardware ID.');
  const before = readDevices(await adb(['devices', '-l']));
  const names = new Set([data.address, data.guid && data.guid + '._adb-tls-connect._tcp', data.guid && data.guid + '._adb-tls-connect._tcp.'].filter(Boolean));
  for (const link of before.filter(item => item.kind === 'wifi' && names.has(item.serial))) {
    if (link.state !== 'device') throw new Error('Approve or pair this computer in Wireless debugging, then retry.');
    const identity = await adb(['-s', link.serial, 'shell', 'getprop', 'ro.serialno']);
    if (identity.trim() !== target.hardwareSerial) throw new Error('The wireless device identity differs from the USB phone.');
    return;
  }
  if (!current()) throw new Error('The USB connection changed. Refresh the phone.');
  const reply = await adb(['connect', data.address], { timeout: 6500 }).catch(error => {
    throw new Error(connectionError(error.message));
  });
  const added = /^connected to /i.test(reply);
  try {
    if (!added && !/^already connected to /i.test(reply)) throw new Error(connectionError(reply));
    const serial = await adb(['-s', data.address, 'shell', 'getprop', 'ro.serialno']);
    if (serial.trim() !== target.hardwareSerial) throw new Error('The wireless device identity differs from the USB phone.');
    if (!current()) throw new Error('The USB connection changed during wireless verification.');
  } catch (error) {
    if (added) await adb(['disconnect', data.address]).catch(() => {});
    throw error;
  }
}

function displayedEndpoint(input, data) {
  if (!data.eligible || !data.enabled) throw new Error('Enable Wireless debugging on the USB phone first.');
  const match = typeof input === 'string' && /^(?:\[([^\]]+)\]|([^:\s]+)):(\d{1,5})$/.exec(input.trim());
  const host = match && ipAddress(match[1] || match[2]);
  const port = match && tlsPort(match[3]);
  if (!host || !port) throw new Error('Enter the IP and TLS connection port shown on the main Wireless debugging screen.');
  if (!data.ips.includes(host)) throw new Error('That IP differs from the Wi-Fi addresses reported by the connected USB phone.');
  if (data.port && data.port !== port) throw new Error('Android reports a different TLS port. Refresh the phone’s Wireless debugging screen.');
  return { host, port, address: (isIP(host) === 6 ? '[' + host + ']' : host) + ':' + port };
}

// An ADB TLS listener answers the initial CNXN with STLS. Plain ADB and
// pairing listeners must never be substituted for the user-entered connect port.
function requireTlsListener({ host, port }) {
  return new Promise((resolve, reject) => {
    const payload = Buffer.from('host::\0');
    const request = Buffer.alloc(24 + payload.length);
    request.write('CNXN');
    request.writeUInt32LE(0x01000001, 4);
    request.writeUInt32LE(4096, 8);
    request.writeUInt32LE(payload.length, 12);
    request.writeUInt32LE(payload.reduce((sum, byte) => sum + byte, 0), 16);
    request.writeUInt32LE((~request.readUInt32LE(0)) >>> 0, 20);
    payload.copy(request, 24);
    const socket = createConnection({ host, port }, () => socket.write(request));
    let failure = 'Could not verify an ADB TLS connection port. Use the address on the main Wireless debugging screen.';
    const timer = setTimeout(() => { failure = unreachable; socket.destroy(); }, 3000);
    const header = Buffer.alloc(24);
    let received = 0;
    socket.on('data', bytes => {
      received += bytes.copy(header, received, 0, Math.min(bytes.length, 24 - received));
      if (received < 24) return;
      if (header.toString('ascii', 0, 4) === 'STLS' && header.readUInt32LE(12) === 0 &&
          header.readUInt32LE(20) === ((~header.readUInt32LE(0)) >>> 0)) resolve();
      socket.destroy();
    });
    socket.on('error', () => { failure = unreachable; socket.destroy(); });
    socket.once('close', () => {
      clearTimeout(timer);
      reject(new Error(failure));
    });
  });
}

function companionEndpoint(raw, data, hardware) {
  const result = /(?:^|\n)Broadcast completed: result=1, data="([^"\s]+) ([^"\s]+) (\d{1,5})"(?:,|\s*$)/m.exec(raw);
  if (!result) return null;
  const [, guid, ip, value] = result;
  const host = ipAddress(ip), port = tlsPort(value);
  if (!host || !port || !data.ips.includes(host) || (data.port && data.port !== port)) return null;
  const prefix = 'adb-' + hardware + '-';
  if (!guidName(guid) || (data.guid ? data.guid !== guid :
      !guid.startsWith(prefix) || !/^[A-Za-z\d]+$/.test(guid.slice(prefix.length)))) return null;
  return { host, port, guid, address: (isIP(host) === 6 ? '[' + host + ']' : host) + ':' + port };
}

function createUsbWireless({ shell, adb, services, getRoutes, auto, publish, lookupCompanion, now = Date.now, checkTls = requireTlsListener }) {
  const slots = new Map();
  const snapshot = () => [...slots.values()].map(slot => ({ ...slot.state, busy: !!slot.job }));
  function launch(slot, action, input) {
    if (slot.job) return action === 'poll' ? slot.job : slot.job.catch(() => {}).then(() => launch(slot, action, input));
    const target = slot.target;
    const present = () => slots.get(target.key) === slot && getRoutes().some(link =>
      link.key === target.key && link.transport === target.transport && link.state === 'device' && link.kind === 'usb');
    if (!present()) return Promise.reject(new Error('Reconnect the USB phone and refresh.'));
    const current = () => present() && (action !== 'poll' || auto());
    const read = async () => probe(await shell(target, [probeCommand]), target, services(), getRoutes());
    const run = async () => {
      if (action === 'settings') {
        const result = await shell(target, ['am', 'start', '-a', 'android.settings.APPLICATION_DEVELOPMENT_SETTINGS']);
        if (/Error|Exception/.test(result)) throw new Error('Open Developer options on the phone.');
        return;
      }
      if (target.sdk < 30) return;
      let data = await read();
      if (!present()) return;
      if (action === 'enable' || (action === 'poll' && auto() && !slot.attemptedEnable)) {
        slot.attemptedEnable = true;
        slot.attemptedConnect = false;
        if (data.eligible && !data.enabled && current()) {
          await shell(target, ['settings', 'put', 'global', 'adb_wifi_enabled', '1']);
          if (!present()) return;
          data = await read();
        }
      }
      if (!present()) return;
      data.addressSource = '';
      if (action !== 'displayed' && !slot.manual && data.eligible && data.enabled && data.ips.length &&
          !data.address && lookupCompanion && /^[A-Za-z0-9]{1,128}$/.test(target.hardwareSerial || '')) {
        if (now() >= slot.nextLookup || action !== 'poll') {
          const output = await lookupCompanion(target).catch(() => '');
          if (!present()) return;
          slot.companion = companionEndpoint(output, data, target.hardwareSerial);
          slot.nextLookup = now() + 30000;
        }
        const found = slot.companion;
        if (found && data.ips.includes(found.host) && (!data.guid || data.guid === found.guid)) {
          Object.assign(data, { address: found.address, guid: found.guid, port: found.port, addressSource: 'companion' });
          data.connected ||= getRoutes().some(link => link.kind === 'wifi' && link.state === 'device' &&
            link.hardwareSerial === target.hardwareSerial && link.serial === found.address);
        }
      } else slot.companion = null;
      if (action === 'displayed') {
        slot.manual = null;
        if (!target.hardwareSerial) throw new Error('The USB phone has not supplied a hardware ID for verification.');
        const manual = displayedEndpoint(input, data);
        await checkTls(manual);
        await connectVerified(adb, target, { ...data, address: manual.address, guid: '' }, current);
        if (!present()) return;
        slot.manual = manual;
        data.connected = true;
      }
      if (slot.manual) {
        const manual = slot.manual;
        const peer = getRoutes().some(link => link.hardwareSerial === target.hardwareSerial &&
          link.kind === 'wifi' && link.state === 'device' && link.serial === manual.address);
        if (data.enabled && data.ips.includes(manual.host) && (!data.port || data.port === manual.port) &&
            (action === 'displayed' || peer)) {
          data.connected = true;
          Object.assign(data, { port: manual.port, address: manual.address, addressSource: 'phone-settings' });
        } else slot.manual = null;
      }
      if (slot.lastAddress !== data.address) {
        slot.lastAddress = data.address;
        slot.attemptedConnect = false;
        slot.connectError = '';
      }
      if (data.connected) {
        slot.attemptedConnect = true;
        slot.connectError = '';
      }
      if (action === 'connect' || (action === 'poll' && auto() && !slot.attemptedConnect && data.eligible && data.address && target.hardwareSerial)) {
        if (!data.connected && data.eligible) {
          slot.attemptedConnect = true;
          try {
            await connectVerified(adb, target, data, current);
            data.connected = true;
            slot.connectError = '';
          } catch (error) {
            slot.connectError = error.message;
          }
        }
      }
      if (present()) {
        const [status, message] = summarize(data, slot.connectError);
        Object.assign(slot.state, data, { status, message });
      }
    };
    slot.job = run().catch(error => {
      slot.manual = null;
      if (present()) Object.assign(slot.state, { status: 'error', message: error.message, connected: false, address: '', port: null, addressSource: '' });
      if (action !== 'poll') throw error;
    }).finally(() => {
      slot.job = null;
      slot.next = now() + (slot.state.status === 'waiting' ? 5000 : 15000);
      if (slots.get(target.key) === slot) publish();
    });
    if (action !== 'poll') publish();
    return slot.job;
  }

  function sync() {
    const usb = getRoutes().filter(link => link.kind === 'usb' && link.state === 'device' && link.sdk > 0);
    for (const [key, slot] of slots) {
      if (!usb.some(link => link.key === key && link.transport === slot.target.transport)) slots.delete(key);
    }
    for (const target of usb) {
      let slot = slots.get(target.key);
      if (!slot) {
        const eligible = target.sdk >= 30;
        const state = { key: target.key, title: target.title, transport: target.transport, eligible, enabled: false,
          status: eligible ? 'checking' : 'unsupported', message: eligible ? 'Checking secure wireless debugging…' : summarize({eligible})[1],
          guid: '', ips: [], port: null, address: '', connected: false };
        slot = { target, state, next: 0, nextLookup: 0, attemptedEnable: false, attemptedConnect: false, connectError: '' };
        slots.set(target.key, slot);
      }
      if (slot.state.eligible && !slot.job && now() >= slot.next) void launch(slot, 'poll');
    }
  }

  function preferenceChanged() {
    for (const slot of slots.values()) {
      slot.attemptedEnable = false;
      slot.attemptedConnect = false;
      slot.next = 0;
    }
    sync();
  }
  function action(key, transport, mode, input) {
    const slot = slots.get(key);
    if (!slot || transport !== slot.target.transport || !['refresh', 'enable', 'connect', 'displayed', 'settings'].includes(mode)) {
      throw new Error('The USB phone or wireless setup action is unavailable.');
    }
    return launch(slot, mode, input).then(() => ({ ...slot.state, busy: false }));
  }
  return { snapshot, sync, action, preferenceChanged };
}

module.exports = { createUsbWireless, probe, connectVerified, requireTlsListener, displayedEndpoint, companionEndpoint };
