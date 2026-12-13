'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  CREDENTIALS,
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
} = require('../src/streaming.cjs');

test('the major platforms are all present', () => {
  const ids = PLATFORMS.map((platform) => platform.id);
  for (const id of ['youtube', 'twitch', 'facebook', 'kick', 'cloudflare', 'custom']) {
    assert.ok(ids.includes(id), 'the ' + id + ' preset is missing');
  }
});

test('the other streaming services are present too', () => {
  const ids = PLATFORMS.map((platform) => platform.id);
  for (const id of ['tiktok', 'restream', 'streamlabs', 'trovo', 'x', 'vimeo']) {
    assert.ok(ids.includes(id), 'the ' + id + ' preset is missing');
  }
});

test('every platform preset has a label and a note', () => {
  for (const platform of PLATFORMS) {
    assert.ok(platform.label, 'a platform has no label');
    assert.ok(platform.note, 'the ' + platform.id + ' preset has no note');
  }
});

test('the RTMP platforms use the flv container and Cloudflare uses whip', () => {
  assert.equal(findPlatform('youtube').format, 'flv');
  assert.equal(findPlatform('twitch').format, 'flv');
  assert.equal(findPlatform('facebook').format, 'flv');
  assert.equal(findPlatform('kick').format, 'flv');
  assert.equal(findPlatform('cloudflare').format, 'whip');
});

test('a platform preset gives the ingest URL of the platform', () => {
  assert.equal(streamUrl({ platform: 'youtube' }), 'rtmp://a.rtmp.youtube.com/live2');
  assert.equal(streamUrl({ platform: 'twitch' }), 'rtmp://ingest.global-contribute.live-video.net/app');
  assert.equal(streamUrl({ platform: 'kick' }), 'rtmp://live.kick.com:443/app');
  assert.equal(streamUrl({ platform: 'facebook' }), 'rtmp://rtmp-api.facebook.com:80/rtmp');
  assert.equal(streamUrl({ platform: 'tiktok' }), 'rtmp://publish.tiktoklive.com/app');
  assert.equal(streamUrl({ platform: 'restream' }), 'rtmp://live.restream.io/live');
  assert.equal(streamUrl({ platform: 'streamlabs' }), 'rtmp://ingest.streamlabs.com/app');
  assert.equal(streamUrl({ platform: 'trovo' }), 'rtmp://ingest-global.trovo.live/app');
  assert.equal(streamUrl({ platform: 'x' }), 'rtmp://live.pscp.twimg.com/stream');
  assert.equal(streamUrl({ platform: 'vimeo' }), 'rtmp://live.vimeo.com/app');
});

test('every ingest URL is an RTMP or a WHIP URL', () => {
  // The native side opens the destination with avio, so the URL has to be
  // one the muxer understands.
  for (const platform of PLATFORMS) {
    if (!platform.url) continue;
    assert.ok(/^(rtmp|rtmps|https):\/\//.test(platform.url),
      'the ' + platform.id + ' preset has an odd URL: ' + platform.url);
  }
});

test('the platforms that have more than one ingest server list them', () => {
  for (const platform of PLATFORMS) {
    const servers = platform.servers || [];
    for (const server of servers) {
      assert.ok(server.label, 'a server of ' + platform.id + ' has no label');
      assert.equal(typeof server.url, 'string',
        'a server of ' + platform.id + ' has no URL');
    }
  }
  assert.ok(findPlatform('twitch').servers.length > 1, 'Twitch has only one server');
  assert.ok(findPlatform('youtube').servers.length > 1, 'YouTube has only one server');
  assert.ok(findPlatform('trovo').servers.length > 1, 'Trovo has only one server');
});

test('a platform that takes a pasted URL has no preset of its own', () => {
  // Cloudflare and the custom site take their URL from the user, so there is
  // nothing to preset and no server to pick.
  for (const id of ['cloudflare', 'custom']) {
    const platform = findPlatform(id);
    assert.equal(platform.url, '', 'the ' + id + ' preset has a URL of its own');
    assert.equal(platform.servers.filter((server) => server.url).length, 0,
      'the ' + id + ' preset has an ingest server');
  }
});

test('the first server of a platform is the one the preset holds', () => {
  // The picker and the preset must agree, or the page would show a server
  // the module does not use.
  for (const platform of PLATFORMS) {
    const servers = (platform.servers || []).filter((server) => server.url);
    if (!servers.length) continue;
    assert.equal(servers[0].url, platform.url,
      'the first server of ' + platform.id + ' is not the preset URL');
  }
});

