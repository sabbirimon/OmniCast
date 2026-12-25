'use strict';

// A picture of what is on the phone, as a numbered list of things that can be
// touched.
//
// An agent cannot see a mirror window, so this is what it reads instead: every
// control on the current screen gets a number, and the agent taps a number
// rather than guessing at pixel coordinates. That is the difference between an
// agent that works like a person and one that misses the button by four pixels.
//
// The list comes from Android's own accessibility tree, not from the picture, so
// a tap lands on the control the phone says is there. Anything the phone marks
// as a password is dropped before it reaches this list: the text is never read
// and the control is never offered, so an agent cannot be talked into typing
// into it or into reading a secret back out of a screenshot it already took.

const NODE = /<node\s([^>]*?)(\/?)>/g;
const ATTRIBUTE = /([\w-]+)="([^"]*)"/g;
const BOUNDS = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/;

// A control is worth listing when a person could act on it. A container that
// merely holds other controls is noise, and listing it would bury the real
// buttons under hundreds of layout frames.
const ACTIONABLE_CLASS = /(?:Button|EditText|CheckBox|Switch|RadioButton|Spinner|SeekBar|RatingBar|CompoundButton|ImageButton|TabWidget|TextView)$/;

// Below this the control is a hairline or a stray pixel, and a tap at its
// centre would be a tap on whatever is underneath it.
const MIN_SIZE = 8;

// How many controls are worth sending to a model. A model pays for every one
// of these, and past a couple of hundred the tail is almost always list rows
// the agent will never use.
const MAX_ELEMENTS = 250;

const NAMED_ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

