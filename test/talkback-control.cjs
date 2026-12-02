'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTalkBackControl } = require('../src/talkback-control.cjs');

const ready = { available: true, enabled: false, shortcutReady: true };

function fixture(report = ready) {
  let value = report;
  let connected = true;
  let time = 0;
  let handle = () => {};
  const commands = [];
  const device = {
    key: 'A', transport: '1',
    verify() { if (!connected) throw new Error('Disconnected'); },
    async shell(args) { commands.push(args); await handle(); },
  };
  const run = createTalkBackControl({ read: async () => value, now: () => time, wait: async () => {} });
  return {
    commands, device, run: (action, route = device) => run(route, action),
    setReport(report) { value = report; },
    disconnect() { connected = false; }, onSend(fn) { handle = fn; }, advance(ms) { time += ms; },
  };
}

test('off, unavailable, unreadable and already-on readers leave Android in place', async () => {
  for (const [report, outcome] of [
    [{ ...ready, shortcutReady: false }, 'setup'],
    [{ ...ready, available: false }, 'missing'],
    [{ ...ready, enabled: null }, 'unknown'],
    [{ ...ready, enabled: true }, 'on'],
  ]) {
    const f = fixture(report);
    assert.equal((await f.run('start')).outcome, outcome);
    assert.deepEqual(f.commands, []);
  }
});

test('explicit start holds the Android shortcut and verifies the resulting reader state', async () => {
  const f = fixture();
  f.onSend(() => f.setReport({ ...ready, enabled: true }));
  assert.equal((await f.run('status')).outcome, 'ready');
  assert.equal((await f.run('start')).outcome, 'on');
  assert.deepEqual(f.commands, [['input','keycombination','-t','4000','KEYCODE_VOLUME_DOWN','KEYCODE_VOLUME_UP']]);
  assert.equal((await f.run('start')).outcome, 'on');
  assert.equal(f.commands.length, 1);
});

test('confirmation, concurrent routes and retries send one toggle per phone', async () => {
  const f = fixture();
  let release;
  f.onSend(() => new Promise(resolve => { release = resolve; }));
  const pending = f.run('start');
  await new Promise(setImmediate);
  await assert.rejects(f.run('start', { ...f.device, transport: '2' }), /being started/);
  await assert.rejects(f.run('setup'), /being started/);
  release();
  assert.equal((await pending).outcome, 'confirmation');
  assert.equal((await f.run('start')).outcome, 'confirmation');
  assert.equal(f.commands.length, 1);
  f.onSend(() => {});
  f.advance(20000);
  assert.equal((await f.run('start')).outcome, 'confirmation');
  assert.equal(f.commands.length, 2);
});

test('after Android first-use approval a second explicit press can start TalkBack immediately', async () => {
  const f = fixture({ ...ready, shortcutConfirmed: false });
  assert.equal((await f.run('start')).outcome, 'confirmation');
  f.setReport({ ...ready, shortcutConfirmed: true });
  assert.equal((await f.run('status')).outcome, 'ready');
  assert.equal(f.commands.length, 1);
  f.onSend(() => f.setReport({ ...ready, enabled: true, shortcutConfirmed: true }));
  assert.equal((await f.run('start')).outcome, 'on');
  assert.equal(f.commands.length, 2);
});

test('setup opens ordinary Android settings on request and an unplugged target cannot receive input', async () => {
  const f = fixture();
  assert.equal((await f.run('setup')).outcome, 'settings');
  assert.deepEqual(f.commands, [['am','start','-a','android.settings.ACCESSIBILITY_SETTINGS']]);
  f.disconnect();
  await assert.rejects(f.run('start'), /Disconnected/);
  assert.equal(f.commands.length, 1);
});

test('a transport change while probing cancels the shortcut', async () => {
  const f = fixture();
  let inspected = false;
  const run = createTalkBackControl({ read: async () => { inspected = true; return ready; } });
  const route = { ...f.device, verify() { if (inspected) throw new Error('Reconnected'); } };
  await assert.rejects(run(route, 'start'), /Reconnected/);
  assert.deepEqual(f.commands, []);
});
