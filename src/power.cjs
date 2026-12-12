'use strict';

const fs = require('node:fs/promises');
const { unsupported } = require('./unsupported.cjs');

const labels = {
  wake: 'Wake screen', off: 'Power off', restart: 'Restart normally', normal: 'Return to normal boot', safeMenu: 'Safe mode…', recovery: 'Restart to recovery',
  loader: 'Restart to bootloader', fastbootd: 'Restart to fastbootd',
};
function actionsFor(mode) {
  if (mode === 'device') return ['wake', 'off', 'restart', 'recovery', 'loader', 'fastbootd', 'safeMenu'];
  if (mode === 'recovery') return ['normal', 'loader'];
  if (mode === 'sideload' || mode === 'bootloader') return ['normal'];
  if (mode === 'fastboot' || mode === 'fastbootd') return ['normal', 'recovery', mode === 'fastbootd' ? 'loader' : 'fastbootd'];
  return [];
}
function powerArgs(mode, action) {
  if (!actionsFor(mode).includes(action)) throw unsupported('This action is unavailable in the current device mode.');
  if (action === 'safeMenu') return ['shell', 'input', 'keycombination', '-t', '500', 'KEYCODE_POWER', 'KEYCODE_VOLUME_UP'];
  if (action === 'wake') return ['shell','input','keyevent','KEYCODE_WAKEUP'];
  if (action === 'off') return ['shell','reboot','-p'];
  const destination = {loader:'bootloader', recovery:'recovery', fastbootd:'fastboot'}[action];
  return destination ? ['reboot', destination] : ['reboot'];
}
function fastbootSerials(output) {
  return output.split(/\r?\n/).flatMap(line => {
    const m = /^([a-z0-9][a-z0-9_.:-]{0,127})\s+fastboot(?:\s|$)/i.exec(line.trim());
    return m ? [m[1]] : [];
  });
}
async function fastbootMode(run, file, serial) {
  try {
    const output = await run(file, ['-s', serial, 'getvar', 'is-userspace'], {timeout:2500});
    const value = /is-userspace:\s*(yes|no)\b/i.exec(output)?.[1].toLowerCase();
    if (value) return value === 'yes' ? 'fastbootd' : 'fastboot';
  } catch (error) {
    // Older bootloaders can explicitly reject this variable.
    if (/FAILED.*(?:unknown variable|variable not found|getvar variable does not exist)/i.test(error.output || '')) return 'fastboot';
  }
  return 'Fastboot mode unconfirmed';
}
async function listFastboot(run, file) {
  const serials = fastbootSerials(await run(file, ['devices', '-l']));
  return Promise.all([...new Set(serials)].map(async serial => {
    const mode = serials.indexOf(serial) === serials.lastIndexOf(serial)
      ? await fastbootMode(run, file, serial) : 'Duplicate fastboot serial';
    return {serial, mode, actions: actionsFor(mode)};
  }));
}
function usbMode(vendor, product) {
  if (vendor === 0x05ac && product === 0x1227) return 'Apple DFU';
  if (vendor === 0x05ac && product >= 0x1280 && product <= 0x1283) return 'Apple recovery';
  if (vendor === 0x05c6 && product === 0x9008) return 'Qualcomm emergency download (9008)';
}
async function usbModes(run, platform = process.platform) {
  let modes;
  if (platform === 'darwin') {
    const raw = await run('/usr/sbin/ioreg',['-r','-c','IOUSBHostDevice','-d','1','-w0','-l']);
    modes = raw.split(/^.*?\+-o /m).map(block => usbMode(Number(/"idVendor" = (\d+)/.exec(block)?.[1]),Number(/"idProduct" = (\d+)/.exec(block)?.[1])));
  } else if (platform === 'win32') {
    const raw = await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"(Get-PnpDevice -PresentOnly -InstanceId 'USB\\VID_*' -ErrorAction SilentlyContinue).InstanceId"]);
    modes = raw.split(/\r?\n/).map(line => {
      const ids = /^USB\\VID_([\dA-F]{4})&PID_([\dA-F]{4})\\/i.exec(line);
      return ids && usbMode(parseInt(ids[1],16),parseInt(ids[2],16));
    });
  } else if (platform === 'linux') {
    const root = '/sys/bus/usb/devices';
    const devices = (await fs.readdir(root)).filter(name => !name.includes(':'));
    modes = await Promise.all(devices.map(async name => {
      const ids = await Promise.all(['idVendor','idProduct'].map(file => fs.readFile(root+'/'+name+'/'+file,'utf8').catch(() => '')));
      return usbMode(...ids.map(value => parseInt(value,16)));
    }));
  }
  return [...new Set((modes || []).filter(Boolean))];
}
module.exports = { labels, actionsFor, powerArgs, fastbootSerials, listFastboot, usbMode, usbModes };
