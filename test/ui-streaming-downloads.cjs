'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

test('the Downloads page is reachable from the tabs', () => {
  assert.ok(html.includes('data-page="downloads"'), 'There is no Downloads tab.');
  assert.ok(/<main[^>]*id="downloads"/.test(html), 'There is no Downloads page.');
});

test('the download form has a link field, a paste button and an add button', () => {
  assert.ok(html.includes('id="download-form"'));
  assert.ok(html.includes('id="download-url"'));
  assert.ok(html.includes('id="download-paste"'));
  assert.ok(html.includes('id="download-add"'));
});

test('the format picker offers a video and an audio track, and can merge them', () => {
  assert.ok(html.includes('id="download-video-format"'));
  assert.ok(html.includes('id="download-audio-format"'));
  assert.ok(html.includes('id="download-merge"'));
  assert.ok(html.includes('id="download-format-dialog"'));
});

test('the stream key is typed as a password and is never stored', () => {
  assert.ok(renderer.includes('name="streamKey"'), 'There is no stream key field.');
  assert.ok(/name="streamKey"[^>]*type="password"/.test(renderer),
    'The stream key field is not a password field.');
  assert.ok(renderer.includes('delete values.streamKey'),
    'The stream key is not removed before the settings are saved.');
});

test('the settings form offers the live streaming platforms', () => {
  assert.ok(renderer.includes('name="streamPlatform"'));
  for (const platform of ['youtube', 'twitch', 'facebook', 'kick', 'cloudflare', 'custom']) {
    assert.ok(renderer.includes("'" + platform + "'"), 'The ' + platform + ' platform is missing.');
  }
});

test('the platform list comes from the main process, not from the page', () => {
  // The page cannot require() the streaming module, so the list is published
  // in the state. The page reads it from there, so the dropdown and the
  // module can never disagree about which platforms exist.
  assert.ok(main.includes('streamPlatforms: STREAM_PLATFORMS'),
    'The platforms are not published.');
  assert.ok(renderer.includes('state.streamPlatforms'),
    'The page does not read the published platforms.');
  assert.ok(renderer.includes('const defaultStreamPlatforms'),
    'The page has no fallback list.');
});

test('the page does not hold a list of its own any more', () => {
  // The old list was a second copy of the platforms, and it drifted. The
  // fallback may name the platforms, but the dropdown must be built from the
  // published list.
  assert.ok(!/const streamPlatforms = \[/.test(renderer),
    'The page still holds a list of the platforms.');
  assert.ok(renderer.includes('const streamPlatforms = () =>'),
    'The page does not read the published list.');
});

test('the streaming settings offer a server picker and a destination URL', () => {
  assert.ok(renderer.includes('name="streamServer"'), 'There is no ingest server picker.');
  assert.ok(renderer.includes('name="streamUrl"'), 'There is no destination URL field.');
});

test('the saved custom sites are shown and can be removed', () => {
  assert.ok(renderer.includes('streamCustomSites()'), 'The saved sites are not read.');
  assert.ok(renderer.includes('data-stream-site-remove'), 'A site cannot be removed.');
  assert.ok(main.includes('streamCustomSites:'), 'The saved sites are not published.');
});

test('the platform note and the server list follow the chosen platform', () => {
  assert.ok(renderer.includes('refreshStreamPlatform'), 'The platform change is not handled.');
  assert.ok(renderer.includes('stream-platform-note'), 'The platform note is not shown.');
});

test('the preload exposes the download and the stream channels', () => {
  for (const channel of ['downloadResolve', 'downloadAdd', 'downloadChange', 'downloadReveal', 'streamKey']) {
    assert.ok(preload.includes(channel + ':'), channel + ' is not exposed.');
  }
});

test('the main process handles the download and the stream key channels', () => {
  for (const channel of ['download-resolve', 'download-add', 'download-change', 'download-reveal', 'stream-key']) {
    assert.ok(main.includes("'" + channel + "'"), 'The ' + channel + ' channel is not handled.');
  }
});

test('the main process starts the download manager with the bundled helpers', () => {
  assert.ok(main.includes('createDownloads'), 'The download manager is not created.');
  assert.ok(main.includes('localYtDlp()'), 'The yt-dlp binary is not resolved.');
  assert.ok(main.includes('localFFprobe()'), 'The ffprobe binary is not resolved.');
});

test('the download state is part of the state the renderer receives', () => {
  assert.ok(main.includes('downloads: downloads?.list()'), 'The downloads are not in the state.');
});
