'use strict';

const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { run } = require('./devices.cjs');

function executable(name) {
  const file = name + (process.platform === 'win32' ? '.exe' : '');
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  if (name === 'hdc') {
    for (const sdk of [process.env.HARMONYOS_SDK_HOME, process.env.OHOS_SDK_HOME]) {
      if (sdk) dirs.push(path.join(sdk, 'default', 'openharmony', 'toolchains'), path.join(sdk, 'toolchains'));
    }
    dirs.push('/Applications/DevEco-Studio.app/Contents/sdk/default/openharmony/toolchains');
  }
  if (process.platform !== 'win32') dirs.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin');
  for (const dir of dirs.filter(path.isAbsolute)) {
    const candidate = path.join(dir, file);
    try { fs.accessSync(candidate, fs.constants.X_OK); return candidate; } catch {}
  }
  throw new Error(name === 'hdc' ? 'Install the HDC tool from the HarmonyOS SDK and add its toolchains folder to PATH.'
    : 'Install libimobiledevice and add its tools to PATH, then unlock the device and trust this computer.');
}

function parseTargets(platform, output) {
  const valid = platform === 'ios' ? /^[0-9a-f-]{16,64}$/i : /^[A-Za-z0-9][A-Za-z0-9_.:\[\]-]{0,190}$/;
  return [...new Set(output.split(/\r?\n/).map(line => line.trim()).filter(line => valid.test(line)))];
}

async function listTargets(platform) {
  if (platform === 'ios') return parseTargets(platform, await run(executable('idevice_id'), ['-l']));
  if (platform === 'harmony') return parseTargets(platform, await run(executable('hdc'), ['list', 'targets']));
  throw new Error('Unknown phone platform.');
}

async function checkTarget(platform, key) {
  if (!(await listTargets(platform)).includes(key)) throw new Error('Device unavailable. Reconnect it and refresh the list.');
}

async function details(platform, key) {
  await checkTarget(platform, key);
  if (platform === 'harmony') {
    const hdc = executable('hdc');
    const fields = [['Model', 'const.product.model'], ['Software', 'const.ohos.fullname'], ['Manufacturer', 'const.product.manufacturer']];
    const values = await Promise.all(fields.map(([, field]) => run(hdc, ['-t', key, 'shell', 'param', 'get', field])));
    return fields.map(([label], i) => label + '  ' + (values[i].trim() || 'Unavailable')).join(os.EOL);
  }
  const tool = executable('ideviceinfo');
  const fields = ['DeviceName', 'ProductType', 'ProductVersion', 'BuildVersion'];
  const values = await Promise.all(fields.map(field => run(tool, ['-u', key, '-k', field])));
  return fields.map((field, i) => field + '  ' + values[i].trim()).join(os.EOL);
}

module.exports = { executable, listTargets, checkTarget, details, parseTargets };
