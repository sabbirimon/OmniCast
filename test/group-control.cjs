'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { checkAction, displaySize, forGroup, gestureArgs, nativeGesture, tileBounds } = require('../src/group-control.cjs');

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
  const displays =
    'Display: mDisplayId=2\n init=1x2 cur=1x2\n Display: mDisplayId=0\n init=1080x2400 base=720x1600 cur=1600x720';
  assert.deepEqual(displaySize(displays), { width: 1600, height: 720 });
  assert.deepEqual(gestureArgs(action, displaySize(displays)), [
    'input', 'swipe', '0', '360', '1599', '719', '320',
  ]);
  assert.throws(() => displaySize('Display: mDisplayId=3\n init=1x2 cur=1x2'));
  assert.throws(() => gestureArgs(action, { width: 0, height: 0 }));
  assert.throws(() => checkAction({ ...action, x: Infinity }));
  assert.throws(() => checkAction({ type: 'key', key: 'shell' }));
});
test('a gesture that does not move is a tap, and a long one is a swipe', () => {
  const tap = { type: 'gesture', x: 0.5, y: 0.5, endX: 0.5, endY: 0.5, ms: 100 };
  assert.deepEqual(gestureArgs(tap, { width: 1080, height: 1920 }), ['input', 'tap', '540', '960']);
  const long = { ...tap, ms: 900 };
  assert.deepEqual(gestureArgs(long, { width: 1080, height: 1920 }), [
    'input', 'swipe', '540', '960', '540', '960', '900',
  ]);
});
test('only complete, valid gestures tagged by the launched native client are accepted', () => {
  const line = 'OMNI_GESTURE abc 640 800 0 0 639 799 400';
  assert.deepEqual(nativeGesture(line, 'abc'), { type: 'gesture', x: 0, y: 0, endX: 1, endY: 1, ms: 400 });
  assert.equal(nativeGesture(line, 'old'), undefined);
  assert.equal(nativeGesture(line.replace('639', '640'), 'abc'), undefined);
  assert.equal(nativeGesture(line.slice(0, -4), 'abc'), undefined);
});
test('the tiles are placed in points but measured in pixels', () => {
  // The native client takes the place of the window in points and the size
  // of it in pixels, since the client divides the size by the density of the
  // screen before it hands it to the system.
  //
  // The place therefore comes from the work area of the screen as it is,
  // and the size is multiplied by the density of the screen, or the tiles
  // would be half the size on a screen that has two pixels to the point.
  const area = { x: 0, y: 0, width: 1000, height: 800 };
  const plain = tileBounds(area, 4, 2, 1);
  const dense = tileBounds(area, 4, 2, 2);
  assert.equal(plain.length, 4);
  assert.equal(dense.length, 4);
  // The place is the same in both, because it is in points.
  assert.equal(dense[0].x, plain[0].x);
  assert.equal(dense[0].y, plain[0].y);
  // The size is twice as many pixels on a screen with twice the density.
  assert.equal(dense[0].width, plain[0].width * 2);
  assert.equal(dense[0].height, plain[0].height * 2);
  // The tiles do not sit on top of each other.
  assert.notEqual(dense[0].x, dense[1].x);
  assert.notEqual(dense[0].y, dense[2].y);
});
test('a screen with no density given is treated as one pixel to the point', () => {
  const area = { x: 0, y: 0, width: 1000, height: 800 };
  const none = tileBounds(area, 2, 2);
  const one = tileBounds(area, 2, 2, 1);
  assert.deepEqual(none, one);
  // A density that makes no sense is ignored rather than emptying the tiles.
  const silly = tileBounds(area, 2, 2, 0);
  assert.deepEqual(silly, one);
});
