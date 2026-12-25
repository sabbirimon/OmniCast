'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync, readFileSync, chmodSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createAgentBridge, KEYEVENTS } = require('../src/agent-bridge.cjs');

// A stand-in for adb that writes down exactly what it was given: every argument
// it received, and everything that arrived on its standard input. A test can
// then assert on the difference, which is the whole point — adb joins its
// arguments into one string for the phone's shell, so anything sensitive has to
// arrive on stdin and not in the argument list.
function fakeAdb() {
  const directory = mkdtempSync(path.join(tmpdir(), 'omnicast-fake-adb-'));
  const record = path.join(directory, 'calls.jsonl');
  const script = path.join(directory, 'adb');
  writeFileSync(script, `#!/usr/bin/env node
const fs = require('fs');
const chunks = [];
process.stdin.on('data', c => chunks.push(c));
process.stdin.on('end', () => {
  fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv.slice(2), stdin: Buffer.concat(chunks).toString('utf8') }) + '\\n');
  const mode = process.env.FAKE_ADB_MODE || 'ok';
  if (mode === 'fail') { process.stderr.write('adb: device offline\\n'); process.exit(1); }
  if (mode === 'hang') { setTimeout(() => {}, 60000); return; }
  if (mode === 'huge') { process.stdout.write('x'.repeat(9 * 1024 * 1024)); return; }
  if (mode === 'tree') { process.stdout.write('UI hierchary dumped to: /dev/tty\\n<?xml version=\\'1.0\\'?><hierarchy rotation="0"><node index="0" package="p" class="F" bounds="[0,0][100,100]"/></hierarchy>'); return; }
  if (mode === 'half') { process.stdout.write('<?xml version=\\'1.0\\'?><hierarchy rotation="0"><node index="0" package="p"'); return; }
  if (mode === 'nothing') { return; }
  if (mode === 'badpng') { process.stdout.write(Buffer.from('not a png at all, but long enough to pass a length check')); return; }
  process.exit(0);
});
`);
  chmodSync(script, 0o755);
  const calls = () => (existsSync(record) ? readFileSync(record, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  return { adb: script, calls, directory };
}

const device = { key: 'A', serial: '354878871305539' };
const size = { width: 1260, height: 2730 };

function bridge(overrides = {}) {
  const fake = fakeAdb();
  return {
    fake,
    calls: fake.calls,
    api: createAgentBridge({
      adb: fake.adb,
      listDevices: async () => [device],
      screenSize: async () => size,
      ...overrides,
    }),
  };
}

// The strings that turn into commands when they reach a shell.
const HOSTILE = [
  'a; echo PWN',
  'a`echo PWN`b',
  'a$(echo PWN)b',
  'a | echo PWN',
  'a && echo PWN',
  'a\necho PWN',
  '"; echo PWN; "',
  "it's fine",
  'a > /sdcard/pwned',
  'a\n\nrm -rf /sdcard/*',
];

test('typed text never appears in the arguments handed to adb', async () => {
  const { api, calls } = bridge();
  for (const text of HOSTILE) {
    await api.type(device, text);
  }
  for (const call of calls()) {
    const joined = call.args.join(' ');
    assert.ok(!joined.includes('PWN'), `a command reached adb's arguments: ${joined}`);
    assert.ok(!joined.includes('rm -rf'), `a command reached adb's arguments: ${joined}`);
    // Nothing beyond the serial and the fixed command words is passed.
    for (const arg of call.args) {
      assert.ok(/^(-s|354878871305539|shell|sh|input|text|tap|swipe|keyevent|exec-out|screencap|-p|uiautomator|dump|\/dev\/tty|monkey|-p|-c|android\.intent\.category\.LAUNCHER|1|\d+)$/.test(arg),
        `unexpected argument: ${JSON.stringify(arg)}`);
    }
  }
});

test('typed text arrives whole and exact on standard input, encoded', async () => {
  const { api, calls } = bridge();
  const text = 'hello world; not a command';
  await api.type(device, text);
  const call = calls()[0];
  assert.deepEqual(call.args.slice(-2), ['shell', 'sh']);
  // base64 of the adb-prepared text: spaces become %s, which is what adb wants.
  const expected = Buffer.from(text.replace(/ /g, '%s'), 'utf8').toString('base64');
  assert.ok(call.stdin.includes(expected), call.stdin);
  // The payload is the only variable part, and it is made only of safe characters.
  const payload = /printf %s ([A-Za-z0-9+/=]+)/.exec(call.stdin)[1];
  assert.ok(/^[A-Za-z0-9+/=]+$/.test(payload));
  // The decoded payload is the text, with no shell able to act on it.
  assert.equal(Buffer.from(payload, 'base64').toString('utf8'), text.replace(/ /g, '%s'));
});

test('a newline in typed text becomes a space rather than a second command', async () => {
  const { api, calls } = bridge();
  await api.type(device, 'one\ntwo\r\nthree');
  const payload = /printf %s ([A-Za-z0-9+/=]+)/.exec(calls()[0].stdin)[1];
  assert.equal(Buffer.from(payload, 'base64').toString('utf8'), 'one%stwo%sthree');
});

test('a package name is refused unless it is really a package name', async () => {
  const { api, calls } = bridge();
  await api.openApp(device, 'com.android.settings');
  assert.equal(calls().length, 1);
  for (const bad of ['com.android.settings; id', 'com.android settings', '../etc/passwd', '1bad.name', '', 'com', 'a.b;c', 'a.b|c', 'a.b`c`', 'a.b$(c)', 'a.b\nc']) {
    await assert.rejects(() => api.openApp(device, bad), /package name/, bad);
  }
  // Nothing beyond the one good call was attempted.
  assert.equal(calls().length, 1);
});

test('a key is refused unless it is in the table, and goes out as a number', async () => {
  const { api, calls } = bridge();
  await api.key(device, 'KEYCODE_HOME');
  assert.deepEqual(calls()[0].args, ['-s', '354878871305539', 'shell', 'input', 'keyevent', '3']);
  for (const bad of ['KEYCODE_NOPE', 'KEYCODE_HOME; id', 'home', '', null, undefined, 3, {}]) {
    await assert.rejects(() => api.key(device, bad), /does not know the key/, String(bad));
  }
  assert.equal(calls().length, 1);
  // Every key in the table is a whole number, so none can carry text.
  for (const value of Object.values(KEYEVENTS)) assert.ok(Number.isInteger(value));
});

test('a coordinate that is not a whole number never reaches the phone', async () => {
  const { api, calls } = bridge();
  for (const args of [['10.5', 10], [10, '10.5'], [NaN, 10], [10, Infinity], ['10; id', 10], [null, 10], [{}, 10]]) {
    await assert.rejects(() => api.tap(device, args[0], args[1]), /whole number/, JSON.stringify(args));
  }
  assert.equal(calls().length, 0);
  await api.tap(device, 100, 200);
  assert.deepEqual(calls()[0].args, ['-s', '354878871305539', 'shell', 'input', 'tap', '100', '200']);
});

test('a swipe sends five whole numbers and nothing else', async () => {
  const { api, calls } = bridge();
  await api.swipe(device, 100, 2000, 100, 800, 400);
  assert.deepEqual(calls()[0].args, ['-s', '354878871305539', 'shell', 'input', 'swipe', '100', '2000', '100', '800', '400']);
  await assert.rejects(() => api.swipe(device, 1.5, 2, 3, 4, 5), /whole number/);
  await assert.rejects(() => api.swipe(device, 1, 2, 3, 4, '5; id'), /whole number/);
  assert.equal(calls().length, 1);
});

test('the screen tree is taken from its first tag, past the progress line', async () => {
  const fake = fakeAdb();
  process.env.FAKE_ADB_MODE = 'tree';
  const api = createAgentBridge({ adb: fake.adb, listDevices: async () => [device], screenSize: async () => size });
  try {
    const xml = await api.uiTree(device);
    assert.ok(xml.startsWith('<?xml'));
    assert.ok(xml.includes('</hierarchy>'));
    assert.ok(!xml.includes('hierchary'));
  } finally { delete process.env.FAKE_ADB_MODE; }
});

test('a half-sent or empty screen description is refused rather than parsed', async () => {
  const fake = fakeAdb();
  const api = createAgentBridge({ adb: fake.adb, listDevices: async () => [device], screenSize: async () => size });
  for (const [mode, pattern] of [['half', /only part of its screen/], ['nothing', /did not describe its screen/], ['fail', /device offline/]]) {
    process.env.FAKE_ADB_MODE = mode;
    await assert.rejects(() => api.uiTree(device), pattern, mode);
  }
  delete process.env.FAKE_ADB_MODE;
});

test('a screenshot has to be a real PNG, not merely long enough', async () => {
  const fake = fakeAdb();
  const api = createAgentBridge({ adb: fake.adb, listDevices: async () => [device], screenSize: async () => size });
  process.env.FAKE_ADB_MODE = 'badpng';
  await assert.rejects(() => api.screenshot(device), /did not return a picture/);
  delete process.env.FAKE_ADB_MODE;
});

test('a phone that never answers is cut off instead of hanging the caller', async () => {
  const fake = fakeAdb();
  const api = createAgentBridge({ adb: fake.adb, listDevices: async () => [device], screenSize: async () => size });
  process.env.FAKE_ADB_MODE = 'hang';
  const started = Date.now();
  await assert.rejects(() => api.uiTree(device), /did not answer in time/);
  // The dump timeout is 15s; a short wait proves the timer fired rather than the test hanging.
  assert.ok(Date.now() - started < 20_000);
  delete process.env.FAKE_ADB_MODE;
});

test('a phone that floods the pipe is cut off instead of filling memory', async () => {
  const fake = fakeAdb();
  const api = createAgentBridge({ adb: fake.adb, listDevices: async () => [device], screenSize: async () => size });
  process.env.FAKE_ADB_MODE = 'huge';
  await assert.rejects(() => api.screenshot(device), /more than this tool can hold/);
  delete process.env.FAKE_ADB_MODE;
});

// A stand-in for the real relay: a framed socket to the native client that
// takes a finished control packet through sendControl and reports whether the
// client is there through `connected`.
function fakeRelay({ refuse = false } = {}) {
  const sent = [];
  return {
    sent,
    connected: true,
    sendControl(packet) {
      if (refuse) return false;
      sent.push(packet);
      return true;
    },
  };
}

test('a running mirror is used for touches, and a dead one falls back to adb', async () => {
  const live = fakeRelay();
  const { api, calls } = bridge({ relayFor: () => live });
  await api.tap(device, 630, 1365);
  // Two 32-byte packets, a press and a release.
  assert.equal(live.sent.length, 2);
  assert.equal(live.sent[0][0], 2);
  assert.equal(live.sent[0][1], 0);
  assert.equal(live.sent[1][1], 1);
  assert.equal(live.sent[0].length, 32);
  assert.equal(calls().length, 0, 'a working mirror must not also call adb');

  // A mirror whose client has not arrived is not used at all.
  const absent = fakeRelay();
  absent.connected = false;
  const noMirror = bridge({ relayFor: () => absent });
  await noMirror.api.tap(device, 630, 1365);
  assert.equal(noMirror.calls().length, 1);
  assert.equal(absent.sent.length, 0);

  // A mirror that throws, or one that refuses the press, must not lose the tap.
  for (const bad of [{ connected: true, sendControl: () => { throw new Error('socket closed'); } }, fakeRelay({ refuse: true })]) {
    const fallback = bridge({ relayFor: () => bad });
    await fallback.api.tap(device, 630, 1365);
    assert.equal(fallback.calls().length, 1, 'a broken mirror must not lose the tap');
    assert.deepEqual(fallback.calls()[0].args.slice(-4), ['input', 'tap', '630', '1365']);
  }
});

test('a running mirror is used for text, and a dead one falls back without losing it', async () => {
  const live = fakeRelay();
  const { api, calls } = bridge({ relayFor: () => live });
  await api.type(device, 'hello');
  assert.equal(live.sent.length, 1);
  assert.equal(live.sent[0][0], 1);
  assert.equal(live.sent[0].subarray(5).toString('utf8'), 'hello');
  assert.equal(calls().length, 0);

  // Text over a relay carries no shell at all, so hostile text is just text.
  const hostile = fakeRelay();
  const viaRelay = bridge({ relayFor: () => hostile });
  await viaRelay.api.type(device, 'a; echo PWN $(id) `id` | id && id');
  assert.equal(hostile.sent[0].subarray(5).toString('utf8'), 'a; echo PWN $(id) `id` | id && id');

  for (const bad of [{ connected: true, sendControl: () => { throw new Error('socket closed'); } }, fakeRelay({ refuse: true })]) {
    const fallback = bridge({ relayFor: () => bad });
    await fallback.api.type(device, 'hello');
    assert.equal(fallback.calls().length, 1, 'a broken mirror must not lose the text');
    assert.ok(fallback.calls()[0].stdin.includes(Buffer.from('hello', 'utf8').toString('base64')));
  }
});

test('a swipe over a running mirror moves in steps and ends where asked', async () => {
  const live = fakeRelay();
  const { api, calls } = bridge({ relayFor: () => live });
  await api.swipe(device, 100, 2000, 100, 800, 160);
  assert.ok(live.sent.length >= 3, 'a swipe needs a press, moves, and a release');
  assert.equal(live.sent[0][1], 0, 'starts with a press');
  assert.equal(live.sent.at(-1)[1], 1, 'ends with a release');
  // Every packet is a touch packet of the right size.
  for (const packet of live.sent) { assert.equal(packet[0], 2); assert.equal(packet.length, 32); }
  // It really travels: the last move is above the first press.
  const yOf = packet => packet.readUInt32BE(14);
  assert.ok(yOf(live.sent.at(-1)) < yOf(live.sent[0]));
  assert.equal(calls().length, 0);
});

test('a device with no serial still gets a valid command', async () => {
  const { api, calls } = bridge();
  await api.tap({ key: 'B' }, 10, 20);
  assert.deepEqual(calls()[0].args, ['shell', 'input', 'tap', '10', '20']);
});
