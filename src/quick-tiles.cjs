'use strict';

// The quick settings of a phone, and which of them the connected phone has.
//
// Android shows a different set of quick settings tiles on every phone, and
// the set is not guessed from the model: the phone itself says which tiles it
// has. Two commands tell us.
//
//   cmd statusbar get-status-icons
//       The tile specs the phone's SystemUI knows. This is the list of the
//       tiles that can be switched on, and it is what the phone shows in its
//       own quick settings.
//
//   pm list features
//       The hardware features the phone has. A phone with no NFC radio does
//       not list a NFC tile, and a phone with no telephony has no mobile data
//       setting.
//
// The two are read together: a tile is offered only when the phone's SystemUI
// knows it. The features are the second opinion, and they settle the tiles
// that a phone may have but does not show, such as a data saver on a phone
// without a mobile data connection.
//
// The tile specs are not the same words as the names a person uses, so they
// are mapped here. A tile spec that is not in the table is left out rather
// than guessed at, because a wrong label sends the user to a setting that
// does not exist.

// The tile specs the app knows how to show, and how they are named.
//
// The order is the order they are shown in, from the ones a person reaches
// for most to the ones they rarely touch.
const TILES = [
  { spec: 'wifi', id: 'wifi', icon: 'wifi', label: 'Wi‑Fi' },
  { spec: 'mobile', id: 'mobileData', icon: 'arrow-up-down', label: 'Mobile data' },
  { spec: 'bluetooth', id: 'bluetooth', icon: 'bluetooth', label: 'Bluetooth' },
  { spec: 'hotspot', id: 'hotspot', icon: 'radio-tower', label: 'Hotspot' },
  { spec: 'airplane', id: 'airplane', icon: 'plane', label: 'Airplane mode' },
  { spec: 'ethernet', id: 'ethernet', icon: 'plug', label: 'Ethernet' },
  { spec: 'vpn', id: 'vpn', icon: 'shield', label: 'VPN' },
  { spec: 'nfc', id: 'nfc', icon: 'contactless', label: 'NFC' },
  { spec: 'cast', id: 'cast', icon: 'cast', label: 'Cast' },
  { spec: 'location', id: 'location', icon: 'map-pin', label: 'Location' },
  { spec: 'data_saver', id: 'dataSaver', icon: 'piggy-bank', label: 'Data Saver' },
  { spec: 'battery', id: 'batterySaver', icon: 'battery-charging', label: 'Battery Saver' },
  { spec: 'zen', id: 'doNotDisturb', icon: 'circle-minus', label: 'Do Not Disturb' },
  { spec: 'rotate', id: 'rotate', icon: 'rotate-cw', label: 'Auto‑rotate' },
  { spec: 'night', id: 'nightLight', icon: 'moon-star', label: 'Night Light' },
  { spec: 'flashlight', id: 'flashlight', icon: 'flashlight', label: 'Flashlight' },
  { spec: 'alarm', id: 'alarm', icon: 'alarm-clock', label: 'Alarm' },
  { spec: 'camera', id: 'cameraTile', icon: 'camera', label: 'Camera' },
  { spec: 'microphone', id: 'microphoneTile', icon: 'mic', label: 'Microphone' },
  { spec: 'screen_record', id: 'screenRecord', icon: 'circle-video', label: 'Screen record' },
  { spec: 'headset', id: 'headset', icon: 'headphones', label: 'Headset' },
  { spec: 'phone_signal', id: 'callStrength', icon: 'signal', label: 'Call strength' },
  { spec: 'vowifi', id: 'vowifi', icon: 'wifi-high', label: 'Wi‑Fi calling' },
  { spec: 'secure', id: 'secure', icon: 'lock-keyhole', label: 'Screen lock' },
  { spec: 'managed_profile', id: 'workProfile', icon: 'briefcase', label: 'Work profile' },
  { spec: 'sensors_off', id: 'sensorsOff', icon: 'sensor-off', label: 'Sensors off' },
  { spec: 'sync_active', id: 'sync', icon: 'refresh-cw', label: 'Sync' },
  { spec: 'mute', id: 'muteTile', icon: 'volume-x', label: 'Mute' },
];

// The tile specs that need a phone feature that is not always there.
//
// A tile is offered when the phone's SystemUI knows it. These are the ones
// that are also checked against the hardware, because a phone may know a tile
// and still have no radio for it.
const NEEDS_FEATURE = {
  nfc: 'android.hardware.nfc',
  mobile: 'android.hardware.telephony',
  hotspot: 'android.hardware.wifi',
  wifi: 'android.hardware.wifi',
  bluetooth: 'android.hardware.bluetooth',
  location: 'android.hardware.location',
  camera: 'android.hardware.camera.any',
  flashlight: 'android.hardware.camera.flash',
  microphone: 'android.hardware.microphone',
  ethernet: 'android.hardware.usb.host',
  cast: 'android.hardware.wifi',
  alarm: 'android.hardware.location',
};

