'use strict';

// The touch packet of the scrcpy control protocol.
//
// A touch is 32 bytes. The device reads them in order, so every offset
// matters, and a wrong one moves the pointer somewhere the user did not
// touch. The layout is the one the vendored upstream writes in
// app/src/control_msg.c, function sc_control_msg_serialize:
//
//   0        the type, which is always 2 for a touch
//   1        what the touch does: down, up, move or cancel
//   2..9     the pointer, as a signed 64 bit number
//   10..13   the x, as a number from 0 to the width minus one
//   14..17   the y, as a number from 0 to the height minus one
//   18..19   the width of the screen
//   20..21   the height of the screen
//   22..23   the pressure: full while the finger is down, none when it lifts
//   24..27   the action button
//   28..31   the buttons that are held
//
// The x and the y are not pixels. They are the share of the screen, from 0 to
// 1, and the device turns them into pixels itself, so the packet says how big
// the screen is and the phone works out the place.
//
// There is one copy of this layout in the whole project. The live wall and the
// group path both send touches, and a second copy is a second chance to be
// wrong.

const { TYPE } = require('./control-protocol.cjs');

// What each kind of touch does. The numbers are the ones the device expects.
const ACTION = {
  down: 0,
  up: 1,
  move: 2,
  cancel: 3,
};

// The pointer of the main finger is the number zero. The second finger is
// the number minus one, which is how the device tells them apart.
const MAIN_POINTER = 0n;
const SECOND_POINTER = -1n;

// The pressure of a finger that is down. The device treats anything above
// zero as a touch, and zero as a lift.
const PRESSURE_DOWN = 65535;
const PRESSURE_UP = 0;

// The action button for the second finger, and the buttons it holds.
//
// The device compares the action button with the buttons that are held: when
// they are the same, the first button that is pressed produces the press of
// the pointer itself. So the two have to carry the same value while the
// pointer is down, and the buttons are cleared when it lifts.
const ACTION_BUTTON_SECOND = 2;
const BUTTONS_NONE = 0;
const BUTTONS_SECOND = 2;

/**
 * A touch packet.
 *
 * @param {string} type what the touch does: down, up, move or cancel
 * @param {number} x the share of the width, from 0 to 1
 * @param {number} y the share of the height, from 0 to 1
 * @param {number} width the width of the screen in pixels
 * @param {number} height the height of the screen in pixels
 * @param {boolean} secondary true for the second finger
 * @return {Buffer} the 32 bytes
 */
function touchPacket(type, x, y, width, height, secondary = false) {
  const action = ACTION[type];
  if (action === undefined) throw new Error('Unknown touch type: ' + type);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('The screen size is not usable: ' + width + ' × ' + height);
  }
  const packet = Buffer.alloc(32);
  packet[0] = TYPE.INJECT_TOUCH_EVENT;
  packet[1] = action;
  packet.writeBigInt64BE(secondary ? SECOND_POINTER : MAIN_POINTER, 2);
  if (secondary) {
    // The second finger carries the button that is held, so the device knows
    // it is a right click or a pinch.
    packet.writeUInt32BE(ACTION_BUTTON_SECOND, 24);
    packet.writeUInt32BE(type === 'down' ? BUTTONS_SECOND : BUTTONS_NONE, 28);
  }
  packet.writeUInt32BE(Math.round(clamp(x) * (width - 1)), 10);
  packet.writeUInt32BE(Math.round(clamp(y) * (height - 1)), 14);
  packet.writeUInt16BE(width, 18);
  packet.writeUInt16BE(height, 20);
  packet.writeUInt16BE(type === 'up' || type === 'cancel' ? PRESSURE_UP : PRESSURE_DOWN, 22);
  return packet;
}

// The share of the screen is from 0 to 1. A number outside that is a bug in
// the caller, and clamping it keeps the touch on the screen instead of
// sending a number the device cannot use.
function clamp(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(1, Math.max(0, number));
}

/**
 * The packets of a gesture, from the press to the release.
 *
 * @param {object} action the gesture: the start and the end, as a share of
 *   the screen, and how long it lasts in milliseconds
 * @param {object} size the width and the height of the screen in pixels
 * @return {Buffer[]} the packets, in the order they must be sent
 */
function gesturePackets(action, size) {
  const width = Number(size?.width), height = Number(size?.height);
  if (!(width >= 2) || !(height >= 2)) throw new Error('The screen size is not usable.');
  const packets = [touchPacket('down', action.x, action.y, width, height)];
  // A gesture that does not move is a tap, and it needs no move packet.
  if (action.endX !== action.x || action.endY !== action.y) {
    packets.push(touchPacket('move', action.endX, action.endY, width, height));
  }
  packets.push(touchPacket('up', action.endX, action.endY, width, height));
  return packets;
}

module.exports = {
  ACTION,
  PRESSURE_DOWN,
  PRESSURE_UP,
  gesturePackets,
  touchPacket,
};
