#!/usr/bin/env node
'use strict';

// The check of the mark that the mirror window wears.
//
// The window of a mirror is not the window of the app. It is a window of the
// native client, and the client is given the mark through the environment:
// SCRCPY_ICON_DIR says which folder holds "scrcpy.png", and the client
// loads that file for the window.
//
// The check asks the app itself where the mark will come from, and then asks
// whether that file is really the mark of OmniCast. Two things can go wrong
// and both of them look the same to the person using the app: the window
// wears the stock scrcpy robot, or it wears nothing at all and the computer
// draws the default one.
//
//   node_modules/.bin/electron scripts/check-mirror-icon.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, nativeImage } = require('electron');
const { exitWith } = require('./electron-exit.cjs');

const root = path.resolve(__dirname, '..');

// The folder the marks are in when the app runs from a checkout.
function developmentTools() {
  return path.join(root, '.cache', 'engines', process.platform + '-' + process.arch, 'tools');
}

// The folder the marks are in when the app runs from a bundle.
function bundledTools(resources) {
  return path.join(resources, 'tools');
}

const problems = [];

function report(ok, name, detail) {
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (detail ? '  (' + detail + ')' : ''));
  if (!ok) problems.push(name + (detail ? ': ' + detail : ''));
}

// The picture the client would load for the window.
function readMark(folder) {
  if (!folder) return null;
  const file = path.join(folder, 'scrcpy.png');
  try {
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) return null;
    const image = nativeImage.createFromPath(file);
    return image.isEmpty() ? null : image;
  } catch {
    return null;
  }
}

// The mark of the app itself.
function readAppMark() {
  const file = path.join(root, 'src', 'ui', 'omnicast.png');
  try {
    if (!fs.existsSync(file) || fs.statSync(file).size === 0) return null;
    const image = nativeImage.createFromPath(file);
    return image.isEmpty() ? null : image;
  } catch {
    return null;
  }
}

// The stock robot that comes with the upstream sources. A mirror window
// wearing it belongs to some other program.
function isTheRobot(image) {
  if (!image) return false;
  const upstream = path.join(root, 'third_party', 'scrcpy', 'app', 'data', 'scrcpy.png');
  try {
    if (!fs.existsSync(upstream)) return false;
    const theirs = nativeImage.createFromPath(upstream).toPNG();
    return image.toPNG().equals(theirs);
  } catch {
    return false;
  }
}

app.setName('OmniCast');
app.disableHardwareAcceleration();

app.whenReady().then(() => {
  // The mark of the app itself.
  const ownImage = readAppMark();
  report(Boolean(ownImage), 'the mark of the app is a real picture');
  if (ownImage) {
    console.log('        the mark is ' + ownImage.getSize().width + 'x' + ownImage.getSize().height);
  }

  // The mark that the client will load when the app runs from a checkout.
  const tools = developmentTools();
  const client = path.join(tools, 'OmniCast Mirror.app', 'Contents', 'MacOS', 'omnicast-mirror');
  if (fs.existsSync(client)) {
    const image = readMark(tools);
    report(Boolean(image), 'the mirror window is given a mark', image ? '' : 'there is no scrcpy.png in ' + tools);
    if (image) {
      report(!isTheRobot(image), 'the mirror window is not wearing the stock scrcpy robot');
      report(image.toPNG().equals(ownImage.toPNG()),
        'the mark of the mirror window is the mark of the app');
      console.log('        the mark is ' + image.getSize().width + 'x' + image.getSize().height);
    }
  } else {
    console.log('SKIP  the engine has not been built on this machine');
  }

  // The mark that the client will load when the app runs from a bundle.
  //
  // The packager writes the mark into the folder of the tools after the
  // engine is put there, so the bundle carries the mark of the app and not
  // the one of upstream.
  const packaged = fs.existsSync(path.join(root, 'dist'))
    ? path.join(root, 'dist') : '';
  if (packaged) {
    const built = fs.readdirSync(packaged)
      .filter((name) => name.startsWith('OmniCast-darwin') || name.startsWith('OmniCast-win') || name.startsWith('OmniCast-linux'));
    for (const name of built) {
      const folder = path.join(packaged, name);
      const resources = path.join(folder, 'OmniCast.app', 'Contents', 'Resources', 'tools');
      if (!fs.existsSync(resources)) continue;
      const image = readMark(resources);
      report(Boolean(image), 'the packaged app gives the mirror window a mark', image ? '' : resources);
      if (image) {
        report(!isTheRobot(image), 'the packaged mirror window is not wearing the stock scrcpy robot');
      }
    }
  }

  // The mark in the app that is installed on this machine.
  //
  // This is the one the person actually sees, so it is checked too.
  const installed = path.join('/Applications', 'OmniCast.app', 'Contents', 'Resources', 'tools');
  if (fs.existsSync(installed)) {
    const image = readMark(installed);
    report(Boolean(image), 'the installed app gives the mirror window a mark', image ? '' : installed);
    if (image) {
      report(!isTheRobot(image), 'the installed mirror window is not wearing the stock scrcpy robot');
    }
  } else {
    console.log('SKIP  OmniCast is not installed on this machine');
  }

  if (problems.length) {
    console.log('');
    console.log('PROBLEM  ' + problems.length + ' problem' + (problems.length === 1 ? '' : 's') + ':');
    for (const problem of problems) console.log('  - ' + problem);
    exitWith(1);
    return;
  }
  console.log('');
  console.log('The mirror window wears the mark of OmniCast.');
  exitWith(0);
});
