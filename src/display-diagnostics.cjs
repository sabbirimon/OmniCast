'use strict';

// Keep window titles, package names and unrelated dumpsys data on the phone.
// Read the flags from mAttrs itself (older Android) or its immediate next line.
// Rotation overrides and other windows can have different flags.
const windowFields = String.raw`sed -nE '
s/^[[:space:]]*Display: mDisplayId=([0-9]+).*/display \1/p
s/^[[:space:]]*mCurrentFocus=Window\{([[:xdigit:]]+) .*/focus \1/p
s/^[[:space:]]*mCurrentFocus=null[[:space:]]*$/focus null/p
s/^[[:space:]]*Window #[0-9]+ Window\{([[:xdigit:]]+) .*/window \1/p
/^[[:space:]]*mAttrs=/ {
  /[[:space:]]fl=/ {
    s/.*[[:space:]]fl=(#[[:xdigit:]]+|0x[[:xdigit:]]+|[0-9]+)([[:space:]}].*)?$/flags \1/p
    d
  }
  n
  s/^[[:space:]]*fl=([[:alnum:]_# |]+)\}?[[:space:]]*$/flags \1/p
}' 2>/dev/null`;
const windowProbe = 'dumpsys window 2>/dev/null | ' + windowFields;
const visibleAppsProbe = 'dumpsys window visible-apps 2>/dev/null | ' + windowFields;
const powerProbe = String.raw`dumpsys power 2>/dev/null | sed -nE 's/^[[:space:]]*mWakefulness=([[:alpha:]]+)[[:space:]]*$/\1/p' 2>/dev/null | head -n 1`;

function hasSecureFlag(value) {
  const flags = value.trim().split(/[ |]+/);
  let understood = true;
  for (const flag of flags) {
    if (flag === 'SECURE' || flag === 'FLAG_SECURE') return true;
    if (/^(?:#|0x)[\da-f]+$/i.test(flag)) {
      if ((parseInt(flag.replace(/^(?:#|0x)/i, ''), 16) & 0x2000) !== 0) return true;
    } else if (/^\d+$/.test(flag)) {
      if ((Number(flag) & 0x2000) !== 0) return true;
    } else if (!/^[A-Z][A-Z_\d]*$/.test(flag)) {
      understood = false;
    }
  }
  return understood ? false : undefined;
}

function focusedWindowSecurity(windows) {
  // The normal mirror uses display 0. Keyboards, other displays, and background
  // apps may have secure windows even when the mirrored foreground is public.
  const hasDisplaySections = /^display \d+$/m.test(windows);
  const flagsByWindow = new Map();
  let display, focus, owner;
  for (const line of windows.split(/\r?\n/)) {
    const [field, token] = line.split(' ', 2);
    if (field === 'display') {
      display = token;
      owner = undefined;
    } else if (field === 'focus' && (!hasDisplaySections || display === '0')) {
      focus = token;
    } else if (field === 'window') {
      owner = token;
      display = undefined;
    } else if (field === 'flags' && owner && !flagsByWindow.has(owner)) {
      flagsByWindow.set(owner, hasSecureFlag(line.slice(6)));
    }
  }
  return flagsByWindow.get(focus);
}

// A single WindowManager snapshot keeps focus and window attributes together.
// Recheck the flags even when the focus token stays the same: an activity can
// enable or clear protection in place. Some Android builds omit focus or the
// focused system window from visible-apps; that is inconclusive.
async function inspectForegroundProtection(shell) {
  try {
    const secure = focusedWindowSecurity(await shell([visibleAppsProbe]));
    if (secure === true) return 'protected';
    if (secure === false) return 'unflagged';
  } catch { /* Disconnect or unavailable diagnostic service. */ }
  return 'unknown';
}

async function inspectDisplay(shell) {
  const [power, windows] = await Promise.allSettled([shell([powerProbe]), shell([windowProbe])]);
  const wakefulness = power.status === 'fulfilled' ? power.value.trim().toLowerCase() : '';
  if (['asleep', 'dozing'].includes(wakefulness)) {
    return { status: 'asleep', message: 'Android reports that the phone is asleep or dozing. Wake the phone and check the mirror again.' };
  }
  const secure = windows.status === 'fulfilled' ? focusedWindowSecurity(windows.value) : undefined;
  if (secure === true) {
    return { status: 'protected', message: 'The foreground window on the phone blocks screen capture. Continue this step on the phone. The mirror can show the next unprotected screen.' };
  }
  if (wakefulness === 'awake') {
    if (secure === false) {
      return { status: 'awake', message: 'The phone is awake. The foreground window has no secure window flag. Check whether Home appears in the same mirror. A video inside an app can have its own capture protection.' };
    }
    return { status: 'unknown', message: 'The phone is awake, but Android did not expose capture flags for its focused window. Run the check again with the affected screen open.' };
  }
  return { status: 'unknown', message: 'Android did not report enough display information. Check the phone connection and run the check again with the affected screen open.' };
}

module.exports = { inspectDisplay, inspectForegroundProtection };