// The hardware features a phone has.
//
// The phone prints one "feature:" line per feature, so the list is the lines
// that start with the word.
function parseFeatures(text) {
  const set = new Set();
  for (const line of String(text || '').split('\n')) {
    const match = /^\s*feature:(\S+)\s*$/.exec(line);
    if (match) set.add(match[1]);
  }
  return set;
}

// The tile specs a phone's SystemUI knows.
//
// The command prints the specs separated by spaces, sometimes over several
// lines. A phone may also print a header or a warning, so only the words
// that look like a spec are kept.
function parseTileSpecs(text) {
  const set = new Set();
  for (const word of String(text || '').split(/\s+/)) {
    const value = word.trim();
    if (!/^[a-z][a-z0-9_]*$/.test(value)) continue;
    set.add(value);
  }
  return set;
}

// The tiles to show for a phone, in the order they are shown.
//
// The SystemUI list is what the phone really has. A tile that is also in the
// table but is not in the SystemUI list is left out, unless the phone has the
// hardware for it and the tile is one Android always shows.
//
// The features are the second opinion: when a phone's SystemUI list came
// back empty, the hardware alone decides which tiles to offer, so a phone
// that did not answer the tile command still gets its own settings.
function tilesFor(specs, features) {
  const known = specs instanceof Set ? specs : parseTileSpecs(specs);
  const has = features instanceof Set ? features : parseFeatures(features);

  const out = [];
  for (const tile of TILES) {
    if (known.size) {
      // The phone listed its tiles, so that is the answer.
      if (!known.has(tile.spec)) continue;
      out.push({ ...tile, switchable: isSwitchable(tile.spec) });
      continue;
    }
    // The phone did not list its tiles, so the hardware decides. A tile that
    // needs a part of the phone is only offered when that part is there.
    const need = NEEDS_FEATURE[tile.spec];
    if (need && !has.has(need)) continue;
    // A tile that needs no part at all is only offered when the phone
    // answered the feature list, because otherwise there is nothing to say
    // about it.
    if (!need && !has.size) continue;
    out.push({ ...tile, switchable: isSwitchable(tile.spec) });
  }
  return out;
}

// The groups the tiles are shown in.
//
// The order is the order the groups are shown in. A group with no tiles on
// this phone is left out.
const GROUPS = [
  { name: 'Connections', specs: ['wifi', 'mobile', 'bluetooth', 'hotspot', 'airplane', 'ethernet', 'vpn', 'nfc', 'cast', 'vowifi'] },
  { name: 'Device', specs: ['rotate', 'flashlight', 'camera', 'microphone', 'screen_record', 'night', 'alarm', 'headset', 'call_strength', 'secure', 'managed_profile', 'sensors_off', 'sync'] },
  { name: 'Power and sound', specs: ['battery', 'data_saver', 'zen', 'mute'] },
];

// The tiles of a phone, grouped for the page.
//
// A group with no tiles on this phone is left out, so a phone without a
// camera does not get an empty group.
function groups(tiles) {
  const bySpec = new Map(tiles.map((tile) => [tile.spec, tile]));
  const out = [];
  for (const group of GROUPS) {
    const items = group.specs.map((spec) => bySpec.get(spec)).filter(Boolean);
    if (items.length) out.push({ name: group.name, tiles: items });
  }
  // A tile that the table knows but no group lists is still worth showing, so
  // it is put in a group of its own rather than lost.
  const grouped = new Set(GROUPS.flatMap((group) => group.specs));
  const rest = tiles.filter((tile) => !grouped.has(tile.spec));
  if (rest.length) out.push({ name: 'More', tiles: rest });
  return out;
}

