'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { checkAction, forGroup, gestureArgs, nativeGesture } = require('../src/group-control.cjs');

test('group work targets each identity once, limits parallel ADB calls, and isolates device failures', async () => {
  let active = 0,
    peak = 0;
  const keys = ['usb', 'usb', 'a', 'b', 'c', 'd', 'offline'];
  const results = await forGroup(keys, async (key) => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    if (key === 'offline') throw new Error('Disconnected');
  });
  assert.equal(peak, 4);
  assert.deepEqual(
    results.map((r) => r.key),
    [...new Set(keys)],
  );
  assert.deepEqual(
    results.map((r) => r.ok),
    [true, true, true, true, true, false],
  );
  assert.equal(results.at(-1).error, 'Disconnected');
});
test('gestures scale to the current default display, including landscape and display overrides', () => {
  const action = { type: 'gesture', x: 0, y: 0.5, endX: 1, endY: 1, ms: 320 };
  checkAction(action);
  assert.deepEqual(
    gestureArgs(
      action,
      'Display: mDisplayId=2\n init=1x2 cur=1x2\n Display: mDisplayId=0\n init=1080x2400 base=720x1600 cur=1600x720',
    ),
    ['input', 'swipe', '0', '360', '1599', '719', '320'],
  );
  assert.throws(() => gestureArgs(action, 'Display: mDisplayId=3\n init=1x2 cur=1x2'));
  assert.throws(() => checkAction({ ...action, x: Infinity }));
  assert.throws(() => checkAction({ type: 'key', key: 'shell' }));
});
test('only complete, valid gestures tagged by the launched native client are accepted', () => {
  const line = 'OMNI_GESTURE abc 640 800 0 0 639 799 400';
  assert.deepEqual(nativeGesture(line, 'abc'), { type: 'gesture', x: 0, y: 0, endX: 1, endY: 1, ms: 400 });
  assert.equal(nativeGesture(line, 'old'), undefined);
  assert.equal(nativeGesture(line.replace('639', '640'), 'abc'), undefined);
  assert.equal(nativeGesture(line.slice(0, -4), 'abc'), undefined);
});
