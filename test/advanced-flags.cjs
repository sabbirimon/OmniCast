'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  CHOICES,
  FLAGS,
  TOGGLES,
  advancedFlagArgs,
  defaults,
  normalizeAdvancedFlags,
} = require('../src/advanced-flags.cjs');
const { mirrorArgs } = require('../src/devices.cjs');
const { defaults: preferenceDefaults, normalizePreferences } = require('../src/preferences.cjs');

const root = path.join(__dirname, '..');

// The options of the native client. Every flag must be one of them, or the
// client refuses to start.
const cli = fs.readFileSync(path.join(root, 'third_party/scrcpy/app/src/cli.c'), 'utf8');

test('every flag is an option the native client knows', () => {
  for (const flag of FLAGS) {
    assert.match(cli, new RegExp('longopt = "' + flag.flag + '"'),
      'the client does not know the option --' + flag.flag + '.');
  }
});

test('the flag names are unique', () => {
  const names = FLAGS.map(flag => flag.flag);
  assert.equal(new Set(names).size, names.length);
});

test('the flag ids are unique', () => {
  const ids = FLAGS.map(flag => flag.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('a flag that is off is left out', () => {
  assert.deepEqual(advancedFlagArgs({}), []);
});

test('a flag that is on reaches the command line', () => {
  const args = advancedFlagArgs({ alwaysOnTop: true });
  assert.deepEqual(args, ['--always-on-top']);
});

test('a flag that is off does not reach the command line', () => {
  assert.deepEqual(advancedFlagArgs({ alwaysOnTop: false }), []);
});

test('a flag with a value is written with the value', () => {
  const args = advancedFlagArgs({ renderDriver: 'opengl' });
  assert.deepEqual(args, ['--render-driver=opengl']);
});

test('a flag with no value is left out', () => {
  assert.deepEqual(advancedFlagArgs({ renderDriver: '' }), []);
});

test('a value the client does not know is refused', () => {
  // The client stops with an error when it is given a value it does not
  // accept, so the value is dropped before it reaches the command line.
  const args = advancedFlagArgs({ renderDriver: 'nonsense' });
  assert.deepEqual(args, []);
});

test('a free field with a broken value is refused', () => {
  assert.deepEqual(advancedFlagArgs({ windowWidth: 'abc' }), []);
  assert.deepEqual(advancedFlagArgs({ crop: 'rm -rf /' }), []);
  assert.deepEqual(advancedFlagArgs({ cameraSize: '1920' }), []);
});

test('a free field with a good value is kept', () => {
  assert.deepEqual(advancedFlagArgs({ windowWidth: '800' }), ['--window-width=800']);
  assert.deepEqual(advancedFlagArgs({ crop: '1080:1920:0:0' }), ['--crop=1080:1920:0:0']);
  assert.deepEqual(advancedFlagArgs({ cameraSize: '1920x1080' }), ['--camera-size=1920x1080']);
});

test('a value that is not a string is refused', () => {
  assert.deepEqual(advancedFlagArgs({ windowWidth: 800 }), []);
  assert.deepEqual(advancedFlagArgs({ alwaysOnTop: 'yes' }), []);
});

test('an unknown flag is dropped', () => {
  const table = normalizeAdvancedFlags({ somethingElse: true });
  assert.equal(table.somethingElse, undefined);
});

test('the defaults are all off', () => {
  const table = defaults();
  for (const flag of FLAGS) {
    assert.equal(table[flag.id], flag.free ? '' : false);
  }
});

test('every toggle has a label and a help', () => {
  for (const flag of TOGGLES) {
    assert.ok(flag.label, 'the flag ' + flag.id + ' has no label.');
    assert.ok(flag.help, 'the flag ' + flag.id + ' has no help.');
  }
});

test('every picker offers an automatic value', () => {
  // A picker must have a value that means "let the engine decide", because
  // an empty value is what leaves the option out of the command line.
  for (const flag of CHOICES.filter((entry) => entry.choices)) {
    assert.ok(flag.choices.some(choice => choice.value === ''),
      'the choice ' + flag.id + ' has no automatic value.');
  }
});

test('the chosen flags reach the mirror arguments', () => {
  const args = mirrorArgs('serial', 'Phone', { advancedFlags: { alwaysOnTop: true, renderDriver: 'opengl' } });
  assert.ok(args.includes('--always-on-top'), 'the flag is missing from the arguments.');
  assert.ok(args.includes('--render-driver=opengl'), 'the flag is missing from the arguments.');
});

test('a flag that is not chosen stays out of the mirror arguments', () => {
  const args = mirrorArgs('serial', 'Phone', { advancedFlags: { alwaysOnTop: false } });
  assert.equal(args.includes('--always-on-top'), false);
});

test('the preferences keep the advanced flags', () => {
  const settings = normalizePreferences({ advancedFlags: { alwaysOnTop: true } });
  assert.equal(settings.advancedFlags.alwaysOnTop, true);
  assert.equal(settings.advancedFlags.noMipmaps, false);
});

test('the preferences have the advanced flags by default', () => {
  assert.ok(preferenceDefaults.advancedFlags, 'the preferences have no advanced flags.');
  assert.equal(preferenceDefaults.advancedFlags.alwaysOnTop, false);
});

test('the settings file holds the advanced flags', () => {
  const settings = normalizePreferences({});
  assert.deepEqual(Object.keys(settings.advancedFlags).sort(),
    FLAGS.map((flag) => flag.id).sort());
});

test('the camera flags stay out of a screen mirror', () => {
  // The client refuses to start with a camera option and no camera.
  const args = mirrorArgs('serial', 'Phone', { advancedFlags: { cameraFacing: 'front' } });
  assert.equal(args.some(arg => arg.startsWith('--camera-')), false);
});

test('the camera flags reach a camera mirror', () => {
  const args = mirrorArgs('serial', 'Phone', { advancedFlags: { cameraFacing: 'front' }, camera: 'front' });
  assert.ok(args.includes('--camera-facing=front'), 'the camera flag is missing.');
});

test('the sound flags stay out of a silent mirror', () => {
  const args = mirrorArgs('serial', 'Phone', { advancedFlags: { audioCodec: 'aac' } });
  assert.equal(args.some(arg => arg.startsWith('--audio-codec=')), false);
});

test('the sound flags reach a mirror with sound', () => {
  const args = mirrorArgs('serial', 'Phone', { advancedFlags: { audioCodec: 'aac' }, audio: 'output' });
  assert.ok(args.includes('--audio-codec=aac'), 'the sound flag is missing.');
});

test('the render drivers are the ones SDL knows', () => {
  // SDL3 has five render drivers. CUDA is not one of them: it is a compute
  // API and has no way to put a picture on a screen, so a "CUDA" entry in
  // the picker would be a choice the client accepts and then fails on.
  const driver = CHOICES.find((entry) => entry.id === 'renderDriver');
  const values = driver.choices.map((choice) => choice.value).filter(Boolean).sort();
  assert.deepEqual(values, ['metal', 'opengl', 'opengles2', 'software', 'vulkan']);
});

test('the render driver help names the NVIDIA case', () => {
  // The request behind the request is that an NVIDIA user gets the fastest
  // path on their card. The answer is Vulkan, and the help has to say so.
  const driver = CHOICES.find((entry) => entry.id === 'renderDriver');
  assert.match(driver.help, /NVIDIA/);
  assert.match(driver.help, /Vulkan/);
});

test('the name of the virtual display reaches a mirror that creates one', () => {
  // The name is what the phone shows in its display settings for the
  // display the client creates.
  const args = mirrorArgs('serial', 'Phone', {
    advancedFlags: { vdName: 'OmniCast' },
    virtualDisplay: '1920x1080',
  });
  assert.ok(args.includes('--vd-name=OmniCast'), 'the name of the display is missing.');
});

test('the name of the virtual display stays out when no display is created', () => {
  // The name names a display the client creates. Without a new display
  // there is nothing to name.
  const args = mirrorArgs('serial', 'Phone', { advancedFlags: { vdName: 'OmniCast' } });
  assert.equal(args.some(arg => arg.startsWith('--vd-name')), false);
});

test('the name of the virtual display stays out of a camera mirror', () => {
  // The client refuses to start with the name and a camera, because the
  // name is only available with the display source.
  const args = mirrorArgs('serial', 'Phone', {
    advancedFlags: { vdName: 'OmniCast' },
    virtualDisplay: '1920x1080',
    camera: 'front',
  });
  assert.equal(args.some(arg => arg.startsWith('--vd-name')), false);
});

test('the name of the virtual display may not hold a space', () => {
  // The name travels to the device as an argument of a shell command, so a
  // space would break it. The client refuses such a name itself.
  assert.deepEqual(advancedFlagArgs({ vdName: 'My Display' }), []);
  assert.deepEqual(advancedFlagArgs({ vdName: 'My-Display' }), ['--vd-name=My-Display']);
});

test('the page builds the advanced section from the table', () => {  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /advancedFlagTable/, 'the page does not read the flag table.');
  assert.match(renderer, /advancedFlagsSection/, 'the page does not build the section.');
});

test('the page gathers the flags when the form is saved', () => {
  const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');
  assert.match(renderer, /flag:/, 'the page does not read the flag fields.');
  assert.match(renderer, /values\.advancedFlags = advancedFlags/, 'the page does not send the flags.');
});

test('the main process publishes the flag table', () => {
  const main = fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8');
  assert.match(main, /advancedFlagTable: ADVANCED_FLAGS/, 'the table is not published.');
});

test('the flag table is not written to the log', () => {
  // The table holds no personal data, but the settings must not end up in
  // the log either.
  const main = fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8');
  for (const line of main.split('\n')) {
    if (!line.includes('log(')) continue;
    assert.equal(line.includes('advancedFlag'), false, 'the flags are written to the log.');
  }
});

test('playback buffers and orientation reach the native client with validated values', () => {
  const settings = { advancedFlags: { videoBuffer: '100', audioBuffer: '200', captureOrientation: '@90' } };
  const args = mirrorArgs('serial', 'Phone', { ...settings, audio: 'output' });
  for (const flag of ['--video-buffer=100', '--audio-buffer=200', '--capture-orientation=@90']) assert.ok(args.includes(flag));
  assert.ok(!mirrorArgs('serial', 'Phone', settings).includes('--audio-buffer=200'));
  assert.deepEqual(advancedFlagArgs({ videoBuffer: '-1', audioBuffer: '999999', captureOrientation: '@45' }), []);
});
