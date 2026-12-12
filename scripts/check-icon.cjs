'use strict';

// A check of the mirror window icon.
//
// The icon of a mirror window is the photo of the phone. It is put together
// when the mirror is started: the photo is drawn into a square of transparent
// pixels, written as "scrcpy.png" into a folder of its own, and the folder is
// handed to the client through SCRCPY_ICON_DIR.
//
// This script asks the phone what it is and reports whether that folder
// would be made for it, and which photo it would use. It is not part of
// "node --test" because it needs Electron and a phone. Run it with:
//   node_modules/.bin/electron scripts/check-icon.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, nativeImage } = require('electron');
const { createHash } = require('node:crypto');
const { run, groupDevices, identityFor } = require('../src/devices.cjs');
const { profile, logo } = require('../src/catalog.cjs');
const { readCatalog } = require('../src/model-database.cjs');

app.setName('OmniCast');

const key = (value) => createHash('sha256').update(value).digest('hex') + '.png';

async function main() {
  const userData = app.getPath('userData');
  const photos = path.join(userData, 'photos');
  const csv = path.join(userData, 'google-play-devices.csv');

  let index = new Map();
  if (fs.existsSync(csv)) index = readCatalog(fs.readFileSync(csv));

  const adb = process.env.ADB || 'adb';
  const devices = await run(adb, ['devices', '-l'], { env: process.env }).catch(() => null);
  console.log('adb devices:', devices ? String(devices).trim().split('\n').length : '(none)');

  // Build the phone record the way the app does.
  const list = devices ? String(devices).trim().split('\n')
    .map((line) => line.trim().split(/\s+/)).filter((parts) => parts.length >= 2) : [];
  const connections = list.map(([serial, state]) => ({
    kind: 'usb', serial, state, key: 'usb:' + serial, model: '', manufacturer: '',
  }));

  for (const phone of groupDevices(connections, [])) {
    const model = profile(phone.model, { manufacturer: phone.manufacturer }, index);
    const custom = key('device\n' + phone.key);
    const catalog = key(['catalog', model.retailBrand, model.title, phone.model].join('\n'));
    const legacy = key(phone.model);
    console.log('\nphone', phone.key);
    console.log('  model        :', phone.model || '(none)');
    console.log('  title        :', model.title);
    console.log('  brand        :', model.brand, '| retail:', model.retailBrand);
    console.log('  catalogPhoto :', model.catalogPhoto);
    console.log('  logo         :', logo(model.brand, phone.manufacturer) || '(none)');
    console.log('  photo keys   :');
    for (const [name, value] of [['custom', custom], ['catalog', catalog], ['legacy', legacy]]) {
      const full = path.join(photos, value);
      const present = fs.existsSync(full) && fs.statSync(full).size > 0;
      console.log('    ', name.padEnd(8), value.slice(0, 16) + '…', present ? 'CACHED' : 'missing');
    }
  }

  app.quit();
}

app.whenReady().then(main).catch((error) => { console.error(error); app.quit(); });
