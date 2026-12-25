'use strict';

// The statistics of a mirror session.
//
// These are the pure formatting functions of the session panel: the elapsed
// time, the transfer rate, the recording time. They are kept apart from the
// page so they can be tested without a browser, the same way
// src/audio-route.cjs keeps its choices apart from the page.

// The elapsed time of a session, as "m:ss", or as "h:mm:ss" past an hour.
//
// A session that has not started yet has no elapsed time, so it returns an
// empty string rather than a wrong "0:00".
function elapsed(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = value => String(value).padStart(2, '0');
  return hours
    ? hours + ':' + pad(minutes) + ':' + pad(seconds)
    : minutes + ':' + pad(seconds);
}

// A transfer rate in bits per second, as "Mb/s" or "kb/s".
//
// The rate is shown the way a person reads it: bits per second, with a
// megabit above a million bits. A rate of zero is shown as "0 kb/s", because
// a mirror that has not started yet still has a rate.
function rate(bits) {
  if (!Number.isFinite(bits) || bits <= 0) return '0 kb/s';
  if (bits >= 1e6) return (bits / 1e6).toFixed(2) + ' Mb/s';
  if (bits >= 1e3) return (bits / 1e3).toFixed(1) + ' kb/s';
  return Math.round(bits) + ' b/s';
}

// The bytes that a number of bits per second carries in a second.
function bytesPerSecond(bits) {
  if (!Number.isFinite(bits) || bits <= 0) return 0;
  return Math.round(bits / 8);
}

// The total that has been transferred, as a size.
function size(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'kB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return (unit === 0 ? Math.round(value) : value.toFixed(1)) + ' ' + units[unit];
}

// The resolution of a session, as it is written in the options.
function resolution(options) {
  const size = options?.size;
  if (typeof size !== 'string' || !size.trim()) return '';
  return size.trim();
}

// The frame rate of a session.
//
// The preferences keep the frame rate and the bitrate as the strings the
// menus use, so "60" and 60 both have to work. Number.isFinite("60") is
// false, and with it both rows were left out of the statistics while the
// panel that says what was measured still showed them.
function frameRate(options) {
  const fps = Number(options?.fps);
  if (!Number.isFinite(fps) || fps <= 0) return '';
  return Math.round(fps) + ' fps';
}

// The bit rate that was asked for, as it is written in the options.
//
// The phone's encoder decides what it really uses, so this is the request
// and not the result. The measured rate in the panel is the result.
function bitRate(options) {
  const bits = Number(options?.bitRate);
  if (!Number.isFinite(bits) || bits <= 0) return '';
  return Math.round(bits) + ' Mb/s';
}

// The statistics of one session, as the panel shows them.
//
// The panel is a list of rows: a label and a value. A row with no value is
// left out, so the panel shows only what the session actually negotiated.
function rows(session) {
  if (!session) return [];
  const list = [];
  const add = (label, value) => { if (value) list.push({ label, value }); };

  const startedAt = session.startedAt;
  add('Elapsed', elapsed(typeof startedAt === 'number' ? Date.now() - startedAt : NaN));
  // The down rate is the video stream itself, measured on the wire, so it is
  // what the phone really sent and not what was asked of it.
  add('Video bitrate', rate(session.down));
  add('Up', rate(session.up));
  add('Resolution', resolution(session.options));
  add('Frame rate', frameRate(session.options));
  // What was asked of the phone's encoder. The phone may give less.
  add('Bitrate asked for', bitRate(session.options));
  add('Encoder', session.options?.codec);
  add('Decoder', session.options?.decoder);
  if (session.recordingReady && typeof session.recordingStartedAt === 'number') {
    add('Recording', elapsed(Date.now() - session.recordingStartedAt));
  }
  // The input delay of this session, measured while it runs. The rows come
  // ready-made, because the reading is made by the meter.
  for (const row of session.latency || []) {
    if (row?.label && row?.value) list.push({ label: row.label, value: row.value });
  }
  return list;
}

module.exports = { bitRate, bytesPerSecond, elapsed, frameRate, rate, resolution, rows, size };
