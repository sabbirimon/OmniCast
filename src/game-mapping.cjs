'use strict';

const fs = require('node:fs');
const path = require('node:path');

// The controller mapping table of OmniCast.
//
// The native client reads the table from a file, because the native client
// is the only place that sees a controller button before Android does: in
// the UHID mode the controller is forwarded to the device as a real USB
// gamepad, so the button never comes back to the desktop.
//
// The format is a line format, one rule per line:
//
//   touch   BUTTON x y
//   swipe   BUTTON x y toX toY durationMs
//   key     BUTTON keyId
//   macro   BUTTON step,step,step
//
// The coordinates are normalised, from 0 to 1, so the same table works on
// any screen size. A macro step is "touch:x:y", "key:keyId" or
// "wait:milliseconds", and the steps are separated by commas.
//
// The table holds no identity of the phone: it is written to a file in the
// user data directory and it never leaves the machine.

// The buttons a rule may name. The names are the ones the mapping editor
// shows, so a rule written by the editor and a rule written by hand read the
// same way.
const BUTTONS = [
  'a', 'b', 'x', 'y',
  'back', 'guide', 'start',
  'left_stick', 'right_stick',
  'left_shoulder', 'right_shoulder',
  'dpad_up', 'dpad_down', 'dpad_left', 'dpad_right',
];

// The names the editor uses, which are the names of the buttons on the
// controller itself. The two lists are kept apart so a rule can be read
// with either.
const BUTTON_LABELS = {
  a: 'A', b: 'B', x: 'X', y: 'Y',
  back: 'Back', guide: 'Guide', start: 'Start',
  left_stick: 'L stick', right_stick: 'R stick',
  left_shoulder: 'LB', right_shoulder: 'RB',
  dpad_up: 'D-pad up', dpad_down: 'D-pad down',
  dpad_left: 'D-pad left', dpad_right: 'D-pad right',
};

// A coordinate is a number between 0 and 1. A value that is not one is
// refused, because a rule that points nowhere is worse than no rule.
function unit(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1)
    throw new Error('A position must be between 0 and 1.');
  return value;
}

// The rounded form of a coordinate. Six decimals is far more precise than a
// screen pixel, and it keeps the file readable.
function format(value) {
  return String(Math.round(unit(value) * 1e6) / 1e6);
}

// One step of a macro.
//
// The steps of a macro are separated by commas, so a step must not hold a
// comma itself: the position of a touch is written with a space. The
// native parser reads exactly this.
//
// A step of a profile carries the wait that comes before it. The table keeps
// the wait as a step of its own, so the wait is written first and the action
// after it.
function formatStep(step) {
  if (!step || typeof step !== 'object') throw new Error('A macro step is not an object.');
  if (step.action === 'touch') return `touch:${format(unit(step.x))} ${format(unit(step.y))}`;
  if (step.action === 'key') {
    if (typeof step.key !== 'string' || !step.key.trim())
      throw new Error('A macro step needs a key.');
    return `key:${step.key.trim()}`;
  }
  if (step.action === 'wait') {
    const wait = typeof step.waitMs === 'number' ? step.waitMs : 0;
    if (!Number.isFinite(wait) || wait < 0 || wait > 30000)
      throw new Error('A macro wait must be at most 30 seconds.');
    return `wait:${Math.round(wait)}`;
  }
  throw new Error('A macro step has an unknown action.');
}

// The steps of a macro, as the table writes them.
//
// The wait of a step becomes a wait step of its own, so a macro that waits
// before a tap plays the wait and then the tap. A step that is itself a
// wait is written as it is, and its own wait is not added again.
function formatSteps(steps) {
  const written = [];
  for (const step of steps) {
    if (step?.action !== 'wait') {
      const wait = typeof step?.waitMs === 'number' ? step.waitMs : 0;
      if (wait > 0) written.push(formatStep({ action: 'wait', waitMs: wait }));
    }
    written.push(formatStep(step));
  }
  return written;
}

// One rule of the table.
function formatRule(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('A mapping entry is not an object.');
  const source = typeof entry.source === 'string' ? entry.source.trim() : '';
  if (!source) throw new Error('A mapping entry needs a controller button.');

  if (entry.action === 'touch') {
    return `touch ${source} ${format(unit(entry.x))} ${format(unit(entry.y))}`;
  }
  if (entry.action === 'swipe') {
    const duration = typeof entry.duration === 'number' ? entry.duration : 0;
    if (!Number.isFinite(duration) || duration < 0 || duration > 10000)
      throw new Error('A swipe must last at most 10 seconds.');
    return `swipe ${source} ${format(unit(entry.x))} ${format(unit(entry.y))} `
      + `${format(unit(entry.toX))} ${format(unit(entry.toY))} ${Math.round(duration)}`;
  }
  if (entry.action === 'key') {
    if (typeof entry.key !== 'string' || !entry.key.trim())
      throw new Error('A key mapping needs a key.');
    return `key ${source} ${entry.key.trim()}`;
  }
  if (entry.action === 'macro') {
    if (!Array.isArray(entry.macro) || !entry.macro.length)
      throw new Error('A macro mapping needs at least one step.');
    return `macro ${source} ${formatSteps(entry.macro).join(',')}`;
  }
  // An axis mapping is not something the table can carry: an axis moves
  // continuously, and the table describes what a button does.
  throw new Error('That mapping cannot be written to the controller table.');
}

// The whole table, as the text of the file.
function mappingText(profile) {
  if (!profile || typeof profile !== 'object') throw new Error('A profile is not an object.');
  const lines = [
    '# The OmniCast controller mapping.',
    '# Written by OmniCast. A rule says what a controller button does on the',
    '# phone screen instead of reaching the game.',
    '',
  ];
  for (const entry of profile.mapping || []) {
    try {
      lines.push(formatRule(entry));
    } catch {
      // One entry that cannot be written must not cost the whole table, so
      // it is left out and the rest of the table still works.
    }
  }
  return lines.join('\n') + '\n';
}

// Write the table of a profile to a file.
//
// The file is written next to the profiles, so it lives in the user data
// directory and never travels.
function writeMapping(file, profile) {
  const text = mappingText(profile);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', text, { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
  return text;
}

// The path of the table of one profile.
function mappingPath(directory, packageName) {
  // The package name is a Java package name, so it is safe in a file name,
  // but it is replaced anyway so a rule cannot escape the directory.
  const safe = String(packageName).replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(directory, `gamepad-${safe}.txt`);
}

// The rules of a profile, ready to be shown in the editor.
//
// The editor works on the same entries the profile holds, so this only
// copies them and adds the label of the button.
function describe(profile) {
  if (!profile || typeof profile !== 'object') throw new Error('A profile is not an object.');
  return (profile.mapping || []).map(entry => ({
    source: entry.source,
    label: BUTTON_LABELS[entry.source] || entry.source,
    action: entry.action,
    x: entry.x, y: entry.y, toX: entry.toX, toY: entry.toY,
    duration: entry.duration,
    key: entry.key,
    macro: entry.macro,
  }));
}

module.exports = {
  BUTTONS,
  BUTTON_LABELS,
  describe,
  formatRule,
  formatStep,
  formatSteps,
  mappingPath,
  mappingText,
  writeMapping,
};
