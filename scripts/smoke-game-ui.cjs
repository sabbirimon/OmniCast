'use strict';

// A smoke test for the Game control page.
//
// The unit tests read the source of the page and of the script, so they prove
// the ids are there and the script mentions the right things. They do not
// prove the page actually runs. This test opens the real page in a real
// browser, gives it the same game channels the app gives it, switches to the
// Game control tab and reports any error the page raises, so a broken script
// cannot slip past the source-reading tests.
//
// The page is served over the "omnicast" scheme, the way the app serves it,
// because the preload asks the page for the channel list before it hands the
// window its channels.
//
// It is not part of "node --test" because it needs a display. Run it with:
//   node_modules/.bin/electron scripts/smoke-game-ui.cjs

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, protocol, ipcMain } = require('electron');
const { exitWith } = require('./electron-exit.cjs');

const root = path.resolve(__dirname, '..');
const ui = path.join(root, 'src', 'ui');

app.setName('OmniCastSmoke');
app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([
  { scheme: 'omnicast', privileges: { standard: true, secure: true } },
]);

// The channels the game page asks for. The real app answers them from the
// profile file; the test answers from memory.
const profiles = new Map([
  ['com.example.game', {
    package: 'com.example.game',
    name: 'Example Game',
    gamepad: 'uhid',
    mapping: [],
    macros: [],
  }],
]);

function handle(channel, fn) {
  ipcMain.handle(channel, async (event, ...args) => {
    const result = await fn(...args);
    return channel.startsWith('game-profile') ? { ok: true, result } : result;
  });
}

handle('game-profiles', () => [...profiles.values()]);
handle('game-profile', (packageName) => profiles.get(packageName) || null);
handle('game-profile-change', (packageName, changes) => {
  const profile = profiles.get(packageName);
  if (!profile) return null;
  Object.assign(profile, changes || {});
  return profile;
});
handle('game-profile-remove', (packageName) => { profiles.delete(packageName); return true; });
handle('game-profile-export', (packageName) => ({
  version: 1,
  profiles: [profiles.get(packageName)].filter(Boolean),
}));
handle('game-profile-import', () => true);

// The page asks for this one when the preload starts, so it must answer.
handle('omni-assets', () => []);

