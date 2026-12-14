'use strict';

// scrcpy control protocol wire format.
//
// The layouts here mirror the vendored upstream sources exactly:
//   app/src/control_msg.c          (host -> device control messages)
//   app/src/device_msg.c           (device -> host messages)
//   app/src/control_msg.h          (message type enum)
// Do not change a byte layout without checking those files; test/control-protocol.cjs
// asserts every offset below so a drift in upstream fails the build rather than the device.

const TYPE = {
  INJECT_KEYCODE: 0,
  INJECT_TEXT: 1,
  INJECT_TOUCH_EVENT: 2,
  INJECT_SCROLL_EVENT: 3,
  BACK_OR_SCREEN_ON: 4,
  EXPAND_NOTIFICATION_PANEL: 5,
  EXPAND_SETTINGS_PANEL: 6,
  COLLAPSE_PANELS: 7,
  GET_CLIPBOARD: 8,
  SET_CLIPBOARD: 9,
  SET_DISPLAY_POWER: 10,
  ROTATE_DEVICE: 11,
  UHID_CREATE: 12,
  UHID_INPUT: 13,
  UHID_DESTROY: 14,
  OPEN_HARD_KEYBOARD_SETTINGS: 15,
  START_APP: 16,
  RESET_VIDEO: 17,
  CAMERA_SET_TORCH: 18,
  CAMERA_ZOOM_IN: 19,
  CAMERA_ZOOM_OUT: 20,
  RESIZE_DISPLAY: 21,
  SCAN_FILE: 22,
};

// Device message types (device -> host), app/src/device_msg.h
//
// The enum there starts at zero, so the clipboard message is type 0. Getting
// this wrong makes the reply invisible: the parser looks for a type byte the
// device never sends, so the clipboard silently never arrives.
const DEVICE_TYPE = {
  CLIPBOARD: 0,
  ACK_CLIPBOARD: 1,
  UHID_OUTPUT: 2,
  UHID_PERMISSION: 3,
};

// scrcpy control messages carry an 8-byte sequence number in their header.
// app/src/control_msg.c writes it for SET_CLIPBOARD only, but the server tracks
// the sequence to acknowledge the paste, so we keep our own counter.
//
// The counter is a BigInt, because it is written as an unsigned 64-bit
// number. The mask keeps it inside the signed range that BigInt.asIntN and
// Buffer.writeBigUInt64BE both handle.
let sequence = 0n;
function nextSequence() {
  sequence = (sequence + 1n) & 0x7fffffffffffffffn;
  if (!sequence) sequence = 1n;
  return sequence;
}

const ACTION = { DOWN: 0, UP: 1 };

// INJECT_KEYCODE is exactly 14 bytes:
//   type(1) action(1) keycode(i32) repeat(i32) metaState(i32)
// app/src/control_msg.c:107-112. metaState is what carries modifier chords;
// it is an Android KeyEvent metaState bitmask (AMETA_*).
function keycodePacket({ action = ACTION.DOWN, keycode, repeat = 0, metaState = 0 } = {}) {
  if (!Number.isInteger(keycode)) throw new Error('A keycode is required.');
  const packet = Buffer.alloc(14);
  packet[0] = TYPE.INJECT_KEYCODE;
  packet[1] = action;
  packet.writeInt32BE(keycode, 2);
  packet.writeInt32BE(repeat, 6);
  packet.writeInt32BE(metaState, 10);
  return packet;
}

// INJECT_TEXT: type(1) length(u32) text. app/src/control_msg.c:113-117.
function textPacket(text) {
  if (typeof text !== 'string' || !text.length) throw new Error('Text is required.');
  const utf8 = Buffer.from(text, 'utf8');
  const packet = Buffer.alloc(5 + utf8.length);
  packet[0] = TYPE.INJECT_TEXT;
  packet.writeUInt32BE(utf8.length, 1);
  utf8.copy(packet, 5);
  return packet;
}

// SET_CLIPBOARD: type(1) sequence(u64) paste(1) length(u32) text.
// app/src/control_msg.c:148-152. The paste flag makes the server apply the
// clipboard and paste it into the focused field, which is the "copy on the
// computer, paste on the phone" path.
function clipboardSetPacket(text, { paste = true, seq } = {}) {
  if (typeof text !== 'string') throw new Error('Clipboard text is required.');
  const utf8 = Buffer.from(text, 'utf8');
  const packet = Buffer.alloc(14 + utf8.length);
  packet[0] = TYPE.SET_CLIPBOARD;
  packet.writeBigUInt64BE(seq === undefined ? nextSequence() : BigInt(seq), 1);
  packet[9] = paste ? 1 : 0;
  packet.writeUInt32BE(utf8.length, 10);
  utf8.copy(packet, 14);
  return packet;
}

// GET_CLIPBOARD: type(1) copyKey(1). app/src/control_msg.c:145-146.
function clipboardGetPacket(copyKey = 0) {
  const packet = Buffer.alloc(2);
  packet[0] = TYPE.GET_CLIPBOARD;
  packet[1] = copyKey;
  return packet;
}

