'use strict';

const { readTalkBack } = require('./talkback.cjs');

// The volume shortcut toggles a service. Serialize it across all routes to the
// same phone and give Android time to display its first-use confirmation.
function createTalkBackControl({ read = readTalkBack, now = Date.now, wait = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  const starting = new Map();
  const lastShortcut = new Map();

  return async function control({ key, transport, shell, verify }, action) {
    if (!['status', 'start', 'setup'].includes(action)) throw new Error('Unknown TalkBack action.');
    function checkedShell(args) {
      verify();
      return shell(args);
    }
    async function inspect() {
      verify();
      const report = await read(checkedShell);
      verify();
      return report;
    }
    function status(report) {
      if (report.enabled === true) return 'on';
      if (report.available === false) return 'missing';
      if (report.available !== true || report.enabled === null) return 'unknown';
      return report.shortcutReady ? 'ready' : 'setup';
    }
    if (action === 'status') {
      const report = await inspect();
      return { report, outcome: status(report) };
    }
    if (starting.has(key)) throw new Error('TalkBack is being started on this phone. Check its status in a moment.');
    if (action === 'setup') {
      const report = await inspect();
      if (starting.has(key)) throw new Error('Wait for the shortcut to finish before opening Android settings.');
      await checkedShell(['am', 'start', '-a', 'android.settings.ACCESSIBILITY_SETTINGS']);
      verify();
      return { report, outcome: 'settings' };
    }
    starting.set(key, transport);
    try {
      const report = await inspect();
      const outcome = status(report);
      if (outcome !== 'ready') return { report, outcome };
      const time = now();
      for (const [device, last] of lastShortcut) if (time - last.at >= 20000) lastShortcut.delete(device);
      const last = lastShortcut.get(key);
      const newlyApproved = last?.confirmed === false && report.shortcutConfirmed === true;
      if (last && !newlyApproved) return { report, outcome: 'confirmation' };
      lastShortcut.set(key, { at: time, confirmed: report.shortcutConfirmed });
      await checkedShell(['input', 'keycombination', '-t', '4000', 'KEYCODE_VOLUME_DOWN', 'KEYCODE_VOLUME_UP']);
      await wait(450);
      const after = await inspect();
      return { report: after, outcome: after.enabled === true ? 'on' : 'confirmation' };
    } finally {
      starting.delete(key);
    }
  };
}

module.exports = { createTalkBackControl };
