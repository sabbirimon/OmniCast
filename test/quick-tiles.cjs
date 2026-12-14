'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');
const {
  clickArgs, groups, isOn, isSwitchable, parseFeatures, parseStates, parseTileSpecs,
  readArgs, tilesFor,
} = require(path.join(root, 'src', 'quick-tiles.cjs'));

// The quick settings of a phone.
//
// The point of these tests is that the panel shows the tiles the phone
// really has. A phone with no NFC radio must not be offered an NFC tile,
// and a tile the app does not know must never be turned into a command.

const PIXEL_SPECS = 'no_calling call_strength alarm_clock rotate headset data_saver ime sync_failing '
  + 'sync_active nfc tty speakerphone cdma_eri data_connection phone_evdo_signal phone_signal '
  + 'secure managed_profile cast screen_record vpn bluetooth camera microphone location mute '
  + 'volume zen ethernet wifi hotspot vowifi mobile airplane battery sensors_off';

const PIXEL_FEATURES = [
  'feature:android.hardware.bluetooth',
  'feature:android.hardware.camera',
  'feature:android.hardware.camera.any',
  'feature:android.hardware.camera.flash',
  'feature:android.hardware.location',
  'feature:android.hardware.microphone',
  'feature:android.hardware.nfc',
  'feature:android.hardware.telephony',
  'feature:android.hardware.telephony.data',
  'feature:android.hardware.usb.host',
  'feature:android.hardware.wifi',
].join('\n');

test('the tile specs of a phone are read from its answer', () => {
  const specs = parseTileSpecs(PIXEL_SPECS);
  assert.ok(specs.has('nfc'));
  assert.ok(specs.has('cast'));
  assert.ok(specs.has('data_saver'));
  assert.ok(specs.has('vowifi'));
  assert.equal(specs.size, 36);
});

test('a word that is not a tile spec is not taken for one', () => {
  // The command may print a warning or a header, and those must not become
  // tiles. A spec is a single lower-case word.
  const specs = parseTileSpecs('Warning: something\nError\ncast\ntwo-words\n\n');
  assert.ok(specs.has('cast'));
  assert.ok(!specs.has('two-words'), 'a hyphenated word is not a tile spec.');
  assert.ok(!specs.has('Warning'), 'a warning is not a tile spec.');
});

test('the tile specs are read whether the phone spaces or lines them', () => {
  // Some phones print the specs on one line and some print one per line.
  const one = parseTileSpecs('cast wifi mobile');
  const many = parseTileSpecs('cast\nwifi\nmobile\n');
  assert.deepEqual([...one].sort(), [...many].sort());
  assert.equal(one.size, 3);
});

test('the hardware features of a phone are read from its answer', () => {
  const features = parseFeatures(PIXEL_FEATURES);
  assert.ok(features.has('android.hardware.nfc'));
  assert.ok(features.has('android.hardware.telephony.data'));
  assert.equal(features.size, 11);
});

test('a phone is offered the tiles its own quick settings has', () => {
  const tiles = tilesFor(parseTileSpecs(PIXEL_SPECS), parseFeatures(PIXEL_FEATURES));
  const specs = tiles.map((tile) => tile.spec);
  assert.ok(specs.includes('nfc'), 'the phone has an NFC tile.');
  assert.ok(specs.includes('cast'), 'the phone has a cast tile.');
  assert.ok(specs.includes('data_saver'), 'the phone has a data saver tile.');
  assert.ok(specs.includes('vowifi'), 'the phone has a Wi-Fi calling tile.');
});

test('a phone is not offered a tile it does not have', () => {
  // This phone has no infrared tile and no sync tile in its own list, so
  // those are left out.
  const tiles = tilesFor(parseTileSpecs('cast wifi mobile'), parseFeatures(PIXEL_FEATURES));
  const specs = tiles.map((tile) => tile.spec);
  assert.deepEqual(specs.sort(), ['cast', 'mobile', 'wifi']);
});

test('a phone with no NFC radio is not offered an NFC tile', () => {
  const features = parseFeatures('feature:android.hardware.wifi\nfeature:android.hardware.telephony');
  const tiles = tilesFor('', features);
  const specs = tiles.map((tile) => tile.spec);
  assert.ok(!specs.includes('nfc'), 'the phone has no NFC radio.');
  assert.ok(specs.includes('wifi'), 'the phone has Wi-Fi.');
});

test('a phone with no camera is not offered a camera tile', () => {
  const features = parseFeatures('feature:android.hardware.wifi');
  const tiles = tilesFor('', features);
  const specs = tiles.map((tile) => tile.spec);
  assert.ok(!specs.includes('camera'), 'the phone has no camera.');
  assert.ok(!specs.includes('flashlight'), 'the phone has no flash.');
});

