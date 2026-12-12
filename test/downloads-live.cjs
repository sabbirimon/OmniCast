'use strict';

// The download manager against a real link.
//
// The unit tests use fixtures and a local server. This test uses the real
// yt-dlp binary and a real video link, so the whole path is exercised: the
// format discovery, the choice of the highest resolution, the pick of the
// separate audio track, and the merge of the two.
//
// It is skipped when the helpers are not on the machine, so the suite stays
// runnable everywhere. Set OMNICAST_LIVE_TEST=1 to run it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { resolve, bestAudioFormat, bestVideoFormat } = require('../src/downloads/resolver.cjs');
const { merge, isMerged } = require('../src/downloads/muxer.cjs');
const { download } = require('../src/downloads/fetcher.cjs');
const { createDownloadManager } = require('../src/downloads/manager.cjs');
const { run } = require('../src/devices.cjs');

const root = path.resolve(__dirname, '..');
const cache = path.join(root, '.cache');

// The bundled yt-dlp, staged by the packaging script.
function bundledYtDlp() {
  const candidates = [
    path.join(cache, 'yt-dlp-extract', 'yt-dlp_macos'),
    path.join(cache, 'tools', 'yt-dlp'),
  ];
  return candidates.find((file) => fs.existsSync(file)) || null;
}

function findBinary(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter);
  for (const dir of dirs.filter(Boolean)) {
    const file = path.join(dir, name);
    try { fs.accessSync(file, fs.constants.X_OK); return file; } catch { /* keep looking */ }
  }
  return null;
}

const ytDlp = bundledYtDlp() || findBinary('yt-dlp');
const ffmpeg = findBinary('ffmpeg');
const ffprobe = findBinary('ffprobe');
const live = process.env.OMNICAST_LIVE_TEST === '1';

// A short, freely licensed clip. It is published with separate video-only
// and audio-only tracks, which is the case the merge exists for.
const VIDEO_URL = process.env.OMNICAST_LIVE_URL
  || 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';

test('the bundled yt-dlp runs on this machine', { skip: ytDlp ? false : 'yt-dlp is not available' }, () => {
  const result = spawnSync(ytDlp, ['--version'], { encoding: 'utf8', timeout: 30000 });
  assert.equal(result.status, 0, 'The bundled yt-dlp did not run.');
  assert.match(result.stdout.trim(), /^\d{4}\.\d{2}\.\d{2}$/);
});

test('a real link is resolved into a format list', { skip: live ? false : 'OMNICAST_LIVE_TEST is not set' }, async () => {
  const resolved = await resolve(VIDEO_URL, { ytDlp, run });
  assert.ok(resolved.title, 'The link has no title.');
  assert.ok(resolved.videos.length > 0, 'The link has no video format.');
  assert.ok(resolved.audios.length > 0, 'The link has no audio format.');
});

test('the highest resolution is chosen', { skip: live ? false : 'OMNICAST_LIVE_TEST is not set' }, async () => {
  const resolved = await resolve(VIDEO_URL, { ytDlp, run });
  const best = bestVideoFormat(resolved.videos);
  const heights = resolved.videos.map((format) => format.height || 0);
  assert.equal(best.height, Math.max(...heights));
});

test('the separate audio track is the best one', { skip: live ? false : 'OMNICAST_LIVE_TEST is not set' }, async () => {
  const resolved = await resolve(VIDEO_URL, { ytDlp, run });
  const best = bestAudioFormat(resolved.audios);
  const bitrates = resolved.audios.map((format) => format.abr || 0);
  assert.equal(best.abr, Math.max(...bitrates));
});

