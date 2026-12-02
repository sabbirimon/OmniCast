'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtemp, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { hasAudioTrack } = require('../src/recording.cjs');
const { mirrorArgs } = require('../src/devices.cjs');

test('recording with an audio source cannot silently fall back to video only', () => {
  for (const audio of ['output', 'mic']) {
    const args = mirrorArgs('device', 'OmniCast', { audio, record: 'test.mp4' });
    assert(args.includes('--require-audio'));
    assert(args.includes('--audio-source=' + audio));
  }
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