test('a phone that answered nothing still gets its own settings', () => {
  // The tile command failed, so the hardware decides. The list is not
  // empty, because a phone with Wi-Fi has Wi-Fi settings.
  const features = parseFeatures('feature:android.hardware.wifi\nfeature:android.hardware.nfc');
  const tiles = tilesFor('', features);
  const specs = tiles.map((tile) => tile.spec);
  assert.ok(specs.includes('wifi'));
  assert.ok(specs.includes('nfc'));
});

test('a phone that answered nothing and has no features gets nothing', () => {
  // Neither command answered, so there is nothing to show. The page says so
  // rather than offering a list that may be wrong.
  assert.deepEqual(tilesFor('', ''), []);
});

test('the tiles are grouped, and a group with no tiles is left out', () => {
  const tiles = tilesFor(parseTileSpecs('wifi cast'), parseFeatures(PIXEL_FEATURES));
  const grouped = groups(tiles);
  const names = grouped.map((group) => group.name);
  assert.ok(names.includes('Connections'), 'the Wi-Fi tile is a connection.');
  assert.ok(!names.includes('Device'), 'there is no device tile on this phone.');
  assert.ok(!names.includes('Power and sound'), 'there is no power tile on this phone.');
});

test('a tile that no group lists is still shown', () => {
  const tiles = tilesFor(parseTileSpecs('wifi sync_active'), parseFeatures(PIXEL_FEATURES));
  const grouped = groups(tiles);
  const last = grouped[grouped.length - 1];
  assert.equal(last.name, 'More');
  assert.ok(last.tiles.some((tile) => tile.spec === 'sync_active'));
});

test('a tile that is not known is never turned into a command', () => {
  // The phone can name any tile, and a phone's answer must never make the
  // app send a command it did not offer.
  assert.throws(() => clickArgs('evil;touch /data/local/tmp/x', true), /cannot be switched/);
  assert.throws(() => clickArgs('', true), /cannot be switched/);
  assert.throws(() => clickArgs(undefined, true), /cannot be switched/);
  assert.throws(() => readArgs('evil;touch /data/local/tmp/x'), /cannot be read/);
  assert.throws(() => readArgs(''), /cannot be read/);
});

test('no tile is switched through the shade', () => {
  // "cmd statusbar click-tile" takes a component name, and a spec makes
  // SystemUI crash with a NullPointerException in CustomTile.toSpec. The
  // phone then shows "System UI keeps stopping" and the crash dialog eats
  // every click meant for the mirror. So the command is never used.
  const { TILES: table } = require(path.join(root, 'src', 'quick-tiles.cjs'));
  for (const tile of table) {
    if (!isSwitchable(tile.spec)) continue;
    const args = clickArgs(tile.spec, true);
    assert.ok(!/click-tile/.test(args.join(' ')), tile.spec + ' uses click-tile.');
    assert.ok(!/statusbar/.test(args.join(' ')), tile.spec + ' uses the shade.');
  }
});

test('a switchable tile is switched with its own phone command', () => {
  assert.deepEqual(clickArgs('wifi', true), ['svc', 'wifi', 'enable']);
  assert.deepEqual(clickArgs('wifi', false), ['svc', 'wifi', 'disable']);
  assert.deepEqual(clickArgs('bluetooth', true), ['svc', 'bluetooth', 'enable']);
  assert.deepEqual(clickArgs('bluetooth', false), ['svc', 'bluetooth', 'disable']);
  assert.deepEqual(clickArgs('airplane', true), ['settings', 'put', 'global', 'airplane_mode_on', '1']);
  assert.deepEqual(clickArgs('airplane', false), ['settings', 'put', 'global', 'airplane_mode_on', '0']);
  assert.deepEqual(clickArgs('zen', true), ['cmd', 'notification', 'set_dnd', 'on']);
  assert.deepEqual(clickArgs('zen', false), ['cmd', 'notification', 'set_dnd', 'off']);
  assert.deepEqual(clickArgs('rotate', true), ['settings', 'put', 'system', 'accelerometer_rotation', '1']);
  assert.deepEqual(clickArgs('rotate', false), ['settings', 'put', 'system', 'accelerometer_rotation', '0']);
});

test('the state of a tile is read with a plain setting read', () => {
  assert.deepEqual(readArgs('wifi'), ['settings', 'get', 'global', 'wifi_on']);
  assert.deepEqual(readArgs('bluetooth'), ['settings', 'get', 'global', 'bluetooth_on']);
  assert.deepEqual(readArgs('airplane'), ['settings', 'get', 'global', 'airplane_mode_on']);
  assert.deepEqual(readArgs('zen'), ['settings', 'get', 'global', 'zen_mode']);
  assert.deepEqual(readArgs('rotate'), ['settings', 'get', 'system', 'accelerometer_rotation']);
});

