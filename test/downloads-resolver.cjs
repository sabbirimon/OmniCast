'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  bestAudioFormat,
  bestVideoFormat,
  buildFormatList,
  codecRank,
  dedupeByHeight,
  formatSize,
  hasAudio,
  hasVideo,
  isBetterFormat,
  isDirectMediaUrl,
  normalizeFormat,
  resolve,
  suggestFormats,
} = require('../src/downloads/resolver.cjs');

test('a direct media URL is recognised', () => {
  assert.equal(isDirectMediaUrl('https://example.test/clip.mp4'), true);
  assert.equal(isDirectMediaUrl('https://example.test/clip.MKV'), true);
  assert.equal(isDirectMediaUrl('https://example.test/clip.mp4?token=abc'), true);
  assert.equal(isDirectMediaUrl('https://example.test/watch?v=abc'), false);
  assert.equal(isDirectMediaUrl('not a url'), false);
  assert.equal(isDirectMediaUrl('ftp://example.test/clip.mp4'), false);
});

test('a video codec is ranked from the best to the worst', () => {
  assert.ok(codecRank('av01') > codecRank('vp9'));
  assert.ok(codecRank('vp9') > codecRank('h264'));
  assert.ok(codecRank('h264') > codecRank('hevc'));
  assert.equal(codecRank('none'), 0);
  assert.equal(codecRank(undefined), 0);
});

test('a format is recognised as video or audio', () => {
  assert.equal(hasVideo({ vcodec: 'h264', acodec: 'none' }), true);
  assert.equal(hasVideo({ vcodec: 'none', acodec: 'mp4a' }), false);
  assert.equal(hasAudio({ vcodec: 'h264', acodec: 'none' }), false);
  assert.equal(hasAudio({ vcodec: 'none', acodec: 'mp4a' }), true);
});

test('a size is only shown when it is known', () => {
  assert.equal(formatSize({ filesize: 1024 }), 1024);
  assert.equal(formatSize({ filesize_approx: 2048 }), 2048);
  assert.equal(formatSize({}), 0);
  assert.equal(formatSize({ filesize: -1 }), 0);
});

test('a raw format is normalised', () => {
  const format = normalizeFormat({
    format_id: '137', ext: 'mp4', height: 1080, width: 1920, fps: 30,
    vcodec: 'h264', acodec: 'none', tbr: 4000, filesize: 1000,
  });
  assert.equal(format.id, '137');
  assert.equal(format.height, 1080);
  assert.equal(format.videoOnly, true);
  assert.equal(format.audioOnly, false);
  assert.ok(format.label.includes('1080p'));
  assert.ok(format.label.includes('mp4'));
});

test('the formats are deduplicated by height, keeping the best one', () => {
  const formats = [
    normalizeFormat({ format_id: 'a', height: 1080, fps: 30, vcodec: 'h264', acodec: 'none', tbr: 4000 }),
    normalizeFormat({ format_id: 'b', height: 1080, fps: 60, vcodec: 'h264', acodec: 'none', tbr: 5000 }),
    normalizeFormat({ format_id: 'c', height: 720, fps: 30, vcodec: 'h264', acodec: 'none', tbr: 2000 }),
  ];
  const deduped = dedupeByHeight(formats);
  assert.equal(deduped.length, 2);
  assert.equal(deduped.find((f) => f.height === 1080).id, 'b');
});

test('the audio-only formats never enter the video dedupe', () => {
  const formats = [
    normalizeFormat({ format_id: 'a', height: 0, vcodec: 'none', acodec: 'mp4a', abr: 128 }),
    normalizeFormat({ format_id: 'b', height: 720, vcodec: 'h264', acodec: 'none' }),
  ];
  assert.equal(dedupeByHeight(formats).length, 1);
});

test('the better codec wins at the same resolution and frame rate', () => {
  const vp9 = normalizeFormat({ format_id: 'vp9', height: 1080, fps: 30, vcodec: 'vp9', acodec: 'none' });
  const h264 = normalizeFormat({ format_id: 'h264', height: 1080, fps: 30, vcodec: 'h264', acodec: 'none' });
  assert.equal(isBetterFormat(vp9, h264), true);
  assert.equal(isBetterFormat(h264, vp9), false);
});

test('the best video is the highest resolution', () => {
  const formats = [
    normalizeFormat({ format_id: 'low', height: 480, vcodec: 'h264', acodec: 'none' }),
    normalizeFormat({ format_id: 'high', height: 2160, vcodec: 'h264', acodec: 'none' }),
    normalizeFormat({ format_id: 'mid', height: 1080, vcodec: 'h264', acodec: 'none' }),
  ];
  assert.equal(bestVideoFormat(formats).id, 'high');
});

