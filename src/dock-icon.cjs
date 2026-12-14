'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { ICON_SIZES, icnsFile: writeIcns } = require('./icns.cjs');

// The version of the app.
//
// The bundle of the mirror says what version it is, so that a person who
// looks at the mirror window can tell which build it came from. It is read
// from the package file, so that it cannot be a version that is one release
// behind the rest of the app.
const appVersion = (() => {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    return String(manifest.version || '').trim() || '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

// The mark that the mirror window wears in the dock.
//
// The window of a mirror belongs to the native client, which is an
// application of its own on macOS: it has a bundle, and the computer reads
// the mark of that bundle for the dock. So the mark of the phone cannot be
// given to the window as a picture — the window's own picture is a separate
// thing, given through SCRCPY_ICON_DIR — but it can be given to the bundle.
//
// What is done here is a bundle of the client's own, in a temporary folder,
// that carries the picture of the phone instead of the mark of the app. The
// client inside it is the very same program, so nothing else changes, and
// the computer groups every mirror window under one mark again because the
// identifier of the bundle is the same.
//
// The picture of the phone is drawn on the mark of the app, so the dock
// shows the mark with the phone on it. A bare picture in the dock is hard
// to tell from the other marks of the computer, and the mark of the app is
// what says "this is a mirror".

/**
 * Whether a program is on this computer.
 *
 * @param {string} name the name of the program
 * @return {boolean} whether it is there
 */
function have(name) {
  const paths = (process.env.PATH || '').split(path.delimiter);
  return paths.some((folder) => {
    if (!folder) return false;
    try { fs.accessSync(path.join(folder, name), fs.constants.X_OK); return true; }
    catch { return false; }
  });
}

/**
 * The picture of the app with the picture of the phone on it.
 *
 * @param {import('electron').NativeImage} appMark the mark of the app
 * @param {import('electron').NativeImage} photo the picture of the phone
 * @return {Buffer} the picture, or nothing when it cannot be drawn
 */
function phoneMark(appMark, photo) {
  const { nativeImage } = require('electron');
  const size = 512;
  const canvas = appMark.resize({ width: size, height: size, quality: 'best' });
  if (canvas.isEmpty()) return null;
  const { width, height } = photo.getSize();
  const scale = size * 0.62 / Math.max(width, height);
  const phone = photo.resize({ width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)), quality: 'best' });
  if (phone.isEmpty()) return null;
  const fitted = phone.getSize();
  const pixels = phone.toBitmap();
  const base = canvas.toBitmap();
  const left = Math.round((size - fitted.width) / 2);
  const top = Math.round((size - fitted.height) / 2);
  const stride = fitted.width * 4;
  for (let row = 0; row < fitted.height; row++) {
    const from = row * stride;
    const to = ((top + row) * size + left) * 4;
    if (to < 0 || to + stride > base.length) continue;
    for (let column = 0; column < stride; column += 4) {
      const alpha = pixels[from + column + 3];
      if (!alpha) continue;
      // The picture is drawn over the mark, so the mark shows through
      // where the picture is see-through.
      for (let channel = 0; channel < 3; channel++) {
        const mix = alpha / 255;
        base[to + column + channel] = Math.round(
          pixels[from + column + channel] * mix + base[to + column + channel] * (1 - mix));
      }
      base[to + column + 3] = Math.max(base[to + column + 3], alpha);
    }
  }
  return nativeImage.createFromBitmap(base, { width: size, height: size }).toPNG();
}

/**
 * The .icns file of a picture.
 *
 * The picture is scaled to every size the computer asks for, and the file
 * is written by hand.
 *
 * @param {Buffer} png the picture, at 512 by 512
 * @return {Buffer} the file
 */
function icnsFile(png) {
  const { nativeImage } = require('electron');
  if (!Buffer.isBuffer(png) || !png.length) {
    throw new Error('An icon file needs a picture.');
  }
  const entries = [];
  for (const size of ICON_SIZES) {
    const scaled = nativeImage.createFromBuffer(png)
      .resize({ width: size, height: size, quality: 'good' }).toPNG();
    entries.push({ size, data: scaled });
  }
  return writeIcns(entries);
}

/**
 * A bundle of the mirror client that wears the picture of the phone.
 *
 * The folder is not a fresh temporary one every time. The computer groups
 * the mirror windows by the bundle they run out of, and a bundle that is at
 * a new path every time is a new application to the computer until it is
 * told otherwise. So the folder is named after the phone, and the same phone
 * always uses the same folder — the phone screen and the desktop mode of
 * that phone run out of one bundle, and the computer shows one mark for
 * both of them.
 *
 * @param {string} client the path of the client inside its own bundle
 * @param {Buffer} icns the mark of the bundle
 * @param {string} key the key of the phone, which names the folder
 * @return {string} the path of the bundle, or nothing when it cannot be made
 */
