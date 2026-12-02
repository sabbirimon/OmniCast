'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { inspectDisplay, inspectForegroundProtection } = require('../src/display-diagnostics.cjs');

function diagnostic(power, windows) {
  return inspectDisplay(async ([command]) => {
    const result = command.startsWith('dumpsys power ') ? power : windows;
    if (result instanceof Error) throw result;
    return result;
  });
}

test('a secure background window or secondary display does not mark the primary mirror protected', async () => {
  const windows = [
    'display 0', 'focus aa', 'display 45', 'focus bb',
    'window aa', 'flags FULLSCREEN KEEP_SCREEN_ON', 'window bb', 'flags SECURE',
  ].join('\n');
  assert.equal((await diagnostic('Awake', windows)).status, 'awake');
  assert.equal((await diagnostic('Awake', windows.replace('focus aa', 'focus null'))).status, 'unknown');
  assert.equal((await diagnostic('Awake', windows.replace('focus aa', 'focus cc'))).status, 'unknown');
});

test('recognizes secure flag names and bitfields on the focused window', async () => {
  for (const flags of ['FULLSCREEN SECURE', 'FLAG_SECURE', '#80002000', '0x2000', '8192']) {
    const windows = 'focus aa\nwindow aa\nflags ' + flags;
    assert.equal((await diagnostic('Awake', windows)).status, 'protected', flags);
  }
  assert.equal((await diagnostic('Awake', 'focus aa\nwindow aa\nflags 0x200')).status, 'awake');
  assert.equal((await diagnostic('Awake', 'focus aa\nwindow aa\nflags DISMISS_KEYGUARD')).status, 'awake');
});

test('power and window probes can fail independently without exposing raw dump or transport errors', async () => {
  const error = new Error('sensitive transport identity');
  assert.equal((await diagnostic('Dozing', error)).status, 'asleep');
  assert.equal((await diagnostic('Asleep', 'focus aa\nwindow aa\nflags SECURE')).status, 'asleep');
  assert.equal((await diagnostic(error, 'focus aa\nwindow aa\nflags SECURE')).status, 'protected');
  for (const power of ['Awake', error]) {
    const result = await diagnostic(power, error);
    assert.equal(result.status, 'unknown');
    assert.doesNotMatch(result.message, /sensitive/);
  }
});

test('automatic checks sample visible app flags once per poll, including changes to the same window', async () => {
  const samples = [
    'display 0\nfocus aa\nwindow aa\nflags FULLSCREEN',
    'display 0\nfocus aa\nwindow aa\nflags FULLSCREEN SECURE',
    'display 0\nfocus aa\nwindow bb\nflags SECURE',
  ];
  const shell = async ([command]) => {
    assert.match(command, /^dumpsys window visible-apps /);
    return samples.shift();
  };
  assert.equal(await inspectForegroundProtection(shell), 'unflagged');
  assert.equal(await inspectForegroundProtection(shell), 'protected');
  assert.equal(await inspectForegroundProtection(shell), 'unknown');
  assert.equal(samples.length, 0);
  assert.equal(await inspectForegroundProtection(async () => { throw new Error('private'); }), 'unknown');
});

test('on-device filters select current layout attributes and suppress raw window names', {
  skip: process.platform === 'win32' && 'Requires a POSIX shell and sed',
}, async () => {
  async function read(flags, rotationFlags, inline = false) {
    const dump = [
      '  Display: mDisplayId=45', '  mCurrentFocus=null',
      '  Display: mDisplayId=0', '  mCurrentFocus=Window{aa u0 private.example/private.Title}',
      '  Window #0 Window{aa u0 private.example/private.Title}:',
      inline ? '    mAttrs={ layout fl=' + flags + ' fmt=TRANSLUCENT}' : '    mAttrs={ layout',
      inline ? '    mHasSurface=true' : '      fl=' + flags,
      '        ROTATION_0={ layout', '          fl=' + rotationFlags,
      '  Window #1 Window{bb u0 private.other}:', '    mAttrs={ layout', '      fl=SECURE',
    ].join('\n');
    return inspectDisplay(async ([command]) => {
      const input = command.startsWith('dumpsys power ') ? '  mWakefulness=Awake\n' : dump;
      const { status, stdout, stderr } = spawnSync('sh', ['-c', 'dumpsys() { echo private-error >&2; cat; }\n' + command], { input, encoding: 'utf8' });
      assert.equal(status, 0, stderr);
      assert.equal(stderr, '');
      assert.doesNotMatch(stdout, /private/);
      return stdout.trim();
    });
  }
  assert.equal((await read('FULLSCREEN SECURE', 'FULLSCREEN')).status, 'protected');
  assert.equal((await read('FULLSCREEN', 'SECURE')).status, 'awake');
  assert.equal((await read('#82000100', 'SECURE', true)).status, 'awake');
  assert.equal((await read('#82002100', 'FULLSCREEN', true)).status, 'protected');
});
