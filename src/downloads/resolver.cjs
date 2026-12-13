'use strict';

const path = require('node:path');

/**
 * OmniCast media resolution.
 *
 * The heavy lifting is done by yt-dlp (Unlicense), which is bundled with the
 * app when it is available. It is called as a subprocess, never linked in, so
 * a build without it still works: the resolver then only handles the direct
 * media URLs.
 *
 * The module has two jobs:
 *
 *   1. turn a pasted URL into a list of formats the user can pick from;
 *   2. pick the best format automatically ("the highest resolution"), and the
 *      best audio-only track, so the two can be merged into a single file.
 *
 * The design follows the pattern used by the reference download managers
 * (a height dedupe, so the picker shows one entry per resolution, and a
 * separate audio-only pick). None of their code is used: they are all under
 * GPL-3.0 or PolyForm Noncommercial, which cannot be shipped here.
 */

/**
 * The video codecs, from the best to the worst.
 *
 * The order matters when two formats share the same resolution: the better
 * codec is preferred.
 */
const VIDEO_CODEC_RANK = ['av01', 'vp9', 'h264', 'hevc'];

/**
 * The extensions that mean "this URL is already a media file".
 *
 * A direct media URL does not need yt-dlp at all: it is downloaded as it is.
 */
const DIRECT_EXTENSIONS = new Set([
  '.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.flv', '.ts', '.m3u8',
  '.mp3', '.m4a', '.aac', '.opus', '.ogg', '.wav', '.flac',
]);

/**
 * Whether the URL points straight at a media file.
 */
function isDirectMediaUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  // A query string often carries the real name ("?file=clip.mp4"), so it is
  // checked too.
  const candidates = [parsed.pathname, parsed.searchParams.get('file') || ''];
  return candidates.some((value) => DIRECT_EXTENSIONS.has(path.extname(value).toLowerCase()));
}

/**
 * The human readable size of a number of bytes.
 */
function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    ++unit;
  }
  return (value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)) + ' ' + units[unit];
}

/**
 * The rank of a video codec. Higher is better. Unknown codecs rank 0.
 */
function codecRank(vcodec) {
  if (typeof vcodec !== 'string') {
    return 0;
  }
  const name = vcodec.toLowerCase();
  if (name === 'none') {
    return 0;
  }
  const index = VIDEO_CODEC_RANK.indexOf(name);
  return index === -1 ? 0 : VIDEO_CODEC_RANK.length - index;
}

/**
 * Whether a format carries a video stream.
 */
function hasVideo(format) {
  return typeof format?.vcodec === 'string' && format.vcodec !== 'none';
}

/**
 * Whether a format carries an audio stream.
 */
function hasAudio(format) {
  return typeof format?.acodec === 'string' && format.acodec !== 'none';
}

/**
 * The size of a format, when yt-dlp could tell it.
 */
function formatSize(format) {
  const size = format?.filesize ?? format?.filesize_approx;
  return Number.isFinite(size) && size > 0 ? size : 0;
}

/**
 * Build the label of a format, as shown in the picker.
 */
function formatLabel(format) {
  const parts = [];
  if (Number.isFinite(format?.height) && format.height > 0) {
    parts.push(format.height + 'p');
  } else if (Number.isFinite(format?.width) && format.width > 0) {
    parts.push(format.width + 'w');
  }
  if (Number.isFinite(format?.fps) && format.fps > 0) {
    parts.push(Math.round(format.fps) + ' fps');
  }
  if (format?.ext) {
    parts.push(format.ext);
  }
  const size = formatSize(format);
  if (size) {
    parts.push(formatBytes(size));
  }
  return parts.join(' · ') || format?.format_id || 'unknown';
}

/**
 * Turn a yt-dlp format entry into the shape the app uses.
 */
