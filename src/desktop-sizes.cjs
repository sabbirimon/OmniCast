'use strict';

// The sizes the desktop mode of a phone can be opened at.
//
// The desktop mode is a virtual display on the phone, and the size of that
// display is the size of the desktop the user sees. The phone draws the
// windows at that size, so a bigger size means more work for the phone: a
// 4K desktop is four times the pixels of a 1080p one.
//
// The list lives here, and not in the page, because the page is a script
// that cannot require anything, and because the size has to be checked
// against what the phone accepts. The main process and the page have to
// agree on the list, or a size that the page offers would be refused by the
// phone.

// The sizes, in the order they are offered. The first one is the default.
//
// The names are the ones people use for them: a 1280 by 800 desktop is a
// "720p" screen, a 1920 by 1080 one is "1080p", and so on.
const DESKTOP_SIZES = [
  { value: '1280x800', label: '1280 × 800', name: '720p' },
  { value: '1600x900', label: '1600 × 900', name: '900p' },
  { value: '1920x1080', label: '1920 × 1080', name: '1080p' },
  { value: '2560x1440', label: '2560 × 1440', name: '2K' },
  { value: '3840x2160', label: '3840 × 2160', name: '4K' },
  { value: '800x1280', label: '800 × 1280', name: 'portrait' },
  { value: '1080x1920', label: '1080 × 1920', name: 'portrait' },
  { value: '1440x2560', label: '1440 × 2560', name: 'portrait' },
  { value: '2160x3840', label: '2160 × 3840', name: 'portrait' },
];

// The size that is used when the user has not chosen one.
const DEFAULT_SIZE = '1280x800';

// The smallest and the largest a dimension may be. The phone refuses a
// virtual display outside these, so the list stays inside them.
const MINIMUM = 240;
const MAXIMUM = 4096;

/**
 * Whether a size is one the phone accepts.
 *
 * @param {string} value the size, as "widthxheight"
 * @return {boolean} true when the size can be used
 */
function isUsable(value) {
  const size = typeof value === 'string' ? /^(\d{3,4})x(\d{3,4})$/.exec(value) : null;
  if (!size) return false;
  return size.slice(1).every((dimension) => Number(dimension) >= MINIMUM && Number(dimension) <= MAXIMUM);
}

/**
 * The sizes as the page wants them: a list of options, and the default.
 *
 * @return {object} the options and the default
 */
function options() {
  return {
    sizes: DESKTOP_SIZES.map((size) => ({ value: size.value, label: size.label, name: size.name })),
    default: DEFAULT_SIZE,
  };
}

module.exports = { DEFAULT_SIZE, DESKTOP_SIZES, MAXIMUM, MINIMUM, isUsable, options };
