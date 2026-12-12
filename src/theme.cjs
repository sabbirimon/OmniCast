'use strict';

// The theme of the page.
//
// The page is one dark green picture. The theme decides the colour of that
// picture: the accent that the buttons and the links use, and how bright or
// how soft the page is.
//
// A theme is written as a set of CSS custom properties. The page sets them on
// the root element, so the whole page follows the choice without anything
// else having to know about it.
//
// The accents are named rather than numbered, because a number says nothing to
// the person who picks it. Each one is a hue that is easy to tell apart on a
// screen and easy to read against the dark background.

/**
 * The theme the user gets when nothing was chosen.
 *
 * The green is the one the page was drawn with, so an existing install looks
 * exactly as it did before the theme was offered.
 */
const DEFAULT_THEME = 'mint';

/**
 * The accents the page offers, with the words that name them.
 *
 * The page cannot require() this module, so the list is published to it in
 * the snapshot and the page reads it from there.
 */
const THEME_ACCENTS = [
  ['mint', 'Mint green'],
  ['teal', 'Deep teal'],
  ['blue', 'Ocean blue'],
  ['indigo', 'Indigo'],
  ['violet', 'Violet'],
  ['magenta', 'Magenta'],
  ['rose', 'Rose'],
  ['amber', 'Amber'],
  ['lime', 'Lime'],
  ['slate', 'Slate grey'],
];

/**
 * The themes the page offers, with the words that name them.
 *
 * The contrast is what the page looks like next to the accent:
 *
 *   contrast   the amount of light on the background. The soft one is easier
 *              on the eyes at night, the plain one is the usual.
 *   density    how much room the rows take. The compact one fits more of a
 *              phone list on the screen.
 */
const THEME_CONTRASTS = [
  ['plain', 'Plain'],
  ['soft', 'Soft'],
  ['deep', 'Deep'],
];

const THEME_DENSITIES = [
  ['comfortable', 'Comfortable'],
  ['compact', 'Compact'],
];

/**
 * The accent colours.
 *
 * Each accent says three things: the colour of the accent itself, the colour
 * of the text that sits on the accent, and a darker shade of the accent that
 * is used for the pressed states and the borders.
 */
const ACCENTS = {
  mint: { accent: '#94edca', on: '#0a281f', deep: '#56917e' },
  teal: { accent: '#5fd4d0', on: '#062b2b', deep: '#2f8f8c' },
  blue: { accent: '#8ec7ff', on: '#0a1f38', deep: '#4a86c9' },
  indigo: { accent: '#a9b4ff', on: '#141a3c', deep: '#6a76cf' },
  violet: { accent: '#c9a7ff', on: '#231238', deep: '#8560c4' },
  magenta: { accent: '#ff9ede', on: '#3a0c2c', deep: '#c4569c' },
  rose: { accent: '#ffa8b4', on: '#3a0f16', deep: '#c95c6d' },
  amber: { accent: '#f6c985', on: '#33230a', deep: '#c29a4e' },
  lime: { accent: '#c8e878', on: '#1d2a08', deep: '#86a841' },
  slate: { accent: '#b6c3cc', on: '#141c22', deep: '#6d7d88' },
};

/**
 * The backgrounds of the page, one set per contrast.
 *
 * The page has three layers: the background of the window, the panel that
 * holds a card, and the card itself. The accent is the same in all of them,
 * so only the greys change.
 */
const BACKGROUNDS = {
  plain: { bg: '#10191e', panel: '#142127', card: '#18272e', line: '#2b3e46' },
  soft: { bg: '#121b20', panel: '#18242a', card: '#1d2c33', line: '#31454d' },
  deep: { bg: '#0a1013', panel: '#0e161a', card: '#131e23', line: '#26363d' },
};

/**
 * The text colours of the page, one set per contrast.
 */
const TEXTS = {
  plain: { text: '#edf4f3', muted: '#a5b6bb', focus: '#c8ffee' },
  soft: { text: '#e8f0ee', muted: '#9dadb2', focus: '#c8ffee' },
  deep: { text: '#e2ecec', muted: '#93a4a9', focus: '#c8ffee' },
};

/**
 * The name of an accent.
 *
 * An unknown name falls back to the one the page was drawn with, so a
 * preferences file from a later version never leaves the page unstyled.
 *
 * @param {string} accent the accent the user chose
 * @return {string} one of the accents
 */