test('the state of a tile is read the way that tile reads it', () => {
  // Most settings read "1" or "0".
  assert.equal(isOn('wifi', '1'), true);
  assert.equal(isOn('wifi', '0'), false);
  assert.equal(isOn('bluetooth', '1\n'), true);
  assert.equal(isOn('airplane', '0'), false);
  assert.equal(isOn('rotate', '1'), true);
  // "zen_mode" is a number: 0 is off, 1 is priority only, 2 is do not
  // disturb and 3 is alarm only, so anything above zero means it is on.
  assert.equal(isOn('zen', '0'), false);
  assert.equal(isOn('zen', '1'), true);
  assert.equal(isOn('zen', '2'), true);
  assert.equal(isOn('zen', '3'), true);
  // A read that failed comes back as nothing, which means off.
  assert.equal(isOn('wifi', ''), false);
  assert.equal(isOn('wifi', undefined), false);
  assert.equal(isOn('cast', '1'), false);
});

test('the state of every tile is read in one answer', () => {
  // The answer has one "spec=value" line per tile, and the specs are the
  // names the panel uses.
  const states = parseStates('wifi=1\nbluetooth=0\nairplane=0\nzen=2\nrotate=1\nbattery=0');
  assert.equal(states.wifi, true);
  assert.equal(states.bluetooth, false);
  assert.equal(states.airplane, false);
  assert.equal(states.zen, true, 'zen 2 is on.');
  assert.equal(states.rotate, true);
  assert.equal(states.battery, false);
});

test('a tile whose state could not be read is left out', () => {
  // A line that is empty or missing means the state is not known, so the
  // panel says nothing rather than claiming the tile is off.
  const states = parseStates('wifi=1\nbluetooth=\nnot_a_tile=1');
  assert.equal(states.wifi, true);
  assert.ok(!('bluetooth' in states), 'an empty answer is not a state.');
  assert.ok(!('not_a_tile' in states), 'an unknown tile is not a state.');
  assert.deepEqual(parseStates(''), {});
  assert.deepEqual(parseStates(undefined), {});
});

test('the state of every tile is read with one command', () => {
  // The phone is asked once, so the whole panel costs one shell call.
  const { stateCommand } = require(path.join(root, 'src', 'quick-tiles.cjs'));
  assert.ok(stateCommand.includes('wifi='));
  assert.ok(stateCommand.includes('zen_mode'));
  assert.ok(!/click-tile/.test(stateCommand));
  assert.ok(!/statusbar/.test(stateCommand));
});

test('the tile that has no safe command is not a button', () => {
  // A tile with no verified command is still listed, because the phone has
  // it, but the page shows it as a note rather than a control that does
  // nothing.
  assert.ok(!isSwitchable('cast'), 'the cast tile has no safe command.');
  assert.ok(!isSwitchable('data_saver'), 'the data saver tile has no safe command.');
  assert.ok(isSwitchable('wifi'));
  assert.ok(isSwitchable('bluetooth'));
  assert.ok(isSwitchable('airplane'));
  assert.ok(isSwitchable('zen'));
  assert.ok(isSwitchable('rotate'));
});

test('a tile that cannot be switched is marked as such', () => {
  const tiles = tilesFor(parseTileSpecs('wifi cast'), parseFeatures(PIXEL_FEATURES));
  const wifi = tiles.find((tile) => tile.spec === 'wifi');
  const cast = tiles.find((tile) => tile.spec === 'cast');
  assert.equal(wifi.switchable, true);
  assert.equal(cast.switchable, false);
});

test('the data saver tile is not switched through the netpolicy shell', () => {
  // "cmd netpolicy set restrict-background" is not a valid verb, and running
  // it dropped the ADB connection. The data saver tile is therefore never
  // switched by the app.
  const fs = require('node:fs');
  const source = fs.readFileSync(path.join(root, 'src', 'quick-tiles.cjs'), 'utf8');
  assert.ok(!/netpolicy/.test(source), 'the module touches the netpolicy shell.');
});

test('every tile the table knows has an icon the page can draw', () => {
  // A tile without an icon would show a blank square on the panel.
  const fs = require('node:fs');
  const sprite = fs.readFileSync(path.join(root, 'src', 'ui', 'control-icons.svg'), 'utf8');
  for (const tile of require(path.join(root, 'src', 'quick-tiles.cjs')).TILES) {
    assert.ok(sprite.includes('id="' + tile.icon + '"'), 'the icon "' + tile.icon + '" is not in the sprite.');
  }
});

test('the quick settings module does not put a phone identity in it', () => {
  // The exports carry no serial, no path and no session id.
  const fs = require('node:fs');
  const source = fs.readFileSync(path.join(root, 'src', 'quick-tiles.cjs'), 'utf8');
  assert.ok(!/serial/i.test(source), 'the module speaks of a serial.');
  assert.ok(!/imei/i.test(source), 'the module speaks of an IMEI.');
});
