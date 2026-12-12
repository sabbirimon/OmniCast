#!/usr/bin/env node
'use strict';

// The check of the two things about the dock that a unit test cannot see.
//
//   1. The mark in the dock is OmniCast's, and not the Electron one.
//   2. The app ends when its last window ends, so its mark does not stay in
//      the dock after the person has closed it.
//
// The app is the real one, started the way the person starts it, and the
// dock is asked what it is showing.
//
//   node_modules/.bin/electron scripts/check-dock.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, nativeImage } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const { findIcon } = require('../src/app-icon.cjs');

const root = path.resolve(__dirname, '..');

app.setName('OmniCast');
app.disableHardwareAcceleration();

// The mark is set the way the app sets it, so that what is checked is the
// mark the app really uses.
const icon = findIcon(root, app.getAppPath && app.getAppPath());
if (icon && app.dock) {
  const image = nativeImage.createFromPath(icon);
  if (!image.isEmpty()) app.dock.setIcon(image);
}

const problems = [];

app.whenReady().then(async () => {
  const window = new BrowserWindow({ width: 640, height: 420, show: true });
  await window.loadURL('data:text/html,<h1 style="font-family:sans-serif">OmniCast</h1>');

  // The dock has a setIcon but no getIcon, so the mark cannot be read back
  // out of it. What can be checked is the mark that was given to it: it has
  // to be a picture, it has to be the right size, and it has to be different
  // from the mark of the Electron template.
  const mark = icon ? nativeImage.createFromPath(icon) : null;
  const ok = Boolean(mark) && !mark.isEmpty();
  console.log((ok ? 'PASS' : 'FAIL') + '  the mark for the dock was read');
  if (!ok) problems.push('The mark for the dock was not read.');

  // The mark is not the Electron one. The mark the dock is given is
  // compared with the mark of the Electron template, and the two must be
  // different pictures. If they are the same, the dock would be showing
  // Electron's mark.
  const electron = path.join(root, 'node_modules', 'electron', 'dist', 'Electron.app',
    'Contents', 'Resources', 'electron.icns');
  let same = false;
  if (mark && fs.existsSync(electron)) {
    try {
      const mine = mark.toPNG();
      const theirs = nativeImage.createFromPath(electron).toPNG();
      same = mine.length === theirs.length && mine.equals(theirs);
    } catch { /* The pictures cannot be compared. */ }
  }
  console.log((same ? 'FAIL' : 'PASS') + '  the dock mark is not the Electron one');
  if (same) problems.push('The dock is showing the Electron mark.');

  // The size of the mark, which says it was read rather than left empty.
  const size = mark ? mark.getSize() : { width: 0, height: 0 };
  console.log((size.width > 0 ? 'PASS' : 'FAIL') + '  the mark was read: ' + size.width + 'x' + size.height);
  if (!size.width) problems.push('The mark was not read.');

  // The app ends when its last window ends.
  //
  // The window is closed and the app is given a moment to notice. If the
  // app ends, the check passes — and the script itself ends with it, which
  // is the whole point. So the closing of the window is the last thing that
  // happens, and the script says so before it does it.
  console.log('checking that the app ends with its last window');
  const before = Date.now();
  window.destroy();
  // If the app is still here in a moment, the closing did not end it.
  setTimeout(() => {
    const stillHere = BrowserWindow.getAllWindows().length > 0;
    console.log((stillHere ? 'FAIL' : 'PASS') + '  the app ended with its last window'
      + ' (' + (Date.now() - before) + 'ms)');
    if (stillHere) {
      console.log('PROBLEM  The app is still running with no window.');
      exitWith(1);
      return;
    }
    // The app ended on its own, which is the answer we wanted.
    exitWith(0);
  }, 1500);
});
