'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { readTalkBack } = require('../src/talkback.cjs');

const config = [
  'available=yes', 'master=1', 'services=only',
  'shortcutSwitch=null', 'hardware=only', 'confirmed=0',
].join('\n');

async function readProjected(settings, binding = '', audio = '') {
  return readTalkBack(async ([command]) => {
    if (command.startsWith('dumpsys audio')) return audio;
    if (command.startsWith('am get-current-user')) return binding;
    return settings;
  });
}

test('a ready hardware shortcut is distinct from a confirmed first-use dialog', async () => {
  const result = await readProjected(config);
  assert.equal(result.shortcutReady, true);
  assert.equal(result.shortcutConfirmed, false);
  for (const [before, after] of [
    ['hardware=only', 'hardware=multiple'], ['hardware=only', ''],
    ['available=yes', 'available=no'], ['shortcutSwitch=null', 'shortcutSwitch=0'],
    ['shortcutSwitch=null', ''],
  ]) {
    assert.equal((await readProjected(config.replace(before, after))).shortcutReady, false);
  }
});

test('an active service binding requires the system client on the same intent and Android user', async () => {
  const active = 'current=0\nservice=0\nbinding=new\nbinding=connected\nclient=system';
  assert.equal((await readProjected(config, active)).bound, true);
  for (const state of [active.replace('service=0', 'service=10'), active.replace('client=', 'binding=new\nclient='), active.replace('binding=connected', '')]) {
    assert.equal((await readProjected(config, state)).bound, null);
  }
  assert.equal((await readProjected(config, 'current=0\nempty=yes')).bound, false);
});

test('failed TalkBack diagnostics preserve unknowns and never forward error details', async () => {
  const result = await readTalkBack(async () => { throw new Error('private app or endpoint'); });
  assert.deepEqual(result, {
    available: null, enabled: null, bound: null, shortcutReady: false, shortcutConfirmed: null,
    speaker: { route: 'unknown', volume: null, max: null, muted: null },
  });
});

const stock = 'com.google.android.marvin.talkback/.TalkBackService';
const privateOther = 'private.example/.Reader';
const stubs = `
cmd() { printf '%s\\n' "$TEST_QUERY"; }
settings() {
  if [ "$1 $2 $3 $4" != "--user current get secure" ]; then exit 89; fi
  case "$5" in
    accessibility_enabled) echo 1;;
    accessibility_shortcut_enabled) echo null;;
    enabled_accessibility_services) echo "$TEST_ENABLED";;
    accessibility_shortcut_target_service) echo "$TEST_HARDWARE";;
    accessibility_button_targets) echo "$TEST_BUTTON";;
    accessibility_shortcut_dialog_shown) echo 1;;
    *) exit 90;;
  esac
}
am() { [ "$1" = get-current-user ] && echo 0; }
dumpsys() {
  echo private.example-debug >&2
  case "$1" in audio) echo "$TEST_AUDIO";; activity) echo "$TEST_BINDS";; *) exit 91;; esac
}
`;

test('Android-side probes isolate stock TalkBack, current route volume and user-specific binding', {
  skip: process.platform === 'win32' && 'Requires a POSIX shell',
}, async () => {
  const env = {
    ...process.env,
    TEST_QUERY: '2 services found:\n    ' + stock + '\n    com.google.android.marvin.talkback/.SelectToSpeak',
    TEST_ENABLED: stock + ':' + privateOther,
    TEST_HARDWARE: stock, TEST_BUTTON: privateOther,
    TEST_AUDIO: [
      '- STREAM_ACCESSIBILITY (aliased to: STREAM_MUSIC):',
      '   Muted: false', '   Muted Internally: true', '   Max: 15',
      '   Current: 2 (speaker): 11, 8 (headphone): 5', '   Devices: speaker(2)',
      '- STREAM_ASSISTANT:', '   Max: 40', '   streamVolume:39', '   Devices: headset(4)',
    ].join('\n'),
    TEST_BINDS: [
      '  * ServiceRecord{bb u0 ' + stock + '}', '    * IntentBindRecord{cc CREATE}:',
      '      requested=true received=true hasBound=true doRebind=false',
      '      * Client AppBindRecord{dd ProcessRecord{ee 1234:system/1000}}',
    ].join('\n'),
  };
  async function run() {
    return readTalkBack(async ([command]) => {
      const result = spawnSync('sh', ['-c', stubs + '\n' + command], { env, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, '');
      assert.doesNotMatch(result.stdout, /private\.example/);
      return result.stdout.trim();
    });
  }
  const first = await run();
  assert.equal(first.enabled, true);
  assert.equal(first.bound, true);
  assert.equal(first.shortcutReady, true);
  assert.deepEqual(first.speaker, { route: 'speaker', volume: 11, max: 15, muted: true });
  env.TEST_HARDWARE = stock + ':' + privateOther;
  env.TEST_ENABLED = privateOther;
  env.TEST_AUDIO = env.TEST_AUDIO.replace('speaker(2)', 'bt_a2dp(80)');
  const mixed = await run();
  assert.equal(mixed.shortcutReady, false);
  assert.equal(mixed.enabled, false);
  assert.deepEqual(mixed.speaker, { route: 'other', volume: null, max: 15, muted: true });
  env.TEST_HARDWARE = '';
  env.TEST_BUTTON = stock;
  assert.equal((await run()).shortcutReady, false);
  env.TEST_QUERY = '1 service found:\n    com.google.android.marvin.talkback/.SelectToSpeak';
  assert.equal((await run()).available, false);
});
