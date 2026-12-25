'use strict';

// The Donate button's colour keeps changing on its own.
//
// The sweep itself is in the stylesheet: one gradient, always running, looping
// forever. This file only changes where the colours sit every few seconds, so
// the button never looks the same twice.
//
// Three things are randomised and one deliberately is not:
//
//   randomised  where the colour wheel starts, how vivid it is, and which way
//               the sweep runs
//   fixed       the wheel always covers exactly 360 degrees
//
// The span is fixed because the loop is seamless only when the first colour
// and the last are the same, which needs a whole turn. Randomising the span
// was tried and it put a hard edge in the middle of the button, because the
// end of one pass no longer met the start of the next.
//
// Nothing here touches the timing of the sweep, so the change never causes a
// jump: the browser interpolates the properties, and the gradient moves from
// one arrangement to the next.

(() => {
  // Chroma is kept inside the range the display can show at this lightness,
  // so no colour is clipped to something duller than its neighbours.
  const CHROMA_MIN = 0.09;
  const CHROMA_MAX = 0.118;
  // A whole number of seconds, long enough to see the old arrangement before
  // it changes and short enough that it is clearly alive.
  const EVERY_MIN = 3200;
  const EVERY_MAX = 6400;

  const buttons = [...document.querySelectorAll('.donate-highlight')];
  if (!buttons.length) return;

  // A person who has asked their system for less motion gets a button that
  // still changes colour, but gently and far less often.
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const between = (low, high) => low + Math.random() * (high - low);

  function shuffle() {
    const hue = Math.round(between(0, 359));
    const chroma = between(CHROMA_MIN, CHROMA_MAX).toFixed(3);
    // A sweep tilted one way or the other, never flat, so the bands run
    // diagonally rather than straight down the button.
    const tilt = Math.round(between(25, 155));
    const angle = (Math.random() < 0.5 ? tilt : 180 - tilt) + 'deg';
    for (const button of buttons) {
      button.style.setProperty('--h0', String(hue));
      button.style.setProperty('--c', chroma);
      button.style.setProperty('--a', angle);
    }
    // Every button gets the same arrangement, so two of them on screen at
    // once do not drift apart into a mismatched pair.
  }

  let timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { shuffle(); schedule(); }, between(EVERY_MIN, EVERY_MAX));
  }

  // A hidden window keeps no timers worth running, so the shuffle pauses
  // while the app is in the background and resumes when it comes back.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else schedule();
  });

  shuffle();
  if (!calm) schedule();
})();
