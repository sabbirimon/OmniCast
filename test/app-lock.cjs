'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  LOCK_KINDS,
  LOCK_MODES,
  IDLE_MINUTES,
  PATTERN_DOTS,
  PATTERN_MINIMUM,
  ROUNDS,
  defaults,
  normalizeAppLock,
  pinProblem,
  patternProblem,
  patternDots,
  isRun,
  hashSecret,
  matchesSecret,
  secretText,
  masterFromSecret,
  AppLock,
} = require('../src/app-lock.cjs');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
const lockUi = fs.readFileSync(path.join(root, 'src', 'ui', 'lock-ui.js'), 'utf8');
const page = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const preferences = fs.readFileSync(path.join(root, 'src', 'preferences.cjs'), 'utf8');

// A lock that keeps its file in a folder of its own.
function lockInAFolder(overrides = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-lock.'));
  const lock = new AppLock({ file: path.join(folder, 'app-lock.json'), ...overrides });
  return { lock, folder };
}

test('the lock is off by default', () => {
  const base = defaults();
  assert.equal(base.enabled, false);
  assert.equal(base.kind, 'pin');
  assert.equal(base.mode, 'launch');
});

test('the defaults are made fresh every time', () => {
  // Whoever holds the defaults must not be able to change them for anyone
  // else.
  const first = defaults();
  first.enabled = true;
  assert.equal(defaults().enabled, false);
});

test('a PIN has to be four to eight digits', () => {
  assert.equal(pinProblem('1234'), '');
  assert.equal(pinProblem('12345678'), '');
  assert.match(pinProblem('123'), /at least four/);
  assert.match(pinProblem('123456789'), /at most eight/);
  assert.match(pinProblem('12a4'), /digits only/);
  assert.match(pinProblem(''), /digits only/);
});

test('a PIN of one repeated digit is refused', () => {
  // It is the first thing anybody tries, so a lock that accepts it is a
  // decoration.
  assert.match(pinProblem('1111'), /same digit/);
  assert.match(pinProblem('0000'), /same digit/);
});

test('a PIN of consecutive digits is allowed', () => {
  // "1234" is one of the most common PINs there is. Refusing it would be
  // refusing the person a PIN they had already chosen, and the defence
  // against a list of every PIN is the stretching of the hash and the wait
  // after too many wrong tries.
  assert.equal(pinProblem('1234'), '');
  assert.equal(pinProblem('4321'), '');
  assert.equal(pinProblem('1357'), '');
});

test('the runs are found in both directions', () => {
  assert.equal(isRun('123'), true);
  assert.equal(isRun('321'), true);
  assert.equal(isRun('12'), false);
  assert.equal(isRun('135'), false);
});

test('a pattern has to touch at least four dots', () => {
  assert.equal(patternProblem([0, 1, 2, 5]), '');
  assert.equal(patternProblem([0, 1, 2, 3, 4, 5, 6, 7, 8]), '');
  assert.match(patternProblem([0, 1, 2]), /at least 4/);
  assert.match(patternProblem([]), /Draw a pattern/);
});

test('a pattern cannot touch the same dot twice', () => {
  assert.match(patternProblem([0, 1, 0, 2]), /same dot twice/);
});

test('a pattern cannot touch a dot that does not exist', () => {
  assert.match(patternProblem([0, 1, 2, 9]), /does not exist/);
  assert.match(patternProblem([0, 1, 2, -1]), /does not exist/);
});

test('the pattern has nine dots', () => {
  assert.equal(PATTERN_DOTS, 9);
  assert.equal(PATTERN_MINIMUM, 4);
});

test('the secret is not written down', () => {
  // What is kept is a hash. The secret itself must not be in it.
  const stored = hashSecret('1234', 'pin');
  assert.ok(stored.hash);
  assert.ok(stored.salt);
  assert.ok(!JSON.stringify(stored).includes('1234'));
  assert.equal(stored.rounds, ROUNDS);
});

