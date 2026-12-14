'use strict';

// The lock of the app.
//
// OmniCast mirrors a phone and takes control of it. That makes it worth
// locking: a person who walks away from an unlocked computer has left a
// screen that can tap, type and swipe on their phone.
//
// The lock has two shapes, because people protect a computer in two ways:
//
//   pin      a number, four to eight digits. It is what a PIN pad is for.
//   pattern  a shape drawn on a grid of dots, the way an Android phone is
//            unlocked. It is easier to remember and harder to guess.
//
// The secret is never written down. What is written is a hash of it, with a
// salt of its own, so the file on the disk does not hold the secret itself.
// The hash is stretched with PBKDF2, because a PIN has very few possibilities
// and a plain hash of one would be found in moments.
//
// The lock has to be recoverable. A person who forgets the PIN is not locked
// out of their own machine: the secret is held in a file of its own, in the
// app's own folder, and the file can be deleted from a terminal. The page
// says so, and the file says so too.
//
// The lock is a lock on the app, not on the computer. It does not stop
// anyone who has the account on the computer; it stops the person who finds
// the app open.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// The kinds of lock the app offers.
const LOCK_KINDS = ['pin', 'pattern'];

// The kinds of secret, and what the page shows for each.
const KIND_LABELS = { pin: 'PIN', pattern: 'Pattern' };

// The kinds of secret, and what the page shows for each.
const MODE_LABELS = {
  launch: 'Every time the app is opened',
  idle: 'After the app has been left alone',
};

// The ways the lock can be used.
//
//   launch   the app asks for the secret every time it is opened
//   idle     the app asks for the secret after it has been left alone
//
// The first one is for the person who shares a computer. The second one is
// for the person who leaves their own computer alone for a while.
const LOCK_MODES = ['launch', 'idle'];

// How long the app may be left alone before it asks for the secret again.
const IDLE_MINUTES = [1, 2, 5, 10, 15, 30, 60];

// The number of dots a pattern is drawn on.
const PATTERN_DOTS = 9;

// The fewest dots a pattern may have. One dot is not a pattern, it is a dot.
const PATTERN_MINIMUM = 4;

// The most dots a pattern may have. A pattern that touches every dot of a
// nine-dot grid is not memorable, and it is no safer than a short one.
const PATTERN_MAXIMUM = 9;

// How many times the stretching is done.
//
// The number is a balance. More rounds make the file slower to attack and
// slower to open, and the unlock happens once, so a slower unlock is a fair
// price for a lock that resists a list of every four-digit PIN.
const ROUNDS = 210_000;

// How long the wrong secret is remembered, so that the page can say how
// many tries are left before the lock waits.
const ATTEMPTS_BEFORE_WAIT = 5;

// How long the lock waits after too many wrong tries, in milliseconds.
const WAIT_AFTER_TRIES = 30_000;

/**
 * The settings of the lock, as they are when nothing is set.
 *
 * They are made fresh every time, so that whoever holds them cannot change
 * the defaults of anybody else.
 */
function defaults() {
  return {
    // Whether the app asks for the secret at all.
    enabled: false,
    // Whether the secret is a number or a shape.
    kind: 'pin',
    // When the app asks for it.
    mode: 'launch',
    // How long the app may be left alone, in minutes. Zero means it never
    // asks on its own.
    idleMinutes: 5,
    // Whether the biometric opens the lock as well.
    biometric: false,
  };
}

/**
 * The settings of the lock, read from what was stored.
 *
 * Every part is checked on its own, so a file that holds one unknown value
 * keeps the rest of the lock.
 */
function normalizeAppLock(options = {}) {
  const base = defaults();
  const kind = LOCK_KINDS.includes(String(options.kind)) ? String(options.kind) : base.kind;
  const mode = LOCK_MODES.includes(String(options.mode)) ? String(options.mode) : base.mode;
  const idleMinutes = Number(options.idleMinutes);
  return {
    enabled: typeof options.enabled === 'boolean' ? options.enabled : base.enabled,
    kind,
    mode,
    idleMinutes: IDLE_MINUTES.includes(idleMinutes) ? idleMinutes : base.idleMinutes,
    biometric: typeof options.biometric === 'boolean' ? options.biometric : base.biometric,
  };
}

