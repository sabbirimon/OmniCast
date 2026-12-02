'use strict';

const properties = {
  android: 'ro.build.version.release', security: 'ro.build.version.security_patch',
  build: 'ro.build.display.id', soc: 'ro.soc.model', socVendor: 'ro.soc.manufacturer',
  board: 'ro.board.platform', architecture: 'ro.product.cpu.abi',
};
const detailCommand = [
  ...Object.entries(properties).map(([field, prop]) => `printf '${field}='; getprop ${prop}`),
  'printf "cpu="; cat /sys/devices/system/cpu/present 2>/dev/null',
  'wm size', 'wm density', 'head -n 1 /proc/meminfo', 'df -k /data', 'dumpsys battery',
].join('; ');

function macAddress(address) {
  const value = address?.trim().toLowerCase();
  if (!value || !/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(value)
    || value === '02:00:00:00:00:00' || value === '00:00:00:00:00:00'
    || (parseInt(value.slice(0, 2), 16) & 1)) return '';
  return value;
}

function parseDetails(system, wifi, factory, subscriber) {
  const details = Object.fromEntries(Object.keys(properties).map((field) =>
    [field, new RegExp('^' + field + '=([^\\r\\n]*)', 'm').exec(system)?.[1].trim() || '']));
  const cpuList = /^cpu=([\d,-]+)\s*$/m.exec(system)?.[1];
  const cpuCount = cpuList?.split(',').reduce((count, range) => {
    const [first, last = first] = range.split('-').map(Number);
    return count + Math.max(0, last - first + 1);
  }, 0);
  const storage = /^\S+\s+(\d+)\s+\d+\s+(\d+)\s+\d+%\s+\/data(?:\/\S+)?\s*$/m.exec(system);
  const imeis = [...new Set([...subscriber.matchAll(/^\s*IMEI(?:\s*\d+|\s+\(slot\s+\d+\))?\s*[:=]\s*(\d{15})\s*$/gim)]
    .map((match) => match[1]).filter((value) => !/^0+$/.test(value)))];
  const temp = /^\s*temperature:\s*(-?\d+)\s*$/m.exec(system)?.[1];
  return {
    ...details, cpuCount: cpuCount || undefined,
    ramKiB: Number(/^MemTotal:\s*(\d+)\s+kB\b/m.exec(system)?.[1]) || undefined,
    dataTotalKiB: storage ? Number(storage[1]) : undefined,
    dataFreeKiB: storage ? Number(storage[2]) : undefined,
    display: /Physical size:\s*(\d+x\d+)/.exec(system)?.[1] || '',
    density: /Physical density:\s*(\d+)/.exec(system)?.[1] || '',
    battery: /^\s*level:\s*(\d+)/m.exec(system)?.[1] || '',
    temperature: temp === undefined ? undefined : Number(temp) / 10,
    wifiMac: macAddress(/\bMAC:\s*((?:[a-f0-9]{2}:){5}[a-f0-9]{2})\b/i.exec(wifi)?.[1]),
    factoryWifiMac: macAddress(/^\s*(?:(?:factory\s+)?(?:wifi\s+)?mac(?:\s+address)?\s*[:=]\s*)?((?:[a-f0-9]{2}:){5}[a-f0-9]{2})\s*$/im.exec(factory)?.[1]),
    frequency: /\bFrequency:\s*(\d+)\s*MHz/i.exec(wifi)?.[1] || '',
    wifiSpeed: /\b(?:TX\s+)?Link speed:\s*(\d+)\s*Mbps/i.exec(wifi)?.[1] || '',
    imeis,
  };
}

module.exports = { detailCommand, parseDetails };