test('two hashes of the same secret are different', () => {
  // The salt is of its own, so the same secret does not give the same file
  // twice.
  const first = hashSecret('1234', 'pin');
  const second = hashSecret('1234', 'pin');
  assert.notEqual(first.hash, second.hash);
  assert.notEqual(first.salt, second.salt);
});

test('the right secret is recognised and the wrong one is not', () => {
  const stored = hashSecret('1234', 'pin');
  assert.equal(matchesSecret('1234', stored), true);
  assert.equal(matchesSecret('1235', stored), false);
  assert.equal(matchesSecret('', stored), false);
});

test('a stored hash that is broken matches nothing', () => {
  assert.equal(matchesSecret('1234', null), false);
  assert.equal(matchesSecret('1234', {}), false);
  assert.equal(matchesSecret('1234', { hash: 'x' }), false);
  assert.equal(matchesSecret('1234', { hash: 'x', salt: 'y' }), false);
});

test('a pattern is written as the dots it touches', () => {
  assert.equal(secretText([0, 1, 2, 5], 'pattern'), '0-1-2-5');
  assert.equal(secretText('1234', 'pin'), '1234');
});

test('a pattern is the same whether it is a list or a string', () => {
  // The list is what the person drew and the string is what travels over
  // the wire, so both have to be the same secret.
  assert.deepEqual(patternDots([0, 1, 2, 5]), [0, 1, 2, 5]);
  assert.deepEqual(patternDots('0-1-2-5'), [0, 1, 2, 5]);
  assert.equal(secretText('0-1-2-5', 'pattern'), secretText([0, 1, 2, 5], 'pattern'));
  assert.equal(patternProblem('0-1-2-5'), '');
  assert.equal(patternProblem([0, 1, 2, 5]), '');
});

test('a pattern that is not one is refused', () => {
  assert.match(patternProblem('not-a-pattern'), /Draw a pattern first/);
  assert.match(patternProblem('0-1-2-99'), /does not exist/);
  assert.match(patternProblem(''), /Draw a pattern first/);
});

test('the settings of the lock are read one part at a time', () => {
  const read = normalizeAppLock({ enabled: true, kind: 'pattern', mode: 'idle', idleMinutes: 15 });
  assert.equal(read.enabled, true);
  assert.equal(read.kind, 'pattern');
  assert.equal(read.mode, 'idle');
  assert.equal(read.idleMinutes, 15);
});

test('an unknown part of the lock falls back to the default', () => {
  const read = normalizeAppLock({ kind: 'telepathy', mode: 'never', idleMinutes: 3 });
  assert.equal(read.kind, 'pin');
  assert.equal(read.mode, 'launch');
  assert.equal(read.idleMinutes, 5);
});

test('the choices of the lock are the ones the page offers', () => {
  // The page cannot require() the module, so the list is published by the
  // main process. The page offers what the module knows.
  assert.ok(main.includes('appLockKinds: LOCK_KINDS'));
  assert.ok(main.includes('appLockModes: LOCK_MODES'));
  assert.ok(main.includes('appLockIdleMinutes: IDLE_MINUTES'));
  assert.deepEqual(LOCK_KINDS, ['pin', 'pattern']);
  assert.deepEqual(LOCK_MODES, ['launch', 'idle']);
  assert.ok(IDLE_MINUTES.includes(5));
});

test('the lock is in the preferences', () => {
  assert.ok(preferences.includes('appLock: appLockDefaults()'));
  assert.ok(preferences.includes('appLock: normalizeAppLock'));
});

test('the secret is not in the preferences', () => {
  // The preferences file can be copied or shared, so the secret cannot be
  // in it. The secret is in a file of its own.
  assert.ok(!/appLock[^\n]*secret/i.test(preferences));
});

