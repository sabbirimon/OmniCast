'use strict';

// Keyboard key tables for the OmniCast virtual keyboard.
//
// Android keycodes come from third_party/scrcpy/app/src/android/keycodes.h.
// HID usage codes come from the USB HID Usage Tables, Keyboard/Keypad page 0x07.
// Modifier bits match third_party/scrcpy/app/src/hid/hid_keyboard.c.
//
// The HID report descriptor below must stay byte-identical to
// SC_HID_KEYBOARD_REPORT_DESC in third_party/scrcpy/app/src/hid/hid_keyboard.c.
// test/keymap.cjs parses that C file and compares bytes, so a change upstream
// fails the tests instead of producing a keyboard the device silently rejects.

// Android KeyEvent metaState bits (AMETA_*).
const META = {
  SHIFT_ON: 0x1,
  ALT_ON: 0x2,
  SYM_ON: 0x4,
  CAPS_LOCK_ON: 0x100000,
  CTRL_ON: 0x1000,
  META_ON: 0x10000,
};

// HID keyboard modifier bits, app/src/hid/hid_keyboard.c:10-17.
const MOD = {
  LEFT_CONTROL: 1 << 0,
  LEFT_SHIFT: 1 << 1,
  LEFT_ALT: 1 << 2,
  LEFT_GUI: 1 << 3,
  RIGHT_CONTROL: 1 << 4,
  RIGHT_SHIFT: 1 << 5,
  RIGHT_ALT: 1 << 6,
  RIGHT_GUI: 1 << 7,
};

// The modifier names used across the UI, with the Android keycode and metaState
// bit each one contributes. Holding a modifier and pressing a key produces a
// chord through metaState, which is how Ctrl+C and friends are delivered.
const MODIFIERS = {
  ctrl: { label: 'Ctrl', android: 113, meta: META.CTRL_ON, hid: MOD.LEFT_CONTROL },
  alt: { label: 'Alt', android: 57, meta: META.ALT_ON, hid: MOD.LEFT_ALT },
  shift: { label: 'Shift', android: 59, meta: META.SHIFT_ON | META.SYM_ON, hid: MOD.LEFT_SHIFT },
  meta: { label: 'Meta', android: 117, meta: META.META_ON, hid: MOD.LEFT_GUI },
};

// Android KeyEvent action values.
const ACTION_DOWN = 0;
const ACTION_UP = 1;

// USB HID Keyboard/Keypad usage codes (page 0x07).
const HID = {
  A: 0x04, B: 0x05, C: 0x06, D: 0x07, E: 0x08, F: 0x09, G: 0x0a, H: 0x0b,
  I: 0x0c, J: 0x0d, K: 0x0e, L: 0x0f, M: 0x10, N: 0x11, O: 0x12, P: 0x13,
  Q: 0x14, R: 0x15, S: 0x16, T: 0x17, U: 0x18, V: 0x19, W: 0x1a, X: 0x1b,
  Y: 0x1c, Z: 0x1d,
  DIGIT_1: 0x1e, DIGIT_2: 0x1f, DIGIT_3: 0x20, DIGIT_4: 0x21, DIGIT_5: 0x22,
  DIGIT_6: 0x23, DIGIT_7: 0x24, DIGIT_8: 0x25, DIGIT_9: 0x26, DIGIT_0: 0x27,
  ENTER: 0x28, ESCAPE: 0x29, BACKSPACE: 0x2a, TAB: 0x2b, SPACE: 0x2c,
  MINUS: 0x2d, EQUAL: 0x2e, LEFT_BRACKET: 0x2f, RIGHT_BRACKET: 0x30,
  BACKSLASH: 0x31, SEMICOLON: 0x33, APOSTROPHE: 0x34, GRAVE: 0x35,
  COMMA: 0x36, PERIOD: 0x37, SLASH: 0x38,
  CAPS_LOCK: 0x39,
  F1: 0x3a, F2: 0x3b, F3: 0x3c, F4: 0x3d, F5: 0x3e, F6: 0x3f,
  F7: 0x40, F8: 0x41, F9: 0x42, F10: 0x43, F11: 0x44, F12: 0x45,
  RIGHT: 0x4f, LEFT: 0x50, DOWN: 0x51, UP: 0x52,
  INSERT: 0x52, DELETE: 0x4f, HOME: 0x4a, END: 0x4b,
  PAGE_UP: 0x4b, PAGE_DOWN: 0x4d,
};