function phoneBundle(client, icns, key) {
  try {
    const marker = '.app' + path.sep + 'Contents' + path.sep + 'MacOS' + path.sep;
    const at = client.indexOf(marker);
    if (at === -1) return undefined;
    // The name of the folder is made of things that cannot be a path, so a
    // phone cannot be put outside the folder it belongs to.
    const name = String(key || 'phone').replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 60) || 'phone';
    const folder = path.join(os.tmpdir(), 'omnicast-dock', name);
    const bundle = path.join(folder, 'OmniCast Mirror.app');
    const contents = path.join(bundle, 'Contents');
    const macos = path.join(contents, 'MacOS');
    const resources = path.join(contents, 'Resources');
    fs.mkdirSync(macos, { recursive: true });
    fs.mkdirSync(resources, { recursive: true });
    // The client is the very same program. Only the mark of the bundle is
    // different.
    fs.copyFileSync(client, path.join(macos, 'omnicast-mirror'));
    fs.chmodSync(path.join(macos, 'omnicast-mirror'), 0o755);
    fs.writeFileSync(path.join(resources, 'omnicast.icns'), icns);
    // The identifier is the same as the one of the shipped bundle, so the
    // computer groups every mirror window under one mark in the dock.
    fs.writeFileSync(path.join(contents, 'Info.plist'), [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0"><dict>',
      '  <key>CFBundleIdentifier</key><string>com.omnicast.mirror</string>',
      '  <key>CFBundleName</key><string>OmniCast Mirror</string>',
      '  <key>CFBundleDisplayName</key><string>OmniCast Mirror</string>',
      '  <key>CFBundleExecutable</key><string>omnicast-mirror</string>',
      '  <key>CFBundleIconFile</key><string>omnicast.icns</string>',
      '  <key>CFBundlePackageType</key><string>APPL</string>',
      '  <key>CFBundleShortVersionString</key><string>' + appVersion + '</string>',
      '  <key>CFBundleVersion</key><string>' + appVersion + '</string>',
      '  <key>NSHighResolutionCapable</key><true/>',
      '</dict></plist>',
    ].join('\n'));
    // The bundle is signed by the computer, because a bundle that is not
    // signed is refused by the gatekeeper when it is a program of its own.
    if (have('codesign')) {
      try { execFileSync('codesign', ['--force', '--sign', '-', bundle], { stdio: 'ignore' }); }
      catch { /* The bundle still runs; only the signature is missing. */ }
    }
    return bundle;
  } catch {
    return undefined;
  }
}

/**
 * The bundle of the mirror client that wears the picture of the phone.
 *
 * @param {string} client the path of the client inside its own bundle
 * @param {import('electron').NativeImage} appMark the mark of the app
 * @param {import('electron').NativeImage} photo the picture of the phone
 * @param {string} key the key of the phone, which names the folder
 * @return {{binary: string, folder: string}|undefined} the bundle to run
 */
function dockBundle(client, appMark, photo, key) {
  if (process.platform !== 'darwin') return undefined;
  if (!client || !appMark || !photo) return undefined;
  try {
    if (appMark.isEmpty() || photo.isEmpty()) return undefined;
    const png = phoneMark(appMark, photo);
    if (!png) return undefined;
    const bundle = phoneBundle(client, icnsFile(png), key);
    if (!bundle) return undefined;
    return {
      binary: path.join(bundle, 'Contents', 'MacOS', 'omnicast-mirror'),
      folder: path.dirname(bundle),
    };
  } catch {
    return undefined;
  }
}

/**
 * Forget the bundles of the phones.
 *
 * The bundles live in the temporary folder of the computer, so they are
 * cleared when the app ends. The folder of a phone is only removed when no
 * window of that phone is running any more, so that the phone screen and the
 * desktop mode of one phone can share one bundle.
 *
 * @param {Set<string>} keys the keys of the phones that are still mirrored
 */
function clearDockBundles(keys = new Set()) {
  try {
    const root = path.join(os.tmpdir(), 'omnicast-dock');
    if (!fs.existsSync(root)) return;
    for (const name of fs.readdirSync(root)) {
      if (keys.has(name)) continue;
      fs.rmSync(path.join(root, name), { recursive: true, force: true });
    }
  } catch { /* The temporary folder is cleaned by the computer anyway. */ }
}

module.exports = { dockBundle, phoneMark, icnsFile, clearDockBundles };