test('the lock is on in the page', () => {
  assert.ok(page.includes('id="app-lock-screen"'));
  assert.ok(page.includes('id="lock-pin-pad"'));
  assert.ok(page.includes('id="lock-pattern-pad"'));
  assert.ok(page.includes('lock-ui.js'));
});

test('the page asks the main process whether the app is locked', () => {
  // The page must not decide for itself: the main process holds the
  // secret, so it is the only one that can say so.
  assert.ok(renderer.includes('window.omniLock?.render(state.appLock)'));
});

test('the secret is checked in the main process and nowhere else', () => {
  assert.ok(main.includes("handle('app-lock-unlock'"));
  assert.ok(main.includes("handle('app-lock-set'"));
  assert.ok(main.includes("handle('app-lock-clear'"));
  // The page never decides whether a secret is right.
  assert.ok(!/matchesSecret/.test(renderer));
  assert.ok(!/matchesSecret/.test(lockUi));
});

test('the lock holds the app while it is locked', () => {
  // A locked app that could still start a mirror would not be locked at
  // all, so the guard is in the one place every message goes through.
  assert.ok(main.includes('LOCK_FREE_MESSAGES'));
  assert.ok(main.includes('appLock.isLocked() && !LOCK_FREE_MESSAGES.has(name)'));
});

test('the messages that are let through are the ones of the lock', () => {
  for (const name of ['app-lock', 'app-lock-unlock', 'app-lock-set', 'app-lock-clear', 'app-lock-now']) {
    assert.ok(main.includes("'" + name + "'"), name + ' is not let through.');
  }
});

test('the secret is not kept in the page', () => {
  // The field is emptied straight after the secret is sent.
  assert.ok(renderer.includes("delete values.appLockSecret"));
  assert.ok(renderer.includes("if (field) field.value = ''"));
});

