'use strict';
// VLC is the player for a recording. It is started as a program of its own,
// never bundled, so its licence does not reach this app.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const player = require('../src/player.cjs');

test('a media file is worth handing to VLC', () => {
  for (const name of ['a.mp4', 'b.m4a', 'c.mkv', 'd.opus', 'e.wav', 'f.MP4'])
    assert.strictEqual(player.isMedia(name), true, name + ' should play');
});

test('a file that is not media is left to the system', () => {
  for (const name of ['a.txt', 'b.jpg', 'call.json', 'a.mp4.partial'])
    assert.strictEqual(player.isMedia(name), false, name + ' should not play');
});

test('VLC is found where each system puts it', () => {
  assert.strictEqual(player.find('darwin', () => false), null);
  assert.strictEqual(player.find('darwin', p => p === '/Applications/VLC.app/Contents/MacOS/VLC'),
    '/Applications/VLC.app/Contents/MacOS/VLC');
  assert.strictEqual(player.find('linux', p => p === '/usr/bin/vlc'), '/usr/bin/vlc');
  assert.strictEqual(player.find('win32', () => false), null);
});

test('only the options every platform accepts are passed', () => {
  // The Qt options seen in examples are refused by the macOS build, which
  // made VLC print "unknown option" and quit before opening the file.
  const started = [];
  const result = player.open('/tmp/a.mp4', 'darwin',
    p => p === '/Applications/VLC.app/Contents/MacOS/VLC',
    (program, args, options) => { started.push({ program, args, options }); return { unref() {} }; });
  assert.deepStrictEqual(result.args, ['--play-and-exit', '/tmp/a.mp4']);
  assert.strictEqual(started[0].options.detached, true);
  assert.ok(!result.args.some(arg => arg.startsWith('--no-qt')));
});

test('nothing is started when VLC is not installed', () => {
  let started = 0;
  const result = player.open('/tmp/a.mp4', 'darwin', () => false, () => { started++; return {}; });
  assert.strictEqual(result, null);
  assert.strictEqual(started, 0);
});
