'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const patchFile = path.join(root, 'scripts', 'omnicast-mirror.patch');
const nativeDir = path.join(root, 'native');

// The native source of truth is in two places. The files we wrote ourselves
// live in native/ and are copied into the tree by the build. The edits to
// upstream's own files live in the patch and are applied to the tree. The
// engine build unpacks the pinned upstream revision and does both, so a file
// that is in neither place, or a patch that no longer applies, breaks the
// build in a way that is only discovered on the machine that packages the app.
//
// The two are kept apart on purpose: a new upstream release can only ever
// conflict with the edits, because upstream has no files of its own that
// collide with ours.

const NATIVE_MODULES = [
  'app/src/omnicast_encoder.c', 'app/src/omnicast_encoder.h',
  'app/src/omnicast_keyboard.c', 'app/src/omnicast_keyboard.h',
  'app/src/omnicast_usb_panel.c', 'app/src/omnicast_usb_panel.h',
  'app/src/omnicast_keymap.c', 'app/src/omnicast_keymap.h',
  'app/src/omnicast_relay.c', 'app/src/omnicast_relay.h',
  'app/src/omnicast_stream.c', 'app/src/omnicast_stream.h',
  'app/src/omnicast_gamepad.c', 'app/src/omnicast_gamepad.h',
  'app/src/omnicast_gamepad_input.c', 'app/src/omnicast_gamepad_input.h',
  'app/tests/test_hid_gamepad.c', 'app/tests/test_omnicast_gamepad.c',
];

function copyNative(work) {
  if (!fs.existsSync(nativeDir)) return;
  for (const name of NATIVE_MODULES) {
    const from = path.join(nativeDir, name);
    if (!fs.existsSync(from)) continue;
    const to = path.join(work, name);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
  }
}

function patchedTree() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-patch-test.'));
  const upstream = path.join(root, 'third_party', 'scrcpy');
  // The revision is read from the index rather than from HEAD, because the
  // index is what the next commit records, and the patch has to match that.
  const revision = spawnSync('git', ['-C', root, 'ls-files', '-s', 'third_party/scrcpy'], { encoding: 'utf8' });
  const rev = (revision.stdout || '').trim().split(/\s+/)[1];
  const archive = spawnSync('git', ['-C', upstream, 'archive', rev], { maxBuffer: 1024 * 1024 * 256 });
  if (archive.status !== 0) throw new Error('The pinned revision could not be unpacked.');
  const tar = spawnSync('tar', ['-xf', '-', '-C', work], { input: archive.stdout, maxBuffer: 1024 * 1024 * 256 });
  if (tar.status !== 0) throw new Error('The pinned revision could not be unpacked.');
  return { work, rev };
}

