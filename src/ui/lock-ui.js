'use strict';

// The lock of the app.
//
// OmniCast can be locked with a PIN or with a pattern. While the app is
// locked, this screen covers everything else, so the phone list, the mirror
// and the files are all out of sight.
//
// The page does not decide whether the app is locked. The main process holds
// the secret, so it is the only one that can say whether it is right. This
// module draws the screen, sends the secret, and takes the screen down when
// the main process says the secret was right.
//
// Two ways of giving the secret:
//
//   pin      a number, typed on a pad. The digits are shown as dots, so the
//            number is not on the screen while it is typed.
//   pattern  a shape, drawn on a grid of nine dots the way an Android phone
//            is unlocked.

(() => {
  const screen = document.getElementById('app-lock-screen');
  if (!screen) return;

  const pinPad = document.getElementById('lock-pin-pad');
  const patternPad = document.getElementById('lock-pattern-pad');
  const dots = document.getElementById('lock-dots');
  const message = document.getElementById('lock-message');
  const waitNote = document.getElementById('lock-wait');
  const kindNote = document.getElementById('lock-kind-note');
  const patternDots = document.getElementById('lock-pattern-dots');
  const patternLines = document.getElementById('lock-pattern-lines');
  const patternTail = document.getElementById('lock-pattern-tail');
  const biometricBox = document.getElementById('lock-biometric');
  const biometricButton = document.getElementById('lock-biometric-button');

  // The number of dots of the pattern, and the place of each one. The grid
  // is three by three, and the places are given as a share of the size of
  // the pad, so the pattern is drawn the same way at any size.
  const DOT_COUNT = 9;
  const DOT_PLACES = [
    [1 / 6, 1 / 6], [1 / 2, 1 / 6], [5 / 6, 1 / 6],
    [1 / 6, 1 / 2], [1 / 2, 1 / 2], [5 / 6, 1 / 2],
    [1 / 6, 5 / 6], [1 / 2, 5 / 6], [5 / 6, 5 / 6],
  ];

  // The digits that have been typed.
  let typed = '';
  // The dots the pattern has touched.
  let drawn = [];
  // Whether the pattern is being drawn right now.
  let drawing = false;
  // Whether the app is locked.
  let locked = false;

  function showNote(text) {
    if (message) message.textContent = text || '';
  }

  function showWait(milliseconds) {
    if (!waitNote) return;
    if (!milliseconds) { waitNote.hidden = true; waitNote.textContent = ''; return; }
    const seconds = Math.ceil(milliseconds / 1000);
    waitNote.hidden = false;
    waitNote.textContent = 'Too many wrong tries. Try again in ' + seconds + ' seconds.';
  }

  // The digits are shown as dots, so that the number itself is not on the
  // screen while it is typed.
  function drawDots() {
    if (!dots) return;
    dots.replaceChildren(...Array.from({ length: typed.length }, () => {
      const dot = document.createElement('i');
      dot.className = 'on';
      return dot;
    }));
    // The empty dots show how long the PIN may be.
    const room = Math.max(0, 8 - typed.length);
    dots.append(...Array.from({ length: Math.min(room, 4) }, () => {
      const dot = document.createElement('i');
      return dot;
    }));
  }

  // The nine dots of the pattern.
  function buildPatternDots() {
    if (!patternDots) return;
    patternDots.replaceChildren(...Array.from({ length: DOT_COUNT }, (_, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'lock-pattern-dot';
      button.dataset.dot = String(index);
      button.setAttribute('aria-label', 'Dot ' + (index + 1));
      const mark = document.createElement('i');
      button.append(mark);
      return button;
    }));
  }

  // The line of the pattern, drawn from one dot to the next.
  function drawPattern() {
    if (!patternLines) return;
    // The lines of the pattern are drawn as lines from one dot to the next.
    for (const line of [...patternLines.querySelectorAll('line[data-leg]')]) line.remove();
    for (let index = 1; index < drawn.length; index += 1) {
      const from = DOT_PLACES[drawn[index - 1]];
      const to = DOT_PLACES[drawn[index]];
      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('data-leg', '1');
      line.setAttribute('x1', String(from[0] * 300));
      line.setAttribute('y1', String(from[1] * 300));
      line.setAttribute('x2', String(to[0] * 300));
      line.setAttribute('y2', String(to[1] * 300));
      line.setAttribute('stroke', 'currentColor');
      line.setAttribute('stroke-width', '4');
      line.setAttribute('stroke-linecap', 'round');
      patternLines.append(line);
    }
    // The tail follows the pointer while the shape is being drawn.
    if (patternTail) {
      if (drawing && drawn.length) {
        const last = DOT_PLACES[drawn[drawn.length - 1]];
        patternTail.setAttribute('x1', String(last[0] * 300));
        patternTail.setAttribute('y1', String(last[1] * 300));
        patternTail.setAttribute('opacity', '1');
      } else {
        patternTail.setAttribute('opacity', '0');
      }
    }
    for (const dot of patternDots?.children || []) {
      dot.classList.toggle('on', drawn.includes(Number(dot.dataset.dot)));
    }
  }

  function reset() {
    typed = '';
    drawn = [];
    drawing = false;
    showNote('');
    showWait(0);
    drawDots();
    drawPattern();
  }

  // The kind of lock decides which pad is shown.
  function applyKind(kind) {
    const isPattern = kind === 'pattern';
    if (pinPad) pinPad.hidden = isPattern;
    if (patternPad) patternPad.hidden = !isPattern;
    if (kindNote) {
      kindNote.textContent = isPattern
        ? 'Draw your pattern to continue.'
        : 'Enter your PIN to continue.';
    }
  }

  /**
   * Put the lock screen up, or take it down.
   *
   * @param {object} state what the main process says about the lock
   */
  function render(state) {
    if (!state) return;
    locked = Boolean(state.locked);
    document.getElementById('lock-forgot').hidden = !state.hasRecoveryCode;
    if (locked && recoveryDialog.open && code.readOnly) recoveryDialog.close();
    if (!locked) {
      screen.hidden = true;
      reset();
      return;
    }
    screen.hidden = false;
    applyKind(state.kind);
    // The biometric is only offered where the computer can do one and the
    // lock has a master secret for it to open.
    const canUseBiometric = Boolean(state.biometric);
    if (biometricBox) biometricBox.hidden = !canUseBiometric;
    // The digits are not kept while the screen goes away and comes back, so
    // a person who comes back to a locked app starts from a clean pad.
    if (!screen.dataset.kept) reset();
    screen.dataset.kept = '1';
    showWait(state.wait);
  }

  // The biometric opens the lock the way the secret does: the main process
  // asks the computer, and the computer asks the person.
  async function unlockWithBiometric() {
    if (!biometricButton) return false;
    biometricButton.disabled = true;
    try {
      const response = await window.omni?.appLockBiometricUnlock?.();
      const answer = response?.result || {};
      if (answer.ok) {
        screen.hidden = true;
        screen.dataset.kept = '';
        reset();
        return true;
      }
      showNote(answer.message || 'The biometric did not open the lock.');
      showWait(answer.state?.wait || 0);
      return false;
    } finally {
      biometricButton.disabled = false;
    }
  }

  async function unlock(secret) {
    const response = await window.omni?.appLockUnlock?.(secret);
    if (!response) return false;
    const answer = response.result || {};
    if (answer.ok) {
      screen.hidden = true;
      screen.dataset.kept = '';
      reset();
      return true;
    }
    showNote(answer.message || 'That is not the right secret.');
    showWait(answer.state?.wait || 0);
    return false;
  }

  // The number pad.
  screen.addEventListener('click', async (event) => {
    const key = event.target.closest('[data-lock-key]')?.dataset.lockKey;
    if (!key) return;
    if (key === 'clear') { typed = ''; drawDots(); showNote(''); return; }
    if (key === 'back') { typed = typed.slice(0, -1); drawDots(); return; }
    if (!/^\d$/.test(key)) return;
    if (typed.length >= 8) return;
    typed += key;
    drawDots();
    // The PIN is sent as soon as it could be a whole one. The main process
    // is the one that decides whether it is right, and it says so.
    if (typed.length >= 4) {
      const answer = await unlock(typed);
      if (answer) typed = '';
      else if (typed.length >= 4) { typed = ''; drawDots(); }
    }
  });

  // The pattern pad.
  const dotAt = (event) => {
    const dot = event.target.closest('[data-dot]');
    if (!dot) return null;
    const index = Number(dot.dataset.dot);
    if (!Number.isInteger(index) || index < 0 || index >= DOT_COUNT) return null;
    return index;
  };

  patternDots?.addEventListener('pointerdown', (event) => {
    const index = dotAt(event);
    if (index === null) return;
    event.preventDefault();
    drawing = true;
    drawn = [index];
    drawPattern();
    patternDots.setPointerCapture?.(event.pointerId);
  });

  patternDots?.addEventListener('pointermove', (event) => {
    if (!drawing) return;
    const index = dotAt(event);
    if (index === null || drawn.includes(index)) return;
    // A dot that is skipped over is put in the line, the way an Android
    // pattern lock does it: the line goes through the middle dot.
    const last = drawn[drawn.length - 1];
    const skipped = skippedDot(last, index);
    if (skipped !== null && !drawn.includes(skipped)) drawn.push(skipped);
    drawn.push(index);
    drawPattern();
  });

  patternDots?.addEventListener('pointerup', async (event) => {
    if (!drawing) return;
    drawing = false;
    drawPattern();
    const index = dotAt(event);
    if (index !== null && !drawn.includes(index)) drawn.push(index);
    drawPattern();
    if (drawn.length < 4) {
      showNote('The pattern must touch at least four dots.');
      return;
    }
    const answer = await unlock(drawn.join('-'));
    if (!answer) drawn = [];
    drawPattern();
  });

  // The dot in the middle of a straight line between two dots.
  //
  // The nine dots are in a three by three grid, so the dot in the middle of
  // a line is found by the place of the two dots.
  function skippedDot(from, to) {
    const a = DOT_PLACES[from];
    const b = DOT_PLACES[to];
    for (let index = 0; index < DOT_COUNT; index += 1) {
      const c = DOT_PLACES[index];
      if (index === from || index === to) continue;
      // The dot has to be exactly halfway between the two.
      const onLine = Math.abs((a[0] + b[0]) / 2 - c[0]) < 1e-6 && Math.abs((a[1] + b[1]) / 2 - c[1]) < 1e-6;
      if (onLine) return index;
    }
    return null;
  }

  // The keys of the pad answer to the keyboard as well, so the lock can be
  // opened without touching the screen.
  document.addEventListener('keydown', (event) => {
    if (!locked || screen.hidden) return;
    const isPattern = patternPad && !patternPad.hidden;
    if (isPattern) {
      // The pattern cannot be typed, so the keys do nothing here.
      return;
    }
    if (/^\d$/.test(event.key)) {
      if (typed.length >= 8) return;
      typed += event.key;
      drawDots();
      if (typed.length >= 4) {
        void unlock(typed).then((answer) => {
          if (!answer) { typed = ''; drawDots(); }
        });
      }
      event.preventDefault();
      return;
    }
    if (event.key === 'Backspace') { typed = typed.slice(0, -1); drawDots(); event.preventDefault(); }
    if (event.key === 'Escape') { typed = ''; drawDots(); showNote(''); }
  });

  // The biometric button opens the lock without the secret.
  biometricButton?.addEventListener('click', (event) => {
    event.preventDefault();
    void unlockWithBiometric();
  });

  buildPatternDots();
  drawDots();
  drawPattern();

  const recoveryDialog = document.getElementById('lock-recovery-dialog');
  const code = document.getElementById('lock-recovery-code');
  const recoveryForm = document.getElementById('lock-recovery-form');
  function openRecovery(generated) {
    recoveryForm.reset();
    const issuing = Boolean(generated);
    code.readOnly = issuing;
    code.value = generated || '';
    document.getElementById('lock-recovery-title').textContent = issuing ? 'Your offline recovery code' : 'Reset app lock';
    document.getElementById('lock-recovery-help').textContent = issuing
      ? 'Save this code now. It can reset the lock once and replaces any previous recovery code.'
      : 'Enter your saved code and choose a new PIN of four to eight digits.';
    for (const name of ['lock-new-pin', 'lock-confirm-pin']) {
      document.getElementById(name).required = !issuing;
      document.getElementById(name + '-label').hidden = issuing;
    }
    document.getElementById('lock-recovery-submit').hidden = issuing;
    document.getElementById('lock-recovery-error').textContent = '';
    recoveryDialog.showModal();
    code.focus();
    if (issuing) code.select();
  }
  async function issueCode(secret) {
    if (!secret) {
      document.getElementById('app-lock-status').textContent = 'Enter your current PIN or draw your current pattern first.';
      return;
    }
    const reply = await window.omni.appLockRecoveryCode(secret);
    if (reply.ok) openRecovery(reply.result);
    else document.getElementById('app-lock-status').textContent = reply.error;
  }
  recoveryDialog.addEventListener('close', () => { recoveryForm.reset(); code.value = ''; });
  document.getElementById('lock-forgot').onclick = () => openRecovery();
  recoveryForm.onsubmit = async event => {
    event.preventDefault();
    if (code.readOnly) return;
    const pin = document.getElementById('lock-new-pin').value;
    const error = document.getElementById('lock-recovery-error');
    if (pin !== document.getElementById('lock-confirm-pin').value) { error.textContent = 'The two PINs must match.'; return; }
    const reply = await window.omni.appLockReset(code.value, pin);
    if (reply.ok) { recoveryDialog.close(); reset(); }
    else error.textContent = reply.error;
  };
  window.omniLock = { render, reset, issueCode };
})();