test('every platform carries a credential shape the module knows', () => {
  for (const platform of PLATFORMS) {
    assert.ok(CREDENTIALS.includes(platform.credential),
      'the ' + platform.id + ' preset has an unknown credential shape');
  }
});

test('Facebook takes its key in the query string', () => {
  // Live Producer hands out a URL that already carries a query string, and
  // the key has to join it rather than the path.
  assert.equal(credentialFor({ platform: 'facebook' }), 'queryKey');
  assert.equal(credentialFor({ platform: 'youtube' }), 'key');
});

test('Cloudflare takes the whole URL and no separate key', () => {
  // The WHIP endpoint already carries the secret, so asking for a stream key
  // would break the stream.
  assert.equal(credentialFor({ platform: 'cloudflare' }), 'urlSecret');
  assert.match(findPlatform('cloudflare').note, /already carries the secret/i);
});

test('the format is guessed from the URL', () => {
  assert.equal(guessFormat('rtmp://a.b/live'), 'flv');
  assert.equal(guessFormat('rtmps://a.b/live'), 'flv');
  assert.equal(guessFormat('https://a.b/whip/x'), 'whip');
  assert.equal(guessFormat('https://a.b/out.m3u8'), 'hls');
  assert.equal(guessFormat('https://a.b/out.srt'), 'srt');
  assert.equal(guessFormat('https://a.b/out'), 'mpegts');
});

test('a custom URL overrides the preset', () => {
  const settings = { platform: 'youtube', url: 'rtmp://example.test/live' };
  assert.equal(streamUrl(settings), 'rtmp://example.test/live');
});

test('an unknown platform falls back to the default', () => {
  const settings = normalizeStreamSettings({ platform: 'nowhere' });
  assert.equal(settings.platform, 'youtube');
});

test('an unknown format falls back to the preset format', () => {
  const settings = normalizeStreamSettings({ platform: 'youtube', format: 'nonsense' });
  assert.equal(settings.format, 'flv');
});

test('the thread count is clamped to a sane range', () => {
  assert.equal(normalizeStreamSettings({ threads: 4 }).threads, 4);
  assert.equal(normalizeStreamSettings({ threads: 0 }).threads, 0);
  assert.equal(normalizeStreamSettings({ threads: -3 }).threads, 0);
  assert.equal(normalizeStreamSettings({ threads: 999 }).threads, 0);
  assert.equal(normalizeStreamSettings({ threads: 'lots' }).threads, 0);
});

test('the default settings are usable', () => {
  const settings = defaultStreamSettings();
  assert.equal(settings.platform, 'youtube');
  assert.equal(settings.video, true);
  assert.equal(settings.audio, true);
  assert.equal(settings.threads, 0);
});

test('a stream without a destination cannot be started', () => {
  assert.equal(canStream({ platform: 'custom', url: '', key: 'abc' }), false);
  assert.equal(canStream({ platform: 'custom', url: 'rtmp://a.b/live', key: 'abc' }), true);
});

test('a stream without a key cannot be started', () => {
  // The key is the credential the destination asks for, so a destination on
  // its own is not a stream. Telling the mirror to stream without one makes
  // the client refuse the whole command line, and the mirror never opens —
  // which looks like a dropped connection rather than a setting that is off.
  assert.equal(canStream({ platform: 'custom', url: 'rtmp://a.b/live', key: '' }), false);
  assert.equal(canStream({ platform: 'custom', url: 'rtmp://a.b/live', key: '   ' }), false);
  assert.equal(canStream({ platform: 'youtube', key: '' }), false);
  assert.equal(canStream({ platform: 'youtube', key: 'abc' }), true);
});

test('a stream without video and without audio cannot be started', () => {
  assert.equal(canStream({ platform: 'custom', url: 'rtmp://a.b/live', video: false, audio: false }), false);
});

test('the native arguments carry the destination and the format', () => {
  const args = streamArguments({ platform: 'youtube' });
  assert.ok(args.includes('--stream=rtmp://a.rtmp.youtube.com/live2'));
  assert.ok(args.includes('--stream-format=flv'));
});

test('the native arguments never carry the stream key', () => {
  const args = streamArguments({ platform: 'youtube', key: 'super-secret' });
  assert.ok(!args.some((arg) => arg.includes('super-secret')), 'the key leaked into the arguments');
});

