'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');

// The game profiles of OmniCast.
//
// A profile holds the settings that belong to one game: the Android package
// name, the gamepad mode, the mapping from the controller buttons to the
// touches of the screen, and the macros.
//
// The profiles are stored by the application, one file in the user data
// directory. They are keyed by the Android package name, so a profile follows
// the game rather than the phone, and the same profile can be used on two
// phones.
//
// The export format is versioned and carries no serial number, no device
// address and no device name: a profile is a game setting, and it is meant to
// be shareable. The export is checked before it is written, so a profile that
// would leak the identity of a phone cannot leave the machine.

// The version of the export format. It is bumped when the shape changes, so
// an old export is still readable.
const FORMAT_VERSION = 1;

// The gamepad modes. "uhid" passes the physical controller through to
// Android as a USB HID gamepad, "aoa" uses the Android Open Accessory
// protocol, and "off" disables the gamepad entirely.
const GAMEPAD_MODES = ['uhid', 'aoa', 'off'];

// The action of a mapping entry.
const ACTIONS = ['touch', 'swipe', 'key', 'macro', 'axis'];

// A mapping entry maps one controller input to something on the phone.
function validateMapping(entry) {
  if (!entry || typeof entry !== 'object') throw new Error('A mapping entry is not an object.');
  if (!ACTIONS.includes(entry.action)) throw new Error('Unknown mapping action.');
  if (typeof entry.source !== 'string' || !entry.source.trim() || entry.source.length > 64)
    throw new Error('Each mapping entry needs a controller input.');
  if (entry.action === 'touch') {
    // The coordinates are normalised, from 0 to 1, so the profile works on
    // any screen size.
    for (const key of ['x', 'y']) {
      if (typeof entry[key] !== 'number' || !Number.isFinite(entry[key]) || entry[key] < 0 || entry[key] > 1)
        throw new Error('A touch mapping needs a position between 0 and 1.');
    }
  }
  if (entry.action === 'swipe') {
    for (const key of ['x', 'y', 'toX', 'toY']) {
      if (typeof entry[key] !== 'number' || !Number.isFinite(entry[key]) || entry[key] < 0 || entry[key] > 1)
        throw new Error('A swipe mapping needs a position between 0 and 1.');
    }
    if (typeof entry.duration !== 'number' || !Number.isFinite(entry.duration) || entry.duration < 0 || entry.duration > 10000)
      throw new Error('A swipe mapping needs a duration of at most 10 seconds.');
  }
  if (entry.action === 'key') {
    if (typeof entry.key !== 'string' || !entry.key.trim() || entry.key.length > 32)
      throw new Error('A key mapping needs a key.');
  }
  if (entry.action === 'macro') {
    if (!Array.isArray(entry.macro) || !entry.macro.length || entry.macro.length > 256)
      throw new Error('A macro mapping needs between 1 and 256 steps.');
    for (const step of entry.macro) {
      if (typeof step?.action !== 'string' || !ACTIONS.includes(step.action))
        throw new Error('A macro step has an unknown action.');
      if (typeof step?.waitMs !== 'number' || !Number.isFinite(step.waitMs) || step.waitMs < 0 || step.waitMs > 30000)
        throw new Error('A macro step needs a delay of at most 30 seconds.');
    }
  }
  if (entry.action === 'axis') {
    if (typeof entry.axis !== 'string' || !entry.axis.trim())
      throw new Error('An axis mapping needs an axis.');
    if (typeof entry.invert !== 'boolean') throw new Error('An axis mapping needs an invert flag.');
  }
  return true;
}

// The macros of a profile.
function validateMacro(macro) {
  if (!Array.isArray(macro) || !macro.length || macro.length > 256)
    throw new Error('A macro needs between 1 and 256 steps.');
  for (const step of macro) {
    if (typeof step?.action !== 'string' || !ACTIONS.includes(step.action))
      throw new Error('A macro step has an unknown action.');
    if (typeof step?.waitMs !== 'number' || !Number.isFinite(step.waitMs) || step.waitMs < 0 || step.waitMs > 30000)
      throw new Error('A macro step needs a delay of at most 30 seconds.');
  }
  return true;
}

// The shape of a profile.
function validateProfile(profile) {
  if (!profile || typeof profile !== 'object') throw new Error('A profile is not an object.');
  if (typeof profile.package !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(profile.package))
    throw new Error('A profile needs the Android package name of the game.');
  if (!GAMEPAD_MODES.includes(profile.gamepad)) throw new Error('Choose a valid gamepad mode.');
  if (!Array.isArray(profile.mapping)) throw new Error('A profile needs a mapping.');
  if (profile.hidShortcuts !== undefined) require('./virtual-hid.cjs').validateShortcuts(profile.hidShortcuts);
  if (profile.mapping.length > 512) throw new Error('A profile cannot hold more than 512 mappings.');
  for (const entry of profile.mapping) validateMapping(entry);
  if (!Array.isArray(profile.macros)) throw new Error('A profile needs its macros.');
  if (profile.macros.length > 128) throw new Error('A profile cannot hold more than 128 macros.');
  for (const macro of profile.macros) validateMacro(macro.steps);
  return true;
}