function themeAccent(accent) {
  const value = String(accent || '');
  return Object.prototype.hasOwnProperty.call(ACCENTS, value) ? value : DEFAULT_THEME;
}

/**
 * The name of a contrast.
 *
 * @param {string} contrast the contrast the user chose
 * @return {string} one of the contrasts
 */
function themeContrast(contrast) {
  const value = String(contrast || '');
  return Object.prototype.hasOwnProperty.call(BACKGROUNDS, value) ? value : 'plain';
}

/**
 * The name of a density.
 *
 * @param {string} density the density the user chose
 * @return {string} one of the densities
 */
function themeDensity(density) {
  const value = String(density || '');
  return value === 'compact' ? 'compact' : 'comfortable';
}

/**
 * The theme settings a fresh install starts with.
 *
 * @return {object} the settings
 */
function defaults() {
  return { accent: DEFAULT_THEME, contrast: 'plain', density: 'comfortable' };
}

/**
 * The theme settings, read from whatever was stored.
 *
 * Every part is checked on its own, so a file that holds one unknown value
 * still keeps the rest of the choice.
 *
 * @param {object} options the stored settings
 * @return {object} the settings
 */
function normalizeTheme(options = {}) {
  const value = options || {};
  return {
    accent: themeAccent(value.accent),
    contrast: themeContrast(value.contrast),
    density: themeDensity(value.density),
  };
}

/**
 * A colour with the alpha added, for the translucent parts of the page.
 *
 * @param {string} hex the colour, as #rrggbb
 * @param {number} alpha the opacity, from 0 to 1
 * @return {string} the colour, as #rrggbbaa
 */
function withAlpha(hex, alpha) {
  const value = String(hex || '').replace('#', '');
  if (!/^[0-9a-f]{6}$/i.test(value)) return hex;
  const amount = Math.round(Math.min(1, Math.max(0, Number(alpha))) * 255);
  return '#' + value + amount.toString(16).padStart(2, '0');
}

/**
 * The CSS custom properties of a theme.
 *
 * The page sets these on the root element. They are the whole theme: the
 * stylesheet reads them and nothing else, so a new theme needs no new CSS.
 *
 * @param {object} options the theme settings
 * @return {object} the custom properties, by name
 */
function themeVariables(options = {}) {
  const theme = normalizeTheme(options);
  const accent = ACCENTS[theme.accent];
  const background = BACKGROUNDS[theme.contrast];
  const text = TEXTS[theme.contrast];
  return {
    '--bg': background.bg,
    '--panel': background.panel,
    '--card': background.card,
    '--line': background.line,
    '--text': text.text,
    '--muted': text.muted,
    '--mint': accent.accent,
    '--focus': text.focus,
    '--accent': accent.accent,
    '--accent-on': accent.on,
    '--accent-deep': accent.deep,
    '--teal': withAlpha(accent.deep, 0.35),
    '--accent-soft': withAlpha(accent.accent, 0.14),
    '--radius': theme.density === 'compact' ? '10px' : '14px',
    '--density': theme.density,
  };
}

/**
 * The stylesheet that applies a theme.
 *
 * The custom properties are set on the root element, so the page needs no
 * class and no stylesheet of its own. The density is set as an attribute as
 * well, because a whole rule may depend on it.
 *
 * @param {object} options the theme settings
 * @return {string} the CSS text
 */
function themeStyle(options = {}) {
  const variables = themeVariables(options);
  const body = Object.entries(variables).map(([name, value]) => name + ':' + value).join(';');
  return ':root{' + body + '}\n'
    + ':root[data-density=compact] .device-row{min-height:52px;padding:8px}\n'
    + ':root[data-density=compact] .card{padding:13px}\n'
    + ':root[data-density=compact] .options{gap:8px 11px}';
}

/**
 * The theme settings that a page should show.
 *
 * The choices are published to the page, so the dropdown offers exactly what
 * the module accepts.
 *
 * @return {object} the accents, the contrasts and the densities
 */
function themeTable() {
  return {
    accents: THEME_ACCENTS,
    contrasts: THEME_CONTRASTS,
    densities: THEME_DENSITIES,
    defaultAccent: DEFAULT_THEME,
    // The colour of each accent, so the page can show a swatch beside the
    // name instead of making the reader remember what "violet" looks like.
    accentColors: Object.fromEntries(Object.entries(ACCENTS).map(([name, value]) => [name, value.accent])),
  };
}

module.exports = {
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
};
