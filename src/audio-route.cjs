'use strict';

// The audio route.
//
// The sound of a mirror can be heard in several places at once, and the choice
// is separate from the choice of what is heard:
//
//   device  the sound plays on the phone itself. The phone keeps its own
//           speaker, and the computer stays quiet.
//   pc      the sound plays on the computer, through the speakers of the
//           machine. This is what a mirror does when nothing is chosen.
//   clients the sound is played by the *other* phones that are mirrored, so
//           a room of phones hears the same thing, and this computer stays
//           quiet.
//
// Two of the routes combine these:
//
//   device+pc  the phone keeps playing its own sound, and the computer plays
//              it too. The phone is not silenced, so anyone standing at the
//              phone hears it, and the person at the computer hears it
//              through the better speakers of the machine.
//   off        the sound is not heard anywhere.
//
// The route only moves where the sound is heard. Whether anything is heard at
// all is the choice of the sound source, which stays where it was.

// The route the user gets when nothing was chosen, and the route an unknown
// choice falls back to.
//
// The phone is the safe default: a mirror that shows a phone should not take
// the sound away from it, and the phone's own volume is what the user knows.
const DEFAULT_ROUTE = 'device';

/**
 * The routes the sound can take.
 */
const AUDIO_ROUTES = ['device', 'pc', 'clients', 'device+pc', 'off'];

/**
 * The routes that are shown on the page, with the words that explain them.
 */
const AUDIO_ROUTE_ITEMS = [
  ['device', 'On the phone'],
  ['pc', 'On this computer'],
  ['clients', 'On the other phones'],
  ['device+pc', 'On the phone and this computer'],
  ['off', 'Nowhere (muted)'],
];

/**
 * A short sentence about a route, for the page.
 *
 * The page cannot require() this module, so the hints are published to it in
 * the snapshot and the page reads them from there.
 */
const AUDIO_ROUTE_HINTS = {
  device: 'The phone plays its own sound. This computer stays quiet.',
  pc: 'The sound is played on this computer.',
  clients: 'The sound is taken from the phone and played on the other phones that are mirrored.',
  'device+pc': 'The phone keeps playing its own sound, and this computer plays it too.',
  off: 'The sound is not heard anywhere.',
};

/**
 * The route a choice names.
 *
 * An unknown choice is the safe one: the phone keeps its own sound.
 *
 * @param {string} route the route the user chose
 * @return {string} one of the routes
 */
function audioRoute(route) {
  return AUDIO_ROUTES.includes(String(route)) ? String(route) : DEFAULT_ROUTE;
}

/**
 * Whether the sound is played on the computer.
 *
 * The computer plays the sound itself, and the phone keeps its own speaker
 * quiet, so the sound is not heard twice.
 *
 * @param {string} route the route in use
 * @return {boolean}
 */
function playsOnComputer(route) {
  const value = audioRoute(route);
  return value === 'pc' || value === 'device+pc';
}

/**
 * Whether the sound is played on the other phones.
 *
 * @param {string} route the route in use
 * @return {boolean}
 */
function playsOnClients(route) {
  return audioRoute(route) === 'clients';
}

/**
 * Whether the phone keeps playing its own sound.
 *
 * On the "device" route the phone plays its own media, so the computer asks
 * the phone for no audio at all. The same is true of the "device+pc" route:
 * the phone is not silenced, it simply plays on as well as the computer.
 *
 * @param {string} route the route in use
 * @return {boolean}
 */
function phoneKeepsSound(route) {
  const value = audioRoute(route);
  return value === 'device' || value === 'device+pc';
}

/**
 * Whether the phone is silenced so that the sound is heard only elsewhere.
 *
 * This is what makes the "clients" route different from "device+pc": the
 * other phones make the sound and the phone itself is quiet.
 *
 * @param {string} route the route in use
 * @return {boolean}
 */
function phoneSilenced(route) {
  const value = audioRoute(route);
  return value === 'pc' || value === 'clients';
}

/**
 * The sound source that is used for a route.
 *
 * The route does not change what is heard, only where it is heard. A route
 * that plays on the clients needs the sound of the phone, and the computer
 * has to stay quiet while it does.
 *
 * The "device+pc" route needs the "playback" source, because the phone has to
 * keep playing while the computer takes a copy of the same mix. The client
 * refuses to duplicate the audio of any other source.
 *
 * @param {string} source the source the user chose
 * @param {string} route the route in use
 * @return {string} the source that is used
 */