test('the stream key travels through the environment instead', () => {
  const env = streamEnvironment({ platform: 'youtube', key: 'super-secret' }, { PATH: '/bin' });
  assert.equal(env.OMNICAST_STREAM_KEY, 'super-secret');
  assert.equal(env.PATH, '/bin');
});

test('an empty stream key removes the variable from the environment', () => {
  const env = streamEnvironment({ platform: 'youtube', key: '' }, { OMNICAST_STREAM_KEY: 'old' });
  assert.equal(env.OMNICAST_STREAM_KEY, undefined);
});

test('the video and audio switches reach the native client', () => {
  const args = streamArguments({ platform: 'youtube', video: false, audio: false });
  assert.ok(args.includes('--no-video'));
  assert.ok(args.includes('--no-audio'));
});

test('the thread count only appears when it is set', () => {
  assert.ok(!streamArguments({ platform: 'youtube', threads: 0 }).includes('--stream-threads=0'));
  assert.ok(streamArguments({ platform: 'youtube', threads: 8 }).includes('--stream-threads=8'));
});

test('a stream without a destination is rejected', () => {
  assert.throws(() => streamArguments({ platform: 'custom', url: '' }), /destination/i);
});

// The saved custom sites.
//
// A custom site is a destination of its own: its own name, its own URL and
// its own container format. The key of a site is never stored.

test('there are no custom sites to begin with', () => {
  assert.deepEqual(defaultCustomSites(), []);
  assert.deepEqual(normalizeStreamSettings({}).customSites, []);
});

test('a saved site keeps its name, its URL and its format', () => {
  const site = normalizeCustomSite({ name: 'My server', url: 'rtmp://a.b/live', format: 'flv' });
  assert.deepEqual(site, { name: 'My server', url: 'rtmp://a.b/live', format: 'flv' });
});

test('a site without a name or without a URL is not a site', () => {
  assert.equal(normalizeCustomSite({ url: 'rtmp://a.b/live' }), null);
  assert.equal(normalizeCustomSite({ name: 'Mine' }), null);
  assert.equal(normalizeCustomSite({}), null);
});

test('a site with no format takes the one its URL implies', () => {
  const site = normalizeCustomSite({ name: 'Mine', url: 'https://a.b/whip/x' });
  assert.equal(site.format, 'whip');
});

test('a site with an unknown format takes the one its URL implies', () => {
  const site = normalizeCustomSite({ name: 'Mine', url: 'rtmp://a.b/live', format: 'nonsense' });
  assert.equal(site.format, 'flv');
});

test('the saved sites are kept in order', () => {
  const sites = normalizeCustomSites([
    { name: 'One', url: 'rtmp://a.b/one' },
    { name: 'Two', url: 'rtmp://a.b/two' },
  ]);
  assert.deepEqual(sites.map((site) => site.name), ['One', 'Two']);
});

test('a site that cannot be used is dropped', () => {
  const sites = normalizeCustomSites([
    { name: 'Good', url: 'rtmp://a.b/live' },
    { name: '', url: 'rtmp://a.b/other' },
    { url: 'rtmp://a.b/third' },
  ]);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].name, 'Good');
});

test('a repeated name is dropped, because the name picks the site', () => {
  const sites = normalizeCustomSites([
    { name: 'Mine', url: 'rtmp://a.b/one' },
    { name: 'mine', url: 'rtmp://a.b/two' },
  ]);
  assert.equal(sites.length, 1);
  assert.equal(sites[0].url, 'rtmp://a.b/one');
});

test('the sites are not a site when the list is not a list', () => {
  assert.deepEqual(normalizeCustomSites('nonsense'), []);
  assert.deepEqual(normalizeCustomSites(undefined), []);
});

test('a saved site never carries a key', () => {
  // The key is never written to disk, so a site that was saved with one must
  // not keep it.
  const sites = normalizeCustomSites([{ name: 'Mine', url: 'rtmp://a.b/live', key: 'secret' }]);
  assert.equal(sites[0].key, undefined);
  assert.ok(!JSON.stringify(sites).includes('secret'));
});

test('the sites survive the normalisation of the settings', () => {
  const settings = normalizeStreamSettings({
    platform: 'custom',
    customSites: [{ name: 'Mine', url: 'rtmp://a.b/live', format: 'flv' }],
  });
  assert.equal(settings.customSites.length, 1);
  assert.equal(settings.customSites[0].name, 'Mine');
});
