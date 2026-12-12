'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  BIOMETRIC_METHODS,
  REASON,
  KEY_NAME,
  capability,
  label,
} = require('../src/biometric.cjs');

const root = path.resolve(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
const lockUi = fs.readFileSync(path.join(root, 'src', 'ui', 'lock-ui.js'), 'utf8');
const page = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');

test('a computer that cannot do a biometric says so', () => {
  const answer = capability({}, null);
  assert.equal(answer.available, false);
  assert.equal(answer.method, '');
  assert.equal(answer.label, '');
});

test('a Mac with a fingerprint reader offers Touch ID', () => {
  const answer = capability({ canPromptTouchID: () => true }, null);
  assert.equal(answer.available, true);
  assert.equal(answer.method, 'touchid');
  assert.equal(answer.label, 'Touch ID');
  assert.equal(answer.reason, REASON);
});

test('a computer with a sealed store but no reader offers the store', () => {
  // The store is what asks the person, so it is a biometric too, and it is
  // offered rather than refused.
  const answer = capability({}, { isEncryptionAvailable: () => true });
  assert.equal(answer.available, true);
  assert.equal(answer.method, 'keystore');
  assert.equal(answer.label, 'Your computer');
});

test('a computer that says no does not break the answer', () => {
  // A reader that throws is a reader that says no.
  const answer = capability({
    canPromptTouchID: () => { throw new Error('no reader'); },
  }, {
    isEncryptionAvailable: () => { throw new Error('no store'); },
  });
  assert.equal(answer.available, false);
});

test('the fingerprint reader is asked before the store', () => {
  // A Mac with Touch ID says Touch ID, because Touch ID is the better answer
  // and it is the one that asks for a finger.
  const answer = capability({ canPromptTouchID: () => true }, { isEncryptionAvailable: () => true });
  assert.equal(answer.method, 'touchid');
});

test('the label of each way of asking is its own name', () => {
  assert.equal(label('touchid'), 'Touch ID');
  assert.equal(label('keystore'), 'Your computer');
  assert.equal(label(''), '');
});

test('the ways of asking are the ones that exist', () => {
  assert.deepEqual(BIOMETRIC_METHODS, ['touchid', 'keystore']);
});

test('the place of the sealed secret has a name of its own', () => {
  assert.ok(KEY_NAME);
  assert.ok(!KEY_NAME.includes('/'));
});

test('the computer is asked what it can do before the option is offered', () => {
  // A machine with no reader must not be shown a button that cannot work.
  assert.ok(main.includes("handle('app-lock-biometric'"));
  assert.ok(main.includes('biometricCapability()'));
  assert.ok(main.includes('appLockBiometric: biometricCapability()'));
});

test('the page only shows the biometric where there is one', () => {
  assert.ok(renderer.includes('state.appLockBiometric'));
  assert.ok(renderer.includes('bio.available'));
  assert.ok(renderer.includes('id="app-lock-biometric-toggle"'));
});

test('the biometric opens the lock from the lock screen', () => {
  assert.ok(page.includes('id="lock-biometric"'));
  assert.ok(page.includes('id="lock-biometric-button"'));
  assert.ok(lockUi.includes('appLockBiometricUnlock'));
});

test('the master secret is sealed by the operating system', () => {
  // The master secret itself is never written down: the store of the
  // operating system keeps it, and only its hash is in the file of the lock.
  assert.ok(main.includes('safeStorage.encryptString'));
  assert.ok(main.includes('safeStorage.decryptString'));
  assert.ok(!/masterSecret\s*[:=]\s*['"]/.test(main));
});

test('the biometric is let through while the app is locked', () => {
  // The lock screen has to be able to open the lock with the biometric, so
  // the message is let through while the app is locked.
  assert.ok(main.includes("'app-lock-biometric-unlock'"));
  assert.ok(main.includes("'app-lock-biometric-enable'"));
  assert.ok(main.includes("'app-lock-biometric-disable'"));
});

test('the page reaches the biometric through the preload', () => {
  assert.ok(preload.includes('appLockBiometric:'));
  assert.ok(preload.includes('appLockBiometricEnable:'));
  assert.ok(preload.includes('appLockBiometricDisable:'));
  assert.ok(preload.includes('appLockBiometricUnlock:'));
});
