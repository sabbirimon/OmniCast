'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const {
  TIERS,
  buildArgs,
  isMerged,
  merge,
  mergedName,
  needsMerge,
  parseProbe,
} = require('../src/downloads/muxer.cjs');

/**
 * Run a command and return its output.
 */
function run(file, args, { timeout = 120_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { timeout, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk.toString(); });
    child.stderr.on('data', (chunk) => { output += chunk.toString(); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code === 0) {
        resolve(output);
      } else {
        reject(new Error(output.trim().slice(-360) || 'The command failed.'));
      }
    });
  });
}

/**
 * The ffmpeg and ffprobe binaries, when they are installed.
 */
function binaries() {
  const found = { ffmpeg: null, ffprobe: null };
  for (const [name, candidate] of [
    ['ffmpeg', process.env.FFMPEG || '/usr/local/bin/ffmpeg'],
    ['ffprobe', process.env.FFPROBE || '/usr/local/bin/ffprobe'],
  ]) {
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      found[name] = candidate;
    } catch { /* Not installed. */ }
  }
  return found;
}

const TOOLS = binaries();

/**
 * A temporary directory, removed at the end of the test.
 */
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-mux-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Gone. */ } });
  return dir;
}

/**
 * Make a silent video file and a separate audio file.
 */
async function makeSeparateFiles(dir) {
  const video = path.join(dir, 'video.mp4');
  const audio = path.join(dir, 'audio.m4a');

  await run(TOOLS.ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', video]);

  await run(TOOLS.ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
    '-c:a', 'aac', audio]);

  return { video, audio };
}

test('the merge tiers go from the cheapest to the most expensive', () => {
  assert.equal(TIERS[0].id, 'copy');
  assert.equal(TIERS[TIERS.length - 1].id, 'full-transcode');
});

test('the merge arguments map the video of the first file and the audio of the second', () => {
  const args = buildArgs(TIERS[0], { video: '/v.mp4', audio: '/a.m4a', output: '/o.mp4' });
  const index = (flag) => args.indexOf(flag);
  assert.equal(args[index('-i') + 1], '/v.mp4');
  assert.equal(args[index('-i') + 3], '/a.m4a');
  assert.equal(args[index('-map') + 1], '0:v:0');
  assert.equal(args[index('-map') + 3], '1:a:0');
  assert.ok(!args.includes('-shortest'), 'preserve the longer stream through the end');
});

test('the copy tier copies both streams', () => {
  const args = buildArgs(TIERS[0], { video: 'v', audio: 'a', output: 'o' });
  assert.ok(args.includes('-c:v'));
  assert.ok(args.includes('-c:a'));
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy');
  assert.equal(args[args.indexOf('-c:a') + 1], 'copy');
});

test('the audio tier copies the video and re-encodes the audio', () => {
  const args = buildArgs(TIERS[1], { video: 'v', audio: 'a', output: 'o' });
  assert.equal(args[args.indexOf('-c:v') + 1], 'copy');
  assert.equal(args[args.indexOf('-c:a') + 1], 'aac');
});

test('the full tier re-encodes both streams', () => {
  const args = buildArgs(TIERS[2], { video: 'v', audio: 'a', output: 'o' });
  assert.equal(args[args.indexOf('-c:v') + 1], 'libx264');
  assert.equal(args[args.indexOf('-c:a') + 1], 'aac');
});

test('a probe with one video and one audio stream is a valid merge', () => {
  assert.equal(isMerged({ streams: [
    { codec_type: 'video', duration: '2.0' },
    { codec_type: 'audio', duration: '2.0' },
  ] }), true);
});

test('a probe without an audio stream is not a valid merge', () => {
  assert.equal(isMerged({ streams: [{ codec_type: 'video', duration: '2.0' }] }), false);
});

test('a probe without a video stream is not a valid merge', () => {
  assert.equal(isMerged({ streams: [{ codec_type: 'audio', duration: '2.0' }] }), false);
});

test('an empty probe is not a valid merge', () => {
  assert.equal(isMerged({ streams: [] }), false);
  assert.equal(isMerged(null), false);
});

