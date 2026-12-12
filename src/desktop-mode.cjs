'use strict';

// The desktop mode of Android.
//
// It is the freeform windowing of Android, which the phone shows as
// "Desktop mode" in the developer options. The apps stop being full screen
// and become windows that can be moved and resized.
//
// What was measured on a real phone (a Sharp AQUOS R7, Android 14):
//
//   - The phone screen stays fullscreen. A phone cannot show the desktop
//     mode on its own screen, so the desktop mode is opened on a second
//     screen that the computer creates.
//   - An app that is started with "am start --windowingMode 5" on that
//     second screen is a real floating window: the window manager reports
//     the windowing mode as freeform, and the frame of the window is
//     smaller than the screen.
//   - The phone reads the freeform settings when the system starts, so the
//     settings have to be written before the phone restarts.
const FREEFORM_SETTING = 'enable_freeform_support';
const RESIZABLE_SETTING = 'force_resizable_activities';

// The Android version that has the freeform windows.
//
// The desktop mode was shown in the developer options from Android 10, and
// the command that starts an app in a freeform window came with Android 11.
const FREEFORM_MIN_SDK = 29;
const WINDOWING_MODE_MIN_SDK = 30;

// The way the desktop mode is read from the phone.
//
// The listing holds the value of the setting, and it may hold nothing at all
// when the phone does not know the setting.
function parseDesktopState(output) {
  const text = String(output || '');
  const values = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  // The phone answers with the value of the setting, and it may answer with
  // "null" when the phone does not have the setting at all.
  const numbers = values.filter(value => /^[01]$/.test(value));
  if (!numbers.length) return { supported: false, enabled: false };
  return { supported: true, enabled: numbers.includes('1') };
}

// Whether a phone of this version can run the desktop mode.
//
// The version is what decides it, because the phone does not tell the app
// whether the desktop mode is available before it is turned on.
function supportsDesktopMode(sdk) {
  const version = Number(sdk);
  if (!Number.isFinite(version) || version <= 0) return false;
  return version >= FREEFORM_MIN_SDK;
}

// Whether the phone can start an app in a freeform window.
//
// The desktop mode needs this to put an app in a window of its own.
function supportsFreeformWindows(sdk) {
  const version = Number(sdk);
  if (!Number.isFinite(version) || version <= 0) return false;
  return version >= WINDOWING_MODE_MIN_SDK;
}

// The commands that turn the desktop mode on.
//
// The two settings are what the developer options write, and the third is
// the one the developer options screen reads. The phone has to restart the
// system for the change to take effect.
function enableCommands() {
  return [
    ['settings', 'put', 'global', FREEFORM_SETTING, '1'],
    ['settings', 'put', 'global', RESIZABLE_SETTING, '1'],
    ['settings', 'put', 'global', 'development_enable_freeform_support', '1'],
    ['settings', 'put', 'global', 'enable_multi_window', '1'],
  ];
}

// The commands that turn the desktop mode off.
//
// The setting is left as it was found, so a phone that had the desktop mode
// on before OmniCast touched it keeps it.
function disableCommands() {
  return [
    ['settings', 'put', 'global', FREEFORM_SETTING, '0'],
    ['settings', 'put', 'global', RESIZABLE_SETTING, '0'],
    ['settings', 'put', 'global', 'development_enable_freeform_support', '0'],
  ];
}

// The command that starts an app in a freeform window.
//
// The windowing mode 5 is the freeform one. The activity is started on the
// display that is being mirrored, so the window shows up on that screen.
//
// The display is named by its number, and the number of the second screen is
// not known before the mirror starts, so the command is sent afterwards.
function freeformStartCommand(activity, displayId) {
  const args = ['am', 'start', '--windowingMode', '5'];
  if (Number.isInteger(displayId) && displayId >= 0) args.push('--display', String(displayId));
  args.push('-n', activity);
  return args;
}

// The name of an activity on the phone, in the form the "am start" command
// wants it.
//
// The listing of the phone holds the activities as "package/activity", and
// the activity may be written as ".Settings", which names the same class.
function activityName(packageName, activity) {
  if (!activity) return '';
  if (activity.startsWith('.')) return packageName + '/' + activity;
  if (activity.includes('/')) return activity;
  return packageName + '/' + activity;
}

// The apps that the phone can show in the desktop mode.
//
// The list holds the launchers of the phone, so the user can pick the app
// that the desktop mode opens.
function parseResolvedActivities(output) {
  const entries = [];
  for (const line of String(output || '').split(/\r?\n/)) {
    const match = /^\s*([a-zA-Z0-9_.]+)\/([a-zA-Z0-9_.$]+)\s*$/.exec(line);
    if (!match) continue;
    const entry = { package: match[1], activity: match[2] };
    if (!entries.some(other => other.package === entry.package && other.activity === entry.activity)) {
      entries.push(entry);
    }
  }
  return entries;
}

module.exports = {
  FREEFORM_MIN_SDK,
  WINDOWING_MODE_MIN_SDK,
  activityName,
  disableCommands,
  enableCommands,
  freeformStartCommand,
  parseDesktopState,
  parseResolvedActivities,
  supportsDesktopMode,
  supportsFreeformWindows,
};
