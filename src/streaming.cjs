'use strict';

/**
 * OmniCast live streaming.
 *
 * The heavy lifting happens in the native client (the RTMP/WHIP streamer in
 * the OmniCast scrcpy patch), so this module only builds the arguments and
 * keeps the stream settings.
 *
 * The stream key never appears in the process list: it is read from the
 * OMNICAST_STREAM_KEY environment variable and passed to the child process
 * through the environment, not through the command line.
 *
 * How the key reaches the destination
 * ------------------------------------
 *
 * The native side appends the key to the URL: after a slash when the URL has
 * no query string, and after an ampersand when it has one. That gives three
 * shapes of credential, and every platform uses one of them:
 *
 *   - "key"        the key is a path segment. YouTube, Twitch, Kick, TikTok,
 *                  Restream, Streamlabs and Trovo all want this.
 *   - "queryKey"   the key is a query parameter. Facebook's Live Producer
 *                  hands out a URL that already carries "?ds=1&a=...", and
 *                  the key has to join the query string.
 *   - "urlSecret"  there is no separate key: the secret is already inside the
 *                  URL. Cloudflare Stream's WHIP endpoint is such a URL.
 *
 * A fourth shape, a bearer token sent as an "Authorization" header, is not
 * offered, because the native client opens the destination with avio_open and
 * sends no custom headers. A platform that only takes a bearer token cannot
 * be reached from here.
 */

/**
 * The formats the native muxer accepts.
 */
const FORMATS = ['flv', 'whip', 'mpegts', 'hls', 'srt'];

/**
 * The ways a platform takes its credential.
 */
const CREDENTIALS = ['key', 'queryKey', 'urlSecret'];

/**
 * The platform presets.
 *
 * Each entry gives the ingest URL of the platform, the label shown in the
 * interface, and how the credential is carried. The key is appended to the URL
 * by the native side.
 *
 * The "servers" list holds the alternate ingest servers of the platform, so a
 * user whose network cannot reach the primary one has somewhere to go. The
 * first entry is the primary.
 */
const PLATFORMS = [
  {
    id: 'youtube',
    label: 'YouTube',
    url: 'rtmp://a.rtmp.youtube.com/live2',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Primary', url: 'rtmp://a.rtmp.youtube.com/live2' },
      { label: 'Backup', url: 'rtmp://b.rtmp.youtube.com/live2' },
    ],
    note: 'Create a live stream in YouTube Studio, then paste the stream key.',
  },
  {
    id: 'twitch',
    label: 'Twitch',
    url: 'rtmp://ingest.global-contribute.live-video.net/app',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Global', url: 'rtmp://ingest.global-contribute.live-video.net/app' },
      { label: 'Frankfurt', url: 'rtmp://eu-central-fra-1.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'Amsterdam', url: 'rtmp://eu-west-ams-2.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'London', url: 'rtmp://eu-west-lon-2.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'Stockholm', url: 'rtmp://eu-north-sto-1.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'Paris', url: 'rtmp://eu-west-par-2.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'Warsaw', url: 'rtmp://eu-central-waw-1.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'Madrid', url: 'rtmp://eu-west-mad-2.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'New York', url: 'rtmp://us-east-nyc-1.livedeps.mm2dctv.akamaized.net/app' },
      { label: 'Los Angeles', url: 'rtmp://us-west-lax-1.livedeps.mm2dctv.akamaized.net/app' },
    ],
    note: 'Use the stream key from Twitch. Pick a server closer to you if the default one is slow.',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    url: 'rtmp://rtmp-api.facebook.com:80/rtmp',
    format: 'flv',
    credential: 'queryKey',
    servers: [
      { label: 'Primary', url: 'rtmp://rtmp-api.facebook.com:80/rtmp' },
    ],
    note: 'Use the persistent RTMP URL and the stream key from Live Producer. The key goes in the query string.',
  },
  {
    id: 'kick',
    label: 'Kick',
    url: 'rtmp://live.kick.com:443/app',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Default', url: 'rtmp://live.kick.com:443/app' },
      { label: 'Alternative', url: 'rtmp://live.kick.com:443/app' },
    ],
    note: 'Use the server URL and the stream key from Kick.',
  },
  {
    id: 'tiktok',
    label: 'TikTok LIVE',
    url: 'rtmp://publish.tiktoklive.com/app',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Default', url: 'rtmp://publish.tiktoklive.com/app' },
    ],
    note: 'Copy the server URL and the stream key from the TikTok LIVE Studio setup.',
  },
  {
    id: 'restream',
    label: 'Restream',
    url: 'rtmp://live.restream.io/live',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Default', url: 'rtmp://live.restream.io/live' },
    ],
    note: 'Use the server URL and the stream key from the Restream encoder setup.',
  },
  {
    id: 'streamlabs',
    label: 'Streamlabs',
    url: 'rtmp://ingest.streamlabs.com/app',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Default', url: 'rtmp://ingest.streamlabs.com/app' },
    ],
    note: 'Use the server URL and the stream key from the Streamlabs encoder settings.',
  },
  {
    id: 'trovo',
    label: 'Trovo',
    url: 'rtmp://ingest-global.trovo.live/app',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Global', url: 'rtmp://ingest-global.trovo.live/app' },
      { label: 'Hong Kong', url: 'rtmp://ingest-hkg.trovo.live/app' },
      { label: 'Singapore', url: 'rtmp://ingest-sg.trovo.live/app' },
      { label: 'Frankfurt', url: 'rtmp://ingest-fra.trovo.live/app' },
    ],
    note: 'Use the server URL and the stream key from the Trovo live studio.',
  },
  {
    id: 'x',
    label: 'X (Twitter)',
    url: 'rtmp://live.pscp.twimg.com/stream',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Default', url: 'rtmp://live.pscp.twimg.com/stream' },
    ],
    note: 'Use the streaming server URL and the stream key from the X media studio.',
  },
  {
    id: 'vimeo',
    label: 'Vimeo',
    url: 'rtmp://live.vimeo.com/app',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Default', url: 'rtmp://live.vimeo.com/app' },
    ],
    note: 'Use the stream URL and the stream key from the Vimeo live event.',
  },
  { id: 'linkedin', label: 'LinkedIn Live', url: '', format: 'flv', credential: 'key', servers: [],
    note: 'Copy the event URL and stream key from Manage streams in LinkedIn Live Studio.' },
  {
    id: 'cloudflare',
    label: 'Cloudflare Stream (WHIP)',
    url: '',
    format: 'whip',
    credential: 'urlSecret',
    servers: [
      { label: 'Default', url: '' },
    ],
    note: 'Paste the whole WHIP endpoint URL. It already carries the secret, so there is no separate stream key.',
  },
  {
    id: 'custom',
    label: 'Custom RTMP or WHIP',
    url: '',
    format: 'flv',
    credential: 'key',
    servers: [
      { label: 'Default', url: '' },
    ],
    note: 'Paste any RTMP or WHIP URL, and the stream key if the site wants one.',
  },
];