/**
 * Check that a PIN is one that may be used.
 *
 * A PIN is four to eight digits. It has to be at least four, because a
 * shorter one is found in seconds; it cannot be more than eight, because a
 * longer one is hard to type on a keypad without looking.
 *
 * A PIN of one repeated digit is refused. It is the first thing anybody
 * tries, and there are only ten of them, so it is no secret at all.
 *
 * A run of consecutive digits is *not* refused. "1234" is one of the most
 * common PINs there is, and refusing it would be refusing the person a PIN
 * they had already chosen. The defence against a list of every PIN is the
 * stretching of the hash and the wait after too many wrong tries, not a
 * rule about which numbers are allowed.
 *
 * @param {string} pin the number the person typed
 * @return {string} the reason it cannot be used, or an empty string when it
 *   can
 */
function pinProblem(pin) {
  const text = String(pin ?? '');
  if (!/^\d+$/.test(text)) return 'The PIN must be made of digits only.';
  if (text.length < 4) return 'The PIN must have at least four digits.';
  if (text.length > 8) return 'The PIN must have at most eight digits.';
  if (/^(\d)\1+$/.test(text)) return 'The PIN cannot be the same digit over and over.';
  return '';
}

/**
 * Whether a number is a run of consecutive digits, in either direction.
 *
 * @param {string} text the number
 * @return {boolean} true when the digits go up or down one at a time
 */
function isRun(text) {
  if (text.length < 3) return false;
  let up = true;
  let down = true;
  for (let index = 1; index < text.length; index += 1) {
    const step = Number(text[index]) - Number(text[index - 1]);
    if (step !== 1) up = false;
    if (step !== -1) down = false;
  }
  return up || down;
}

/**
 * The dots of a pattern, whatever shape it arrives in.
 *
 * A pattern may arrive as the list of the dots that were touched, or as the
 * string of those dots with dashes between them. The list is what the person
 * drew, and the string is what travels over the wire, so both are the same
 * pattern and both are accepted.
 *
 * @param {number[]|string} pattern the pattern
 * @return {number[]} the dots it touches, or an empty list when it is not one
 */
function patternDots(pattern) {
  if (Array.isArray(pattern)) return pattern.map(Number);
  const text = String(pattern ?? '').trim();
  if (!text) return [];
  if (!/^\d+(-\d+)*$/.test(text)) return [];
  return text.split('-').map(Number);
}

/**
 * Check that a pattern is one that may be used.
 *
 * A pattern is a list of dot numbers, from zero to eight. The dots may not
 * be the same dot twice, because a line that goes back to the same dot says
 * nothing about the shape.
 *
 * @param {number[]|string} pattern the dots that were touched
 * @return {string} the reason it cannot be used, or an empty string when it
 *   can
 */
function patternProblem(pattern) {
  const list = patternDots(pattern);
  if (!list.length) return 'Draw a pattern first.';
  if (list.some((dot) => !Number.isInteger(dot) || dot < 0 || dot >= PATTERN_DOTS)) {
    return 'The pattern touches a dot that does not exist.';
  }
  if (new Set(list).size !== list.length) return 'The pattern cannot touch the same dot twice.';
  if (list.length < PATTERN_MINIMUM) return 'The pattern must touch at least ' + PATTERN_MINIMUM + ' dots.';
  if (list.length > PATTERN_MAXIMUM) return 'The pattern cannot touch more than ' + PATTERN_MAXIMUM + ' dots.';
  return '';
}

/**
 * The hash of a secret, with a salt of its own.
 *
 * @param {string} secret the number or the shape
 * @param {string} kind what kind of secret it is
 * @return {object} the hash, the salt and the number of rounds
 */
function hashSecret(secret, kind = 'pin') {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(String(secret), salt, ROUNDS, 32, 'sha256');
  return { salt, hash: derived.toString('hex'), rounds: ROUNDS, kind };
}

/**
 * A master secret.
 *
 * The master secret is what the lock really keeps. The PIN or the pattern
 * the person chose is checked against it, and so is the biometric, so the
 * two are two keys to the same door rather than two doors.
 *
 * @return {string} the secret, as text
 */
