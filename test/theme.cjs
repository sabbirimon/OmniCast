'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  ACCENTS,
  DEFAULT_THEME,
  THEME_ACCENTS,
  THEME_CONTRASTS,
  THEME_DENSITIES,
  defaults,
  normalizeTheme,
  themeAccent,
  themeContrast,
  themeDensity,
  themeStyle,
  themeTable,
  themeVariables,
  withAlpha,
} = require('../src/theme.cjs');
const { normalizePreferences } = require('../src/preferences.cjs');

const root = path.resolve(__dirname, '..');

test('a fresh install keeps the colours the page was drawn with', () => {
  assert.equal(DEFAULT_THEME, 'mint');
  assert.deepEqual(defaults(), { accent: 'mint', contrast: 'plain', density: 'comfortable' });
});

test('every accent has a colour, a text colour and a deeper shade', () => {
  for (const [name, value] of Object.entries(ACCENTS)) {
    assert.match(value.accent, /^#[0-9a-f]{6}$/i, name + ' has no accent colour');
    assert.match(value.on, /^#[0-9a-f]{6}$/i, name + ' has no text colour');
    assert.match(value.deep, /^#[0-9a-f]{6}$/i, name + ' has no deep colour');
  }
});

test('the accents the page offers are the accents the module knows', () => {
  for (const [name] of THEME_ACCENTS) {
    assert.ok(ACCENTS[name], 'the page offers an accent the module does not know: ' + name);
  }
  // Every accent the module knows is offered on the page.
  for (const name of Object.keys(ACCENTS)) {
    assert.ok(THEME_ACCENTS.some(([value]) => value === name), 'the module has an accent the page does not offer: ' + name);
  }
});

test('an unknown accent falls back to the one the page was drawn with', () => {
  assert.equal(themeAccent('violet'), 'violet');
  assert.equal(themeAccent('chartreuse'), 'mint');
  assert.equal(themeAccent(''), 'mint');
  assert.equal(themeAccent(undefined), 'mint');
  assert.equal(themeAccent({}), 'mint');
});

test('an unknown contrast falls back to the plain one', () => {
  assert.equal(themeContrast('soft'), 'soft');
  assert.equal(themeContrast('deep'), 'deep');
  assert.equal(themeContrast('bright'), 'plain');
  assert.equal(themeContrast(undefined), 'plain');
});

test('an unknown density falls back to the comfortable one', () => {
  assert.equal(themeDensity('compact'), 'compact');
  assert.equal(themeDensity('comfortable'), 'comfortable');
  assert.equal(themeDensity('tiny'), 'comfortable');
  assert.equal(themeDensity(undefined), 'comfortable');
});

test('every part of the theme is checked on its own', () => {
  // A file that holds one unknown value keeps the rest of the choice.
  assert.deepEqual(normalizeTheme({ accent: 'blue', contrast: 'deep', density: 'compact' }),
    { accent: 'blue', contrast: 'deep', density: 'compact' });
  assert.deepEqual(normalizeTheme({ accent: 'chartreuse', contrast: 'soft' }),
    { accent: 'mint', contrast: 'soft', density: 'comfortable' });
  assert.deepEqual(normalizeTheme(), { accent: 'mint', contrast: 'plain', density: 'comfortable' });
  assert.deepEqual(normalizeTheme(null), { accent: 'mint', contrast: 'plain', density: 'comfortable' });
});

test('the theme is part of the saved preferences', () => {
  const saved = normalizePreferences({ theme: { accent: 'violet', contrast: 'soft', density: 'compact' } });
  assert.deepEqual(saved.theme, { accent: 'violet', contrast: 'soft', density: 'compact' });
  // The other settings are not disturbed by the theme.
  assert.equal(saved.size, '1440');
  assert.equal(saved.audioRoute, 'device');
});

test('the preferences of an older install get a theme', () => {
  // A file that was written before the theme existed has no theme in it.
  const saved = normalizePreferences({ size: '1080' });
  assert.deepEqual(saved.theme, { accent: 'mint', contrast: 'plain', density: 'comfortable' });
  assert.equal(saved.size, '1080');
});

test('the theme is written as the custom properties of the page', () => {
  const variables = themeVariables({ accent: 'blue', contrast: 'deep', density: 'compact' });
  assert.equal(variables['--mint'], ACCENTS.blue.accent);
  assert.equal(variables['--accent'], ACCENTS.blue.accent);
  assert.equal(variables['--accent-on'], ACCENTS.blue.on);
  assert.equal(variables['--bg'], '#0a1013');
  assert.equal(variables['--radius'], '10px');
  // The page reads the accent from the same property the buttons use.
  assert.equal(variables['--radius'], themeVariables({ accent: 'blue', contrast: 'deep', density: 'compact' })['--radius']);
});

test('the theme stylesheet is the custom properties and the density rules', () => {
  const style = themeStyle({ accent: 'rose', contrast: 'plain', density: 'compact' });
  assert.ok(style.startsWith(':root{'));
  assert.ok(style.includes('--mint:' + ACCENTS.rose.accent));
  assert.ok(style.includes('--bg:#10191e'));
  // The density is set as an attribute, because a whole rule depends on it.
  assert.ok(style.includes(':root[data-density=compact]'));
});

test('a translucent colour is made from a solid one', () => {
  assert.equal(withAlpha('#94edca', 1), '#94edcaff');
  assert.equal(withAlpha('#94edca', 0), '#94edca00');
  assert.equal(withAlpha('#94edca', 0.2), '#94edca33');
  // A colour that is not a colour is left alone.
  assert.equal(withAlpha('nonsense', 0.5), 'nonsense');
});

test('the page is told which themes it may offer', () => {
  const table = themeTable();
  assert.deepEqual(table.accents, THEME_ACCENTS);
  assert.deepEqual(table.contrasts, THEME_CONTRASTS);
  assert.deepEqual(table.densities, THEME_DENSITIES);
  assert.equal(table.defaultAccent, DEFAULT_THEME);
  // The swatches show the colour, so the page is told what it is.
  assert.equal(table.accentColors.mint, ACCENTS.mint.accent);
});

test('the page offers the theme in the settings', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes('themeSection()'));
  assert.ok(renderer.includes('name="themeAccent"'));
  assert.ok(renderer.includes('name="themeContrast"'));
  assert.ok(renderer.includes('name="themeDensity"'));
  // The theme is shown as it is chosen, before it is saved.
  assert.ok(renderer.includes('previewTheme()'));
  assert.ok(renderer.includes('theme-swatches'));
});

test('the main process applies the theme and publishes the choices', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes("require('./theme.cjs')"));
  // The theme is drawn into the page.
  assert.ok(main.includes('function applyTheme()'));
  assert.ok(main.includes('insertCSS(style)'));
  // The choices are published, so the dropdown cannot disagree with the module.
  assert.ok(main.includes('themeTable: themeTable()'));
  // A new theme takes effect at once.
  assert.ok(main.includes("if (changes && 'theme' in changes) applyTheme();"));
  // The defaults can be put back.
  assert.ok(main.includes("handle('settings-defaults'"));
});