/**
 * Look up a platform by its id.
 */
function findPlatform(id) {
  return PLATFORMS.find((platform) => platform.id === id) || null;
}

/**
 * The custom sites the user saved.
 *
 * A custom site is a destination of its own: its own name, its own URL and
 * its own container format. The key is not part of it, because the key is
 * never written to disk.
 */
function defaultCustomSites() {
  return [];
}

/**
 * The default stream settings.
 */
function defaultStreamSettings() {
  return {
    // The platform id, or 'custom'.
    platform: 'youtube',
    // The destination URL. It is overwritten by the platform preset unless
    // the platform is 'custom'.
    url: '',
    // The stream key. It is never stored: it comes from the environment.
    key: '',
    // Whether the video stream is enabled.
    video: true,
    // Whether the audio stream is enabled.
    audio: true,
    // The number of CPU threads the stream may use. 0 means all the cores.
    threads: 0,
    // The output container format. Empty means "guess it from the URL".
    format: '',
    // The target bit rate, in Mbit/s. It is only used when a re-encode is
    // unavoidable (the normal path is a remux that keeps the device's own
    // bit rate).
    bitRate: '8',
    // The saved custom sites.
    customSites: defaultCustomSites(),
  };
}

/**
 * Normalise a saved custom site.
 *
 * A site without a name or without a URL is not a site, so it is dropped.
 * The format falls back to the one that matches the URL, because that is
 * what the native side would pick anyway.
 */
function normalizeCustomSite(site = {}) {
  const url = typeof site.url === 'string' ? site.url.trim() : '';
  const name = typeof site.name === 'string' ? site.name.trim() : '';
  if (!url || !name) return null;
  const format = FORMATS.includes(String(site.format)) ? String(site.format) : guessFormat(url);
  return { name, url, format };
}

/**
 * Normalise the list of custom sites.
 *
 * A site that is not usable is dropped, and a repeated name is dropped too,
 * because the name is how the site is picked.
 */
function normalizeCustomSites(sites) {
  if (!Array.isArray(sites)) return defaultCustomSites();
  const seen = new Set();
  const kept = [];
  for (const site of sites) {
    const normalized = normalizeCustomSite(site);
    if (!normalized) continue;
    const key = normalized.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(normalized);
  }
  return kept;
}

/**
 * The container format a URL implies.
 *
 * This is the same guess the native side makes, so a custom site that does
 * not say which format it wants still gets the right one.
 */
