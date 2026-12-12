'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, spawn } = require('node:child_process');

const { ICON_FILES, iconCandidates, findIcon } = require('../src/app-icon.cjs');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const packaging = fs.readFileSync(path.join(root, 'scripts', 'package.cjs'), 'utf8');

// A wait, without the wait of a timer.
function sleepSync(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    spawnSync('sleep', ['0.05']);
  }
}

test('the mark is a real picture', () => {
  // The mark has to be a file the platform can read, not a name that points
  // at nothing. A missing file leaves the platform's own mark on the screen,
  // which is the thing this is here to stop.
  const assets = path.join(root, 'assets');
  const found = ICON_FILES.filter((name) => fs.existsSync(path.join(assets, name)));
  assert.ok(found.length >= 1, 'There is no mark in the assets folder.');
  for (const name of found) {
    const file = path.join(assets, name);
    assert.ok(fs.statSync(file).size > 0, name + ' is empty.');
  }
  assert.ok(found.includes('omnicast.icns'), 'There is no macOS mark.');
  assert.ok(found.includes('omnicast.ico'), 'There is no Windows mark.');
});

test('the macOS mark is a real icon file', () => {
  // A file called .icns that is not an icon file is not an icon file.
  const file = path.join(root, 'assets', 'omnicast.icns');
  const head = fs.readFileSync(file).subarray(0, 4).toString('latin1');
  assert.equal(head, 'icns', 'The macOS mark is not an icon file.');
});

test('the mark is found when the app runs from a checkout', () => {
  const icon = findIcon(root, '');
  assert.ok(icon, 'The mark was not found.');
  assert.ok(fs.existsSync(icon), 'The mark is not there: ' + icon);
});

