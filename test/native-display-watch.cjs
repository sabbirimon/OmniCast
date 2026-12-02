'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createNativeDisplayWatch } = require('../src/native-display-watch.cjs');

function clock(t) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  return async (ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      t.mock.timers.tick(350);
      await Promise.resolve();
    }
  };
}

test('a native mirror reports secure-window transitions and releases its monitor', async t => {
  const advance = clock(t);
  const changes = [];
  let checks = 0;
  let observed = 'unflagged';
  const monitor = createNativeDisplayWatch({
    inspect: shell => { checks++; return shell(); },
    onChange: (key, report) => changes.push([key, report?.status || null]),
  });
  const stop = monitor.watch('phone', () => observed);
  await advance();
  observed = 'protected';
  await advance(9);
  assert.equal(checks, 1);
  await advance(11);
  assert.deepEqual(changes, [['phone', 'protected']]);
  observed = 'unflagged';
  await advance(10);
  assert.deepEqual(changes[1], ['phone', null]);
  stop();
  stop();
  await advance(20);
  assert.equal(checks, 4);
});

test('USB and wireless sessions share a monitor and a group uses one diagnostic slot', async t => {
  const advance = clock(t);
  const routes = [];
  const changes = [];
  let complete;
  const hanging = new Promise(resolve => { complete = resolve; });
  const monitor = createNativeDisplayWatch({
    inspect: shell => { routes.push(shell.name); return shell(); },
    onChange: (key, report) => changes.push([key, report?.status || null]),
  });
  const stopUsb = monitor.watch('lead', function usb() { return hanging; });
  monitor.watch('lead', function wifi() { return 'protected'; });
  monitor.watch('follower', function otherPhone() { return 'protected'; });
  await advance(12);
  assert.deepEqual(routes, ['usb']);
  stopUsb();
  complete('protected');
  await Promise.resolve();
  assert.deepEqual(changes, []);
  await advance(2);
  assert.deepEqual(routes, ['usb', 'wifi', 'otherPhone']);
  assert.deepEqual(changes, [['lead', 'protected'], ['follower', 'protected']]);
  monitor.close();
  monitor.watch('new', function afterClose() {});
  await advance(20);
  assert.deepEqual(routes, ['usb', 'wifi', 'otherPhone']);
  assert.deepEqual(changes.slice(2), [['lead', null], ['follower', null]]);
});

test('closing the last window discards an in-flight answer after a reconnect', async t => {
  const advance = clock(t);
  const changes = [];
  let complete;
  const result = new Promise(resolve => { complete = resolve; });
  const monitor = createNativeDisplayWatch({
    inspect: shell => shell(),
    onChange: (key, report) => changes.push([key, report?.status || null]),
  });
  const old = monitor.watch('phone', () => result);
  await advance();
  old();
  monitor.watch('phone', () => { throw Error('offline'); });
  complete('protected');
  await Promise.resolve();
  await advance();
  assert.deepEqual(changes, []);
  monitor.close();
});