// The command that switches a tile on or off.
//
// The obvious command for this is "cmd statusbar click-tile", and it is also
// the one that must not be used. That command takes a component name, not a
// tile spec, and when it is handed a spec it does not recognise it makes
// SystemUI crash:
//
//   java.lang.NullPointerException: ... ComponentName.flattenToShortString()
//     on a null object reference
//     at com.android.systemui.qs.external.CustomTile.toSpec(...)
//     at ...CentralSurfacesCommandQueueCallbacks.clickTile(...)
//
// The phone then shows "System UI keeps stopping", and the crash dialog sits
// on the screen and swallows every click meant for the mirror. So no tile is
// switched through the shade.
//
// Instead each tile that can be switched has its own command, and every one of
// them has been tried on a real phone and read back to be sure it did what it
// said. A tile with no such command is shown, but it is not a button.
//
// The state is read first, so a tile is switched to the other state rather
// than blindly set to "on". The read is a plain setting read, which cannot
// break the phone.
//
// Each tile says how its own state is read. Most settings are "1" or "0", but
// "zen_mode" is a number: 0 is off, 1 is priority-only, 2 is do-not-disturb
// and 3 is alarm-only, so anything above zero means the tile is on.
const ACTIONS = {
  wifi: {
    read: ['settings', 'get', 'global', 'wifi_on'],
    on: ['svc', 'wifi', 'enable'],
    off: ['svc', 'wifi', 'disable'],
  },
  bluetooth: {
    read: ['settings', 'get', 'global', 'bluetooth_on'],
    on: ['svc', 'bluetooth', 'enable'],
    off: ['svc', 'bluetooth', 'disable'],
  },
  airplane: {
    read: ['settings', 'get', 'global', 'airplane_mode_on'],
    on: ['settings', 'put', 'global', 'airplane_mode_on', '1'],
    off: ['settings', 'put', 'global', 'airplane_mode_on', '0'],
  },
  zen: {
    read: ['settings', 'get', 'global', 'zen_mode'],
    // "zen_mode" is a number, and anything above zero means do not disturb is
    // on in some form.
    isOn: (value) => Number(value) > 0,
    on: ['cmd', 'notification', 'set_dnd', 'on'],
    off: ['cmd', 'notification', 'set_dnd', 'off'],
  },
  rotate: {
    read: ['settings', 'get', 'system', 'accelerometer_rotation'],
    on: ['settings', 'put', 'system', 'accelerometer_rotation', '1'],
    off: ['settings', 'put', 'system', 'accelerometer_rotation', '0'],
  },
  battery: {
    read: ['settings', 'get', 'global', 'low_power'],
    on: ['settings', 'put', 'global', 'low_power', '1'],
    off: ['settings', 'put', 'global', 'low_power', '0'],
  },
};

// The tiles that can be switched, with the way each one is read and switched.
//
// The read is a command that answers with the current state, and the two
// commands switch it on and off. A tile that is not in this table is not
// offered as a button, because the app has no safe way to switch it.
const ACTIONS_BY_SPEC = ACTIONS;

// The command that reads the state of every switchable tile at once.
//
// The phone is asked once, so the whole panel costs one shell call. Each
// answer is on its own line, in the order of the specs below, so the page can
// say which tiles are on without asking the phone again for each one.
// The read is a "settings get", which answers with the value and a newline.
// The newline is trimmed with a shell substitution, so the line is exactly
// "spec=value" no matter what the setting printed.
const stateCommand = Object.keys(ACTIONS).map((spec) =>
  'printf "' + spec + '=%s\\n" "$(' + ACTIONS[spec].read.join(' ') + ')"').join('; ');

// The state of every switchable tile, from the phone's answer.
//
// The answer has one "spec=value" line per tile. A line that is missing or
// unreadable means the state is not known, and is left out rather than
// guessed, so the page never shows a tile as off when it simply could not
// be read.
function parseStates(text) {
  const states = {};
  for (const line of String(text || '').split('\n')) {
    const match = /^\s*([a-z][a-z0-9_]*)=(.*)$/.exec(line);
    if (!match || !ACTIONS_BY_SPEC[match[1]]) continue;
    const value = match[2].trim();
    if (!value) continue;
    states[match[1]] = ACTIONS_BY_SPEC[match[1]].isOn
      ? ACTIONS_BY_SPEC[match[1]].isOn(value)
      : value === '1';
  }
  return states;
}

// The command that reads the current state of a tile.
//
// The spec is checked against the table, so a spec that came from the phone
// is the only thing that is ever sent back. That keeps a phone's own tile
// list from being able to send anything the app did not offer.
function readArgs(spec) {
  const action = ACTIONS_BY_SPEC[spec];
  if (!action) throw new Error('That tile cannot be read.');
  return action.read.slice();
}

// The command that switches a tile on or off.
//
// The state decides which of the two commands is used, so a tile that is
// already on is switched off and a tile that is off is switched on.
function clickArgs(spec, on) {
  const action = ACTIONS_BY_SPEC[spec];
  if (!action) throw new Error('That tile cannot be switched.');
  const args = on ? action.on : action.off;
  return args.slice();
}

// Whether a tile can be switched at all.
function isSwitchable(spec) {
  return Boolean(ACTIONS_BY_SPEC[spec]);
}

// Whether the value the phone read says the tile is on.
//
// Most settings read "1" or "0". A tile that says otherwise, such as
// "zen_mode", has its own rule.
function isOn(spec, value) {
  const action = ACTIONS_BY_SPEC[spec];
  if (!action) return false;
  const text = String(value ?? '').trim();
  if (action.isOn) return action.isOn(text);
  return text === '1';
}

module.exports = {
  ACTIONS, GROUPS, TILES, clickArgs, groups, isOn, isSwitchable, parseFeatures,
  parseStates, parseTileSpecs, readArgs, stateCommand, tilesFor,
};
