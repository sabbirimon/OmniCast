'use strict';

// The desktop shell of a phone.
//
// The desktop mode of OmniCast is the freeform windowing of Android: the
// apps stop being full screen and become windows that can be moved and
// resized. That is the windowing, and it is what the app turns on.
//
// What Samsung DeX adds on top of it is a **shell**: a taskbar, a launcher,
// and windows that snap to each other. The shell is not part of Android; it
// is a program the maker of the phone puts on it. Samsung's is DeX, and
// Google's is the desktop mode that Android carries for the tablets and the
// Chromebooks.
//
// So there are two kinds of desktop, and a phone may have either, both or
// neither:
//
//   the windowing  Android's own, which the app turns on. Every phone of
//                 Android 10 or later has it.
//
//   the shell      the taskbar and the launcher. The phone either has one
//                 or it does not, and the app cannot tell a phone to grow
//                 one.
//
// The app does not pretend that the shell is there when it is not. It says
// what the phone has, so the person knows what to expect before they open
// the desktop.
//
// What the phone is asked, and what it answers
//
//   settings get global force_desktop_mode_on_external_displays
//       The switch that tells Android to show the shell on a secondary
//       display. It is worth nothing on a phone that has no shell.
//
//   pm list packages
//       The programs the phone has. The shell is one of them, under the
//       name of its maker.
//
//   cmd overlay list android
//       The pieces of the system that can be swapped. Android's own shell
//       is a piece of the system, and it is listed here.
//
// The names of the shells
//
// Samsung DeX has been called many things over the years, and it is listed
// under several of them. The list is of names, so a phone that has it under
// any of them is a phone that has it.
//
// Google's is the desktop mode, which Android carries as a system overlay,
// so it is found there rather than among the programs.

// The packages that carry the desktop shell.
//
// Each is a name that the maker has used for it. The names are matched as
// they are written, and a package that has one of them for any reason is a
// phone that has the shell.
const SHELL_PACKAGES = [
  // Samsung DeX. It has been called DeX, Dex, and sdex, and it has been
  // part of the "Gooddex" package on the newer phones.
  'com.samsung.android.app.sdex',
  'com.samsung.android.app.desklauncher',
  'com.samsung.android.dexshell',
  'com.samsung.android.app.gooddex',
  // Google's own desktop mode, for the devices that carry it.
  'com.android.launcher.desktop',
  'com.android.desktopmode',
];

// The overlays that carry the desktop shell.
//
// Android's desktop mode is a piece of the system that can be swapped, so
// it is found among the overlays rather than among the programs.
const SHELL_OVERLAYS = [
  'com.android.internal.desktopmode',
  'com.android.internal.desktop.shell',
  'com.android.internal.systemui.desktopmode',
];

// The setting that tells Android to show the shell on a secondary display.
//
// It is read from the phone, because the phone may have it on already.
const EXTERNAL_DESKTOP_SETTING = 'force_desktop_mode_on_external_displays';

// The setting that tells Android the freeform windowing is on.
const FREEFORM_SETTING = 'enable_freeform_support';

/**
 * Whether a package name is the shell of a desktop.
 *
 * The name is matched on the whole package, so a program that merely has
 * the word in it is not taken for the shell.
 *
 * @param {string} name the name of the package
 * @return {boolean} true when the package is a desktop shell
 */
function isShellPackage(name) {
  const text = String(name || '').trim();
  if (!text) return false;
  return SHELL_PACKAGES.some((known) => text === known);
}

/**
 * Whether an overlay name is the shell of a desktop.
 *
 * @param {string} name the name of the overlay
 * @return {boolean} true when the overlay is a desktop shell
 */
function isShellOverlay(name) {
  const text = String(name || '').trim();
  if (!text) return false;
  return SHELL_OVERLAYS.some((known) => text === known);
}

/**
 * The names of the packages the phone has that are a desktop shell.
 *
 * @param {string} listing the listing of the packages of the phone
 * @return {string[]} the names of the shells
 */
function shellsFromPackages(listing) {
  const found = [];
  for (const line of String(listing || '').split(/\r?\n/)) {
    const name = line.trim().replace(/^package:/, '');
    if (!name || found.includes(name)) continue;
    if (isShellPackage(name)) found.push(name);
  }
  return found;
}

/**
 * The names of the overlays the phone has that are a desktop shell.
 *
 * The listing is the one of "cmd overlay list android", which names the
 * overlays and says whether each is on.
 *
 * @param {string} listing the listing of the overlays
 * @return {string[]} the names of the shells
 */
function shellsFromOverlays(listing) {
  const found = [];
  for (const line of String(listing || '').split(/\r?\n/)) {
    // The listing writes the name after the mark that says whether it is on.
    const name = line.replace(/^\s*\[[ xX]\]\s*/, '').trim();
    if (!name || found.includes(name)) continue;
    if (isShellOverlay(name)) found.push(name);
  }
  return found;
}

/**
 * What the phone has, and what it can be asked for.
 *
 * The answer is built from three things the phone is asked, and each of
 * them is optional: a phone that cannot be asked one of them is not broken,
 * it is simply not known.
 *
 * @param {object} answers what the phone answered
 * @param {string} answers.packages the listing of the packages
 * @param {string} answers.overlays the listing of the overlays
 * @param {string} answers.externalDesktop the value of the setting
 * @param {string} answers.freeform the value of the freeform setting
 * @return {{shell: boolean, shells: string[], externalDesktop: boolean, freeform: boolean, source: string}}
 *   what the phone has
 */
function desktopCapability(answers = {}) {
  const shells = [...shellsFromPackages(answers.packages), ...shellsFromOverlays(answers.overlays)];
  const unique = [...new Set(shells)];
  const externalDesktop = String(answers.externalDesktop || '').trim() === '1';
  const freeform = String(answers.freeform || '').trim() === '1';
  return {
    // The phone has a shell when it has the program or the piece of the
    // system that draws the taskbar.
    shell: unique.length > 0,
    shells: unique,
    // Whether Android is told to show the shell on a secondary display.
    externalDesktop,
    // Whether the windowing is on.
    freeform,
    // Where the shell was found, so the page can say so honestly.
    source: unique.length ? unique[0] : '',
  };
}

/**
 * The words for a phone that has no shell.
 *
 * The person is told what the phone can do and what it cannot, so that the
 * desktop mode is not opened with the hope of a taskbar that will not come.
 *
 * @param {object} capability what the phone has
 * @return {string} the words
 */
function shellNote(capability) {
  if (capability?.shell) {
    return 'This phone has a desktop shell (' + capability.source + '), so the desktop shows a taskbar and a launcher.';
  }
  return 'This phone has the windowing of Android, so the apps in the desktop are windows that can be moved and resized. '
    + 'It has no desktop shell of its own, so there is no taskbar and no launcher in the desktop.';
}

module.exports = {
  EXTERNAL_DESKTOP_SETTING,
  FREEFORM_SETTING,
  SHELL_OVERLAYS,
  SHELL_PACKAGES,
  desktopCapability,
  isShellOverlay,
  isShellPackage,
  shellNote,
  shellsFromOverlays,
  shellsFromPackages,
};
