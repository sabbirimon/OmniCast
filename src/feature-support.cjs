'use strict';

// What a phone is able to do, and what the app says when it cannot.
//
// Not every phone has every function. A phone that is older than Android 10
// has no desktop mode; a phone that is older than Android 12 cannot be asked
// to show a camera; a phone that is older than Android 11 cannot forward the
// sound of the phone.
//
// The rule used to be spread over the main process and the page: the button
// was greyed out, and the person who clicked it was told nothing. A grey
// button says "you cannot do this", but it does not say *why*, and on a
// button that looks the same as every other one it looks broken.
//
// So the rule lives here. The main process asks this module what a phone
// cannot do, and publishes the answer. The page keeps the button enabled and
// shows the sentence that says why, as a caution popup, the moment the
// button is pressed.
//
// The module is plain CommonJS, and the page gets the same file through the
// asset list, so the two cannot drift apart.

// The functions a phone can be asked for, and the Android version each of
// them needs.
//
// The version is the API level of Android: 29 is Android 10, 30 is Android
// 11, 31 is Android 12, 34 is Android 14.
//
// A feature with no version needs nothing from the phone, so it is always
// available.
//
// "knownVersion" says what happens when the app does not know how old the
// phone is. Most of the time the phone is left to try, because the app does
// not know that the function is missing. A few of them cannot be tried
// blind, and those say so even when the version is unknown.
const FEATURES = [
  {
    id: 'desktopMode',
    label: 'Desktop mode',
    minSdk: 29,
    knownVersion: true,
    // The sentence is the whole of the warning. It says what the phone cannot
    // do and what it can do instead, because a warning that only says "no"
    // leaves the person without a next step.
    reason: 'This phone is older than Android 10, so it has no desktop mode. The phone screen is still mirrored as usual.',
    detail: 'The desktop mode is the freeform windowing of Android, which came with Android 10.',
  },
  {
    id: 'audioForwarding',
    label: 'Forwarding the sound of the phone',
    minSdk: 30,
    knownVersion: true,
    reason: 'This phone is older than Android 11, so the sound of the phone cannot be forwarded to this computer. It stays on the phone.',
    detail: 'Forwarding the sound of the phone to the computer needs Android 11 or later.',
  },
  {
    id: 'cameraMirror',
    label: 'Mirroring a camera',
    minSdk: 31,
    knownVersion: true,
    reason: 'This phone is older than Android 12, so a camera cannot be mirrored. The phone screen is still mirrored as usual.',
    detail: 'Mirroring a camera of the phone needs Android 12 or later.',
  },
  {
    id: 'appCallAudio',
    label: 'The sound of an app call',
    minSdk: 34,
    // The sound of an app call cannot be captured without knowing what the
    // phone is, so an unknown version is refused here too.
    knownVersion: false,
    reason: 'This phone is older than Android 14, so the sound of an app call cannot be recorded. A cellular call can still be recorded.',
    detail: 'Recording the sound of an app call needs Android 14 or later.',
  },
  {
    id: 'freeformWindows',
    label: 'Starting an app in a window of its own',
    minSdk: 30,
    knownVersion: true,
    reason: 'This phone is older than Android 11, so an app cannot be started in a window of its own. The phone screen is still mirrored as usual.',
    detail: 'Starting an app in a freeform window needs Android 11 or later.',
  },
];

// The version of Android a feature needs, or 0 when it needs nothing.
function minSdkOf(id) {
  return FEATURES.find((feature) => feature.id === id)?.minSdk || 0;
}

// Whether a phone of this version has a feature.
//
// The version of 0 means the app does not know how old the phone is. Most of
// the time the phone is not refused: the app does not know that the feature
// is missing, so it lets the person try, and the phone itself is the one
// that says no. A feature that cannot be tried blind is refused even then.
function supports(sdk, id) {
  const feature = FEATURES.find((item) => item.id === id);
  const needed = feature?.minSdk || 0;
  if (!needed) return true;
  const version = Number(sdk);
  if (!Number.isFinite(version) || version <= 0) return feature?.knownVersion === false ? false : true;
  return version >= needed;
}

// The reason a phone cannot have a feature, or an empty string when it can.
//
// The sentence is the one the popup shows, so it is written here and not in
// two places.
function reasonFor(sdk, id) {
  if (supports(sdk, id)) return '';
  return FEATURES.find((feature) => feature.id === id)?.reason || '';
}

// The detail of the reason: the technical line that goes under it.
function detailFor(sdk, id) {
  if (supports(sdk, id)) return '';
  return FEATURES.find((feature) => feature.id === id)?.detail || '';
}

// The features a phone of this version does not have.
//
// This is what the main process publishes for each phone, so the page can
// keep the buttons enabled and say why.
function missing(sdk) {
  return FEATURES.filter((feature) => !supports(sdk, feature.id))
    .map((feature) => ({ id: feature.id, label: feature.label, reason: feature.reason, detail: feature.detail }));
}

// The features a phone of this version does not have, as a map.
//
// The page looks a feature up by its id, and a map is what it wants.
function missingMap(sdk) {
  const answer = {};
  for (const feature of missing(sdk)) answer[feature.id] = feature;
  return answer;
}

// The sentence for a phone that cannot have a feature, with the technical
// line under it.
//
// The page shows this in a caution popup when the button is pressed.
function warning(sdk, id) {
  const reason = reasonFor(sdk, id);
  if (!reason) return null;
  return { reason, detail: detailFor(sdk, id) };
}

// The name of a phone, with its model.
//
// A person can have several phones connected at the same time, so a warning
// that does not say which phone it is about is a warning they cannot act on.
// The name is what they know the phone by, and the model is what the phone
// says about itself, so both are shown.
function phoneLabel(phone) {
  const name = phone?.name || phone?.title || phone?.model || '';
  const model = phone?.model || '';
  if (!model || model === name) return name;
  return name + ' (' + model + ')';
}

// The message of a warning, with the phone it is about.
//
// The sentence from the table begins with "This phone", so it is written here
// as the name of the phone and the sentence that follows it. The name comes
// first, because the person is looking at a list of several phones and wants
// to know which one is meant.
function warningMessage(phone, feature) {
  const reason = String(feature?.reason || '');
  const label = phoneLabel(phone);
  if (!label) return reason;
  const trimmed = reason.replace(/^This phone\b/, '').replace(/^this phone\b/, '');
  return label + ': ' + trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

module.exports = {
  FEATURES,
  detailFor,
  minSdkOf,
  missing,
  missingMap,
  phoneLabel,
  reasonFor,
  supports,
  warning,
  warningMessage,
};