test('the best audio is the one with the highest bit rate', () => {
  const formats = [
    normalizeFormat({ format_id: 'low', vcodec: 'none', acodec: 'mp4a', abr: 64 }),
    normalizeFormat({ format_id: 'high', vcodec: 'none', acodec: 'mp4a', abr: 192 }),
  ];
  assert.equal(bestAudioFormat(formats).id, 'high');
});

test('the format list is built with the videos and the audios apart', () => {
  const info = {
    formats: [
      { format_id: 'v720', height: 720, vcodec: 'h264', acodec: 'none' },
      { format_id: 'v1080a', height: 1080, vcodec: 'h264', acodec: 'none', fps: 30 },
      { format_id: 'v1080b', height: 1080, vcodec: 'av01', acodec: 'none', fps: 30 },
      { format_id: 'audio', vcodec: 'none', acodec: 'mp4a', abr: 128 },
    ],
  };
  const list = buildFormatList(info);
  assert.equal(list.videos.length, 2);
  assert.equal(list.audios.length, 1);
  assert.equal(list.videos[0].height, 1080);
  assert.equal(list.videos[0].id, 'v1080b');
});

test('the suggestion picks the best video and the best audio', () => {
  const formats = [
    normalizeFormat({ format_id: 'v', height: 1080, vcodec: 'h264', acodec: 'none' }),
    normalizeFormat({ format_id: 'a', vcodec: 'none', acodec: 'mp4a', abr: 128 }),
  ];
  const suggestion = suggestFormats(formats);
  assert.equal(suggestion.video, 'v');
  assert.equal(suggestion.audio, 'a');
  assert.equal(suggestion.needsMerge, true);
});

test('a video that already has an audio track needs no merge', () => {
  const formats = [
    normalizeFormat({ format_id: 'v', height: 1080, vcodec: 'h264', acodec: 'mp4a' }),
    normalizeFormat({ format_id: 'a', vcodec: 'none', acodec: 'mp4a', abr: 128 }),
  ];
  assert.equal(suggestFormats(formats).needsMerge, false);
});

test('resolving calls yt-dlp and returns the formats', async () => {
  const calls = [];
  const run = async (file, args) => {
    calls.push({ file, args });
    return JSON.stringify({
      title: 'A video', thumbnail: 'https://example.test/t.jpg',
      formats: [
        { format_id: '137', height: 1080, vcodec: 'h264', acodec: 'none' },
        { format_id: '140', vcodec: 'none', acodec: 'mp4a', abr: 128 },
      ],
    });
  };
  const result = await resolve('https://example.test/watch', { run, ytDlp: '/usr/bin/yt-dlp' });
  assert.equal(result.title, 'A video');
  assert.equal(result.videos.length, 1);
  assert.equal(result.audios.length, 1);
  assert.equal(result.suggested.needsMerge, true);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].args.includes('--dump-single-json'));
  assert.ok(calls[0].args.includes('--no-playlist'));
});

test('resolving without yt-dlp only accepts a direct media link', async () => {
  await assert.rejects(
    () => resolve('https://example.test/watch?v=1', { run: async () => '', ytDlp: null }),
    /yt-dlp is not available/i);

  const direct = await resolve('https://example.test/clip.mp4', { run: async () => '', ytDlp: null });
  assert.equal(direct.direct, true);
  assert.equal(direct.title, 'clip.mp4');
});

test('resolving rejects a URL that is not a URL', async () => {
  await assert.rejects(
    () => resolve('hello', { run: async () => '', ytDlp: '/usr/bin/yt-dlp' }),
    /http/i);
  await assert.rejects(
    () => resolve('', { run: async () => '', ytDlp: '/usr/bin/yt-dlp' }),
    /Paste the URL/i);
});

test('resolving fails cleanly when yt-dlp prints something unusable', async () => {
  await assert.rejects(
    () => resolve('https://example.test/x', { run: async () => 'not json', ytDlp: '/usr/bin/yt-dlp' }),
    /usable information/i);
});

test('resolving fails when there is no usable format', async () => {
  await assert.rejects(
    () => resolve('https://example.test/x', {
      run: async () => JSON.stringify({ formats: [] }),
      ytDlp: '/usr/bin/yt-dlp',
    }),
    /No usable format/i);
});

test('an embedded HLS playlist without codec metadata retains its muxed video', async () => {
  const info = { entries: [{ title: 'Broadcast', formats: [
    { format_id: '0', ext: 'mp4', url: 'https://example.test/media.m3u8' },
  ] }] };
  const media = await resolve('https://example.test/watch', { ytDlp: 'yt-dlp', run: async () => JSON.stringify(info) });
  assert.equal(media.suggested.video, '0');
  assert.equal(media.suggested.needsMerge, false);
});