function sourceForRoute(source, route) {
  const value = String(source || 'off');
  if (value === 'off') return 'off';
  if (audioRoute(route) === 'off') return 'off';
  if (audioRoute(route) === 'device+pc') return 'playback';
  if (audioRoute(route) === 'clients') {
    // The clients play the sound of the phone, so the phone has to give up
    // its own speaker and the computer has to be quiet.
    return value;
  }
  return value;
}

/**
 * Whether the computer should play the sound itself.
 *
 * @param {object} options
 * @param {string} options.source the sound source in use
 * @param {string} options.route the route in use
 * @return {boolean}
 */
function computerPlayback({ source, route }) {
  const value = audioRoute(route);
  if (value === 'device' || value === 'clients' || value === 'off') return false;
  return String(source || 'off') !== 'off';
}

/**
 * Whether the sound has to be captured from the phone for this route.
 *
 * On the "device" route nothing is taken from the phone: the phone plays its
 * own media. On the "off" route nothing is heard, so nothing is taken. On the
 * other routes the sound is taken, so the capture has to stay on.
 *
 * @param {object} options
 * @param {string} options.source the sound source in use
 * @param {string} options.route the route in use
 * @return {boolean}
 */
function capturesSound({ source, route }) {
  const value = audioRoute(route);
  if (value === 'device' || value === 'off') return false;
  return String(source || 'off') !== 'off';
}

/**
 * Whether the sound is taken and the phone keeps playing it as well.
 *
 * This is the "both" route, and it is the one the client answers with
 * --audio-dup, which is only valid with the "playback" source.
 *
 * @param {string} route the route in use
 * @return {boolean}
 */
function duplicatesSound(route) {
  return audioRoute(route) === 'device+pc';
}

/**
 * A short sentence about a route, for the page.
 *
 * @param {string} route the route in use
 * @return {string}
 */
function routeHint(route) {
  return AUDIO_ROUTE_HINTS[audioRoute(route)] || AUDIO_ROUTE_HINTS[DEFAULT_ROUTE];
}

/**
 * Whether a phone can play the sound and let this computer play it as well.
 *
 * The client duplicates the audio with a playback capture, and Android only
 * allows that capture from Android 13 (API 33). On an older phone the capture
 * refuses to start, so the "both" route cannot work there and the sound has
 * to stay on the phone.
 *
 * @param {number} sdk the Android API level of the phone
 * @return {boolean}
 */
function canDuplicateSound(sdk) {
  return Number(sdk) >= 33;
}

/**
 * The route a phone can actually use.
 *
 * A route that the phone cannot do falls back to the one that always works,
 * so a mirror never ends up silent because of a choice it cannot honour.
 *
 * @param {string} route the route the user chose
 * @param {number} sdk the Android API level of the phone
 * @return {string} the route that is used
 */
function routeForPhone(route, sdk) {
  const value = audioRoute(route);
  if (value === 'device+pc' && !canDuplicateSound(sdk)) return 'device';
  return value;
}

/**
 * The route that a group wall uses for a follower phone.
 *
 * On the "clients" route the follower phones are the ones that make the
 * sound, so the follower mirrors take their sound with no playback on this
 * computer. On every other route the followers are silent, exactly as they
 * were before.
 *
 * @param {string} route the route the user chose
 * @return {object} the options a follower mirror uses
 */
function followerOptions(route) {
  if (audioRoute(route) === 'clients') {
    // The follower plays its own media on its own speaker, so nothing is
    // taken from it and nothing is played on this computer.
    return { audio: 'off', audioRoute: 'device' };
  }
  return { audio: 'off' };
}

/**
 * The route that the lead phone of a group wall uses.
 *
 * On the "clients" route the computer must stay quiet, but the sound still
 * has to be taken from the lead phone, because that is the sound the
 * followers are meant to hear.
 *
 * @param {string} route the route the user chose
 * @param {string} source the sound source in use
 * @return {object} the options the lead mirror uses
 */
function leaderOptions(route, source) {
  const value = audioRoute(route);
  if (value === 'clients') {
    return { audio: source === 'off' ? 'off' : source, audioRoute: 'clients' };
  }
  if (value === 'device+pc') {
    return { audio: source === 'off' ? 'off' : source, audioRoute: 'device+pc' };
  }
  return { audio: 'off' };
}

module.exports = {
  AUDIO_ROUTES,
  AUDIO_ROUTE_HINTS,
  AUDIO_ROUTE_ITEMS,
  DEFAULT_ROUTE,
  audioRoute,
  canDuplicateSound,
  capturesSound,
  computerPlayback,
  duplicatesSound,
  followerOptions,
  leaderOptions,
  phoneKeepsSound,
  phoneSilenced,
  playsOnClients,
  playsOnComputer,
  routeForPhone,
  routeHint,
  sourceForRoute,
};