app.whenReady().then(async () => {
  protocol.handle('omnicast', (request) => {
    const url = new URL(request.url);
    const name = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.join(ui, path.normalize(name).replace(/^(\.\.[/\\])+/, ''));
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    return new Response(fs.readFileSync(file));
  });

  const window = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(root, 'src', 'preload.cjs'),
    },
  });

  const problems = [];
  window.webContents.on('console-message', (event, level, message, line, sourceId) => {
    // level 3 is an error in Electron.
    if (level >= 3) {
      problems.push('console: ' + message + ' @ ' + sourceId + ':' + line);
    }
  });
  window.webContents.on('preload-error', (event, file, error) => {
    problems.push('preload: ' + file + ' ' + error.message);
  });

  await window.loadURL('omnicast://app/index.html');
  await new Promise(resolve => setTimeout(resolve, 1000));

  const result = await window.webContents.executeJavaScript(`(async () => {
    const out = { checks: {} };
    const wait = (ms) => new Promise(r => setTimeout(r, ms));

    // Go to the Game control tab the way a user does.
    document.querySelector('.tab[data-page="games"]')?.click();
    await wait(600);

    // The profile must be in the picker and chosen, otherwise the editor
    // refuses to open and the test would prove nothing.
    const picker = document.getElementById('game-package');
    out.checks.profilePicked = picker?.options.length > 0;
    if (picker?.options.length) {
      picker.value = picker.options[0].value;
      picker.dispatchEvent(new Event('change'));
      await wait(400);
    }
    out.checks.profileName = document.getElementById('game-name')?.value || '';

    // Open the mapping editor.
    document.getElementById('game-map-open')?.click();
    await wait(300);
    const dialog = document.getElementById('game-map-dialog');
    out.checks.dialogOpen = Boolean(dialog && dialog.open);
    out.checks.pad = Boolean(document.getElementById('game-map-pad'));
    out.checks.marker = Boolean(document.getElementById('game-map-marker'));

    // The picker must offer the buttons of a controller.
    out.checks.buttons = [...document.querySelectorAll('#game-map-button option')]
      .map(o => o.value);

    // Every kind of rule must be offered.
    out.checks.actions = [...document.querySelectorAll('#game-map-action option')]
      .map(o => o.value);

    // Place a touch on the picture and read the position back.
    const pad = document.getElementById('game-map-pad');
    if (pad) {
      const box = pad.getBoundingClientRect();
      pad.dispatchEvent(new MouseEvent('click', {
        clientX: box.left + box.width * 0.25,
        clientY: box.top + box.height * 0.75,
        bubbles: true,
      }));
      await wait(150);
    }
    out.checks.markerPlaced = !document.getElementById('game-map-marker')?.hidden;
    out.checks.readout = document.getElementById('game-map-readout')?.textContent || '';

    // Save the mapping and make sure it reaches the profile.
    document.getElementById('game-map-button').value = 'a';
    document.getElementById('game-map-form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(500);
    const saved = await window.omni.gameProfile('com.example.game');
    out.checks.mappingSaved = (saved?.mapping || []).length === 1;
    out.checks.mappingTouch = saved?.mapping?.[0]?.action === 'touch'
      && Math.abs(saved.mapping[0].x - 0.25) < 0.02;
    out.checks.mappingRow = document.querySelectorAll('#game-mapping-list tr').length;

    dialog?.close();

    // Open the macro recorder and record a tap on its pad.
    document.getElementById('game-macro-open')?.click();
    await wait(300);
    const macro = document.getElementById('game-macro-dialog');
    out.checks.macroOpen = Boolean(macro && macro.open);
    out.checks.macroPad = Boolean(document.getElementById('game-macro-pad'));
    out.checks.macroKeys = document.querySelectorAll('#game-macro-keys button').length;

    document.getElementById('game-macro-record')?.click();
    await wait(150);
    const macroPad = document.getElementById('game-macro-pad');
    if (macroPad) {
      const box = macroPad.getBoundingClientRect();
      macroPad.dispatchEvent(new MouseEvent('click', {
        clientX: box.left + box.width * 0.4,
        clientY: box.top + box.height * 0.4,
        bubbles: true,
      }));
      await wait(200);
    }
    document.getElementById('game-macro-stop')?.click();
    await wait(150);
    out.checks.steps = document.querySelectorAll('#game-macro-steps li, #game-macro-steps > *').length;
    out.checks.stepsText = document.getElementById('game-macro-steps')?.textContent?.trim() || '';

    // Save the macro and make sure it reaches the profile.
    document.getElementById('game-macro-name').value = 'Combo';
    document.getElementById('game-macro-save')?.click();
    await wait(600);
    const withMacro = await window.omni.gameProfile('com.example.game');
    out.checks.macroSaved = (withMacro?.macros || []).length === 1;
    out.checks.macroSteps = (withMacro?.macros?.[0]?.steps || []).length;

    macro?.close();

    // Bind the macro to a button, which is the last untested path.
    document.getElementById('game-map-open')?.click();
    await wait(300);
    document.getElementById('game-map-button').value = 'y';
    document.getElementById('game-map-action').value = 'macro';
    document.getElementById('game-map-action').dispatchEvent(new Event('change'));
    await wait(200);
    out.checks.macroPicker = document.getElementById('game-map-macro').options.length > 0;
    out.checks.macroPanelShown = !document.getElementById('game-map-macro-panel').hidden;
    document.getElementById('game-map-form')
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(600);
    const bound = await window.omni.gameProfile('com.example.game');
    const macroRule = (bound?.mapping || []).find(entry => entry.source === 'y');
    out.checks.macroBound = macroRule?.action === 'macro';
    out.checks.macroBoundSteps = (macroRule?.macro || []).length;

    document.getElementById('game-map-dialog')?.close();

    // The preload must have handed the window its channels.
    out.checks.channels = {
      profiles: typeof window.omni?.gameProfiles,
      profile: typeof window.omni?.gameProfile,
      change: typeof window.omni?.gameProfileChange,
      remove: typeof window.omni?.gameProfileRemove,
      export: typeof window.omni?.gameProfileExport,
      import: typeof window.omni?.gameProfileImport,
    };

    return out;
  })()`);

  for (const [name, value] of Object.entries(result.checks)) {
    let ok;
    if (name === 'actions') ok = ['touch', 'swipe', 'key', 'macro'].every(a => value.includes(a));
    else if (name === 'buttons') ok = ['a', 'b', 'x', 'y', 'start', 'back', 'dpad_up']
      .every(b => value.includes(b));
    else if (name === 'channels') ok = Object.values(value).every(t => t === 'function');
    else if (name === 'macroKeys') ok = value > 0;
    else if (name === 'steps') ok = value > 0;
    else if (name === 'macroSteps') ok = value === 1;
    else if (name === 'macroBoundSteps') ok = value === 1;
    else if (name === 'mappingRow') ok = value >= 1;
    else if (name === 'readout' || name === 'stepsText') ok = value.length > 0;
    else if (name === 'profileName') ok = value === 'Example Game';
    else ok = value === true;
    console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + ': ' + JSON.stringify(value));
    if (!ok) problems.push('check failed: ' + name);
  }

  for (const problem of problems) console.log('PROBLEM  ' + problem);

  const failed = problems.length;
  console.log(failed
    ? '\nThe smoke test found ' + failed + ' problem(s).'
    : '\nThe Game control page loaded cleanly.');
  exitWith(failed ? 1 : 0);
});