test('the probe JSON is parsed even when it is surrounded by noise', () => {
  const probe = parseProbe('some noise\n{"streams":[]}\nmore noise');
  assert.deepEqual(probe.streams, []);
  assert.throws(() => parseProbe('no json here'), /usable/i);
});

test('the merged name is safe for the file system', () => {
  assert.equal(mergedName('a/b:c*d?e"f<g>h|i'), 'a b c d e f g h i.mp4');
  assert.equal(mergedName(''), 'video.mp4');
  assert.equal(mergedName('  spaced   out  '), 'spaced out.mp4');
});

test('a merge without ffmpeg fails with a clear message', async () => {
  await assert.rejects(
    () => merge({ video: 'v', audio: 'a', output: 'o', run, ffmpeg: null }),
    /FFmpeg is not available/i);
});

test('a merge with a missing file fails with a clear message', async (t) => {
  if (!TOOLS.ffmpeg) {
    t.skip('ffmpeg is not installed');
    return;
  }
  const dir = temporary(t);
  await assert.rejects(
    () => merge({ video: path.join(dir, 'nope.mp4'), audio: path.join(dir, 'nope.m4a'),
      output: path.join(dir, 'out.mp4'), run, ffmpeg: TOOLS.ffmpeg }),
    /video file is missing/i);
});

test('a real merge produces a file with both a video and an audio track', { skip: !TOOLS.ffmpeg }, async (t) => {
  const dir = temporary(t);
  const { video, audio } = await makeSeparateFiles(dir);
  const output = path.join(dir, 'merged.mp4');

  const tier = await merge({ video, audio, output, run, ffmpeg: TOOLS.ffmpeg, ffprobe: TOOLS.ffprobe });

  assert.ok(tier, 'the merge reported no tier');
  assert.equal(fs.existsSync(output), true);
  assert.ok(fs.statSync(output).size > 0);

  const probe = parseProbe(await run(TOOLS.ffprobe,
    ['-v', 'error', '-print_format', 'json', '-show_streams', output]));
  assert.equal(isMerged(probe), true);
});

test('the merge moves the file into place only after it is verified', { skip: !TOOLS.ffmpeg }, async (t) => {
  const dir = temporary(t);
  const { video, audio } = await makeSeparateFiles(dir);
  const output = path.join(dir, 'merged.mp4');

  await merge({ video, audio, output, run, ffmpeg: TOOLS.ffmpeg, ffprobe: TOOLS.ffprobe });

  // The temporary file must be gone.
  assert.equal(fs.existsSync(output + '.merging'), false);
});

test('a merge whose tiers all fail leaves no file behind', { skip: !TOOLS.ffmpeg }, async (t) => {
  const dir = temporary(t);
  const { video, audio } = await makeSeparateFiles(dir);
  const output = path.join(dir, 'merged.mp4');

  // A probe that never finds an audio track makes every tier fail.
  const fakeProbe = async () => JSON.stringify({ streams: [{ codec_type: 'video', duration: '2' }] });

  await assert.rejects(
    () => merge({ video, audio, output, run, ffmpeg: TOOLS.ffmpeg, ffprobe: fakeProbe }),
    /could not be merged/i);

  assert.equal(fs.existsSync(output), false);
  assert.equal(fs.existsSync(output + '.merging'), false);
});

test('a file with only a video track is reported as needing a merge', { skip: !TOOLS.ffmpeg }, async (t) => {
  const dir = temporary(t);
  const { video } = await makeSeparateFiles(dir);
  const silent = path.join(dir, 'silent.mp4');
  await run(TOOLS.ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-i', video, '-an', '-c:v', 'copy', silent]);

  assert.equal(await needsMerge({ file: silent, run, ffprobe: TOOLS.ffprobe }), true);
});

test('a file with both tracks does not need a merge', { skip: !TOOLS.ffmpeg }, async (t) => {
  const dir = temporary(t);
  const { video, audio } = await makeSeparateFiles(dir);
  const output = path.join(dir, 'merged.mp4');
  await merge({ video, audio, output, run, ffmpeg: TOOLS.ffmpeg, ffprobe: TOOLS.ffprobe });

  assert.equal(await needsMerge({ file: output, run, ffprobe: TOOLS.ffprobe }), false);
});