test('the lock is set and read from the main process', () => {
  const { lock, folder } = lockInAFolder();
  try {
    assert.equal(lock.settings.enabled, false);
    assert.equal(lock.setSecret('1234', 'pin'), '');
    assert.equal(lock.settings.enabled, true);
    assert.ok(lock.stored);
    assert.ok(fs.existsSync(path.join(folder, 'app-lock.json')));
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a secret that cannot be used is not stored', () => {
  // A secret that is too short would lock the person out of their own
  // machine, so it is refused before it is written.
  const { lock, folder } = lockInAFolder();
  try {
    assert.match(lock.setSecret('12', 'pin'), /at least four/);
    assert.equal(lock.stored, null);
    assert.equal(lock.settings.enabled, false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the lock is read back from the disk', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    const other = new AppLock({ file: path.join(folder, 'app-lock.json') });
    other.load();
    assert.equal(other.settings.enabled, true);
    assert.equal(other.matches('1234').ok, true);
    assert.equal(other.matches('9999').ok, false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the file of the lock is not readable by anyone else', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    const mode = fs.statSync(path.join(folder, 'app-lock.json')).mode & 0o777;
    assert.equal(mode, 0o600, 'The file of the lock is readable by others.');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the lock is not on when the file was deleted', () => {
  // This is the way out: a person who forgets the secret deletes the file
  // and the lock is gone. The app must not refuse to start because of it.
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    fs.rmSync(path.join(folder, 'app-lock.json'));
    const other = new AppLock({ file: path.join(folder, 'app-lock.json') });
    other.load();
    assert.equal(other.settings.enabled, false);
    assert.equal(other.isLocked(), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a file that cannot be read is treated as no lock', () => {
  // A damaged file must not leave the app unusable.
  const { lock, folder } = lockInAFolder();
  try {
    fs.writeFileSync(path.join(folder, 'app-lock.json'), 'this is not json');
    lock.load();
    assert.equal(lock.settings.enabled, false);
    assert.equal(lock.isLocked(), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a lock that is on but has no secret is treated as no lock', () => {
  // A lock that asks for something nobody knows is worse than no lock.
  const { lock, folder } = lockInAFolder();
  try {
    fs.writeFileSync(path.join(folder, 'app-lock.json'), JSON.stringify({
      settings: { enabled: true, kind: 'pin', mode: 'launch', idleMinutes: 5 },
      secret: null,
    }));
    lock.load();
    assert.equal(lock.settings.enabled, false);
    assert.equal(lock.isLocked(), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the lock is on until the secret is given', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    lock.lockNow();
    assert.equal(lock.isLocked(), true);
    assert.equal(lock.matches('1234').ok, true);
    assert.equal(lock.isLocked(), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the lock comes back after the app has been left alone', () => {
  let now = 1_000_000;
  const { lock, folder } = lockInAFolder({ now: () => now });
  try {
    lock.settings.mode = 'idle';
    lock.settings.idleMinutes = 5;
    lock.setSecret('1234', 'pin');
    lock.touch();
    assert.equal(lock.isLocked(), false);
    // Not yet long enough.
    now += 4 * 60_000;
    assert.equal(lock.isLocked(), false);
    // Long enough now.
    now += 2 * 60_000;
    assert.equal(lock.isLocked(), true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the lock does not come back on its own when it is set to the launch', () => {
  let now = 1_000_000;
  const { lock, folder } = lockInAFolder({ now: () => now });
  try {
    lock.settings.mode = 'launch';
    lock.setSecret('1234', 'pin');
    lock.touch();
    now += 60 * 60_000;
    assert.equal(lock.isLocked(), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('too many wrong tries make the lock wait', () => {
  let now = 1_000_000;
  const { lock, folder } = lockInAFolder({ now: () => now });
  try {
    lock.setSecret('1234', 'pin');
    lock.lockNow();
    for (let count = 0; count < 5; count += 1) {
      assert.equal(lock.matches('9999').ok, false);
    }
    // The lock waits now, so even the right secret is refused.
    assert.equal(lock.matches('1234').ok, false);
    assert.ok(lock.waitRemaining() > 0);
    // The wait is over after half a minute.
    now += 31_000;
    assert.equal(lock.matches('1234').ok, true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the lock is turned off only with the right secret', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    assert.match(lock.clearSecret('9999'), /not the right secret/);
    assert.equal(lock.settings.enabled, true);
    assert.ok(lock.stored);
    assert.equal(lock.clearSecret('1234'), '');
    assert.equal(lock.settings.enabled, false);
    assert.equal(lock.stored, null);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the shape of the lock does not hold the secret', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret([0, 1, 2, 5], 'pattern');
    const shape = lock.describe();
    assert.equal(shape.hasSecret, true);
    assert.equal(shape.enabled, true);
    assert.equal(shape.kind, 'pattern');
    assert.ok(!JSON.stringify(shape).includes('0-1-2-5'));
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a pattern is unlocked by the dots it touches', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret([0, 1, 2, 5], 'pattern');
    lock.lockNow();
    assert.equal(lock.matches('0-1-2-5').ok, true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the idle lock is watched while the app runs', () => {
  // The lock has to engage even when the app is in the background, which is
  // exactly the case it is for.
  assert.ok(main.includes("appLock.settings.mode === 'idle' && appLock.isLocked()"));
  assert.ok(main.includes("window.on('focus'"));
});

test('the worker is not locked', () => {
  // The worker runs without a window, so there is nobody to unlock the app.
  assert.ok(main.includes('if (!workerOnly && appLock)'));
});

test('the pattern pad draws the dots of the grid', () => {
  // The dots are laid out in a three by three grid, and the middle of a
  // line is put in the line too, the way an Android pattern lock does it.
  assert.ok(lockUi.includes('DOT_COUNT = 9'));
  assert.ok(lockUi.includes('skippedDot'));
  assert.ok(lockUi.includes('pointerdown'));
  assert.ok(lockUi.includes('pointermove'));
});

test('the PIN is not shown on the screen', () => {
  // The digits are shown as dots, so the number itself is not on the screen
  // while it is typed.
  assert.ok(lockUi.includes('lock-dots'));
  assert.ok(!/textContent\s*=\s*typed/.test(lockUi));
});

test('the lock screen covers the app', () => {
  const css = fs.readFileSync(path.join(root, 'src', 'ui', 'styles.css'), 'utf8');
  assert.ok(css.includes('.lock-screen{position:fixed;inset:0'));
});

// The biometric.
//
// The biometric is a second key to the same door. The PIN or the pattern and
// the fingerprint or the face both have to produce the same master secret,
// and the master secret is what is checked against the hash on the disk.

test('the same secret always gives the same master', () => {
  // The master has to be the same every time, because the file on the disk
  // holds the hash of it.
  assert.equal(masterFromSecret('1234'), masterFromSecret('1234'));
  assert.notEqual(masterFromSecret('1234'), masterFromSecret('1235'));
});

test('the master does not hold the secret', () => {
  const master = masterFromSecret('1234');
  assert.ok(master);
  assert.ok(!master.includes('1234'));
  assert.equal(master.length, 64);
});

test('the file on the disk does not hold the PIN', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    const text = fs.readFileSync(path.join(folder, 'app-lock.json'), 'utf8');
    assert.ok(!text.includes('1234'), 'The PIN is written down.');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the PIN opens the lock after the app is closed', () => {
  // The master is a stretch of the PIN and not a random number, so the PIN
  // still works when the app is opened again.
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    const other = new AppLock({ file: path.join(folder, 'app-lock.json') });
    other.load();
    assert.equal(other.matches('1234').ok, true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the biometric is turned on with the master secret', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    assert.equal(lock.enableBiometric('sealed-bytes'), '');
    assert.equal(lock.settings.biometric, true);
    assert.ok(lock.master);
    assert.ok(lock.master.sealed);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the biometric cannot be turned on before there is a secret', () => {
  const { lock, folder } = lockInAFolder();
  try {
    assert.match(lock.enableBiometric('sealed-bytes'), /Give a secret first/);
    assert.equal(lock.settings.biometric, false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the biometric opens the same lock as the PIN', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    lock.enableBiometric('sealed-bytes');
    lock.lockNow();
    assert.equal(lock.isLocked(), true);
    // The biometric hands the master secret back, and the master secret is
    // the thing that is checked.
    assert.equal(lock.unlockWithMaster(masterFromSecret('1234')).ok, true);
    assert.equal(lock.isLocked(), false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('a wrong master secret does not open the lock', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    lock.enableBiometric('sealed-bytes');
    lock.lockNow();
    assert.equal(lock.unlockWithMaster(masterFromSecret('9999')).ok, false);
    assert.equal(lock.isLocked(), true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('too many wrong tries at the biometric make the lock wait', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    lock.enableBiometric('sealed-bytes');
    lock.lockNow();
    for (let count = 0; count < 5; count += 1) {
      assert.equal(lock.unlockWithMaster('nope').ok, false);
    }
    assert.ok(lock.waitRemaining() > 0);
    // Even the right master is refused while the lock waits.
    assert.equal(lock.unlockWithMaster(masterFromSecret('1234')).ok, false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the biometric is forgotten when it is turned off', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    lock.enableBiometric('sealed-bytes');
    lock.disableBiometric();
    assert.equal(lock.settings.biometric, false);
    assert.equal(lock.master, null);
    // The PIN still opens it: only the biometric was taken away.
    lock.lockNow();
    assert.equal(lock.matches('1234').ok, true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the biometric is off when the lock is turned off', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    lock.enableBiometric('sealed-bytes');
    lock.clearSecret('1234');
    assert.equal(lock.settings.biometric, false);
    assert.equal(lock.master, null);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the biometric is off when the computer has no store for it', () => {
  // A lock file that claims a biometric but holds no sealed secret is a
  // lock that cannot be opened with the biometric, so the option is not
  // offered.
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    lock.enableBiometric('sealed-bytes');
    fs.writeFileSync(path.join(folder, 'app-lock.json'), JSON.stringify({
      settings: { enabled: true, kind: 'pin', mode: 'launch', idleMinutes: 5, biometric: true },
      secret: lock.stored,
      master: { hash: 'x' },
    }));
    const other = new AppLock({ file: path.join(folder, 'app-lock.json') });
    other.load();
    assert.equal(other.settings.biometric, false);
    assert.equal(other.describe().biometric, false);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('the shape of the lock says whether the biometric is on', () => {
  const { lock, folder } = lockInAFolder();
  try {
    lock.setSecret('1234', 'pin');
    assert.equal(lock.describe().biometric, false);
    lock.enableBiometric('sealed-bytes');
    assert.equal(lock.describe().biometric, true);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

// The settings panel.
//
// The pattern is drawn in the settings, not only on the unlock screen. The
// lock can be turned off with an explicit button, and the biometric is
// offered only where the computer can do one.

test('the pattern is drawn in the settings', () => {
  // Before this, a pattern could only be drawn on the unlock screen, so a
  // person could not choose one in the first place.
  assert.ok(renderer.includes('id="app-lock-pattern"'));
  assert.ok(renderer.includes('id="app-lock-pattern-dots"'));
  assert.ok(renderer.includes('id="app-lock-pattern-lines"'));
  assert.ok(renderer.includes('applyLockKind'));
  assert.ok(renderer.includes('lockSkippedDot'));
});

test('the drawn pattern is sent as the dots it touches', () => {
  assert.ok(renderer.includes("lockPattern.dots.join('-')"));
});

test('the kind of the secret decides what is shown', () => {
  // The field of digits is for a PIN and the grid of dots is for a pattern,
  // so only one of them is shown at a time.
  assert.ok(renderer.includes("panel.hidden = !isPattern"));
  assert.ok(renderer.includes('label.hidden = isPattern'));
});

test('the lock can be turned off from the settings', () => {
  // An explicit button, so the lock is not only gone when the file is
  // deleted.
  assert.ok(renderer.includes('id="app-lock-clear"'));
  assert.ok(renderer.includes('Turn the lock off'));
});

test('the lock is turned off with the secret, not without it', () => {
  // A locked app must not be unlocked by asking for the settings, so the
  // secret is still needed.
  assert.ok(renderer.includes('appLockClear(secret)'));
  assert.ok(renderer.includes('Type your secret first, then turn the lock off.'));
});

test('the settings panel asks the main process about the biometric', () => {
  assert.ok(renderer.includes('state.appLockBiometric'));
  assert.ok(renderer.includes('id="app-lock-biometric-toggle"'));
});

test('offline recovery survives restart, rotates codes and consumes the accepted code', () => {
  const os = require('node:os'), fs = require('node:fs'), path = require('node:path');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-recovery-'));
  try {
    const file = path.join(directory, 'app-lock.json');
    const lock = new AppLock({ file });
    assert.equal(lock.describe().enabled, false);
    lock.setSecret('1742', 'pin');
    assert.throws(() => lock.issueRecoveryCode('0000'));
    const previous = lock.issueRecoveryCode('1742');
    const current = lock.issueRecoveryCode('1742');
    assert.ok(!fs.readFileSync(file,'utf8').includes(current.replaceAll('-', '')));
    lock.lockNow();
    const reopened = new AppLock({ file });
    reopened.load();
    assert.ok(reopened.resetWithCode(previous, '9184'));
    assert.ok(reopened.resetWithCode(current, 'bad'));
    assert.equal(reopened.resetWithCode(current, '9184'), '');
    assert.equal(reopened.describe().hasRecoveryCode, false);
    assert.ok(reopened.resetWithCode(current, '1234'));
    assert.equal(reopened.matches('1742').ok, false);
    assert.equal(reopened.matches('9184').ok, true);
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
});
