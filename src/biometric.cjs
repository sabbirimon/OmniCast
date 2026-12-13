'use strict';

// The biometric that opens the app.
//
// The lock of the app is a PIN or a pattern. Both of them are typed or
// drawn, and both of them are something a person can forget, can lose, or
// can have seen over a shoulder. The biometric is the other way of saying
// "it is me": the finger, the face, or whatever the computer itself uses.
//
// How it works
//
// The app makes a random **master secret** and stores it twice:
//
//   the hash   a stretched hash of the master secret, next to the hash of
//              the PIN or the pattern. This is what the app checks.
//
//   the sealed the master secret itself, encrypted by the operating
//              system: the Keychain on a Mac, the credential store on a
//              Windows computer. The operating system only gives it back
//              when it is satisfied the person is the one who is logged
//              in, and on a Mac that means Touch ID.
//
// The PIN or the pattern is checked against the hash of the master secret,
// not against the hash of what was typed. So the biometric is a **second
// key to the same door**: it gives the app back the master secret, and the
// app checks that secret against the same hash the PIN is checked against.
//
// Because the master secret is what the PIN is checked against, the app
// does not have to store two hashes, and a PIN that is set after the
// biometric is enabled is checked the same way as one that is not.
//
// What the app cannot do is promise a biometric the computer does not have.
// A Mac without Touch ID, a computer without a fingerprint reader and a
// Linux box without a passkey all say so, and the option is not offered
// rather than offered and then failing.

// The ways the biometric can be asked for.
const BIOMETRIC_METHODS = ['touchid', 'keystore'];

// Why the app is asking. The operating system shows this to the person, so
// it says what the app is and not what it wants.
const REASON = 'Unlock OmniCast';

// The name of the place the sealed secret is kept in.
const KEY_NAME = 'omnicast-app-lock-biometric';

/**
 * What the computer can do.
 *
 * The answer is asked for once, when the app starts, and the page shows
 * it. A computer that cannot do a biometric says so, and the option is
 * not offered.
 *
 * @param {object} preferences the preferences of Electron
 * @param {object} storage the safe storage of Electron
 * @return {{available: boolean, method: string, label: string, reason: string}}
 *   what the computer can do
 */
function capability(preferences = {}, storage = null) {
  // The system's own prompt. On a Mac it is Touch ID, and it is the only
  // path that asks the person for a finger or a face.
  try {
    if (typeof preferences.canPromptTouchID === 'function' && preferences.canPromptTouchID()) {
      return { available: true, method: 'touchid', label: 'Touch ID', reason: REASON };
    }
  } catch { /* The computer says no. */ }
  // The operating system's own store. On a Mac the Keychain asks for
  // Touch ID before it gives anything back, so it is a biometric too. On a
  // Windows computer the credential store is tied to the account, and on
  // Linux it is the password manager of the desktop.
  try {
    if (storage && typeof storage.isEncryptionAvailable === 'function' && storage.isEncryptionAvailable()) {
      return { available: true, method: 'keystore', label: 'Your computer', reason: REASON };
    }
  } catch { /* The computer says no. */ }
  return { available: false, method: '', label: '', reason: REASON };
}

// What the computer can do, asked once.
//
// Asking the operating system what it can do is not free. On a Mac, the
// question about Touch ID is a round trip through the system's own
// processes, and it takes several milliseconds. The app asks the question
// every time it publishes its state, and it publishes every few seconds,
// so the answer was being paid for again and again for something that never
// changes: the reader of a computer does not change while the app is open.
//
// The answer is therefore kept. `forgetCapability()` throws it away when
// the answer may have changed — when the person has just been asked to
// turn the biometric on, or the computer has just woken up.
let cached = null;

/**
 * What the computer can do, asked once and kept.
 *
 * @param {object} preferences the preferences of Electron
 * @param {object} storage the safe storage of Electron
 * @return {{available: boolean, method: string, label: string, reason: string}}
 *   what the computer can do
 */
function knownCapability(preferences = {}, storage = null) {
  if (!cached) cached = capability(preferences, storage);
  return cached;
}

/**
 * Throw the answer away, so that it is asked for again.
 *
 * The answer can change while the app is open: a fingerprint reader can be
 * plugged in, and the system can be told to forget it. The places where
 * that matters call this.
 */
function forgetCapability() {
  cached = null;
}

/**
 * The label of the biometric, for the page.
 *
 * @param {string} method which way the computer asks
 * @return {string} the words the page shows
 */
function label(method) {
  if (method === 'touchid') return 'Touch ID';
  if (method === 'keystore') return 'Your computer';
  return '';
}

module.exports = { BIOMETRIC_METHODS, REASON, KEY_NAME, capability, forgetCapability, knownCapability, label };