function newMasterSecret() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * The hash of the master secret.
 *
 * @param {string} master the master secret
 * @return {object} the hash, the salt and the number of rounds
 */
function hashMaster(master) {
  return hashSecret(master, 'master');
}

/**
 * The secret that a typed PIN or a drawn pattern turns into.
 *
 * The typed secret is not kept as it is. It is put through a stretch of its
 * own, so that the file on the disk does not hold the PIN in any form, and so
 * that the PIN and the biometric can be two keys to the same door: the typed
 * secret and the master secret both have to produce the same master.
 *
 * The stretch is one way only, so there is no way back from a master to the
 * PIN that opened it.
 *
 * @param {string} secret the number or the shape that was typed
 * @return {string} the master secret that goes with it
 */
function masterFromSecret(secret) {
  return crypto.pbkdf2Sync(String(secret ?? ''), MASTER_STRETCH_SALT, MASTER_STRETCH_ROUNDS, 32, 'sha256')
    .toString('hex');
}

// The salt and the number of rounds of the stretch that turns a typed secret
// into a master secret.
//
// The salt is the same for everybody, on purpose: the master has to be the
// same every time the person types their PIN, so it cannot depend on
// anything that is kept per lock. The stretch is what the file on the disk
// does not show: what is written is a hash of the master, and the master is
// a stretch of the PIN that no file holds.
const MASTER_STRETCH_SALT = 'omnicast-app-lock-master-v1';
const MASTER_STRETCH_ROUNDS = 120_000;

/**
 * Whether a master secret matches a stored hash.
 *
 * @param {string} master the master secret
 * @param {object} stored what was written to the disk
 * @return {boolean} true when the secret is the right one
 */
function matchesMaster(master, stored) {
  return matchesSecret(String(master ?? ''), stored);
}

/**
 * Whether a secret matches a stored hash.
 *
 * The check always takes the same time, whatever the secret is, so that the
 * time it takes does not say how much of the secret was right.
 *
 * @param {string} secret the number or the shape the person typed
 * @param {object} stored what was written to the disk
 * @return {boolean} true when the secret is the right one
 */
function matchesSecret(secret, stored) {
  if (!stored || typeof stored.hash !== 'string' || typeof stored.salt !== 'string') return false;
  const rounds = Number(stored.rounds) > 0 ? Number(stored.rounds) : ROUNDS;
  let derived;
  try {
    derived = crypto.pbkdf2Sync(String(secret), stored.salt, rounds, 32, 'sha256');
  } catch {
    return false;
  }
  const mine = Buffer.from(derived).toString('hex');
  const theirs = String(stored.hash);
  // The comparison is done in a way that does not stop at the first
  // difference, so that the time it takes does not say how much was right.
  if (mine.length !== theirs.length) return false;
  let difference = 0;
  for (let index = 0; index < mine.length; index += 1) {
    difference |= mine.charCodeAt(index) ^ theirs.charCodeAt(index);
  }
  return difference === 0;
}

/**
 * The shape of a secret, as it is written to the disk.
 *
 * A pattern is a list of numbers, so it is written as a string of digits
 * with the dots separated by dashes. The PIN is written as it is.
 *
 * A pattern may arrive as the list of dots or as the string of dots. Both
 * are the same secret, so both are accepted: the list is what the person
 * drew, and the string is what travels over the wire.
 */
function secretText(secret, kind) {
  if (kind === 'pattern') {
    const dots = patternDots(secret);
    if (dots.length) return dots.join('-');
    return String(secret ?? '');
  }
  return String(secret ?? '');
}

/**
 * The lock of the app.
 *
 * The class holds the secret, the tries that were made against it, and the
 * time the app was last used. The secret itself never leaves the class.
 */
