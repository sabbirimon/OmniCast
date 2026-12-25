'use strict';

// The apps a phone can open, as shortcuts.
//
// A phone does not hand over its app names. `cmd package query-activities`
// answers with package and activity names only, so a label has to be worked
// out. Two things are tried in order: a table of the packages that are on
// almost every phone, and a name derived from the package.
//
// The derived name is right far more often than it is wrong, but it is wrong
// in ways a person notices: Play Store comes out as "Vending", Clock as
// "Deskclock", and a package like ccc71.tm as "Tm". So the table is there for
// the ones that would otherwise look broken, and it is deliberately short: a
// guess is better than an empty button, and an empty button is better than a
// wrong table entry that hides a real name.
//
// Nothing here decides what the phone does. The package is checked to be a
// package name and nothing more, and the launch itself goes through the same
// resolve-then-start path the rest of the app uses.

const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;
const COMPONENT = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+\/[A-Za-z0-9_.$]+$/;

// The packages whose derived name a person would not recognise.
const NAMES = {
  'com.android.vending': 'Play Store',
  'com.android.settings': 'Settings',
  'com.android.chrome': 'Chrome',
  'com.android.deskclock': 'Clock',
  'com.google.android.deskclock': 'Clock',
  'com.android.gallery3d': 'Gallery',
  'com.android.dreams.basic': 'Daydream',
  'com.android.documentsui': 'Files',
  'com.android.providers.downloads.ui': 'Downloads',
  'com.android.printspooler': 'Print service',
  'com.android.systemui': 'System UI',
  'com.android.wallpaper.livepicker': 'Live wallpapers',
  'com.google.android.apps.maps': 'Maps',
  'com.google.android.apps.photos': 'Photos',
  'com.google.android.apps.messaging': 'Messages',
  'com.google.android.apps.docs': 'Drive',
  'com.google.android.apps.sheets': 'Sheets',
  'com.google.android.apps.slides': 'Slides',
  'com.google.android.apps.youtube.music': 'YouTube Music',
  'com.google.android.calculator': 'Calculator',
  'com.google.android.calendar': 'Calendar',
  'com.google.android.contacts': 'Contacts',
  'com.google.android.dialer': 'Phone',
  'com.google.android.gm': 'Gmail',
  'com.google.android.gms': 'Google Play services',
  'com.google.android.googlequicksearchbox': 'Google',
  'com.google.android.keep': 'Keep',
  'com.google.android.music': 'Music',
  'com.google.android.videos': 'Videos',
  'com.google.android.youtube': 'YouTube',
  'com.google.android.apps.tachyon': 'Meet',
  'com.google.android.apps.translate': 'Translate',
  'com.google.android.apps.walletnfcrel': 'Wallet',
  'com.google.android.apps.nbu.paisa.user': 'GPay',
  'com.sec.android.app.camera': 'Camera',
  'com.whatsapp': 'WhatsApp',
  'org.telegram.messenger': 'Telegram',
  'com.instagram.android': 'Instagram',
  'com.facebook.katana': 'Facebook',
  'com.twitter.android': 'X',
  'com.spotify.music': 'Spotify',
  'com.netflix.mediaclient': 'Netflix',
  'com.adobe.reader': 'Acrobat',
  'com.slack': 'Slack',
  'com.microsoft.teams': 'Teams',
  'com.zoom.videomeetings': 'Zoom',
};

// The words that say nothing about an app when they are the last part of a
// package name.
const NOISE = new Set(['android', 'app', 'apps', 'mobile', 'main', 'ui', 'client', 'release']);

/**
 * A name for a package that has no entry in the table.
 *
 * The last meaningful segment is used, because that is where an app's own
 * name usually is: com.google.android.apps.maps ends in maps. A segment that
 * is only a word like "app" is skipped.
 */
function deriveName(pkg) {
  const part = pkg.split('.').reverse().find(word => word && !NOISE.has(word)) || pkg;
  return part
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, letter => letter.toUpperCase())
    .trim();
}

function labelFor(pkg) {
  return NAMES[pkg] || deriveName(pkg);
}

/**
 * The launchers a phone offers, one per package.
 *
 * A package can answer with several activities; the first is the one the
 * phone itself would open, so the rest are dropped rather than shown as
 * near-duplicates.
 */
function parseApps(output) {
  const seen = new Set();
  const apps = [];
  for (const line of String(output || '').split(/\r?\n/)) {
    const match = /^\s*([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)+)\/([A-Za-z0-9_.$]+)\s*$/.exec(line);
    if (!match) continue;
    const pkg = match[1];
    if (seen.has(pkg)) continue;
    seen.add(pkg);
    apps.push({ package: pkg, component: pkg + '/' + match[2], label: labelFor(pkg) });
  }
  apps.sort((a, b) => a.label.localeCompare(b.label) || a.package.localeCompare(b.package));
  return apps;
}

/**
 * A package name, or nothing at all.
 *
 * The value ends up on a phone command line, so it is checked here as well as
 * where it came from: a caller is not obliged to honour a schema.
 */
function validPackage(value) {
  const name = String(value || '');
  return PACKAGE.test(name) ? name : '';
}

/** A component that is a component, so a bad one cannot reach the phone. */
function validComponent(value) {
  const component = String(value || '');
  return COMPONENT.test(component) ? component : '';
}

module.exports = { NAMES, deriveName, labelFor, parseApps, validComponent, validPackage };
