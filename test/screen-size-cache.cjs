'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { ScreenSizeCache } = require('../src/screen-size-cache.cjs');

// Asking the phone for its size costs an ADB round trip, which is more than
// the gesture itself takes. The size is therefore looked up once and kept,
// and looked up again only when it may have changed.
test('the size of a phone is asked for once and then kept', async () => {
  let asked = 0;
  const cache = new ScreenSizeCache();
  const lookup = async () => {
    asked++;
    return { width: 1080, height: 1920 };
  };
  assert.deepEqual(await cache.size('a', lookup), { width: 1080, height: 1920 });
  assert.deepEqual(await cache.size('a', lookup), { width: 1080, height: 1920 });
  assert.deepEqual(await cache.size('a', lookup), { width: 1080, height: 1920 });
  assert.equal(asked, 1);
});

test('every phone has its own size', async () => {
  let asked = 0;
  const cache = new ScreenSizeCache();
  const lookup = async () => {
    asked++;
    return { width: 1080, height: 1920 };
  };
  await cache.size('a', lookup);
  await cache.size('b', lookup);
  assert.equal(asked, 2);
});

test('a size that is too old is asked for again, because the phone may have rotated', async () => {
  let asked = 0;
  let clock = 1000;
  const cache = new ScreenSizeCache({ maxAge: 100, now: () => clock });
  const lookup = async () => {
    asked++;
    return { width: 1080, height: 1920 };
  };
  await cache.size('a', lookup);
  clock += 50;
  await cache.size('a', lookup);
  assert.equal(asked, 1);
  clock += 100;
  await cache.size('a', lookup);
  assert.equal(asked, 2);
});

test('a size that cannot be read is not kept, so the next gesture tries again', async () => {
  let asked = 0;
  const cache = new ScreenSizeCache();
  const lookup = async () => {
    asked++;
    return { width: 0, height: 0 };
  };
  await cache.size('a', lookup);
  await cache.size('a', lookup);
  assert.equal(asked, 2);
});

test('forgetting the sizes clears the cache', async () => {
  let asked = 0;
  const cache = new ScreenSizeCache();
  const lookup = async () => {
    asked++;
    return { width: 1080, height: 1920 };
  };
  await cache.size('a', lookup);
  cache.clear();
  await cache.size('a', lookup);
  assert.equal(asked, 2);
  await cache.size('a', lookup);
  cache.forget('a');
  await cache.size('a', lookup);
  assert.equal(asked, 3);
});