class AppLock {
  /**
   * @param {object} options where the lock is kept
   * @param {string} options.file the file the secret is kept in
   * @param {function} options.now tells the time
   */
  constructor({ file, now = () => Date.now() } = {}) {
    this.file = file;
    this.now = now;
    // The settings of the lock: whether it is on, what kind it is, and when
    // it asks.
    this.settings = defaults();
    // The stored secret, or nothing when there is none.
    this.stored = null;
    this.recoveryHash = null;
    // The master secret, when the lock has one. It is the thing the PIN and
    // the biometric both open.
    this.master = null;
    // The master secret itself, in the memory of the app, when it is known.
    // It is never written to the disk: only its hash is.
    this.masterSecret = null;
    // Whether the app is unlocked right now.
    this.unlocked = true;
    // The wrong tries, and the time the lock started waiting.
    this.tries = 0;
    this.waitingUntil = 0;
    // The time the app was last used.
    this.lastUsed = 0;
  }

  /**
   * Read the lock from the disk.
   *
   * A file that cannot be read is treated as no lock at all, so that a
   * damaged file cannot leave the app unusable.
   */
  load() {
    this.stored = null;
    this.master = null;
    this.settings = defaults();
    if (!this.file || !fs.existsSync(this.file)) return this.settings;
    let data;
    try {
      data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      return this.settings;
    }
    if (!data || typeof data !== 'object') return this.settings;
    this.settings = normalizeAppLock(data.settings || {});
    // A file that says the lock is on but holds no usable secret is treated
    // as no lock: a lock that cannot be opened is worse than no lock.
    if (this.settings.enabled && data.secret && typeof data.secret.hash === 'string') {
      this.stored = data.secret;
    } else if (!data.secret || typeof data.secret.hash !== 'string') {
      this.settings.enabled = false;
    }
    // The master secret is kept only when the file holds its hash. The
    // secret itself lives in the operating system's store, not here.
    if (data.master && typeof data.master.hash === 'string' && data.master.sealed) {
      this.master = data.master;
    } else {
      this.master = null;
      this.settings.biometric = false;
    }
    this.recoveryHash = this.stored && /^[a-f0-9]{64}$/.test(data.recoveryHash) ? data.recoveryHash : null;
    this.lastUsed = Number(data.lastUsed) || 0;
    return this.settings;
  }

  /**
   * Write the lock to the disk.
   *
   * The file is written whole, so a change never leaves half a file behind.
   * It is written for the owner only, because it holds the hash of a secret.
   */
  save() {
    if (!this.file) return;
    const data = {
      settings: this.settings,
      secret: this.stored,
      recoveryHash: this.recoveryHash,
      master: this.master,
      lastUsed: this.lastUsed,
    };
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
    fs.renameSync(this.file + '.tmp', this.file);
  }

  /**
   * Whether the app is locked right now.
   *
   * The lock is on when it was turned on and the secret has not been given
   * yet. In the idle mode it also comes back when the app has been left
   * alone for longer than the chosen time.
   */
  isLocked() {
    if (!this.settings.enabled || !this.stored) return false;
    if (this.unlocked) {
      if (this.settings.mode !== 'idle') return false;
      const limit = this.settings.idleMinutes * 60_000;
      if (!limit) return false;
      return this.now() - this.lastUsed >= limit;
    }
    return true;
  }

  /**
   * How long the lock waits before it lets another try through.
   *
   * @return {number} the milliseconds left, or zero when a try is allowed
   */
  waitRemaining() {
    return Math.max(0, this.waitingUntil - this.now());
  }

  /**
   * Set the secret, and turn the lock on.
   *
   * The secret is checked before it is stored, so a secret that is too
   * short is never written and can never lock the person out.
   *
   * @param {string|number[]} secret the number or the shape
   * @param {string} kind what kind of secret it is
   * @return {string} the reason it cannot be used, or an empty string when it
   *   was stored
   */
  setSecret(secret, kind = this.settings.kind) {
    const problem = kind === 'pattern' ? patternProblem(secret) : pinProblem(secret);
    if (problem) return problem;
    // What is kept is the hash of the master secret, and the master secret is
    // a stretch of what was typed. The typed secret and the biometric are two
    // keys to the same door: both of them have to produce the same master.
    const master = masterFromSecret(secretText(secret, kind));
    this.stored = hashSecret(master, 'master');
    this.masterSecret = master;
    this.settings.kind = kind;
    this.settings.enabled = true;
    this.unlocked = true;
    this.tries = 0;
    this.waitingUntil = 0;
    this.save();
    return '';
  }