// The keys the virtual keyboard can send.
//
// android  - AKEYCODE_* value used by INJECT_KEYCODE
// hid     - HID usage used by the UHID keyboard
// text    - the character produced, for compose mode
const KEYS = {
  a: { label: 'A', android: 29, hid: HID.A, text: 'a' },
  b: { label: 'B', android: 30, hid: HID.B, text: 'b' },
  c: { label: 'C', android: 31, hid: HID.C, text: 'c' },
  d: { label: 'D', android: 32, hid: HID.D, text: 'd' },
  e: { label: 'E', android: 33, hid: HID.E, text: 'e' },
  f: { label: 'F', android: 34, hid: HID.F, text: 'f' },
  g: { label: 'G', android: 35, hid: HID.G, text: 'g' },
  h: { label: 'H', android: 36, hid: HID.H, text: 'h' },
  i: { label: 'I', android: 37, hid: HID.I, text: 'i' },
  j: { label: 'J', android: 38, hid: HID.J, text: 'j' },
  k: { label: 'K', android: 39, hid: HID.K, text: 'k' },
  l: { label: 'L', android: 40, hid: HID.L, text: 'l' },
  m: { label: 'M', android: 41, hid: HID.M, text: 'm' },
  n: { label: 'N', android: 42, hid: HID.N, text: 'n' },
  o: { label: 'O', android: 43, hid: HID.O, text: 'o' },
  p: { label: 'P', android: 44, hid: HID.P, text: 'p' },
  q: { label: 'Q', android: 45, hid: HID.Q, text: 'q' },
  r: { label: 'R', android: 46, hid: HID.R, text: 'r' },
  s: { label: 'S', android: 47, hid: HID.S, text: 's' },
  t: { label: 'T', android: 48, hid: HID.T, text: 't' },
  u: { label: 'U', android: 49, hid: HID.U, text: 'u' },
  v: { label: 'V', android: 50, hid: HID.V, text: 'v' },
  w: { label: 'W', android: 51, hid: HID.W, text: 'w' },
  x: { label: 'X', android: 52, hid: HID.X, text: 'x' },
  y: { label: 'Y', android: 53, hid: HID.Y, text: 'y' },
  z: { label: 'Z', android: 54, hid: HID.Z, text: 'z' },
  0: { label: '0', android: 7, hid: HID.DIGIT_0, text: '0' },
  1: { label: '1', android: 8, hid: HID.DIGIT_1, text: '1' },
  2: { label: '2', android: 9, hid: HID.DIGIT_2, text: '2' },
  3: { label: '3', android: 10, hid: HID.DIGIT_3, text: '3' },
  4: { label: '4', android: 11, hid: HID.DIGIT_4, text: '4' },
  5: { label: '5', android: 12, hid: HID.DIGIT_5, text: '5' },
  6: { label: '6', android: 13, hid: HID.DIGIT_6, text: '6' },
  7: { label: '7', android: 14, hid: HID.DIGIT_7, text: '7' },
  8: { label: '8', android: 15, hid: HID.DIGIT_8, text: '8' },
  9: { label: '9', android: 16, hid: HID.DIGIT_9, text: '9' },
  enter: { label: 'Enter', android: 66, hid: HID.ENTER },
  tab: { label: 'Tab', android: 61, hid: HID.TAB },
  escape: { label: 'Esc', android: 111, hid: HID.ESCAPE },
  backspace: { label: '⌫', android: 67, hid: HID.BACKSPACE },
  delete: { label: 'Del', android: 112, hid: HID.DELETE },
  space: { label: 'Space', android: 62, hid: HID.SPACE, text: ' ' },
  comma: { label: ',', android: 55, hid: HID.COMMA, text: ',' },
  period: { label: '.', android: 56, hid: HID.PERIOD, text: '.' },
  slash: { label: '/', android: 76, hid: HID.SLASH, text: '/' },
  minus: { label: '-', android: 69, hid: HID.MINUS, text: '-' },
  equal: { label: '=', android: 70, hid: HID.EQUAL, text: '=' },
  semicolon: { label: ';', android: 74, hid: HID.SEMICOLON, text: ';' },
  apostrophe: { label: "'", android: 75, hid: HID.APOSTROPHE, text: "'" },
  grave: { label: '`', android: 68, hid: HID.GRAVE, text: '`' },
  leftBracket: { label: '[', android: 71, hid: HID.LEFT_BRACKET, text: '[' },
  rightBracket: { label: ']', android: 72, hid: HID.RIGHT_BRACKET, text: ']' },
  backslash: { label: '\\', android: 73, hid: HID.BACKSLASH, text: '\\' },
  left: { label: '←', android: 21, hid: HID.LEFT },
  up: { label: '↑', android: 19, hid: HID.UP },
  right: { label: '→', android: 22, hid: HID.RIGHT },
  down: { label: '↓', android: 20, hid: HID.DOWN },
  home: { label: 'Home', android: 122, hid: HID.HOME },
  end: { label: 'End', android: 123, hid: HID.END },
  pageUp: { label: 'PgUp', android: 92, hid: HID.PAGE_UP },
  pageDown: { label: 'PgDn', android: 93, hid: HID.PAGE_DOWN },
  f1: { label: 'F1', android: 131, hid: HID.F1 },
  f2: { label: 'F2', android: 132, hid: HID.F2 },
  f3: { label: 'F3', android: 133, hid: HID.F3 },
  f4: { label: 'F4', android: 134, hid: HID.F4 },
  f5: { label: 'F5', android: 135, hid: HID.F5 },
  f6: { label: 'F6', android: 136, hid: HID.F6 },
  f7: { label: 'F7', android: 137, hid: HID.F7 },
  f8: { label: 'F8', android: 138, hid: HID.F8 },
  f9: { label: 'F9', android: 139, hid: HID.F9 },
  f10: { label: 'F10', android: 140, hid: HID.F10 },
  f11: { label: 'F11', android: 141, hid: HID.F11 },
  f12: { label: 'F12', android: 142, hid: HID.F12 },
};

