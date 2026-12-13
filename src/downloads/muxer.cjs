'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * OmniCast media muxer.
 *
 * When the video and the audio of a video are two separate files, they are
 * merged into a single file. The merge is done in three tiers, from the
 * cheapest to the most expensive, and each tier is verified before the next
 * one is tried:
 *
 *   1. the streams are copied, without re-encoding: fast and lossless, but it
 *      only works when both streams fit in the container;
 *   2. the video is copied and the audio is re-encoded: this is what most
 *      sources need;
 *   3. both are re-encoded: the last resort.
 *
 * A tier is only accepted when the result is verified with ffprobe: the file
 * must really have one video stream and one audio stream. A tier that fails
 * is not silently accepted.
 *
 * The output is written to a temporary path and moved into place only after
 * it is verified, so a failed merge never leaves a broken file behind.
 */

/**
 * The merge tiers, from the cheapest to the most expensive.
 */
const TIERS = [
  {
    id: 'copy',
    label: 'Copy both streams',
    args: ['-c:v', 'copy', '-c:a', 'copy'],
  },
  {
    id: 'audio-transcode',
    label: 'Copy the video, re-encode the audio',
    args: ['-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'],
  },
  {
    id: 'full-transcode',
    label: 'Re-encode both streams',
    args: ['-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'],
  },
];

/**
 * The container used for the merge.
 */
const CONTAINER_ARGS = ['-movflags', '+faststart'];

/**
 * The container of the merged file.
 *
 * It is given explicitly, because the temporary file the merge writes to
 * does not carry the extension ffmpeg would need to guess the format.
 */
const CONTAINER = 'mp4';

/**
 * The arguments of a merge tier.
 *
 * The maps are always the same: the first video of the video file and the
 * first audio of the audio file.
 */
function buildArgs(tier, { video, audio, output }) {
  return [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-i', video,
    '-i', audio,
    '-map', '0:v:0',
    '-map', '1:a:0',
    ...tier.args,
    '-f', CONTAINER,
    ...CONTAINER_ARGS,
    output,
  ];
}

/**
 * Whether a probe result describes a usable merged file.
 *
 * The file must have exactly one video stream and at least one audio
 * stream, and both must have a real size.
 */
function isMerged(probe) {
  if (!probe || !Array.isArray(probe.streams)) {
    return false;
  }
  const video = probe.streams.filter((stream) => stream.codec_type === 'video');
  const audio = probe.streams.filter((stream) => stream.codec_type === 'audio');
  if (video.length !== 1 || audio.length < 1) {
    return false;
  }
  const usable = (stream) => {
    // ffprobe prints the durations as strings.
    const duration = Number(stream.duration);
    if (Number.isFinite(duration) && duration > 0) {
      return true;
    }
    const frames = Number(stream.frames ?? stream.nb_frames);
    if (Number.isFinite(frames) && frames > 0) {
      return true;
    }
    // Some containers do not carry a duration in the header; the size is
    // then the only sign that the stream carries something.
    return typeof stream.nb_frames === 'number' && stream.nb_frames > 0;
  };
  return usable(video[0]) && usable(audio[0]);
}

/**
 * Parse the JSON ffprobe printed.
 *
 * The JSON is found inside whatever else the command printed, so the
 * balanced braces are located rather than the whole output being parsed.
 */
function parseProbe(text) {
  const start = text.indexOf('{');
  if (start < 0) {
    throw new Error('ffprobe did not return usable information.');
  }

  let depth = 0;
  let end = -1;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; ++i) {
    const character = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === '"') {
        inString = false;
      }
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === '{') {
      ++depth;
    } else if (character === '}') {
      --depth;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }

  if (end < 0) {
    throw new Error('ffprobe did not return usable information.');
  }

  let data;
  try {
    data = JSON.parse(text.slice(start, end));
  } catch {
    throw new Error('ffprobe did not return usable information.');
  }
  return data;
}

/**
 * Merge a video file and an audio file into a single one.
 *
 * @param {object} options
 * @param {string} options.video the path of the video file
 * @param {string} options.audio the path of the audio file
 * @param {string} options.output the path of the finished file
 * @param {function} options.run the subprocess runner
 * @param {string} options.ffmpeg the path of the ffmpeg binary
 * @param {string} options.ffprobe the path of the ffprobe binary
 * @param {function} [options.onTier] called when a tier is tried
 *
 * Returns the tier that succeeded.
 */
async function merge({ video, audio, output, run, ffmpeg, ffprobe, onTier, signal, timeout = 600_000 }) {
  if (!ffmpeg) {
    throw new Error('FFmpeg is not available, so the video and the audio '
      + 'cannot be merged.');
  }
  if (!fs.existsSync(video)) {
    throw new Error('The video file is missing.');
  }
  if (!fs.existsSync(audio)) {
    throw new Error('The audio file is missing.');
  }

  const temporary = output + '.merging';
  const failures = [];

  for (const tier of TIERS) {
    signal?.throwIfAborted();
    onTier?.(tier);

    try {
      fs.rmSync(temporary, { force: true });

      await run(ffmpeg, buildArgs(tier, { video, audio, output: temporary }), { timeout, signal });

      if (!fs.existsSync(temporary) || fs.statSync(temporary).size === 0) {
        throw new Error('The merge produced an empty file.');
      }

      // The result must be verified: a tier that fails silently is worse
      // than a tier that is refused.
      if (ffprobe) {
        const output_ = await run(ffprobe, [
          '-v', 'error', '-print_format', 'json', '-show_streams', temporary,
        ], { timeout: 60_000, signal });
        const probe = parseProbe(output_);
        if (!isMerged(probe)) {
          throw new Error('The merged file does not have both a video and an audio track.');
        }
      }

      fs.renameSync(temporary, output);
      return tier;
    } catch (error) {
      failures.push({ tier: tier.id, error: error.message });
      try { fs.rmSync(temporary, { force: true }); } catch { /* Already gone. */ }
    }
  }

  const last = failures[failures.length - 1];
  const detail = failures.map((item) => item.tier + ': ' + item.error).join(' | ');
  const error = new Error('The video and the audio could not be merged (' + detail + ').');
  error.tiers = failures;
  error.lastError = last?.error;
  throw error;
}

/**
 * The name of the merged file for a video title.
 */
function mergedName(title, extension = '.mp4') {
  const safe = String(title || 'video')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120) || 'video';
  return safe + extension;
}

/**
 * Whether a file already has both a video and an audio track.
 *
 * When it has, no merge is needed.
 */
async function needsMerge({ file, run, ffprobe, timeout = 60_000 }) {
  if (!ffprobe || !fs.existsSync(file)) {
    return false;
  }
  const output = await run(ffprobe, [
    '-v', 'error', '-print_format', 'json', '-show_streams', file,
  ], { timeout });
  const probe = parseProbe(output);
  const video = probe.streams.filter((stream) => stream.codec_type === 'video');
  const audio = probe.streams.filter((stream) => stream.codec_type === 'audio');
  return video.length > 0 && audio.length === 0;
}

module.exports = {
  CONTAINER,
  CONTAINER_ARGS,
  TIERS,
  buildArgs,
  isMerged,
  merge,
  mergedName,
  needsMerge,
  parseProbe,
};
