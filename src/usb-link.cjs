'use strict';
// What the cable between the computer and the phone can carry.
//
// The connector is not the speed. A USB-C cable can carry 480 Mb/s, and a
// phone with a USB-C port can be a USB 2.0 device inside. The link is whatever
// the two ends and the cable agree on, and macOS reports that agreement in
// two places that answer different questions.
//
// The speed the device enumerated at is what is being carried now. The version
// in its descriptor is the most it will ever carry. A phone that enumerates
// at High Speed while claiming USB 3 is being held back by the cable or the
// port, and a better cable would help. A phone that claims USB 2.x will never
// be faster, whatever is plugged into it.
//
// Both are read from IOKit, which is the only place that holds the descriptor
// version. system_profiler prints a bcd_device, and that is the release
// number of the device, not the version of USB it speaks.

const { execFile } = require('node:child_process');

// The speeds macOS names, with the bits per second each one carries.
const SPEEDS = {
  low_speed: { mbps: 1.5, label: 'USB 1.1 Low Speed', usable: 1 },
  full_speed: { mbps: 12, label: 'USB 2.0 Full Speed', usable: 10 },
  high_speed: { mbps: 480, label: 'USB 2.0 High Speed', usable: 400 },
  super_speed: { mbps: 5000, label: 'USB 3.2 Gen 1', usable: 4000 },
  super_speed_plus: { mbps: 10000, label: 'USB 3.2 Gen 2', usable: 8000 },
  super_speed_plus_plus: { mbps: 20000, label: 'USB 3.2 Gen 2x2', usable: 16000 },
};

// The version a descriptor claims, from the bcdUSB field. The field is two
// binary coded decimals, so 0x0210 is USB 2.1 and 0x0300 is USB 3.0.
function declaredVersion(bcd) {
  const value = Number(bcd);
  if (!Number.isFinite(value) || value <= 0) return null;
  const major = value >> 8;
  const minor = (value & 0xff) >> 4;
  if (major >= 3) return { version: 'USB ' + major + '.' + minor, superspeed: true };
  if (major === 2) return { version: 'USB 2.' + minor, superspeed: false };
  return { version: 'USB ' + major + '.' + minor, superspeed: false };
}

// The location a phone is on, as a number. The path the app keeps is the
// decimal form with an X on the end, and IOKit keeps the same number.
function locationOf(path) {
  const value = /^(\d{1,10})X?$/.exec(path || '')?.[1];
  return value > 0 && value <= 0xffffffff ? Number(value) : null;
}

// Find the device in the IOKit tree. The entries are printed one per line
// with their properties beside them, and a phone can sit behind a hub, so the
// whole tree is read and the entry whose location matches is picked out.
function parse(output, path) {
  const wanted = locationOf(path);
  if (wanted === null) return null;
  // Every device in the tree is collected first, and the one whose location
  // matches is picked afterwards.
  //
  // The block a property belongs to is held by name rather than by taking the
  // last device seen. The tree holds nodes that are not devices — the root hub
  // is one, and it carries no address in its header — and a property printed
  // inside such a node would otherwise be written onto the device above it.
  const entries = [];
  let owner = null;
  for (const line of String(output || '').split('\n')) {
    // The lines are drawn as a tree, so the shape of the prefix is not the
    // same at every depth, and the match is not anchored to the start.
    const node = line.match(/\+-o\s+(\S+)/);
    if (node) {
      // Any node ends the block of the one before it, whether or not the node
      // is itself a device.
      owner = null;
      const device = line.match(/\+-o\s+(\S+)@([0-9a-f]{8})\s+<class\s+AppleUSBDevice/);
      if (device) {
        owner = { name: device[1], location: Number.parseInt(device[2], 16), bcd: 0, speed: -1 };
        entries.push(owner);
      }
      continue;
    }
    if (!owner) continue;
    const bcd = line.match(/"bcdUSB"\s*=\s*(\d+)/);
    if (bcd) { owner.bcd = Number(bcd[1]); continue; }
    const speed = line.match(/"Device Speed"\s*=\s*(\d+)/);
    if (speed) { owner.speed = Number(speed[1]); continue; }
    const location = line.match(/"locationID"\s*=\s*(\d+)/);
    if (location) owner.location = Number(location[1]);
  }
  return entries.find(entry => entry.location === wanted && entry.bcd > 0) || null;
}

// The speed name, from the number IOKit keeps. The numbers are the ones
// kUSBHostDevicePropertySpeed uses.
function speedName(value) {
  if (value === 0) return 'low_speed';
  if (value === 1) return 'full_speed';
  if (value === 2) return 'high_speed';
  if (value === 3) return 'super_speed';
  if (value === 4) return 'super_speed_plus';
  if (value === 5) return 'super_speed_plus_plus';
  return null;
}

function describe(device) {
  if (!device) return null;
  const name = speedName(device.speed);
  const speed = name ? SPEEDS[name] : null;
  const declared = declaredVersion(device.bcd);
  if (!speed && !declared) return null;
  const entry = {
    speed: name,
    mbps: speed?.mbps || 0,
    usable: speed?.usable || 0,
    label: speed?.label || 'unknown speed',
    declared: declared?.version || '',
    bcd: device.bcd,
    // Whether the device could go faster than it is going. True means the
    // cable or the port is holding it back and a better cable would help.
    heldBack: Boolean(declared?.superspeed) && (speed?.mbps || 0) < 5000,
  };
  if (speed) {
    // The most a mirror can be asked for without overrunning the link. A
    // mirror spends roughly a tenth of the usable rate once the audio and
    // the control channel have had their share.
    entry.maxBitrate = Math.max(1, Math.floor(entry.usable / 10));
  }
  if (entry.heldBack) {
    entry.advice = 'The phone supports ' + entry.declared + ' but is connected at ' + entry.mbps
      + ' Mb/s. A USB 3 data cable, or a different port, would carry more.';
  } else if (!declared?.superspeed) {
    entry.advice = 'This phone has a ' + entry.declared + ' port inside, so ' + entry.mbps
      + ' Mb/s is all it will ever carry. A faster cable will not make it faster.';
  } else {
    entry.advice = 'Connected at ' + entry.mbps + ' Mb/s, which is what the phone can carry.';
  }
  return entry;
}

// Read the link. Never throws: a Mac that will not answer is simply a link
// that is not known.
function read(path, callback, run = execFile) {
  if (process.platform !== 'darwin' || locationOf(path) === null) return callback(null);
  run('/usr/sbin/ioreg', ['-p', 'IOUSB', '-w0', '-l'],
    { timeout: 8000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
    (error, output) => callback(error ? null : describe(parse(output, path))));
}

module.exports = { SPEEDS, declaredVersion, speedName, parse, describe, read, locationOf };