  /**
   * Turn the lock off and forget the secret.
   *
   * The secret is only forgotten when the person gives it, so that a locked
   * app cannot be unlocked by asking for the settings.
   */
  issueRecoveryCode(secret) {
    if (!this.stored || this.isLocked() || !this.matches(secret).ok) throw new Error('Confirm the current PIN or pattern.');
    const code = crypto.randomBytes(16).toString('hex').toUpperCase();
    this.recoveryHash = crypto.createHash('sha256').update(code).digest('hex');
    this.save();
    return code.match(/.{4}/g).join('-');
  }

  resetWithCode(code, newPin) {
    if (!this.recoveryHash || this.waitRemaining()) return 'Recovery unavailable. Check your code or try again later.';
    const normalized = typeof code === 'string' ? code.replace(/[- ]/g, '').toUpperCase() : '';
    const hash = crypto.createHash('sha256').update(normalized).digest();
    if (!crypto.timingSafeEqual(hash, Buffer.from(this.recoveryHash, 'hex'))) {
      if (++this.tries >= ATTEMPTS_BEFORE_WAIT) { this.tries = 0; this.waitingUntil = this.now() + WAIT_AFTER_TRIES; }
      return 'The recovery code was not accepted.';
    }
    const problem = pinProblem(newPin);
    if (problem) return problem;
    this.recoveryHash = null;
    this.master = null;
    this.settings.biometric = false;
    return this.setSecret(newPin, 'pin');
  }

  clearSecret(secret) {
    if (!this.stored) {
      this.settings.enabled = false;
      this.settings.biometric = false;
      this.master = null;
      this.masterSecret = null;
      this.save();
      return '';
    }
    // The answer of matches() is an object, so it is the "ok" of it that is
    // looked at. Without that, a wrong secret would turn the lock off.
    if (!this.matches(secret).ok) return 'That is not the right secret.';
    this.stored = null;
    this.recoveryHash = null;
    this.settings.enabled = false;
    this.settings.biometric = false;
    this.master = null;
    this.masterSecret = null;
    this.unlocked = true;
    this.tries = 0;
    this.waitingUntil = 0;
    this.save();
    return '';
  }

  /**
   * Turn the biometric on.
   *
   * The master secret is put in the store of the operating system, sealed by
   * it, and only its hash is written in the lock's own file. The store only
   * gives it back when the computer is satisfied the person is the one who
   * is logged in.
   *
   * @param {string} sealed the master secret, encrypted by the operating
   *   system
   * @return {string} the reason it cannot be turned on, or an empty string
   *   when it was
   */
  enableBiometric(sealed) {
    if (!this.stored) return 'Give a secret first, then turn the biometric on.';
    if (!sealed) return 'The computer did not keep the secret.';
    this.master = { sealed: String(sealed), hash: hashMaster(this.masterSecret || '').hash };
    this.settings.biometric = true;
    this.save();
    return '';
  }

  /**
   * Turn the biometric off, and forget the sealed master secret.
   *
   * The secret that was typed is still the way in: the lock keeps working,
   * and only the biometric is taken away.
   */
  disableBiometric() {
    this.settings.biometric = false;
    this.master = null;
    this.save();
    return '';
  }

  /**
   * Open the lock with the master secret the biometric gave back.
   *
   * The master secret is checked against the same hash the typed secret is
   * checked against, so it is the same door with a second key.
   *
   * @param {string} master the master secret, from the store of the operating
   *   system
   * @return {object} whether it was right, and what to tell the person
   */
  unlockWithMaster(master) {
    if (!this.stored) return { ok: false, message: 'No secret has been set.', tries: this.tries };
    const wait = this.waitRemaining();
    if (wait > 0) {
      return { ok: false, message: 'Too many wrong tries. Try again in ' + Math.ceil(wait / 1000) + ' seconds.',
        tries: this.tries, wait };
    }
    if (master && matchesSecret(String(master), this.stored)) {
      this.tries = 0;
      this.waitingUntil = 0;
      this.unlocked = true;
      this.lastUsed = this.now();
      this.save();
      return { ok: true, message: 'Unlocked.', tries: 0 };
    }
    this.tries += 1;
    if (this.tries >= ATTEMPTS_BEFORE_WAIT) {
      this.waitingUntil = this.now() + WAIT_AFTER_TRIES;
      this.tries = 0;
    }
    const left = Math.max(0, ATTEMPTS_BEFORE_WAIT - this.tries);
    return { ok: false, message: 'That is not the right secret.', tries: this.tries, left, wait: this.waitRemaining() };
  }

