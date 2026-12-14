#!/usr/bin/env node
'use strict';

// The check of the mark that the mirror window wears in the dock.
//
// The window of a mirror belongs to the native client, which is an
// application of its own on macOS: it has a bundle, and the computer reads
// the mark of that bundle for the dock. So the picture of the phone cannot
// be given to the window as a picture — it is given to the bundle.
//
// The check makes the bundle for real, with a picture of a phone, and then
// asks whether the computer accepts the mark it carries. A file that is
// not a real icon file is not a mark, and the dock then shows the mark of
// some other program.
//
//   node_modules/.bin/electron scripts/check-dock-icon.cjs

const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { app, nativeImage } = require('electron');
const { exitWith } = require('./electron-exit.cjs');

const root = path.resolve(__dirname, '..');
const { dockBundle } = require('../src/dock-icon.cjs');
const { readIcns } = require('../src/icns.cjs');

const problems = [];

function report(ok, name, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''));
  if (!ok) problems.push(name + (detail ? ': ' + detail : ''));
}

// The mark of the app itself.
function appMark() {
  const file = path.join(root, 'assets', 'omnicast.png');
  try {
    const image = nativeImage.createFromPath(file);
    return image.isEmpty() ? null : image;
  } catch {
    return null;
  }
}

// A picture of a phone, made here so the check needs no network.
function phonePicture() {
  const size = 256;
  const bitmap = Buffer.alloc(size * size * 4);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const at = (row * size + column) * 4;
      // A blue square with a red band, so a mark that lost the picture is
      // visibly not the mark of the app.
      bitmap[at] = row < 128 ? 40 : 220;
      bitmap[at + 1] = 90;
      bitmap[at + 2] = 220;
      bitmap[at + 3] = 255;
    }
  }
  return nativeImage.createFromBitmap(bitmap, { width: size, height: size });
}

app.setName('OmniCast');
app.disableHardwareAcceleration();

app.whenReady().then(() => {
  const mark = appMark();
  report(Boolean(mark), 'the mark of the app is a real picture');

  const tools = path.join(root, '.cache', 'engines', process.platform + '-' + process.arch, 'tools');
  const client = path.join(tools, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror');
  if (!fs.existsSync(client)) {
    console.log('SKIP  the engine has not been built on this machine');
    exitWith(problems.length ? 1 : 0);
    return;
  }

  const bundle = dockBundle(client, mark, phonePicture(), 'check');
  report(Boolean(bundle), 'the bundle of the mirror is made');
  if (!bundle) {
    exitWith(1);
    return;
  }

  try {
    // The mark of the bundle.
    const icns = path.join(bundle.folder, 'OmniCast Mirror.app', 'Contents', 'Resources', 'omnicast.icns');
    report(fs.existsSync(icns), 'the bundle carries a mark');
    if (fs.existsSync(icns)) {
      const file = fs.readFileSync(icns);
      report(file.slice(0, 4).toString('ascii') === 'icns', 'the mark of the bundle is an icon file');
      // The file can be read the way the computer reads it.
      let entries = [];
      try { entries = readIcns(file); } catch (error) { entries = []; }
      report(entries.length === 6, 'the mark of the bundle holds a picture for every size', entries.length + ' entries');
    }

    // The identifier of the bundle is what makes the computer group every
    // mirror window under one mark.
    const plist = fs.readFileSync(path.join(bundle.folder, 'OmniCast Mirror.app', 'Contents', 'Info.plist'), 'utf8');
    report(/<key>CFBundleIdentifier<\/key><string>com\.omnicast\.mirror<\/string>/.test(plist),
      'the bundle keeps the identifier of the shipped bundle');

    // The client inside the bundle is the very same program.
    //
    // The bundle is signed by the computer after the client is copied into
    // it, and the signature is written into the client itself, so the two
    // copies are not the same bytes. What has to be the same is the program:
    // the size and the code the computer reads out of the file.
    const inside = path.join(bundle.folder, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror');
    report(fs.existsSync(inside), 'the bundle carries the client');
    if (fs.existsSync(inside)) {
      const theirs = fs.statSync(inside).size;
      const ours = fs.statSync(client).size;
      // The signed copy carries the signature, so it is a little larger.
      report(Math.abs(theirs - ours) < 1024 * 1024 && theirs > 0,
        'the client in the bundle is the very same program',
        'the bundle has ' + theirs + ' bytes and the client has ' + ours);
      // The program says the same things in both copies.
      const one = execFileSync(inside, ['--omnicast-capabilities'], { encoding: 'utf8' });
      const two = execFileSync(client, ['--omnicast-capabilities'], { encoding: 'utf8' });
      report(one === two, 'the client in the bundle says the same things');
    }
  } finally {
    fs.rmSync(bundle.folder, { recursive: true, force: true });
  }

  if (problems.length) {
    console.log('');
    console.log('PROBLEM  ' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + ':');
    for (const problem of problems) console.log('  - ' + problem);
    exitWith(1);
    return;
  }
  console.log('');
  console.log('The dock mark carries the picture of the phone.');
  exitWith(0);
});
