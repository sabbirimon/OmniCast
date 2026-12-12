'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { normalizePreferences, defaults } = require('../src/preferences.cjs');

test('the stream platform is stored', () => {
  const preferences = normalizePreferences({ stream: { platform: 'twitch' } });
  assert.equal(preferences.stream.platform, 'twitch');
});

test('a partial stream update keeps the stored settings', () => {
  const preferences = normalizePreferences({
    currentStream: { platform: 'custom', url: 'rtmp://example.test/live', threads: 4 },
    stream: { platform: 'custom' },
  });
  assert.equal(preferences.stream.url, 'rtmp://example.test/live');
  assert.equal(preferences.stream.threads, 4);
});

test('the stream key is never stored in the preferences', () => {
  const preferences = normalizePreferences({ stream: { platform: 'youtube', key: 'secret' } });
  assert.equal(preferences.stream.key, '');
});

test('the default preferences have a usable stream section', () => {
  assert.equal(defaults.stream.platform, 'youtube');
  assert.equal(defaults.stream.key, '');
});

test('the preferences file never carries a key', () => {
  const preferences = normalizePreferences({
    currentStream: { platform: 'youtube', key: 'old-secret' },
    stream: { platform: 'youtube' },
  });
  assert.equal(preferences.stream.key, '');
  assert.ok(!JSON.stringify(preferences).includes('old-secret'));
});
