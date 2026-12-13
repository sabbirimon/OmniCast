'use strict';

// Bringing a mirror window to the front.
//
// A mirror is not a window of OmniCast. It is a window of the native client,
// which is a program of its own, and it runs in a bundle of its own so that
// the dock shows the picture of the phone on it. So the app cannot raise that
// window the way it raises its own: the window belongs to another process.
//
// The way the window is found is by its process. The client is started by the
// app, so the app knows the number of the process, and the process is the
// only thing that tells the phone screen apart from the desktop mode: both of
// them run the very same client, out of the very same bundle.
//
// What this module does is work out **whether** a window can be raised on
// this computer, and **how**. The raising itself is left to the caller, so
// that the rule can be tested without a window on the screen.
//
// macOS is the system with an answer. The list of running programs can be
// asked for the one with a given process number, and that program can be
// told to come to the front.
//
// Linux and Windows have no such answer. The system there has no way of
// saying "raise this window" to another program, and asking the desktop
// environment to do it is a thing that differs from one to the next. So on
// those systems the app does what it can: it brings its own window to the
// front, and the mirror window is left where the system put it.

// The words of the AppleScript that raises the window.
//
// The process number is a number the script is given, so it is checked
// before it is put in: the script is not a place where a text can hide.
//
// @param {number} pid the number of the process that owns the window
// @return {string} the script
function frontmostScript(pid) {
  const number = Number(pid);
  if (!Number.isInteger(number) || number <= 0) throw new Error('The process number is not a number.');
  return 'tell application "System Events" to set frontmost of (first process whose unix id is '
    + number + ') to true';
}

// Whether a window can be raised on this computer.
//
// @param {string} platform the platform the app is running on
// @return {boolean} true when the computer can raise another program's window
function canRaise(platform = process.platform) {
  return platform === 'darwin';
}

// The process number of a mirror, from the state of a session.
//
// The number is not published to the page: it is a detail of the computer,
// and the page has no use for it. The main process keeps it and uses it.
//
// @param {object} session a session of the app
// @return {number|undefined} the number of the process that owns the window
function mirrorPid(session) {
  const pid = Number(session?.mirror?.pid);
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  return pid;
}

module.exports = { canRaise, frontmostScript, mirrorPid };