function guessFormat(url) {
  const text = String(url || '');
  if (/^rtmps?:\/\//i.test(text)) return 'flv';
  if (text.includes('/whip')) return 'whip';
  if (text.includes('.m3u8')) return 'hls';
  if (/^srt:\/\//i.test(text) || text.includes('.srt')) return 'srt';
  return 'mpegts';
}

/**
 * Normalise the stream settings.
 *
 * Unknown values fall back to the defaults, so a corrupted preference file
 * cannot break the streaming.
 */
function normalizeStreamSettings(settings = {}) {
  const base = defaultStreamSettings();

  const platform = PLATFORMS.some((item) => item.id === settings.platform)
    ? settings.platform
    : base.platform;

  const preset = findPlatform(platform);
  const format = FORMATS.includes(String(settings.format))
    ? String(settings.format)
    : (platform === 'custom' && settings.url ? guessFormat(settings.url) : preset ? preset.format : base.format);

  const threads = Number.parseInt(settings.threads, 10);

  return {
    platform,
    url: typeof settings.url === 'string' ? settings.url : base.url,
    key: typeof settings.key === 'string' ? settings.key : base.key,
    video: typeof settings.video === 'boolean' ? settings.video : base.video,
    audio: typeof settings.audio === 'boolean' ? settings.audio : base.audio,
    autoRetry: settings.autoRetry === true,
    localCopy: settings.localCopy === true,
    threads: Number.isInteger(threads) && threads >= 0 && threads <= 64
      ? threads
      : base.threads,
    format,
    bitRate: typeof settings.bitRate === 'string' ? settings.bitRate
      : base.bitRate,
    customSites: normalizeCustomSites(settings.customSites),
  };
}

/**
 * The destination URL of the stream.
 *
 * For a known platform the preset URL is used, unless the user overrode it.
 */
function streamUrl(settings) {
  const normalized = normalizeStreamSettings(settings);
  if (normalized.url.trim()) {
    return normalized.url.trim();
  }

  const preset = findPlatform(normalized.platform);
  return preset ? preset.url : '';
}

/**
 * How the credential of the platform is carried.
 *
 * A platform that is not known takes the key as a path segment, which is
 * what most RTMP services want.
 */
function credentialFor(settings) {
  const normalized = normalizeStreamSettings(settings);
  const preset = findPlatform(normalized.platform);
  if (!preset) return 'key';
  return CREDENTIALS.includes(preset.credential) ? preset.credential : 'key';
}

/**
 * The environment of the child process.
 *
 * The stream key is passed here, so it never appears in the process list.
 */
function streamEnvironment(settings, baseEnv = process.env) {
  const normalized = normalizeStreamSettings(settings);
  const env = { ...baseEnv, OMNICAST_STREAM_URL: streamUrl(normalized) };

  const key = normalized.key.trim();
  if (key) {
    env.OMNICAST_STREAM_KEY = key;
  } else {
    delete env.OMNICAST_STREAM_KEY;
  }

  return env;
}

/**
 * The native arguments for the stream.
 *
 * The key is deliberately absent: it travels through the environment.
 */
function streamArguments(settings) {
  const normalized = normalizeStreamSettings(settings);
  const url = streamUrl(normalized);

  if (!url) {
    throw new Error('No stream destination URL.');
  }

  const args = ['--stream=@env'];

  if (!normalized.video) {
    args.push('--no-video');
  }
  if (!normalized.audio) {
    args.push('--no-audio');
  }
  if (normalized.threads > 0) {
    args.push(`--stream-threads=${normalized.threads}`);
  }
  if (normalized.format) {
    args.push(`--stream-format=${normalized.format}`);
  }

  return args;
}

/**
 * Whether the settings describe a usable stream.
 *
 * A destination URL on its own is not enough. The key is the credential the
 * destination asks for, so a platform whose key is empty cannot be streamed
 * to, and the mirror must not be told to try.
 *
 * This matters because a native client that has no stream support refuses
 * the whole command line when it is given the stream option. So a stream
 * that is not really configured stops the mirror from opening at all, which
 * looks like a dropped connection rather than a setting that is off.
 */
function canStream(settings) {
  const normalized = normalizeStreamSettings(settings);
  if (!normalized.video && !normalized.audio) {
    return false;
  }
  if (!streamUrl(normalized)) {
    return false;
  }
  let dest;
  try { dest = new URL(streamUrl(normalized)); } catch { return false; }
  if (!['rtmp:', 'rtmps:', 'https:', 'http:', 'udp:', 'srt:'].includes(dest.protocol)) return false;
  if (normalized.platform === 'cloudflare') return dest.protocol === 'https:';
  if (normalized.platform === 'custom' && ['udp:', 'srt:'].includes(dest.protocol)) return true;
  return Boolean(normalized.key.trim());
}

module.exports = {
  CREDENTIALS,
  FORMATS,
  PLATFORMS,
  canStream,
  credentialFor,
  defaultCustomSites,
  defaultStreamSettings,
  findPlatform,
  guessFormat,
  normalizeCustomSite,
  normalizeCustomSites,
  normalizeStreamSettings,
  streamArguments,
  streamEnvironment,
  streamUrl,
};
