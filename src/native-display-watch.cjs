'use strict';

const { inspectForegroundProtection } = require('./display-diagnostics.cjs');

// A whole wall shares one read-only probe at a time. New routes and the least
// recently checked phones take priority, with a short gap between ADB calls.
const dispatchInterval = 350;
const checksEveryTicks = 10;

function createNativeDisplayWatch({ onChange, inspect = inspectForegroundProtection }) {
  const phones = new Map();
  let timer;
  let tick = 0;
  let checking = false;
  let closed = false;

  async function poll() {
    tick++;
    if (checking) return;
    let next;
    for (const phone of phones.values()) {
      if (phone.due <= tick && (!next || phone.due < next.due)) next = phone;
    }
    if (!next) return;

    const route = next.routes.values().next().value;
    checking = true;
    let status;
    try {
      status = await inspect(route.shell);
    } catch {
      // A disappearing transport can race the normal session close event.
    } finally {
      checking = false;
    }
    if (phones.get(next.key) !== next || !next.routes.has(route)) return;
    next.due = tick + checksEveryTicks;
    const protectedWindow = status === 'protected';
    if (next.protectedWindow === protectedWindow) return;
    next.protectedWindow = protectedWindow;
    onChange(next.key, protectedWindow ? {
      status: 'protected',
      message: 'This window blocks screen capture. Complete this step on the phone. The mirror stays connected.',
    } : null);
  }

  function release(key, phone, route) {
    if (phones.get(key) !== phone || !phone.routes.delete(route) || phone.routes.size) return;
    phones.delete(key);
    if (!phones.size) {
      clearInterval(timer);
      timer = undefined;
    }
    if (phone.protectedWindow) onChange(key, null);
  }

  return {
    watch(key, shell) {
      if (closed) return () => {};
      let phone = phones.get(key);
      if (!phone) {
        phone = { key, due: 0, protectedWindow: false, routes: new Set() };
        phones.set(key, phone);
      }
      const route = { shell };
      phone.routes.add(route);
      if (!timer) {
        timer = setInterval(poll, dispatchInterval);
        timer.unref?.();
      }
      return () => release(key, phone, route);
    },

    close() {
      closed = true;
      clearInterval(timer);
      timer = undefined;
      const previous = [...phones.values()];
      phones.clear();
      for (const phone of previous) {
        if (phone.protectedWindow) onChange(phone.key, null);
      }
    },
  };
}

module.exports = { createNativeDisplayWatch };