test('the preload offers the channel that puts the defaults back', () => {
  const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
  assert.ok(preload.includes('settingsDefaults'));
  assert.ok(preload.includes("ipcRenderer.invoke('settings-defaults')"));
});

test('the stylesheet reads the colours of the theme', () => {
  const css = fs.readFileSync(path.join(root, 'src', 'ui', 'styles.css'), 'utf8');
  // The buttons and the highlights follow the accent.
  assert.ok(css.includes('.button.primary{background:var(--mint);color:var(--accent-on)}'));
  assert.ok(css.includes('.chip.active{background:var(--accent-soft)'));
  // The colours that were written by hand are gone, so the theme reaches them.
  assert.ok(!css.includes('color:#0a281f'));
  assert.ok(!css.includes('border-color:#56917e'));
});

test('the smoke test offers the page the same themes', () => {
  // The smoke test stands in for the main process, so it has to publish the
  // table as well. Without it the page falls back to its own list and the
  // check never sees the real choices.
  const smoke = fs.readFileSync(path.join(root, 'scripts', 'smoke-phase-d.cjs'), 'utf8');
  assert.ok(smoke.includes("require('../src/theme.cjs')"));
  assert.ok(smoke.includes('themeTable: themeTable()'));
  assert.ok(smoke.includes("accent: 'mint'"));
  // The check drives the page and reads the colour back.
  assert.ok(smoke.includes("name=\"themeAccent\""));
  assert.ok(smoke.includes("getPropertyValue('--accent')"));
});