function normalizeFormat(format) {
  // Some HLS media playlists omit CODECS entirely. Preserve explicit absent tracks.
  if (format?.url && format.vcodec == null && format.acodec == null) {
    const audio = ['m4a', 'mp3', 'aac', 'opus', 'ogg', 'flac', 'wav'].includes(format.ext);
    format = { ...format, vcodec: audio ? 'none' : 'unknown', acodec: 'unknown' };
  }
  const height = Number.isFinite(format?.height) ? format.height : 0;
  const width = Number.isFinite(format?.width) ? format.width : 0;
  return {
    id: String(format?.format_id ?? ''),
    ext: String(format?.ext ?? ''),
    height,
    width,
    fps: Number.isFinite(format?.fps) ? format.fps : 0,
    vcodec: String(format?.vcodec ?? 'none'),
    acodec: String(format?.acodec ?? 'none'),
    tbr: Number.isFinite(format?.tbr) ? format.tbr : 0,
    abr: Number.isFinite(format?.abr) ? format.abr : 0,
    size: formatSize(format),
    // The address of the media itself. yt-dlp gives it for most formats, but
    // for the ones that need a fresh signature it gives it only when it is
    // asked for it separately, so this can be empty.
    url: typeof format?.url === 'string' ? format.url : '',
    // Whether the format needs an audio track of its own.
    videoOnly: hasVideo(format) && !hasAudio(format),
    // Whether the format is audio only.
    audioOnly: !hasVideo(format) && hasAudio(format),
    label: formatLabel(format),
  };
}

/**
 * Deduplicate the formats by height, keeping the best one at each height.
 *
 * Without this the picker shows twenty entries for the same 1080p, because
 * yt-dlp lists every container, every bitrate and every audio configuration
 * separately.
 */
function dedupeByHeight(formats) {
  const byHeight = new Map();

  for (const format of formats) {
    if (!hasVideo(format)) {
      continue;
    }
    const key = format.height > 0 ? format.height : (format.width || 0);
    const current = byHeight.get(key);
    if (!current || isBetterFormat(format, current)) {
      byHeight.set(key, format);
    }
  }

  return [...byHeight.values()];
}

/**
 * Whether a format is better than another one.
 *
 * The comparison is by resolution first, then by frame rate, then by codec
 * quality, then by bit rate.
 */
function isBetterFormat(candidate, current) {
  if (candidate.height !== current.height) {
    return candidate.height > current.height;
  }
  if (candidate.fps !== current.fps) {
    return candidate.fps > current.fps;
  }
  const candidateRank = codecRank(candidate.vcodec);
  const currentRank = codecRank(current.vcodec);
  if (candidateRank !== currentRank) {
    return candidateRank > currentRank;
  }
  if (candidate.tbr !== current.tbr) {
    return candidate.tbr > current.tbr;
  }
  return (candidate.size || 0) > (current.size || 0);
}

/**
 * The best audio-only track: the one with the highest bit rate.
 */
function bestAudioFormat(formats) {
  let best = null;
  for (const format of formats) {
    if (!format.audioOnly) {
      continue;
    }
    if (!best || format.abr > best.abr
        || (format.abr === best.abr && (format.size || 0) > (best.size || 0))) {
      best = format;
    }
  }
  return best;
}

/**
 * The best video format: the highest resolution, then the best codec.
 */
function bestVideoFormat(formats) {
  let best = null;
  for (const format of formats) {
    if (!hasVideo(format)) {
      continue;
    }
    if (!best || isBetterFormat(format, best)) {
      best = format;
    }
  }
  return best;
}

/**
 * The suggested download: the best video, plus the best audio track when the
 * video has none of its own.
 */
function suggestFormats(formats) {
  const video = bestVideoFormat(formats);
  const audio = bestAudioFormat(formats);
  return {
    video: video ? video.id : null,
    // The audio track is offered on its own, so the user can pick it. It is
    // only *needed* when the chosen video has no sound of its own.
    audio: audio ? audio.id : null,
    needsMerge: Boolean(video && video.acodec === 'none' && audio),
  };
}

/**
 * Parse the JSON yt-dlp printed.
 */
function parseInfoJson(text) {
  // The output of yt-dlp is the JSON document, but a warning printed on the
  // standard error can end up in front of it. The document is found by
  // looking for the first brace, and the matching last one, so the noise
  // around it is ignored.
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) {
    throw new Error('yt-dlp did not return usable information about this URL.');
  }
  let data;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('yt-dlp did not return usable information about this URL.');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('yt-dlp did not return usable information about this URL.');
  }
  return data;
}

/**
 * The list of formats, deduplicated and sorted for the picker.
 */
