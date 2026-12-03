'use strict';

const { randomBytes } = require('node:crypto');
const { validateAddress } = require('./devices.cjs');

function parseServices(output) {
  return output.split(/\r?\n/).flatMap((line) => {
    const [name, type, endpoint] = line.trim().split(/\s+/);
    const match = /^_(adb-tls-pairing|adb-tls-connect|adb)\._tcp\.?$/.exec(type || '');
    if (!match || !name || !endpoint) return [];
    try { return [{ name, kind: match[1], address: validateAddress(endpoint) }]; }
    catch { return []; }
  });
}

function describeServices(services, routes, saved, usbStatus) {
  return services.map(service => {
    const networkSerial = service.name + '._' + service.kind + '._tcp';
    const connected = routes.find(link => link.kind === 'wifi' && link.state === 'device'
      && (link.serial === service.address || link.serial.replace(/\.$/, '') === networkSerial));
    const matchesSerial = serial => serial && (service.name === serial || service.name === 'adb-' + serial
      || service.name.startsWith('adb-' + serial + '-'));
    const match = connected || routes.find(link => matchesSerial(link.hardwareSerial) || matchesSerial(link.serial)
      || usbStatus.some(status => status.key === link.key && status.guid === service.name));
    const stored = saved.find(phone => phone.key === match?.key || phone.key === 'wireless:' + networkSerial
      || (phone.key.startsWith('serial:') && matchesSerial(phone.key.slice(7))));
    const title = stored?.name || match?.deviceName || match?.title || stored?.title || stored?.model || service.name;
    return {...service, connected: Boolean(connected), title};
  });
}

function qrCredentials() {
  const name = 'studio-' + randomBytes(6).toString('hex');
  // Android's scanner uses a Wi-Fi-style payload to communicate an mDNS name and secret.
  const secret = randomBytes(8).toString('base64url').slice(0, 10);
  return { name, secret, payload: 'WIFI:T:ADB;S:' + name + ';P:' + secret + ';;' };
}

function readAdbQR(payload) {
  if (typeof payload !== 'string' || payload.length > 1024) throw new Error('Choose an Android debugging QR code.');
  const fields = /^WIFI:T:ADB;S:([^;]+);P:([^;]+);;?$/.exec(payload.trim());
  if (!fields || !/^[a-zA-Z0-9_.@*+=!-]{4,64}$/.test(fields[1]) || !/^[\x21-\x7e]{6,64}$/.test(fields[2])) {
    throw new Error('This QR code does not contain Android debugging credentials.');
  }
  return { name: fields[1], secret: fields[2] };
}

module.exports = { describeServices, parseServices, qrCredentials, readAdbQR };
