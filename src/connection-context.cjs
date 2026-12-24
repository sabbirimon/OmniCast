'use strict';
const { phoneLabel } = require('./notices.cjs');
const identities = new WeakMap();
const kinds = { usb:'USB', wifi:'Wi-Fi', emulator:'Emulator' };

// Engine output may list every attached phone, including ones already
// unplugged by the time we persist the failure.
function diagnostic(text, routes) {
  let safe = String(text || '')
    .replace(/^.*\((?:usb|tcpip)\)\s+\S+.*$/gim, '[ADB device omitted]')
    .replace(/\bdevice ['"][^'"\r\n]+['"] not found/gi, 'device [private] not found')
    .replace(/\S+\._adb-tls-(?:connect|pairing)\._tcp\.?/gi, '[wireless device]');
  for (const route of routes) {
    for (const value of [route?.serial, route?.hardwareSerial, route?.key?.match(/^serial:(.+)$/)?.[1]]) {
      if (value && value.length >= 4) safe = safe.replaceAll(value, '[private]');
    }
  }
  return safe;
}

function usbReplaced(before, after) {
  return before.kind === 'usb' && before.state === 'device' && after?.state === 'device'
    && (before.transport !== after.transport || Boolean(before.usbPath && after.usbPath && before.usbPath !== after.usbPath));
}

function routeName(link) {
  if (!link || !Object.hasOwn(kinds,link.kind)) return '';
  const parts = [kinds[link.kind]];
  if (link.kind === 'usb' && link.usbPath) parts.push('path ' + link.usbPath);
  else if (link.transport !== link.serial && /^\d{1,8}$/.test(link.transport || ''))
    parts.push('ADB #' + link.transport);
  return parts.join(' · ');
}

// Keep the private device key in memory. Only the human-readable name and link go to logs.
function identify(entry, phone, route) {
  entry.deviceLabel = phoneLabel(phone || route);
  entry.routeLabel = routeName(route);
  entry.summary = entry.state ? entry.title : entry.problem;
  if (entry.state === 'disconnected' || entry.problem === 'Connection lost') {
    entry.title = entry.summary = 'Connection lost';
    entry.solution = route?.kind === 'wifi'
      ? 'Check wireless debugging and the Wi-Fi network on both devices.'
      : 'If you did not unplug it, check the data cable, USB port and debugging prompt.';
  } else if (route?.kind === 'wifi' && /cable|plug it back/i.test(entry.solution)) {
    entry.solution = 'Check wireless debugging and reconnect in Wireless manager.';
  }
  identities.set(entry, {key:route?.key || phone?.key, kind:route?.kind, path:route?.usbPath});
}
function same(a,b) {
  const x=identities.get(a), y=identities.get(b);
  return x?.key===y?.key && x?.kind===y?.kind && x?.path===y?.path &&
    a.deviceLabel===b.deviceLabel && a.problem===b.problem && a.state===b.state;
}
function current(row, connections) {
  const id=identities.get(row);
  if (!id?.key || !id.kind) return row;
  const links=connections.filter(link=>link.key===id.key && link.kind===id.kind);
  const live=links.find(link=>link.state==='device');
  const name=kinds[id.kind];
  const moved = live && id.path && live.usbPath && id.path!==live.usbPath;
  const linkStatus = live ? name+' connected now'+(moved?' · path '+live.usbPath:'')
    : name+' '+(links[0]?.state || 'disconnected');
  return {...row,linkStatus,connected:!!live};
}
module.exports={diagnostic,identify,routeName,same,current,usbReplaced};
