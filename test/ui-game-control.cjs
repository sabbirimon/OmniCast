'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const gameUi = fs.readFileSync(path.join(root, 'src', 'ui', 'game-ui.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

test('game control is reachable, as a section of Settings', () => {
  // It used to be a tab of its own. It is a section inside Settings now, so
  // the tab is gone and what matters is that the section is on the Settings
  // page and still carries the id the script looks for.
  assert.ok(!html.includes('data-page="games"'), 'Game control should no longer be a tab.');
  const settings = /<main[^>]*id="settings"[\s\S]*?<\/main>/.exec(html);
  assert.ok(settings, 'There is no Settings page.');
  assert.ok(/<section[^>]*id="games"/.test(settings[0]), 'Game control is not inside Settings.');
  assert.ok(!/<main[^>]*id="games"/.test(html), 'Game control should not be a page of its own.');
});

test('the page holds the profile of a game', () => {
  for (const field of ['game-package', 'game-name', 'game-gamepad']) {
    assert.ok(html.includes('id="' + field + '"'), field + ' is missing.');
  }
});

test('the mapping editor offers every kind of rule', () => {
  assert.ok(html.includes('id="game-map-dialog"'), 'There is no mapping editor.');
  assert.ok(html.includes('id="game-map-button"'), 'There is no button picker.');
  assert.ok(html.includes('id="game-map-action"'), 'There is no action picker.');
  for (const action of ['touch', 'swipe', 'key', 'macro']) {
    assert.ok(html.includes('value="' + action + '"'), 'The ' + action + ' action is missing.');
  }
});

test('the mapping editor places the touch on a picture', () => {
  assert.ok(html.includes('id="game-map-pad"'), 'There is no picture to place the touch on.');
  assert.ok(html.includes('id="game-map-marker"'), 'There is no marker.');
});

test('the macro recorder records taps and keys', () => {
  assert.ok(html.includes('id="game-macro-dialog"'), 'There is no macro recorder.');
  assert.ok(html.includes('id="game-macro-pad"'), 'There is no pad to record the taps on.');
  assert.ok(html.includes('id="game-macro-keys"'), 'There are no keys to record.');
  assert.ok(html.includes('id="game-macro-record"'), 'There is no record button.');
  assert.ok(html.includes('id="game-macro-stop"'), 'There is no stop button.');
  assert.ok(html.includes('id="game-macro-steps"'), 'The recorded steps are not shown.');
});

test('the recorder measures the wait between the steps', () => {
  assert.ok(gameUi.includes('waitMs'), 'The recorder does not measure the wait.');
  assert.ok(gameUi.includes('performance.now()'), 'The recorder does not use the clock.');
});

test('a macro is bound to a button by its steps', () => {
  assert.ok(gameUi.includes('rule.macro = macro.steps'),
    'The macro is not bound to the button as steps.');
});

test('the preload exposes the game profile channels', () => {
  for (const channel of ['gameProfiles', 'gameProfile', 'gameProfileChange', 'gameProfileRemove',
    'gameProfileExport', 'gameProfileImport']) {
    assert.ok(preload.includes(channel + ':'), channel + ' is not exposed.');
  }
});

test('the game control script is served to the window', () => {
  assert.ok(main.includes("'/game-ui.js'"), 'The game control script is not served.');
  assert.ok(html.includes('src="game-ui.js"'), 'The game control script is not loaded.');
});

test('the page keeps the mapping of a game apart from another game', () => {
  // The mapping belongs to the game, so a change to one game must not touch
  // the mapping of another one.
  assert.ok(gameUi.includes('await window.omni.gameProfileChange(current.package'),
    'The change is not made on the chosen game.');
});

test('no element of the page carries the same id twice', () => {
  // A repeated id is silent: the lookup finds the first one and the second
  // one is never reached, so the page quietly does the wrong thing.
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  const repeated = ids.filter((id, at) => ids.indexOf(id) !== at);
  assert.deepEqual([...new Set(repeated)], [], 'the page repeats an id.');
});
