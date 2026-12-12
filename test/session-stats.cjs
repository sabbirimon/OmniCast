'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { bytesPerSecond, elapsed, frameRate, rate, resolution, rows, size } = require('../src/session-stats.cjs');

test('the elapsed time is written as minutes and seconds', () => {
  assert.equal(elapsed(0), '0:00');
  assert.equal(elapsed(5_000), '0:05');
  assert.equal(elapsed(65_000), '1:05');
  assert.equal(elapsed(600_000), '10:00');
});

test('the elapsed time gains an hour past an hour', () => {
  assert.equal(elapsed(3_600_000), '1:00:00');
  assert.equal(elapsed(3_725_000), '1:02:05');
});

test('a session that has not started has no elapsed time', () => {
  // A wrong "0:00" would look like a session that has been running for
  // nothing, so it is left out instead.
  assert.equal(elapsed(NaN), '');
  assert.equal(elapsed(-1), '');
  assert.equal(elapsed(undefined), '');
});

test('the transfer rate is written in bits per second', () => {
  assert.equal(rate(4_500_000), '4.50 Mb/s');
  assert.equal(rate(1_500_000), '1.50 Mb/s');
  assert.equal(rate(1_000_000), '1.00 Mb/s');
  assert.equal(rate(999_999), '1000.0 kb/s');
  assert.equal(rate(12_500), '12.5 kb/s');
});

test('a rate that is not there is written as zero', () => {
  // A mirror that has not started yet still has a rate, and it reads as a
  // kilobit rather than a trickle of bits.
  assert.equal(rate(0), '0 kb/s');
  assert.equal(rate(NaN), '0 kb/s');
  assert.equal(rate(-5), '0 kb/s');
});

test('a rate below a kilobit keeps its unit', () => {
  assert.equal(rate(500), '500 b/s');
});

test('the bytes of a rate are the rate over eight', () => {
  assert.equal(bytesPerSecond(8_000), 1_000);
  assert.equal(bytesPerSecond(4_000_000), 500_000);
  assert.equal(bytesPerSecond(0), 0);
  assert.equal(bytesPerSecond(NaN), 0);
});

test('a size is written with a unit', () => {
  assert.equal(size(0), '0 B');
  assert.equal(size(512), '512 B');
  assert.equal(size(1_500), '1.5 kB');
  assert.equal(size(2_500_000), '2.5 MB');
});

test('the resolution is taken from the options', () => {
  assert.equal(resolution({ size: '1080' }), '1080');
  assert.equal(resolution({ size: '' }), '');
  assert.equal(resolution({}), '');
  assert.equal(resolution(undefined), '');
});

test('the frame rate is rounded to whole frames', () => {
  assert.equal(frameRate({ fps: 60 }), '60 fps');
  assert.equal(frameRate({ fps: 59.94 }), '60 fps');
  assert.equal(frameRate({ fps: 0 }), '');
  assert.equal(frameRate({}), '');
});

test('the statistics panel shows what the session negotiated', () => {
  const list = rows({
    startedAt: Date.now() - 65_000,
    down: 4_500_000,
    up: 12_000,
    options: { size: '1080', fps: 60, codec: 'h264', decoder: 'auto', bitRate: 8 },
  });
  const labels = list.map(row => row.label);
  assert.ok(labels.includes('Elapsed'), 'the elapsed time is missing.');
  // The down rate is the video stream on the wire, so it is named for what
  // it measures and not for the direction it travels in.
  assert.ok(labels.includes('Video bitrate'), 'the measured video bitrate is missing.');
  assert.ok(labels.includes('Up'), 'the upload rate is missing.');
  assert.ok(labels.includes('Resolution'), 'the resolution is missing.');
  assert.ok(labels.includes('Frame rate'), 'the frame rate is missing.');
  assert.ok(labels.includes('Encoder'), 'the encoder is missing.');
  assert.ok(labels.includes('Decoder'), 'the decoder is missing.');
  const values = Object.fromEntries(list.map(row => [row.label, row.value]));
  assert.equal(values.Resolution, '1080');
  assert.equal(values['Frame rate'], '60 fps');
  assert.equal(values.Encoder, 'h264');
  assert.equal(values['Video bitrate'], '4.50 Mb/s');
});

test('the panel shows what was asked of the phone and what it really sent', () => {
  // The phone's encoder decides the real bit rate, so the request and the
  // result are two different rows and neither is called the other.
  const list = rows({
    down: 4_500_000,
    up: 0,
    options: { bitRate: 8 },
  });
  const values = Object.fromEntries(list.map(row => [row.label, row.value]));
  assert.equal(values['Bitrate asked for'], '8 Mb/s');
  assert.equal(values['Video bitrate'], '4.50 Mb/s');
  assert.notEqual(values['Bitrate asked for'], values['Video bitrate']);
});

test('the statistics panel leaves out what it does not know', () => {
  const list = rows({ down: 0, up: 0, options: {} });
  const labels = list.map(row => row.label);
  assert.equal(labels.includes('Elapsed'), false, 'the elapsed time is shown without a start.');
  assert.equal(labels.includes('Resolution'), false, 'the resolution is shown without one.');
  assert.equal(labels.includes('Encoder'), false, 'the encoder is shown without one.');
  assert.equal(labels.includes('Bitrate asked for'), false, 'a bit rate is shown without one.');
  assert.ok(labels.includes('Video bitrate'), 'the measured video bitrate is missing.');
});

test('the statistics panel names a recording', () => {
  const list = rows({
    startedAt: Date.now() - 10_000,
    down: 0,
    up: 0,
    recordingReady: true,
    recordingStartedAt: Date.now() - 5_000,
    options: {},
  });
  const recording = list.find(row => row.label === 'Recording');
  assert.ok(recording, 'the recording time is missing.');
  assert.match(recording.value, /^\d+:\d\d$/, 'the recording time is not a duration.');
});

test('a session that is not there has no statistics', () => {
  assert.deepEqual(rows(undefined), []);
  assert.deepEqual(rows(null), []);
});