function buildFormatList(info) {
  const raw = Array.isArray(info?.formats) ? info.formats : [];
  const normalized = raw.filter(format => !format.has_drm).map(normalizeFormat).filter((format) => format.id);

  // The videos are deduplicated by height, so one entry per resolution.
  const videos = dedupeByHeight(normalized)
    .sort((a, b) => b.height - a.height || b.fps - a.fps);

  // The audio-only tracks are listed separately, the best one first.
  const audios = normalized
    .filter((format) => format.audioOnly)
    .sort((a, b) => b.abr - a.abr || (b.size || 0) - (a.size || 0));

  return { videos, audios, all: normalized };
}

/**
 * Resolve a URL into the formats it offers.
 *
 * @param {object} options
 * @param {string} options.url the URL to resolve
 * @param {function} options.run the subprocess runner
 * @param {string} options.ytDlp the path of the yt-dlp binary
 * @param {number} [options.timeout] the timeout of the subprocess
 *
 * Returns an object with the title, the thumbnail, the formats and the
 * suggested pick.
 */
async function resolve(url, { run, ytDlp, timeout = 60_000, signal }) {
  if (typeof url !== 'string' || !url.trim()) {
    throw new Error('Paste the URL of the video first.');
  }
  const target = url.trim();

  if (!/^https?:\/\//i.test(target)) {
    throw new Error('The URL must start with http:// or https://');
  }

  const address = new URL(target);
  const filename = [address.pathname, address.searchParams.get('file') || '']
    .map(value => path.basename(value)).find(name => DIRECT_EXTENSIONS.has(path.extname(name).toLowerCase()));
  if (filename && path.extname(filename).toLowerCase() !== '.m3u8') {
    return {
      url: target, title: filename, thumbnail: '', videos: [], audios: [], direct: true,
      suggested: { video: null, audio: null, needsMerge: false },
    };
  }
  if (!ytDlp) throw new Error('yt-dlp is not available in this build, so only a direct media file can be downloaded.');

  const output = await run(ytDlp, [
    '--ignore-config', '--no-playlist', '--playlist-items', '1', '--dump-single-json', '--no-warnings', '--no-progress',
    '--socket-timeout', '20', '--retries', '3', target,
  ], { timeout, stdoutOnly: true, signal });

  const result = parseInfoJson(output);
  const info = result.entries?.[0] || result;
  const { videos, audios } = buildFormatList(info);

  if (!videos.length && !audios.length) {
    throw new Error('No usable format was found for this URL.');
  }

  const suggestion = suggestFormats([...videos, ...audios]);

  return {
    url: target,
    title: String(info.title || info.id || 'Download'),
    thumbnail: String(info.thumbnail || ''),
    duration: Number.isFinite(info.duration) ? info.duration : 0,
    videos,
    audios,
    direct: false,
    suggested: suggestion,
  };
}

/**
 * The direct media URL of a format, for a format that already has one.
 */
function directUrl(format) {
  return format?.url && typeof format.url === 'string' ? format.url : '';
}

/**
 * The address of a format's media.
 *
 * Most formats carry their address in the list that yt-dlp returned, but the
 * ones whose signature has to be renewed do not: the address is only given
 * when it is asked for on its own. So the address is fetched when the format
 * does not have one.
 */
async function mediaUrl(url, formatId, { run, ytDlp, timeout = 60_000 } = {}) {
  if (!ytDlp) {
    throw new Error('yt-dlp is not available in this build.');
  }
  const output = await run(ytDlp, [
    '--no-playlist', '--no-warnings', '--no-progress', '--get-url',
    '--format', formatId, url,
  ], { timeout });

  // The output is the address, one per line. A warning can be printed as
  // well, so only the lines that are addresses are kept.
  const addresses = output.split('\n').map((line) => line.trim())
    .filter((line) => /^https?:\/\//i.test(line));
  if (!addresses.length) {
    throw new Error('The address of the media could not be obtained.');
  }
  return addresses[0];
}

module.exports = {
  DIRECT_EXTENSIONS,
  VIDEO_CODEC_RANK,
  bestAudioFormat,
  bestVideoFormat,
  buildFormatList,
  codecRank,
  dedupeByHeight,
  directUrl,
  formatLabel,
  formatSize,
  mediaUrl,
  hasAudio,
  hasVideo,
  isBetterFormat,
  isDirectMediaUrl,
  normalizeFormat,
  resolve,
  suggestFormats,
};
