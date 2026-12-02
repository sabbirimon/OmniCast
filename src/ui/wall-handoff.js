'use strict';

function darkWallSample(pixels) {
  let lit = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 24) lit++;
  }
  return pixels.length > 0 && lit <= pixels.length / 4 * 0.02;
}

// Sampled darkness is only a trigger. Android must confirm the focused window's protection.
function createWallHandoff({ check, sampleLatest, show, now = () => performance.now() }) {
  const darkScreens = new Map();
  let inFlight = 0;

  function setHint(key, screen, hint) {
    if (screen.hint === hint) return;
    screen.hint = hint;
    show(key, hint);
  }

  function clear(key) {
    if (darkScreens.get(key)?.hint) show(key, '');
    darkScreens.delete(key);
  }

  function observe(key, dark) {
    if (!dark) return clear(key);
    if (!darkScreens.has(key)) {
      darkScreens.set(key, { nextCheck: now() + 600, pending: false, hint: '' });
    }
  }

  async function probe(key, screen) {
    inFlight++;
    screen.pending = true;
    try {
      const reply = await check(key);
      if (darkScreens.get(key) !== screen) return;
      // Video can return, rotate, or reconnect while Android answers.
      sampleLatest(key);
      if (darkScreens.get(key) !== screen) return;
      const confirmed = reply?.ok === true && reply.result?.status === 'protected';
      setHint(key, screen, confirmed ? 'protected' : 'dark');
    } catch {
      if (darkScreens.get(key) === screen) setHint(key, screen, 'dark');
    } finally {
      screen.nextCheck = now() + (screen.hint === 'protected' ? 4000 : 15000);
      screen.pending = false;
      inFlight--;
    }
  }

  function tick() {
    const time = now();
    const due = [...darkScreens].filter(([, screen]) => !screen.pending && screen.nextCheck <= time);
    due.sort((a, b) => a[1].nextCheck - b[1].nextCheck);
    for (const [key, screen] of due) {
      if (!screen.hint) setHint(key, screen, 'dark');
      if (inFlight < 2) void probe(key, screen);
    }
  }

  return { observe, tick, clear, reset: () => { for (const key of darkScreens.keys()) clear(key); } };
}

// Native mirrors have no renderer canvas. Sample only the visible dashboard's
// selected physical-screen session, and require two dark samples before suggesting audio.
function createNativeDarkHint({ session, sample, changed, now = () => performance.now() }) {
  let tracked, busy = false;
  async function refresh() {
    const active = session();
    if (!active || active.protectedScreen || active.panelOffAtStart) {
      tracked = undefined;
      changed();
      return;
    }
    if (tracked?.id !== active.screenSampleId) {
      tracked = { id: active.screenSampleId, count: 0, due: now() + 1000 };
      changed();
    }
    const previous = tracked;
    if (busy || previous.due > now()) return;
    busy = true;
    try {
      const reply = await sample(active);
      if (tracked !== previous || session()?.screenSampleId !== previous.id) return;
      previous.count = reply?.ok && reply.result === true ? previous.count + 1 : 0;
    } catch { previous.count = 0; }
    finally {
      previous.due = now() + (previous.count === 1 ? 4000 : 10000);
      busy = false;
      changed();
    }
  }
  return { refresh, dark: id => Boolean(tracked && id === tracked.id && tracked.count >= 2) };
}

if (typeof module !== 'undefined') module.exports = { darkWallSample, createWallHandoff, createNativeDarkHint };
