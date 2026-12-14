'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { hasAudioTrack } = require('../src/recording.cjs');
const { mirrorArgs } = require('../src/devices.cjs');

test('recording with an audio source cannot silently fall back to video only', () => {
  // The "output" source disables the playback on the device, so a route that
  // keeps the sound on the phone has to use the "playback" source instead.
  // The microphone is a microphone on every route.
  const cases = [
    { audio: 'output', source: 'playback', route: 'device' },
    { audio: 'output', source: 'output', route: 'pc' },
    { audio: 'mic', source: 'mic', route: 'device' },
    { audio: 'mic', source: 'mic', route: 'pc' },
  ];
  for (const { audio, source, route } of cases) {
    const args = mirrorArgs('device', 'OmniCast', { audio, audioRoute: route, record: 'test.mp4' });
    assert(args.includes('--require-audio'), 'the recording does not require the audio: ' + route);
    assert(args.includes('--audio-source=' + source), 'the wrong source for the route ' + route);
  }
});

test('the phone keeps playing while a recording takes the sound', () => {
  // The "output" source would silence the phone, so the "playback" source
  // captures the same mix and lets the phone keep playing.
  const args = mirrorArgs('device', 'OmniCast', { audio: 'output', audioRoute: 'device', record: 'test.mp4' });
  assert(args.includes('--audio-source=playback'));
  assert(!args.includes('--audio-source=output'));
  assert(!args.includes('--no-audio'));
});

test('a screen-only recording does not require audio', () => {
  const args = mirrorArgs('device', 'OmniCast', { audio: 'off', record: 'test.mp4' });
  assert(args.includes('--no-audio'));
  assert(!args.includes('--require-audio'));
});


function box(type, ...parts) {
  const content = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(content.length + header.length);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, content]);
}

function track(type) {
  return box('trak', box('mdia', box('hdlr', Buffer.alloc(8), Buffer.from(type))));
}

test('recording validation checks the container for a real audio track', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'omnicast-audio-'));
  try {
    const movie = join(directory, 'recording.mp4');
    await writeFile(movie, box('moov', track('vide')));
    assert.equal(await hasAudioTrack(movie), false);
    await writeFile(movie, box('moov', track('vide'), track('soun')));
    assert.equal(await hasAudioTrack(movie), true);
    const malformed = box('moov', track('soun')).subarray(0, 16);
    await writeFile(movie, malformed);
    assert.equal(await hasAudioTrack(movie), false);
  } finally {
    await rm(directory, { recursive: true });
  }
});
