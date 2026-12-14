'use strict';

const { uhidCreatePacket, uhidInputPacket, uhidDestroyPacket } = require('./control-protocol.cjs');

// USB HID boot keyboard (six simultaneous keys) and relative five-button mouse.
const KEYBOARD = 0x4100, MOUSE = 0x4101;
const keyboardDescriptor = Buffer.from('05010906a101050719e029e71500250175019508810295017508810195067508150026ff00050719002aff008100c0', 'hex');
const mouseDescriptor = Buffer.from('05010902a1010901a1000509190129051500250195057501810295017503810105010930093109381581257f750895038106c0c0', 'hex');

function attach(name) {
  return [
    uhidCreatePacket({ id: KEYBOARD, name: name + ' Keys', reportDesc: keyboardDescriptor }),
    uhidCreatePacket({ id: MOUSE, name: name + ' Mouse', reportDesc: mouseDescriptor }),
  ];
}

function report(event) {
  if (event?.type === 'keys' && Array.isArray(event.keys) && event.keys.length <= 6 &&
      event.keys.every(k => Number.isInteger(k) && k >= 4 && k <= 115) &&
      Number.isInteger(event.mods) && event.mods >= 0 && event.mods <= 255) {
    const data = Buffer.alloc(8);
    data[0] = event.mods;
    data.set(event.keys, 2);
    return uhidInputPacket(KEYBOARD, data);
  }
  if (event?.type === 'mouse' && Number.isInteger(event.buttons) && event.buttons >= 0 && event.buttons <= 31 &&
      [event.dx, event.dy, event.wheel].every(v => Number.isInteger(v) && Math.abs(v) <= 127)) {
    return uhidInputPacket(MOUSE, Buffer.from([event.buttons, event.dx, event.dy, event.wheel]));
  }
  throw new Error('Invalid virtual input report.');
}

function detach() {
  return [report({ type: 'keys', keys: [], mods: 0 }), report({ type: 'mouse', buttons: 0, dx: 0, dy: 0, wheel: 0 }),
    uhidDestroyPacket(MOUSE), uhidDestroyPacket(KEYBOARD)];
}

function validateShortcuts(items) {
  if (!Array.isArray(items) || items.length > 32) throw new Error('Use up to 32 game shortcuts.');
  for (const item of items) {
    if (typeof item?.name !== 'string' || !item.name.trim() || item.name.length > 40) throw new Error('Enter a short name for the binding.');
    if (item.type === 'keys' && (item.keys?.length || item.mods)) report(item);
    else if (item.type === 'mouse' && [1, 2, 4, 8, 16].includes(item.buttons)) continue;
    else throw new Error('Choose a key combination or mouse button.');
  }
}
module.exports = { attach, detach, report, validateShortcuts };
