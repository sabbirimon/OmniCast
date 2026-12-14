'use strict';

// The size of the screen of a phone, remembered.
//
// The size is needed to turn a gesture that the user drew on the group
// window into the pixels of the phone. Asking the phone for it costs about
// 85 milliseconds, because it is an ADB round trip, and that is more than
// the gesture itself takes.
//
// The size only changes when the phone rotates, so it is looked up once and
// kept for a while. The cache is cleared when the group mirror stops, so a
// phone that rotated while the group was running is picked up by the age
// check rather than being wrong forever.

const { displaySize } = require('./group-control.cjs');

// How long a size is kept before it is looked up again.
const MAX_AGE = 30_000;

/**
 * A cache of the screen sizes, keyed by the phone.
 */
class ScreenSizeCache {
  constructor({ maxAge = MAX_AGE, now = () => Date.now() } = {}) {
    this.maxAge = maxAge;
    this.now = now;
    this.sizes = new Map();
  }

  /**
   * The size of a phone, looked up when it is not known.
   *
   * @param {string} key the phone
   * @param {function} lookup asks the phone for its size, and answers with the
   *   width and the height in pixels
   * @return {Promise<object>} the size
   */
  async size(key, lookup) {
    const cached = this.sizes.get(key);
    if (cached && this.now() - cached.at < this.maxAge) return cached.size;
    const size = await lookup();
    // A size that cannot be read is not remembered, so the next gesture tries
    // again instead of failing forever.
    if (size && Number(size.width) >= 2 && Number(size.height) >= 2) {
      this.sizes.set(key, { size: { width: Number(size.width), height: Number(size.height) }, at: this.now() });
    }
    return size;
  }

  /** Forget every size. */
  clear() {
    this.sizes.clear();
  }

  /** Forget the size of one phone. */
  forget(key) {
    this.sizes.delete(key);
  }
}

module.exports = { MAX_AGE, ScreenSizeCache, displaySize };