// The default profile of a game.
function defaultProfile(packageName) {
  return {
    id: randomUUID(),
    package: packageName,
    name: packageName,
    gamepad: 'off',
    mapping: [],
    macros: [],
    updated: Date.now(),
  };
}

// The identifiers that must never leave the machine. A profile is exported to
// be shared, so it carries the game settings and nothing else.
//
// The patterns are matched against the *values*, so a field named "macros" is
// not mistaken for a MAC address. They look for an identifier together with
// its usual surroundings: a serial number, an IMEI, a MAC address, a network
// address, a path on this computer, or a session id.
const FORBIDDEN = [
  /\bserial\b/i,
  /\bimei\b/i,
  /\b[0-9a-f]{2}(?::[0-9a-f]{2}){5}\b/i,
  /\b(?:https?|rtmp|whip):\/\/\S+/i,
  /\b(?:home|users|var|etc|tmp|private)\/\S+/i,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
];

function assertShareable(value) {
  if (typeof value === 'string') {
    for (const pattern of FORBIDDEN) {
      if (pattern.test(value)) throw new Error('The profile holds something that identifies the device.');
    }
  }
  if (value && typeof value === 'object') {
    for (const entry of Object.values(value)) assertShareable(entry);
  }
  return true;
}

// The export of a profile. It is versioned and carries no identity of the
// phone the profile was used on.
function exportProfile(profile) {
  validateProfile(profile);
  const exported = {
    format: 'omnicast.game-profile',
    version: FORMAT_VERSION,
    package: profile.package,
    name: profile.name,
    gamepad: profile.gamepad,
    ...(profile.hidShortcuts && { hidShortcuts: profile.hidShortcuts }),
    mapping: profile.mapping,
    macros: profile.macros,
  };
  assertShareable(exported);
  return exported;
}

// The import of an exported profile.
function importProfile(data) {
  if (!data || typeof data !== 'object') throw new Error('That file does not hold a game profile.');
  if (data.format !== 'omnicast.game-profile') throw new Error('That file is not an OmniCast game profile.');
  if (!Number.isInteger(data.version) || data.version < 1 || data.version > FORMAT_VERSION)
    throw new Error('That game profile was made by a newer version of OmniCast.');
  const profile = {
    id: randomUUID(),
    package: data.package,
    name: typeof data.name === 'string' && data.name.trim() ? data.name : data.package,
    gamepad: data.gamepad,
    ...(data.hidShortcuts !== undefined && { hidShortcuts: data.hidShortcuts }),
    mapping: Array.isArray(data.mapping) ? data.mapping : [],
    macros: Array.isArray(data.macros) ? data.macros : [],
    updated: Date.now(),
  };
  validateProfile(profile);
  return profile;
}

// The store of the profiles.
function createGameProfiles({ file }) {
  let profiles = [];
  if (fs.existsSync(file)) {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(stored?.profiles)) throw new Error('Invalid game profiles file.');
    profiles = stored.profiles;
  }
  function save(next) {
    fs.writeFileSync(file + '.tmp', JSON.stringify({ version: FORMAT_VERSION, profiles: next }), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    profiles = next;
  }
  function list() { return profiles; }
  // The profile of a game, or a fresh empty one.
  function get(packageName) {
    return profiles.find(profile => profile.package === packageName) || null;
  }
  function ensure(packageName) {
    if (typeof packageName !== 'string' || !packageName.trim())
      throw new Error('Choose a game first.');
    const existing = get(packageName);
    if (existing) return existing;
    const profile = defaultProfile(packageName.trim());
    save([...profiles, profile]);
    return profile;
  }
  function update(packageName, changes) {
    const profile = get(packageName);
    if (!profile) throw new Error('That game has no profile yet.');
    const updated = { ...profile, ...changes, updated: Date.now() };
    validateProfile(updated);
    save(profiles.map(item => item.package === packageName ? updated : item));
    return updated;
  }
  function remove(packageName) {
    if (!get(packageName)) throw new Error('That game has no profile.');
    save(profiles.filter(profile => profile.package !== packageName));
  }
  // The import of an exported profile.
  function adopt(data) {
    const profile = importProfile(data);
    save([...profiles.filter(item => item.package !== profile.package), profile]);
    return profile;
  }
  return { adopt, ensure, export: exportProfile, get, list, remove, update };
}

module.exports = {
  ACTIONS,
  FORMAT_VERSION,
  GAMEPAD_MODES,
  createGameProfiles,
  defaultProfile,
  exportProfile,
  importProfile,
  validateMacro,
  validateMapping,
  validateProfile,
};
