'use strict';

// What OmniCast is, in words.
//
// The description used to live in three places — the package file, the head
// of the page and the readme — and each one drifted a little from the others.
// It lives here now, so there is one description and the page, the package
// and the build information all read the same one.
//
// The words are written for a person who is searching for what they need:
// they say what the app does, not what it is built from.

/**
 * The one description of the app.
 *
 * @return {object} the name, the summary and the long description
 */
function appInfo() {
  return {
    name: 'OmniCast Studio',
    short: 'Mirror and control Android devices on your desktop over USB or Wi-Fi, with low-latency video, full input control, sound on the phone, the computer or both, recording, transfers and a live wall of many phones.',
    long: 'OmniCast Studio mirrors and controls Android devices on your desktop over USB or Wi-Fi: a live picture with low latency, a keyboard and mouse that reach the phone, sound routed to the phone, the computer or both, screen recording, file transfer, a wall of many phones, and streaming to the platforms people actually use.',
    // The words that say what it is for, for the places that want keywords.
    topics: [
      'Android mirroring',
      'Android screen mirror',
      'scrcpy',
      'ADB',
      'screen recording',
      'phone to computer',
      'live wall',
      'desktop mode',
      'device farm',
    ],
  };
}

module.exports = {
  appInfo,
};