test('the patch applies cleanly to the pinned revision', () => {
  const { work } = patchedTree();
  try {
    const result = spawnSync('patch', ['-s', '-d', work, '-p1', '--dry-run'], {
      input: fs.readFileSync(patchFile), encoding: 'utf8',
    });
    assert.equal(result.status, 0, 'The patch does not apply: ' + (result.stdout || '') + (result.stderr || ''));
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the patch holds only the edits to upstream files', () => {
  // A file we wrote must not be in the patch, or it would be applied twice:
  // once as a diff and once as a copy. The two copies would be the same, so
  // it would still work, but the patch would grow and the split would be a
  // lie.
  const patch = fs.readFileSync(patchFile, 'utf8');
  for (const name of NATIVE_MODULES) {
    assert.ok(!patch.includes('diff --git a/' + name + ' b/' + name),
      name + ' is in the patch as well as in native/. It belongs in one place only.');
  }
});

test('every OmniCast native module is in the tree', () => {
  for (const name of NATIVE_MODULES) {
    assert.ok(fs.existsSync(path.join(nativeDir, name)), name + ' is missing from native/.');
  }
});

test('the tree and the patch together carry every module', () => {
  // The two layers together must be everything the patched tree needs.
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    for (const name of NATIVE_MODULES) {
      assert.ok(fs.existsSync(path.join(work, name)), name + ' is not in the built tree.');
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the files we wrote do not exist upstream', () => {
  // If upstream ever grows a file of the same name, copying ours over it
  // would throw away an upstream file. The copy is only safe while the names
  // are ours alone.
  const upstream = path.join(root, 'third_party', 'scrcpy');
  const revision = spawnSync('git', ['-C', root, 'ls-files', '-s', 'third_party/scrcpy'], { encoding: 'utf8' });
  const rev = (revision.stdout || '').trim().split(/\s+/)[1];
  for (const name of NATIVE_MODULES) {
    const exists = spawnSync('git', ['-C', upstream, 'cat-file', '-e', rev + ':' + name]);
    assert.notEqual(exists.status, 0, name + ' exists upstream, so it cannot be copied over it.');
  }
});

test('the patched tree builds the new modules into the client', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    const result = spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    assert.equal(result.status, 0);
    const meson = fs.readFileSync(path.join(work, 'app', 'meson.build'), 'utf8');
    for (const source of ['src/omnicast_encoder.c', 'src/omnicast_stream.c', 'src/omnicast_relay.c']) {
      assert.ok(meson.includes(source), source + ' is not in the build.');
    }
    for (const source of ['src/omnicast_gamepad.c', 'src/omnicast_gamepad_input.c']) {
      assert.ok(meson.includes(source), source + ' is not in the build.');
    }
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the patched tree carries the controller mapping test', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    const meson = fs.readFileSync(path.join(work, 'app', 'meson.build'), 'utf8');
    assert.ok(meson.includes('test_omnicast_gamepad'), 'The controller table test is not in the build.');
    assert.ok(fs.existsSync(path.join(work, 'app', 'tests', 'test_omnicast_gamepad.c')),
      'The controller table test is missing from the patched tree.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the client takes the controller mapping table as an option', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    const cli = fs.readFileSync(path.join(work, 'app', 'src', 'cli.c'), 'utf8');
    assert.ok(cli.includes('omnicast-mapping'), 'The controller mapping option is missing.');
    const options = fs.readFileSync(path.join(work, 'app', 'src', 'options.h'), 'utf8');
    assert.ok(options.includes('omnicast_mapping'), 'The controller mapping option is not held.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the client intercepts the controller button before Android sees it', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    const inputManager = fs.readFileSync(path.join(work, 'app', 'src', 'input_manager.c'), 'utf8');
    // The hook has to run before the button is handed to the device,
    // otherwise the game gets it and the mapping never happens.
    const hook = inputManager.indexOf('sc_omnicast_gamepad_input_button');
    const forward = inputManager.indexOf('process_gamepad_button(im->gp');
    assert.ok(hook !== -1, 'The controller button is not intercepted.');
    assert.ok(forward !== -1, 'The controller button is not forwarded to the device.');
    assert.ok(hook < forward, 'The button is forwarded before the mapping is applied.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the client announces the relay and the stream capabilities', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    const main = fs.readFileSync(path.join(work, 'app', 'src', 'main.c'), 'utf8');
    assert.ok(main.includes('relay-v1'), 'The relay capability is not announced.');
    assert.ok(main.includes('stream-v1'), 'The stream capability is not announced.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the stream key is read from the environment and never from the command line', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    const scrcpy = fs.readFileSync(path.join(work, 'app', 'src', 'scrcpy.c'), 'utf8');
    assert.ok(scrcpy.includes('OMNICAST_STREAM_KEY'), 'The stream key is not read from the environment.');
    const options = fs.readFileSync(path.join(work, 'app', 'src', 'options.c'), 'utf8');
    assert.ok(!/stream[_-]?key/i.test(options.replace(/stream_key/g, '')),
      'The stream key appears in the command line options.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the patched tree carries the gamepad rumble', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    // The report descriptor must declare a force feedback output report, or
    // the phone never asks for a rumble.
    const gamepad = fs.readFileSync(path.join(work, 'app', 'src', 'hid', 'hid_gamepad.c'), 'utf8');
    assert.ok(gamepad.includes('sc_hid_gamepad_parse_rumble'),
      'The force feedback report is not read.');
    assert.ok(gamepad.includes('SC_HID_GAMEPAD_FF_REPORT_ID'),
      'The force feedback report has no report id of its own.');
    // The report of one gamepad must not be played on another, so every
    // gamepad needs its own report id.
    assert.ok(gamepad.includes('SC_HID_GAMEPAD_INPUT_REPORT_ID_BASE'),
      'The gamepads do not have their own report ids.');
    // The rumble is played on the physical pad.
    const uhid = fs.readFileSync(path.join(work, 'app', 'src', 'uhid', 'gamepad_uhid.c'), 'utf8');
    assert.ok(uhid.includes('SDL_RumbleGamepad'),
      'The rumble is not played on the controller.');
    // The output of a gamepad must reach the gamepad, not be dropped.
    const output = fs.readFileSync(path.join(work, 'app', 'src', 'uhid', 'uhid_output.c'), 'utf8');
    assert.ok(output.includes('sc_gamepad_uhid_process_hid_output'),
      'The gamepad output is dropped.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the patched tree carries the UHID permission probe', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    // The probe has to run where the device is opened, so on the phone.
    const uhidManager = fs.readFileSync(path.join(work, 'server', 'src', 'main', 'java', 'com',
      'genymobile', 'scrcpy', 'control', 'UhidManager.java'), 'utf8');
    assert.ok(uhidManager.includes('isUhidAvailable'),
      'The UHID permission is not probed.');
    assert.ok(uhidManager.includes('/dev/uhid'),
      'The probe does not open the UHID device.');
    // The answer has to reach the host, so it is a device message.
    const deviceMsg = fs.readFileSync(path.join(work, 'app', 'src', 'device_msg.h'), 'utf8');
    assert.ok(deviceMsg.includes('DEVICE_MSG_TYPE_UHID_PERMISSION'),
      'The permission answer is not a device message.');
    // The host reads the same bytes over the relay, so the native client
    // must pass the message on instead of swallowing it.
    const receiver = fs.readFileSync(path.join(work, 'app', 'src', 'receiver.c'), 'utf8');
    assert.ok(receiver.includes('DEVICE_MSG_TYPE_UHID_PERMISSION'),
      'The permission answer is swallowed by the receiver.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test('the client announces the gamepad rumble capability', () => {
  const { work } = patchedTree();
  try {
    copyNative(work);
    spawnSync('patch', ['-s', '-d', work, '-p1'], { input: fs.readFileSync(patchFile) });
    const main = fs.readFileSync(path.join(work, 'app', 'src', 'main.c'), 'utf8');
    assert.ok(main.includes('gamepad-rumble-v1'), 'The rumble capability is not announced.');
    assert.ok(main.includes('uhid-permission-v1'), 'The permission capability is not announced.');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
