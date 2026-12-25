'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePreferences, defaults } = require('../src/preferences.cjs');

// The agent opens a port that can tap, type and open apps on a phone with no
// further asking. These tests exist so that it can never be on by accident.

test('the agent is off until a person turns it on', () => {
  for (const stored of [undefined, {}, { agentEnabled: false }, { agentEnabled: 0 }, { agentEnabled: '' }, { agentEnabled: null }]) {
    assert.equal(normalizePreferences(stored || {}).agentEnabled, false, JSON.stringify(stored));
  }
  assert.equal(normalizePreferences({ agentEnabled: true }).agentEnabled, true);
  assert.equal(defaults.agentEnabled, false);
});

test('a port that cannot be listened on is put back to the default', () => {
  // Under 1024 needs privileges this app does not have; above 65535 is not a
  // port; a fraction and a word are not ports at all.
  for (const bad of [0, 1, 80, 443, 1023, -1, 65536, 70000, 1.5, 'abc', '', null, undefined, NaN, Infinity, {}, [], true]) {
    assert.equal(normalizePreferences({ agentPort: bad }).agentPort, defaults.agentPort, JSON.stringify(bad));
  }
  for (const good of [1024, 8765, 9000, 65535]) {
    assert.equal(normalizePreferences({ agentPort: good }).agentPort, good);
  }
});

test('a port given as text is accepted when it is really a port', () => {
  assert.equal(normalizePreferences({ agentPort: '9000' }).agentPort, 9000);
  assert.equal(normalizePreferences({ agentPort: '9000abc' }).agentPort, defaults.agentPort);
});

test('turning the agent on does not disturb any other setting', () => {
  // The point is not that values pass through untouched — several are
  // normalized — but that the agent's two keys change nothing else. So the
  // same settings are normalized with and without them and compared.
  const stored = {
    size: '1080', audioRoute: 'pc', fps: 30, bitRate: 12, codec: 'h265',
    wallQuality: 'detailed', wallColumns: 4, retry: true, screenOff: true,
    theme: { accent: 'sky', contrast: 'high', density: 'compact' },
    appLock: { kind: 'pin', mode: 'launch', idleMinutes: 15 },
  };
  const without = normalizePreferences(stored);
  const withAgent = normalizePreferences({ ...stored, agentEnabled: true, agentPort: 9001 });
  assert.equal(withAgent.agentEnabled, true);
  assert.equal(withAgent.agentPort, 9001);
  for (const key of Object.keys(without)) {
    if (key === 'agentEnabled' || key === 'agentPort') continue;
    assert.deepEqual(withAgent[key], without[key], key);
  }
});

test('the agent settings survive a round trip through JSON', () => {
  const once = normalizePreferences({ agentEnabled: true, agentPort: 9123 });
  const twice = normalizePreferences(JSON.parse(JSON.stringify(once)));
  assert.equal(twice.agentEnabled, true);
  assert.equal(twice.agentPort, 9123);
});

test('a settings file with no agent keys at all is read as off', () => {
  // An old preferences file from before the agent existed must not be
  // mistaken for one that turned it on.
  const old = { size: '720', audioRoute: 'device', stream: { platform: 'youtube' } };
  const result = normalizePreferences(old);
  assert.equal(result.agentEnabled, false);
  assert.equal(result.agentPort, defaults.agentPort);
  assert.equal(result.size, '720');
});