test('a real download and merge produces a file with picture and sound',
  { skip: live ? false : 'OMNICAST_LIVE_TEST is not set' }, async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-live.'));
    try {
      const resolved = await resolve(VIDEO_URL, { ytDlp, run });

      // The smallest formats are used, so the test finishes in a reasonable
      // time on a slow or throttled link. The shape of the work is the same:
      // a video-only track and an audio-only track, fetched separately and
      // merged into one file.
      const video = resolved.videos
        .filter((format) => format.videoOnly && format.size > 0)
        .sort((a, b) => a.size - b.size)[0]
        || bestVideoFormat(resolved.videos);
      const audio = resolved.audios
        .filter((format) => format.size > 0)
        .sort((a, b) => a.size - b.size)[0]
        || bestAudioFormat(resolved.audios);
      assert.ok(video && audio, 'The link has no separate video and audio tracks.');

      // The real fetcher is used, not curl: the segmented download is the
      // path the app takes, and it is the path that has to work.
      const fetched = [];
      for (const [label, format] of [['video', video], ['audio', audio]]) {
        const file = path.join(work, label + '.' + (format.ext || 'bin'));
        const result = await download(format.url, {
          output: file,
          directory: path.join(work, label + '-parts'),
          connections: 4,
        });
        assert.ok(result.bytes > 0, 'The ' + label + ' track is empty.');
        assert.equal(fs.statSync(file).size, result.bytes,
          'The ' + label + ' track is not the size that was downloaded.');
        fetched.push(file);
      }

      const output = path.join(work, 'merged.mp4');
      await merge({ video: fetched[0], audio: fetched[1], output, run, ffmpeg, ffprobe });
      assert.ok(fs.existsSync(output), 'The merged file was not written.');

      const probe = spawnSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', output],
        { encoding: 'utf8', timeout: 60000 });
      const streams = JSON.parse(probe.stdout).streams || [];
      assert.ok(streams.some((stream) => stream.codec_type === 'video'), 'The merged file has no video.');
      assert.ok(streams.some((stream) => stream.codec_type === 'audio'), 'The merged file has no audio.');
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  });

test('the manager downloads and merges a real video by itself',
  { skip: live ? false : 'OMNICAST_LIVE_TEST is not set' }, async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-manager.'));
    try {
      const manager = createDownloadManager({
        file: path.join(work, 'downloads.json'),
        root: work,
        run,
        ffmpeg,
        ffprobe,
        ytDlp,
      });

      // The smallest video-only track and the smallest audio-only track, so
      // the download finishes quickly. The manager is told exactly what to
      // fetch, which is what the format picker does in the interface.
      const resolved = await resolve(VIDEO_URL, { run, ytDlp });
      const video = resolved.videos
        .filter((format) => format.videoOnly && format.size > 0)
        .sort((a, b) => a.size - b.size)[0];
      const audio = resolved.audios
        .filter((format) => format.size > 0)
        .sort((a, b) => a.size - b.size)[0];
      assert.ok(video && audio, 'The link has no separate video and audio tracks.');

      const job = await manager.add({
        url: VIDEO_URL,
        title: resolved.title,
        videoFormat: video.id,
        audioFormat: audio.id,
        directory: path.join(work, 'files'),
      });
      assert.equal(job.status, 'queued');

      // The manager works on its own: the test only watches it.
      const deadline = Date.now() + 300_000;
      let current = manager.list().find((item) => item.id === job.id);
      while (current && current.status !== 'done' && current.status !== 'error'
        && current.status !== 'cancelled' && Date.now() < deadline) {
        await new Promise((done) => setTimeout(done, 250));
        current = manager.list().find((item) => item.id === job.id);
      }

      assert.ok(current, 'The download disappeared from the list.');
      assert.equal(current.status, 'done', 'The download failed: ' + current.error);
      assert.ok(fs.existsSync(current.output), 'The finished file was not written.');

      // The finished file has a picture and a sound.
      const probe = spawnSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', current.output],
        { encoding: 'utf8', timeout: 60000 });
      const streams = JSON.parse(probe.stdout).streams || [];
      assert.ok(streams.some((stream) => stream.codec_type === 'video'), 'The finished file has no video.');
      assert.ok(streams.some((stream) => stream.codec_type === 'audio'), 'The finished file has no audio.');

      // The parts are cleaned up once the merge is verified.
      const parts = path.join(work, 'parts', job.id);
      assert.ok(!fs.existsSync(parts) || fs.readdirSync(parts).length === 0,
        'The parts of the finished download were left behind.');
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  });