  /**
   * Whether a secret is the right one.
   *
   * A wrong secret counts as a try, and too many wrong tries make the lock
   * wait. The secret is not checked at all while the lock is waiting.
   *
   * @param {string|number[]} secret the number or the shape the person gave
   * @return {object} whether it was right, and what to tell the person
   */
  matches(secret) {
    if (!this.stored) return { ok: false, message: 'No secret has been set.', tries: this.tries };
    const wait = this.waitRemaining();
    if (wait > 0) {
      return { ok: false, message: 'Too many wrong tries. Try again in ' + Math.ceil(wait / 1000) + ' seconds.',
        tries: this.tries, wait };
    }
    // The typed secret is turned into a master secret, and the master secret
    // is checked against the hash that is kept. The biometric hands back the
    // master secret itself, so the two are two keys to the same door.
    const text = secretText(secret, this.settings.kind);
    const master = text === this.masterSecret ? text : masterFromSecret(text);
    if (master && matchesSecret(master, this.stored)) {
      this.tries = 0;
      this.waitingUntil = 0;
      this.unlocked = true;
      this.lastUsed = this.now();
      this.save();
      return { ok: true, message: 'Unlocked.', tries: 0 };
    }
    this.tries += 1;
    if (this.tries >= ATTEMPTS_BEFORE_WAIT) {
      this.waitingUntil = this.now() + WAIT_AFTER_TRIES;
      this.tries = 0;
    }
    const left = Math.max(0, ATTEMPTS_BEFORE_WAIT - this.tries);
    return { ok: false, message: 'That is not the right secret.', tries: this.tries, left, wait: this.waitRemaining() };
  }

  /**
   * Lock the app again, without forgetting the secret.
   *
   * This is what the page calls when the person asks to lock it now.
   */
  lockNow() {
    if (!this.stored) return false;
    this.unlocked = false;
    this.lastUsed = 0;
    this.save();
    return true;
  }

  /**
   * Say that the app was used, so the idle timer starts again.
   */
  touch() {
    this.lastUsed = this.now();
    if (this.stored) this.save();
  }

  /**
   * The public shape of the lock, for the page.
   *
   * The secret is never in it. The page only learns whether the lock is on,
   * what kind it is, and whether it has to ask right now.
   */
  describe() {
    return {
      hasRecoveryCode: Boolean(this.recoveryHash),
      enabled: this.settings.enabled,
      kind: this.settings.kind,
      mode: this.settings.mode,
      idleMinutes: this.settings.idleMinutes,
      locked: this.isLocked(),
      hasSecret: Boolean(this.stored),
      hasMaster: Boolean(this.master),
      biometric: this.settings.biometric && Boolean(this.master),
      tries: this.tries,
      wait: this.waitRemaining(),
    };
  }
}

module.exports = {
  LOCK_KINDS,
  LOCK_MODES,
  KIND_LABELS,
  MODE_LABELS,
  IDLE_MINUTES,
  PATTERN_DOTS,
  PATTERN_MINIMUM,
  PATTERN_MAXIMUM,
  ROUNDS,
  ATTEMPTS_BEFORE_WAIT,
  WAIT_AFTER_TRIES,
  MASTER_STRETCH_SALT,
  MASTER_STRETCH_ROUNDS,
  defaults,
  normalizeAppLock,
  pinProblem,
  patternProblem,
  patternDots,
  isRun,
  hashSecret,
  matchesSecret,
  secretText,
  newMasterSecret,
  hashMaster,
  matchesMaster,
  masterFromSecret,
  AppLock,
};
