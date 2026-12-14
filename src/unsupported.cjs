'use strict';

// The error that says "the phone does not have that function".
//
// Not every phone has every function. A gamepad, a clipboard, a launcher
// activity, a desktop mode — some phones simply do not have them, and some
// have them in an older form.
//
// When the app says so, it is not a crash. It is a caution: the person who
// asked for something is told plainly that this phone cannot do it, and the
// technical line from the phone goes under the message so they can see why.
//
// The class lives in its own file because every module raises it, and the
// modules must not depend on the main process to do so.

class UnsupportedError extends Error {
  constructor(message, detail = '') {
    super(message);
    this.name = 'UnsupportedError';
    this.detail = String(detail || '');
  }
}

// The kind of popup a failure gets.
//
// 'caution' means the phone does not have the function.
// 'error' means something broke.
function kindFor(error) {
  return error?.name === 'UnsupportedError' ? 'caution' : 'error';
}

// The short way to raise it.
function unsupported(message, detail = '') {
  return new UnsupportedError(message, detail);
}

module.exports = { UnsupportedError, kindFor, unsupported };