// Dial pad keys map to the Android keypad keycodes.
const DIAL_KEYS = {
  0: { label: '0', android: 7, hid: HID.DIGIT_0, text: '0' },
  1: { label: '1', android: 8, hid: HID.DIGIT_1, text: '1' },
  2: { label: '2', android: 9, hid: HID.DIGIT_2, text: '2' },
  3: { label: '3', android: 10, hid: HID.DIGIT_3, text: '3' },
  4: { label: '4', android: 11, hid: HID.DIGIT_4, text: '4' },
  5: { label: '5', android: 12, hid: HID.DIGIT_5, text: '5' },
  6: { label: '6', android: 13, hid: HID.DIGIT_6, text: '6' },
  7: { label: '7', android: 14, hid: HID.DIGIT_7, text: '7' },
  8: { label: '8', android: 15, hid: HID.DIGIT_8, text: '8' },
  9: { label: '9', android: 16, hid: HID.DIGIT_9, text: '9' },
  star: { label: '*', android: 17, text: '*' },
  pound: { label: '#', android: 18, text: '#' },
  plus: { label: '+', android: 81, text: '+' },
};

// The USB HID boot keyboard report descriptor, byte-identical to
// third_party/scrcpy/app/src/hid/hid_keyboard.c SC_HID_KEYBOARD_REPORT_DESC.
const HID_REPORT_DESCRIPTOR = Buffer.from([
  0x05, 0x01, // Usage Page (Generic Desktop)
  0x09, 0x06, // Usage (Keyboard)
  0xa1, 0x01, // Collection (Application)
  0x05, 0x07, // Usage Page (Key Codes)
  0x19, 0xe0, // Usage Minimum (224)
  0x29, 0xe7, // Usage Maximum (231)
  0x15, 0x00, // Logical Minimum (0)
  0x25, 0x01, // Logical Maximum (1)
  0x75, 0x01, // Report Size (1)
  0x95, 0x08, // Report Count (8)
  0x81, 0x02, // Input (Data, Variable, Absolute): Modifier byte
  0x75, 0x08, // Report Size (8)
  0x95, 0x01, // Report Count (1)
  0x81, 0x01, // Input (Constant): Reserved byte
  0x05, 0x08, // Usage Page (LEDs)
  0x19, 0x01, // Usage Minimum (1)
  0x29, 0x05, // Usage Maximum (5)
  0x75, 0x01, // Report Size (1)
  0x95, 0x05, // Report Count (5)
  0x91, 0x02, // Output (Data, Variable, Absolute): LED report
  0x75, 0x03, // Report Size (3)
  0x95, 0x01, // Report Count (1)
  0x91, 0x01, // Output (Constant): LED report padding
  0x05, 0x07, // Usage Page (Key Codes)
  0x19, 0x00, // Usage Minimum (0)
  0x29, 0x65, // Usage Maximum (101)
  0x15, 0x00, // Logical Minimum (0)
  0x25, 0x65, // Logical Maximum (101)
  0x75, 0x08, // Report Size (8)
  0x95, 0x06, // Report Count (6)
  0x81, 0x00, // Input (Data, Array): Keys
  0xc0, // End Collection
]);

// A HID input report is 8 bytes: modifier byte, reserved byte, then six key
// usage codes. app/src/hid/hid_keyboard.c:154-166.
const HID_REPORT_SIZE = 8;
const HID_MAX_KEYS = 6;

// The native scrcpy client already owns UHID id 1 for its own keyboard
// (app/src/hid/hid_keyboard.h SC_HID_ID_KEYBOARD). The server closes an
// existing device with the same id, so OmniCast uses a distinct one.
const UHID_KEYBOARD_ID = 0x1000;

function hidReport(modifiers = 0, usages = []) {
  const report = Buffer.alloc(HID_REPORT_SIZE);
  report[0] = modifiers & 0xff;
  const keys = usages.slice(0, HID_MAX_KEYS);
  for (let index = 0; index < keys.length; index += 1) report[2 + index] = keys[index] & 0xff;
  return report;
}

// Combine the modifier bitmask for a set of modifier names.
function modifierBits(names) {
  let bits = 0;
  for (const name of names || []) {
    const modifier = MODIFIERS[name];
    if (modifier) bits |= modifier.hid;
  }
  return bits;
}

// Combine the Android metaState bitmask for a set of modifier names.
function metaState(names) {
  let state = 0;
  for (const name of names || []) {
    const modifier = MODIFIERS[name];
    if (modifier) state |= modifier.meta;
  }
  return state;
}

module.exports = {
  ACTION_DOWN,
  ACTION_UP,
  HID,
  HID_REPORT_DESCRIPTOR,
  HID_REPORT_SIZE,
  HID_MAX_KEYS,
  KEYS,
  DIAL_KEYS,
  MOD,
  MODIFIERS,
  META,
  UHID_KEYBOARD_ID,
  hidReport,
  modifierBits,
  metaState,
};