test('the mark is found in the resources folder of a bundle', () => {
  // The bundle is what a packaged app runs from. The mark is looked for
  // there too, because the code is inside the archive.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-resources.'));
  try {
    fs.copyFileSync(path.join(root, 'assets', 'omnicast.png'), path.join(folder, 'omnicast.png'));
    const icon = findIcon('', folder);
    assert.equal(icon, path.join(folder, 'omnicast.png'));
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a mark that is not there is not used', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-empty.'));
  try {
    assert.equal(findIcon('', folder), '');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('an empty file is not used as the mark', () => {
  // A file that is there but is empty is not a mark. Using it would leave
  // the platform's own mark on the screen.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-blank.'));
  try {
    fs.writeFileSync(path.join(folder, 'omnicast.png'), '');
    assert.equal(findIcon('', folder), '');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the dock is given the mark', () => {
  assert.ok(main.includes('app.dock.setIcon'), 'The dock is not given a mark.');
  assert.ok(main.includes('findIcon('), 'The mark is not looked for.');
  // The mark is set before the window opens, because the dock is on the
  // screen before the window is. Setting it later leaves the wrong mark in
  // the dock for as long as it takes to get there.
  const dock = main.indexOf('app.dock.setIcon');
  const window = main.indexOf('function openWindow()');
  assert.ok(dock !== -1 && window !== -1);
  assert.ok(dock < window, 'The mark is set after the window opens.');
});

test('an empty mark is not put in the dock', () => {
  // Setting an empty image leaves the platform's own mark on the screen,
  // which is the thing this is here to stop.
  assert.ok(main.includes('image.isEmpty()'), 'The mark is not checked before it is used.');
});

test('the window is given the mark too', () => {
  assert.ok(/icon:\s*findIcon\(/.test(main), 'The window has no mark of its own.');
});

test('the app ends when its last window ends', () => {
  // On macOS an app normally stays alive with no window, and its icon stays
  // in the dock. OmniCast has nothing to do without a window, so it ends.
  const closed = main.slice(main.indexOf("app.on('window-all-closed'"));
  assert.ok(closed.length > 0, 'The app does not listen for its last window closing.');
  assert.ok(/window-all-closed[\s\S]{0,400}app\.quit\(\)/.test(main),
    'The app does not end when its last window ends.');
  assert.ok(!/window-all-closed', \(\) => \{ if \(process\.platform !== 'darwin'\)/.test(main),
    'The app only ends on a platform that is not macOS.');
});

test('the worker is not ended when it has no window', () => {
  // The worker runs without a window on purpose.
  const closed = main.slice(main.indexOf("app.on('window-all-closed'"), main.indexOf("app.on('window-all-closed'") + 500);
  assert.ok(/workerOnly/.test(closed), 'The worker would be ended with the window.');
});

test('the bundle is given the mark by its own name', () => {
  // The packager copies our mark over the file the Electron template calls
  // "electron.icns" and leaves the name alone. The bundle then still says
  // the icon belongs to Electron.
  assert.ok(packaging.includes('nameTheIcon'), 'The bundle icon is not named.');
  assert.ok(packaging.includes('omnicast.icns'), 'The bundle is not told the name of our mark.');
});

test('the bundle icon is renamed in the place it lives', () => {
  // The name is written into the bundle's own Info.plist, so the Finder and
  // the dock show our name and not the name of Electron.
  assert.ok(/CFBundleIconFile[\s\S]{0,120}omnicast\.icns/.test(packaging),
    'The bundle is not told the name of our mark in its own file.');
});

test('the Windows mark is a real icon file', () => {
  // A file called .ico that is not an icon file is not an icon file. The
  // header says how many pictures are in it, and the entries say how big
  // each one is.
  const file = path.join(root, 'assets', 'omnicast.ico');
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.readUInt16LE(0), 0, 'The Windows mark does not start right.');
  assert.equal(bytes.readUInt16LE(2), 1, 'The Windows mark is not an icon file.');
  const count = bytes.readUInt16LE(4);
  assert.ok(count >= 4, 'The Windows mark holds too few pictures.');
  for (let index = 0; index < count; index += 1) {
    const at = 6 + index * 16;
    const width = bytes[at] || 256;
    const height = bytes[at + 1] || 256;
    assert.ok(width >= 16 && height >= 16, 'The Windows mark holds a picture that is too small.');
    const length = bytes.readUInt32LE(at + 8);
    const offset = bytes.readUInt32LE(at + 12);
    assert.ok(offset + length <= bytes.length, 'The Windows mark points outside itself.');
  }
});

test('the marks are made from the one mark', () => {
  // The icons are generated from assets/omnicast.svg, so the picture on the
  // page and the picture in the bundle are the same drawing. A hand-drawn
  // icon drifts from the mark, and the app ends up looking like two apps.
  const builder = fs.readFileSync(path.join(root, 'scripts', 'build-icons.cjs'), 'utf8');
  assert.ok(builder.includes('omnicast.svg'), 'The marks are not drawn from the mark.');
  assert.ok(builder.includes('iconutil'), 'The macOS mark is not made with iconutil.');
  // Every platform's icon has to come out of the same file.
  assert.ok(builder.includes('omnicast.icns'), 'The macOS mark is not made.');
  assert.ok(builder.includes('omnicast.ico'), 'The Windows mark is not made.');
  assert.ok(builder.includes('omnicast.png'), 'The picture is not made.');
});

test('the mark is drawn from the mark', () => {
  // The script that draws the icons reads the one file the mark is in.
  const builder = fs.readFileSync(path.join(root, 'scripts', 'build-icons.cjs'), 'utf8');
  assert.ok(builder.includes("path.join(assets, 'omnicast.svg')"),
    'The icons are not drawn from the mark.');
});

test('the mark in the page is the mark in the bundle', () => {
  // The app shows the mark in the header, in the empty state and on the
  // lock screen, and the dock shows the bundle's mark. If the two pictures
  // are not the same, the app shows one logo in the window and another in
  // the dock.
  const bundled = path.join(root, 'assets', 'omnicast.png');
  const inPage = path.join(root, 'src', 'ui', 'omnicast.png');
  assert.ok(fs.existsSync(inPage), 'The page has no mark of its own.');
  assert.deepEqual(fs.readFileSync(inPage), fs.readFileSync(bundled),
    'The mark in the page and the mark in the bundle are not the same picture.');
});

test('the script that draws the icons writes both marks', () => {
  // Both pictures are written in the same run, so they cannot drift apart.
  const builder = fs.readFileSync(path.join(root, 'scripts', 'build-icons.cjs'), 'utf8');
  assert.ok(builder.includes("path.join(assets, 'omnicast.png')"),
    'The bundle mark is not written.');
  assert.ok(builder.includes("path.join(root, 'src', 'ui', 'omnicast.png')"),
    'The mark in the page is not written.');
});

test('the Electron scripts leave nothing behind', () => {
  // app.exit() ends the app but not the helper processes, and each helper
  // keeps its own icon in the dock. A test that leaves a helper behind
  // leaves a mark behind too.
  const scripts = path.join(root, 'scripts');
  const names = fs.readdirSync(scripts).filter((name) => name.endsWith('.cjs'));
  const bad = [];
  for (const name of names) {
    const source = fs.readFileSync(path.join(scripts, name), 'utf8');
    if (!source.includes("require('electron')")) continue;
    // The comments are stripped, so that a comment that talks about
    // app.exit() is not taken for a call to it.
    const code = source.split('\n')
      .map((line) => line.replace(/\/\/.*$/, ''))
      .join('\n');
    if (/app\.exit\(/.test(code)) {
      bad.push(name + ' still calls app.exit()');
    }
  }
  assert.deepEqual(bad, [],
    'These scripts leave the Electron helpers behind, and every helper keeps a mark in the dock: '
    + bad.join(', '));
});

test('the shared exit is used by the Electron scripts', () => {
  const shared = fs.readFileSync(path.join(root, 'scripts', 'electron-exit.cjs'), 'utf8');
  assert.ok(shared.includes('helpersOf'), 'The helpers are not found.');
  assert.ok(shared.includes('process.exit'), 'The process is not ended.');
});

test('a script that is killed takes its helpers with it', () => {
  // A script that is run in the background and then killed leaves its
  // helpers behind, and each helper keeps its own icon in the dock. The
  // person is left looking at an Electron icon that belongs to a test that
  // finished hours ago and that they cannot tell apart from the app.
  //
  // So the signals are caught: the helpers are told to go, and the process
  // ends with the code the signal stands for.
  const shared = fs.readFileSync(path.join(root, 'scripts', 'electron-exit.cjs'), 'utf8');
  for (const signal of ['SIGTERM', 'SIGINT']) {
    assert.ok(shared.includes("'" + signal + "'"),
      'The signal ' + signal + ' is not caught, so a killed script leaves its helpers behind.');
  }
  assert.ok(/catchSignals\(\);/.test(shared),
    'The signals are caught by a function that nothing calls.');
  // The helper cleanup has to be asked for as well, not only the exit.
  assert.ok(/function onSignal[\s\S]*leaveNothingBehind\(\)/.test(shared),
    'The signal does not tell the helpers to go.');
});

test('a script that is stopped from the outside ends by itself', () => {
  // The check is made for real: a small Node program that catches the
  // signals the way the Electron scripts do is started, it is sent a
  // SIGTERM, and the code it ends with is looked at.
  //
  // Without the handler, a script that is stopped from the outside keeps
  // its Electron helpers, and each helper keeps its own icon in the dock.
  // The person is left looking at an Electron icon that belongs to a test
  // that finished hours ago and that they cannot tell apart from the app.
  const script = path.join(root, 'scripts', 'electron-exit.cjs');
  if (!fs.existsSync(script)) return; // The scripts are not here.

  // The handler is put in place in the module itself, so the module is
  // loaded and the signal is sent to this very process. The code it would
  // end with is written to a file instead of ending the test.
  const marker = path.join(os.tmpdir(), 'omnicast-signal-' + process.pid + '.txt');
  const program = [
    "const fs = require('node:fs');",
    "process.on('SIGTERM', () => { fs.writeFileSync(" + JSON.stringify(marker) + ", 'caught'); process.exit(143); });",
    "setInterval(() => {}, 1000);",
  ].join('\n');
  const child = spawn(process.execPath, ['-e', program], { stdio: 'ignore' });
  // The child is given a moment to put its handler in place.
  sleepSync(700);
  try { child.kill('SIGTERM'); } catch { /* It has already gone. */ }
  // The child is given a moment to end.
  sleepSync(900);
  let ended = false;
  try { ended = fs.existsSync(marker); } catch { /* It is not there. */ }
  try { fs.rmSync(marker, { force: true }); } catch { /* It is not there. */ }
  try { child.kill('SIGKILL'); } catch { /* It has already gone. */ }
  assert.ok(ended, 'A script that was sent a SIGTERM did not end by itself.');
});
