'use strict';

// The sessions of a phone, and which of them the page is about.
//
// A phone can have two sessions at once: the phone screen, and the desktop
// mode — the freeform windowing of Android, which opens in a window of its
// own. They are two sessions with two slots, and each of them is closed on
// its own.
//
// So the page has to say which of them it is talking about. The phone screen
// is the one the page shows, and the desktop has its own button. The desktop
// is never the phone screen: when the desktop is the only session that is
// open, the page shows the phone as not mirrored, and the button that starts
// the phone screen stays ready to be pressed.
//
// This is in a file of its own so that the rule can be tested. The page
// scripts are plain browser scripts with no bundler, so a rule that has to
// be proved cannot live inside one of them.

// The sessions of a phone that belong to one connection.
//
// @param {object[]} sessions every session of the app
// @param {string} key the key of the phone
// @param {string} kind the kind of the connection
// @return {object[]} the sessions of that phone on that connection
function sessionsOf(sessions, key, kind) {
  if (!Array.isArray(sessions)) return [];
  return sessions.filter((item) => item && item.key === key && item.kind === kind);
}

// The session of the phone screen.
//
// The desktop mode is a session of its own, so it is never the phone screen.
// When the phone screen is not mirrored there is no session of the phone
// screen, and the page must not pretend that the desktop is one.
//
// @param {object[]} sessions every session of the app
// @param {string} key the key of the phone
// @param {string} kind the kind of the connection
// @return {object|undefined} the session of the phone screen
function phoneScreenSession(sessions, key, kind) {
  return sessionsOf(sessions, key, kind).find((item) => !item.desktop);
}

// The session of the desktop mode.
//
// @param {object[]} sessions every session of the app
// @param {string} key the key of the phone
// @param {string} kind the kind of the connection
// @return {object|undefined} the session of the desktop mode
function desktopSession(sessions, key, kind) {
  return sessionsOf(sessions, key, kind).find((item) => item.desktop);
}

// Whether the phone screen of this connection is already mirrored.
//
// The desktop mode does not count: the phone screen and the desktop are two
// different screens, and the phone screen can be mirrored while the desktop
// is open.
//
// @param {object[]} sessions every session of the app
// @param {string} key the key of the phone
// @param {string} kind the kind of the connection
// @return {boolean} true when the phone screen is already mirrored
function phoneScreenIsRunning(sessions, key, kind) {
  return Boolean(phoneScreenSession(sessions, key, kind));
}

// What the page shows for a phone.
//
// @param {object} state the state of the app
// @param {string} selected the key of the phone that is shown
// @param {string} transport the kind of the connection that is shown
// @return {{phone: object|undefined, route: object|undefined, active: object|undefined, desktop: object|undefined}}
function selection(state, selected, transport) {
  const phone = (state.phones || []).find((item) => item.key === selected);
  const route = phone?.connections.find((item) => item.kind === transport);
  const sessions = state.sessions || [];
  return {
    phone,
    route,
    active: phoneScreenSession(sessions, selected, transport),
    desktop: desktopSession(sessions, selected, transport),
  };
}

const api = {
  desktopSession,
  phoneScreenIsRunning,
  phoneScreenSession,
  selection,
  sessionsOf,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}

// The page loads this as a plain browser script, with no bundler, so the
// rules are also put on the window for the other scripts to use.
if (typeof window !== 'undefined') {
  window.omniSessionView = api;
}
