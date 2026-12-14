'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  desktopCapability,
  isShellOverlay,
  isShellPackage,
  shellNote,
  shellsFromOverlays,
  shellsFromPackages,
} = require('../src/dext-mode.cjs');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const page = fs.readFileSync(path.join(root, 'src', 'ui', 'desktop-mode-ui.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');

test('a package that is a desktop shell is found', () => {
  assert.equal(isShellPackage('com.samsung.android.app.sdex'), true);
  assert.equal(isShellPackage('com.android.launcher.desktop'), true);
  // A program that merely has the word in it is not the shell.
  assert.equal(isShellPackage('com.example.dexnotes'), false);
  assert.equal(isShellPackage(''), false);
  assert.equal(isShellPackage(undefined), false);
});

test('an overlay that is a desktop shell is found', () => {
  assert.equal(isShellOverlay('com.android.internal.desktopmode'), true);
  assert.equal(isShellOverlay('com.android.internal.systemui.desktopmode'), true);
  assert.equal(isShellOverlay('com.android.internal.systemui.navbar.gestural'), false);
});

test('the shell is found among the packages of the phone', () => {
  const listing = [
    'package:com.android.chrome',
    'package:com.samsung.android.app.sdex',
    'package:jp.co.sharp.android.launcher3',
  ].join('\n');
  assert.deepEqual(shellsFromPackages(listing), ['com.samsung.android.app.sdex']);
});

test('the shell is found among the overlays of the phone', () => {
  // The listing of "cmd overlay list android" says whether each overlay is
  // on, with a mark in front of the name.
  const listing = [
    'android',
    '[x] android.overlay.target',
    '[ ] com.android.internal.desktopmode',
    '[x] com.android.internal.systemui.navbar.gestural',
  ].join('\n');
  assert.deepEqual(shellsFromOverlays(listing), ['com.android.internal.desktopmode']);
});

test('a phone with no shell is a phone with no shell', () => {
  const capability = desktopCapability({
    packages: 'package:com.android.chrome\npackage:jp.co.sharp.android.launcher3',
    overlays: '[x] android.overlay.target',
    externalDesktop: '0',
    freeform: '1',
  });
  assert.equal(capability.shell, false);
  assert.deepEqual(capability.shells, []);
  // The windowing is Android's own, and it is on.
  assert.equal(capability.freeform, true);
  assert.equal(capability.externalDesktop, false);
});

test('a phone with a shell is found', () => {
  const capability = desktopCapability({
    packages: 'package:com.samsung.android.app.sdex',
    overlays: '',
    externalDesktop: '1',
    freeform: '1',
  });
  assert.equal(capability.shell, true);
  assert.deepEqual(capability.shells, ['com.samsung.android.app.sdex']);
  assert.equal(capability.source, 'com.samsung.android.app.sdex');
});

test('a phone that answers nothing is not broken, it is not known', () => {
  const capability = desktopCapability({});
  assert.equal(capability.shell, false);
  assert.equal(capability.freeform, false);
});

test('the words say plainly what the phone has', () => {
  const withShell = desktopCapability({ packages: 'package:com.samsung.android.app.sdex' });
  const note = shellNote(withShell);
  assert.ok(note.includes('com.samsung.android.app.sdex'));
  assert.ok(/taskbar/i.test(note));

  const withoutShell = desktopCapability({ packages: 'package:com.android.chrome' });
  const other = shellNote(withoutShell);
  assert.ok(/no desktop shell/i.test(other));
  // The windowing is there even without the shell, and the words say so.
  assert.ok(/moved and resized/i.test(other));
});

test('the app asks the phone what it has of the desktop', () => {
  assert.ok(main.includes('desktopShell'));
  assert.ok(main.includes('cmd', 'overlay', 'list', 'android') || main.includes("'cmd', 'overlay', 'list', 'android'"));
  assert.ok(main.includes("'pm', 'list', 'packages'"));
});

test('the switch for the desktop shell is written only when there is a shell', () => {
  // The switch is worth nothing on a phone that has no shell, so it is not
  // written there.
  assert.ok(main.includes('force_desktop_mode_on_external_displays'));
  assert.ok(/if \(shell\.shell\) \{/.test(main));
});

test('the page says what the phone has of the desktop', () => {
  assert.ok(html.includes('id="desktop-mode-shell"'));
  assert.ok(page.includes("shell = $('desktop-mode-shell')"));
  assert.ok(page.includes('mode.note'));
});