// Android writes text into attributes, so a stray quote or ampersand in a
// label arrives escaped. These are the two forms it emits.
function decode(value) {
  if (!value || value.indexOf('&') < 0) return value || '';
  return value.replace(/&(#x?[0-9a-fA-F]+|\w+);/g, (match, body) => {
    if (body[0] !== '#') return Object.hasOwn(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : match;
    const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
    try { return String.fromCodePoint(code); } catch { return match; }
  });
}

function attributes(line) {
  const found = {};
  ATTRIBUTE.lastIndex = 0;
  let match;
  while ((match = ATTRIBUTE.exec(line))) found[match[1]] = decode(match[2]);
  return found;
}

// The two corners are given, and a control can legitimately sit partly off the
// screen, so the centre is clamped into the screen rather than trusted.
function centre(bounds, width, height) {
  const match = BOUNDS.exec(bounds || '');
  if (!match) return null;
  const left = Number(match[1]);
  const top = Number(match[2]);
  const right = Number(match[3]);
  const bottom = Number(match[4]);
  const w = right - left;
  const h = bottom - top;
  if (!(w > 0) || !(h > 0)) return null;
  if (w < MIN_SIZE || h < MIN_SIZE) return null;
  const x = Math.round(left + w / 2);
  const y = Math.round(top + h / 2);
  if (width > 0 && (x < 0 || x >= width)) return null;
  if (height > 0 && (y < 0 || y >= height)) return null;
  return { x, y, left, top, right, bottom };
}

// The shortest thing that still tells you what the control is. A resource id
// like "com.pikabox.drivespace:id/imgChannelAiArt" is cut down to its last
// segment, which is the part a person would call the button.
function label(node) {
  const parts = [];
  if (node.text) parts.push(node.text);
  if (node['content-desc'] && node['content-desc'] !== node.text) parts.push(node['content-desc']);
  if (parts.length) return parts.join(' — ').slice(0, 160);
  const id = node['resource-id'];
  if (id) {
    const tail = id.slice(id.lastIndexOf('/') + 1);
    if (tail) return tail.slice(0, 160);
  }
  return (node.class || 'control').replace(/^.*\./, '').slice(0, 160);
}

function role(node) {
  const name = node.class || '';
  if (/EditText/.test(name)) return 'field';
  if (/CheckBox|Switch|RadioButton|CompoundButton/.test(name)) return 'toggle';
  if (/SeekBar|RatingBar/.test(name)) return 'slider';
  if (/Spinner/.test(name)) return 'choice';
  if (/ScrollView|RecyclerView|ListView/.test(name)) return 'list';
  return 'button';
}

// A password field is dropped outright rather than blanked. Blanking it would
// leave a numbered control that silently swallows whatever the agent types.
function isSecret(node) {
  return node.password === 'true' || /password/i.test(node['resource-id'] || '') || /password/i.test(node['content-desc'] || '');
}

function isActionable(node) {
  if (node.enabled === 'false') return false;
  if (node.clickable === 'true' || node['long-clickable'] === 'true' || node.scrollable === 'true') return true;
  if (node.checkable === 'true') return true;
  // A TextView is only worth listing when it carries words, otherwise it is a
  // divider or a spacer.
  if (ACTIONABLE_CLASS.test(node.class || '')) return Boolean(node.text || node['content-desc']);
  return false;
}

// Walks the dump and returns the actionable controls in the order they appear
// on screen, top to bottom then left to right, which is the order a person
// would read them in.
//
// Two controls can share a spot: a clickable row wrapping a labelled button. The
// inner one wins, because it is the one that reacts and the one carrying the
// words. So a control is kept only when nothing later in the dump sits on the
// same centre — the last match is the innermost.
function collect(xml, width, height) {
  const bySpot = new Map();
  let dropped = 0;
  NODE.lastIndex = 0;
  let match;
  while ((match = NODE.exec(xml))) {
    const node = attributes(match[1]);
    if (isSecret(node)) { dropped += 1; continue; }
    if (!isActionable(node)) continue;
    const box = centre(node.bounds, width, height);
    if (!box) continue;
    // Same centre is the same tap target; a later node overwrites an earlier one.
    bySpot.set(`${box.x},${box.y}`, {
      label: label(node),
      role: role(node),
      id: (node['resource-id'] || '').slice(-80),
      x: box.x,
      y: box.y,
      bounds: [box.left, box.top, box.right, box.bottom],
      checked: node.checkable === 'true' ? node.checked === 'true' : null,
      selected: node.selected === 'true',
      scrollable: node.scrollable === 'true',
      longPress: node['long-clickable'] === 'true',
    });
  }
  const elements = [...bySpot.values()];
  elements.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return { elements, dropped };
}

// The whole picture, in the order a person reads a screen: the app first, then
// the controls.
//
// A phone screen is big and a model is not, so `max` is honoured by keeping the
// first controls in reading order and saying how many were left out rather than
// quietly truncating — a list that silently loses its tail looks complete and
// is not.
function parseTree(xml, { width = 0, height = 0, max = MAX_ELEMENTS } = {}) {
  if (typeof xml !== 'string' || !xml.includes('<node')) {
    return { package: '', activity: '', elements: [], truncated: 0, secretsDropped: 0, screen: { width, height } };
  }
  const first = /<node\s([^>]*?)(\/?)>/.exec(xml);
  const root = first ? attributes(first[1]) : {};
  const { elements, dropped } = collect(xml, width, height);
  const kept = elements.slice(0, Math.max(0, max));
  return {
    package: root.package || '',
    activity: '',
    elements: kept,
    truncated: elements.length - kept.length,
    secretsDropped: dropped,
    screen: { width, height },
  };
}

// The text an agent should read: one numbered line per control, which is far
// cheaper than a screenshot and exact where a screenshot is approximate.
function describe(tree) {
  const lines = [];
  if (tree.package) lines.push(`App: ${tree.package}`);
  if (tree.screen.width) lines.push(`Screen: ${tree.screen.width} x ${tree.screen.height}`);
  lines.push(tree.elements.length ? 'Controls, top to bottom:' : 'No controls found on this screen.');
  for (const [index, element] of tree.elements.entries()) {
    const marks = [];
    if (element.role === 'field') marks.push('type here');
    if (element.checked === true) marks.push('checked');
    if (element.checked === false) marks.push('unchecked');
    if (element.selected) marks.push('selected');
    if (element.scrollable) marks.push('scrollable');
    if (element.longPress) marks.push('long-press');
    lines.push(`  ${index + 1}. ${element.label}${marks.length ? ` (${marks.join(', ')})` : ''}`);
  }
  if (tree.truncated) lines.push(`  ... and ${tree.truncated} more not shown.`);
  if (tree.secretsDropped) lines.push(`  ${tree.secretsDropped} password field(s) hidden.`);
  return lines.join('\n');
}

module.exports = { parseTree, describe, decode, MAX_ELEMENTS };