// UHID_CREATE: type(1) id(u16) vendorId(u16) productId(u16) name(tiny string)
// reportDescSize(u16) reportDesc. app/src/control_msg.c:157-172.
function uhidCreatePacket({ id, vendorId = 0x18d1, productId = 0x4f57, name = 'OmniCast Keyboard', reportDesc } = {}) {
  if (!Number.isInteger(id)) throw new Error('A UHID id is required.');
  if (!Buffer.isBuffer(reportDesc) || !reportDesc.length) throw new Error('A report descriptor is required.');
  const nameBytes = Buffer.from(name, 'utf8').subarray(0, 127);
  const packet = Buffer.alloc(10 + nameBytes.length + reportDesc.length);
  packet[0] = TYPE.UHID_CREATE;
  packet.writeUInt16BE(id, 1);
  packet.writeUInt16BE(vendorId, 3);
  packet.writeUInt16BE(productId, 5);
  packet[7] = nameBytes.length;
  nameBytes.copy(packet, 8);
  let offset = 8 + nameBytes.length;
  packet.writeUInt16BE(reportDesc.length, offset);
  offset += 2;
  reportDesc.copy(packet, offset);
  return packet;
}

// UHID_INPUT: type(1) id(u16) size(u16) data. app/src/control_msg.c:173-177.
function uhidInputPacket(id, data) {
  if (!Number.isInteger(id)) throw new Error('A UHID id is required.');
  if (!Buffer.isBuffer(data) || !data.length) throw new Error('A HID report is required.');
  const packet = Buffer.alloc(5 + data.length);
  packet[0] = TYPE.UHID_INPUT;
  packet.writeUInt16BE(id, 1);
  packet.writeUInt16BE(data.length, 3);
  data.copy(packet, 5);
  return packet;
}

// UHID_DESTROY: type(1) id(u16). app/src/control_msg.c:178-180.
function uhidDestroyPacket(id) {
  const packet = Buffer.alloc(3);
  packet[0] = TYPE.UHID_DESTROY;
  packet.writeUInt16BE(id, 1);
  return packet;
}

// A device -> host clipboard reply is a device message, not a control message:
//   type(1) length(u32) text. app/src/device_msg.c:19-38.
// The buffer may hold several device messages, so parse as many as are complete
// and return the clipboard text of the first one.
function parseClipboardResponse(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  let offset = 0;
  while (offset < buffer.length) {
    const type = buffer[offset];
    if (type === DEVICE_TYPE.CLIPBOARD) {
      if (buffer.length - offset < 5) return null;
      const length = buffer.readUInt32BE(offset + 1);
      if (buffer.length - offset < 5 + length) return null;
      return buffer.subarray(offset + 5, offset + 5 + length).toString('utf8');
    }
    const size = deviceMessageSize(type, buffer, offset);
    if (size === null) return null;
    offset += size;
  }
  return null;
}

// The length of the device message that starts at the given offset, or null
// when the message is not complete.
//
// The lengths come from app/src/device_msg.c: the clipboard carries a 32-bit
// length, the acknowledgement is a 64-bit sequence, the UHID output carries a
// 16-bit length, and the UHID permission is a single byte.
function deviceMessageSize(type, buffer, offset) {
  if (type === DEVICE_TYPE.ACK_CLIPBOARD) {
    return buffer.length - offset < 9 ? null : 9;
  }
  if (type === DEVICE_TYPE.UHID_OUTPUT) {
    if (buffer.length - offset < 5) return null;
    const length = buffer.readUInt16BE(offset + 3);
    return buffer.length - offset < 5 + length ? null : 5 + length;
  }
  if (type === DEVICE_TYPE.UHID_PERMISSION) {
    return buffer.length - offset < 2 ? null : 2;
  }
  return null;
}

// Whether the device lets the app open the UHID device.
//
// The device answers with a single byte: type(3) allowed(1). It is sent once,
// when the mirror starts, so the host can turn the gamepad mode off with a
// clear message instead of letting the session fail later.
//
// Returns null when the answer is not in the buffer yet.
function parseUhidPermission(buffer) {
  if (!Buffer.isBuffer(buffer)) return null;
  let offset = 0;
  while (offset < buffer.length) {
    const type = buffer[offset];
    if (type === DEVICE_TYPE.UHID_PERMISSION) {
      if (buffer.length - offset < 2) return null;
      return buffer[offset + 1] !== 0;
    }
    const size = deviceMessageSize(type, buffer, offset);
    if (size === null) return null;
    offset += size;
  }
  return null;
}

module.exports = {
  TYPE,
  DEVICE_TYPE,
  ACTION,
  keycodePacket,
  textPacket,
  clipboardSetPacket,
  clipboardGetPacket,
  uhidCreatePacket,
  uhidInputPacket,
  uhidDestroyPacket,
  parseClipboardResponse,
  parseUhidPermission,
};
