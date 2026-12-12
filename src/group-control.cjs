'use strict';

const { controls } = require('./controls.cjs');

function members(keys) {
  if (
    !Array.isArray(keys) ||
    !keys.length ||
    keys.some((key) => typeof key !== 'string' || !key || key.length > 512)
  ) {
    throw new Error('Select devices for this group.');
  }
  return [...new Set(keys)];
}

async function forGroup(keys, perform) {
  const targets = members(keys);
  const results = [];
  let next = 0;
  async function worker() {
    while (next < targets.length) {
      const index = next++;
      const key = targets[index];
      try {
        results[index] = { key, ok: true, value: await perform(key) };
      } catch (error) {
        results[index] = { key, ok: false, error: error.message };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, worker));
  return results;
}

function checkAction(action) {
  if (action?.type === 'key' && controls.has(action.key)) return;
  if (action?.type === 'text' && typeof action.text === 'string' && /^[ -~]{1,256}$/.test(action.text))
    return;
  if (
    action?.type === 'gesture' &&
    [action.x, action.y, action.endX, action.endY].every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
    Number.isInteger(action.ms) &&
    action.ms >= 0 &&
    action.ms <= 5000
  )
    return;
  throw new Error('Choose a group control, a valid gesture, or up to 256 printable ASCII characters.');
}

/**
 * The size of the screen of a phone, from the output of dumpsys.
 *
 * @param {string} displays the output of the dumpsys command
 * @return {object} the width and the height in pixels
 */
function displaySize(displays) {
  const primary = String(displays || '')
    .split(/^\s*Display: mDisplayId=/m)
    .slice(1)
    .find((block) => /^0\b/.test(block));
  const size = /\bcur=(\d+)x(\d+)/.exec(primary || '');
  if (!size || +size[1] < 2 || +size[2] < 2)
    throw new Error('Android did not report the current screen size.');
  return { width: +size[1], height: +size[2] };
}

/**
 * The ADB command of a gesture.
 *
 * The size is given by the caller, because it only changes when the phone
 * rotates, and looking it up for every gesture costs more than the gesture
 * itself.
 *
 * @param {object} action the gesture
 * @param {object} size the width and the height of the screen in pixels
 * @return {string[]} the command and its arguments
 */
function gestureArgs(action, size) {
  const width = Number(size?.width), height = Number(size?.height);
  if (!(width >= 2) || !(height >= 2))
    throw new Error('Android did not report the current screen size.');
  const px = (x) => String(Math.round(x * (width - 1)));
  const py = (y) => String(Math.round(y * (height - 1)));
  const from = [px(action.x), py(action.y)];
  const to = [px(action.endX), py(action.endY)];
  if (from[0] === to[0] && from[1] === to[1] && action.ms < 450) return ['input', 'tap', ...from];
  return ['input', 'swipe', ...from, ...to, String(Math.max(1, action.ms))];
}

function nativeGesture(line, token) {
  const fields = line.split(' ');
  if (
    fields.length !== 9 ||
    fields[0] !== 'OMNI_GESTURE' ||
    fields[1] !== token ||
    !fields.slice(2).every((n) => /^\d{1,5}$/.test(n))
  )
    return;
  const [w, h, x, y, endX, endY, ms] = fields.slice(2).map(Number);
  if (w < 2 || h < 2 || x >= w || endX >= w || y >= h || endY >= h || ms > 5000) return;
  return { type: 'gesture', x: x / (w - 1), y: y / (h - 1), endX: endX / (w - 1), endY: endY / (h - 1), ms };
}

/**
 * The tiles of a group mirror, one per phone.
 *
 * The area is the work area of the display, in the logical points the desktop
 * uses. The position of a tile stays in those points, because the desktop
 * places a window by its logical position, but the size is given to the
 * native client in physical pixels, so it is scaled here. Without the scale a
 * tile on a Retina display would be half the size it should be.
 *
 * @param {object} area the work area of the display
 * @param {number} count how many phones there are
 * @param {number} requested how many columns were asked for
 * @param {number} scale the scale of the display
 * @return {object[]} the tiles
 */
function tileBounds(area, count, requested, scale = 1) {
  const columns = Math.min(
    count,
    Number.isInteger(requested) && requested > 0 && requested <= 12
      ? requested
      : Math.max(2, Math.ceil(Math.sqrt((count * area.width) / area.height))),
  );
  const rows = Math.ceil(count / columns);
  const cellW = Math.floor(area.width / columns),
    cellH = Math.floor(area.height / rows);
  const factor = Number.isFinite(scale) && scale > 0 ? scale : 1;
  return Array.from({ length: count }, (_, index) => ({
    x: area.x + (index % columns) * cellW + 4,
    y: area.y + Math.floor(index / columns) * cellH + 4,
    width: Math.max(1, Math.round((cellW - 10) * factor)),
    height: Math.max(1, Math.round((cellH - 38) * factor)),
  }));
}

module.exports = { tileBounds, checkAction, displaySize, forGroup, gestureArgs, members, nativeGesture };
