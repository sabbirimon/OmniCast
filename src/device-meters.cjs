'use strict';

// The meters of a phone.
//
// The meters say how the phone is doing right now: how hard the processor is
// working, how much memory is used, how much battery is left and how warm the
// phone is.
//
// The readings come from the phone itself, so they cost one shell call and
// they tell the truth about the phone rather than about the mirror. The
// numbers are parsed here, away from the browser, so they can be tested
// without a phone.
//
// The capabilities are the other half: what the phone is able to do. They are
// read once, when the phone is connected, because they do not change while
// the phone stays connected.

// The command that reads the meters.
//
// Everything is read in one shell call, so the phone is asked once and the
// answer arrives together.
//
//   /proc/stat              the processor time, which gives the load
//   /proc/meminfo           the memory
//   dumpsys battery         the battery and its temperature
//   dumpsys thermalservice  the temperatures of the parts
const telemetry = require('./android-telemetry.cjs');
const meterCommand = [
  'printf "STAT="; head -n 1 /proc/stat',
  'printf "MEM="; head -n 3 /proc/meminfo',
  'printf "BAT="; dumpsys battery',
  'printf "THERM="; dumpsys thermalservice',
  telemetry.command,
].join('; ');

// The command that reads what the phone is able to do.
//
//   media.player             the encoders and decoders of the phone
//   the display              the size and the density
//   the freeform setting     whether the desktop mode is possible
//   the features             the features the system was built with
//   the hardware             the chip the phone runs on
//   the memory               the size of the memory
//   the api level            the version of Android
//
// The codecs come from "dumpsys media.player", which lists the encoders and
// the decoders under their media types. The older "dumpsys media.codec" is
// gone from the modern phones, and "dumpsys media.drm" is gone too, so the
// protected video cannot be read that way and is reported as unknown.
const components = require('./component-info.cjs');
const capabilityCommand = [
  'printf "CODECS="; dumpsys media.player 2>/dev/null | grep -E "^Media type \'video|^  (Encoder|Decoder) " | sed "s/^Media type //; s/:$//; s/^  //; s/ \\"supports$//; s/^\'//; s/\'$//"',
  'printf "DISPLAY="; wm size; wm density',
  'printf "REFRESH="; dumpsys display 2>/dev/null | grep -oE "fps=[0-9.]+" | sort -u | tr "\\n" ","',
  'printf "\\nFREEFORM="; settings get global enable_freeform_support',
  'printf "FEATURES="; pm list features 2>/dev/null | sed "s/^feature://" | tr "\\n" ","',
  'printf "\\nHARDWARE="; getprop ro.hardware; getprop ro.board.platform',
  'printf "MEMTOTAL="; grep MemTotal /proc/meminfo',
  'printf "ABL="; getprop ro.build.version.sdk',
  components.command,
].join('; ');

/**
 * The load of the processor, as a share of the whole.
 *
 * The first line of /proc/stat holds the times of the processor: how long it
 * spent doing nothing, how long it spent on each kind of work. The load is
 * the share of the time that was not idle.
 *
 * @param {string} text the first line of /proc/stat
 * @return {number} the load, from 0 to 1, or -1 when it cannot be read
 */
function parseCpuLoad(text, endText) {
  function ticks(value) {
    const m = /^cpu\s+(.+)$/m.exec(String(value).trim());
    if (!m) return;
    const times = m[1].trim().split(/\s+/).slice(0, 8).map(Number);
    if (times.length < 4 || times.some(t => !Number.isFinite(t) || t < 0)) return;
    return { total: times.reduce((a,b) => a+b, 0), idle: times[3] + (times[4] || 0) };
  }
  const first=ticks(text), last=endText === undefined ? first : ticks(endText);
  if (!first || !last) return -1;
  const total=last.total-(endText === undefined ? 0 : first.total);
  const idle=last.idle-(endText === undefined ? 0 : first.idle);
  return total>0 && idle>=0 && idle<=total ? 1-idle/total : -1;
}

/**
 * The memory of the phone, in kilobytes.
 *
 * @param {string} text the lines of /proc/meminfo
 * @return {object} the total and the available memory
 */
function parseMemory(text) {
  const value = String(text || '');
  const total = Number(/^MemTotal:\s*(\d+)\s+kB/m.exec(value)?.[1]) || 0;
  const available = Number(/^MemAvailable:\s*(\d+)\s+kB/m.exec(value)?.[1])
    || Number(/^MemFree:\s*(\d+)\s+kB/m.exec(value)?.[1]) || 0;
  return { totalKiB: total, availableKiB: available, usedKiB: Math.max(0, total - available) };
}

// The health of the battery, as Android numbers it. The phone does not
// write the words, it writes the numbers.
const BATTERY_HEALTH = {
  1: 'Unknown',
  2: 'Good',
  3: 'Overheating',
  4: 'Dead',
  5: 'Over voltage',
  6: 'Failed',
  7: 'Cold',
};

// The state of the battery, as Android numbers it.
const BATTERY_STATUS = {
  1: 'Unknown',
  2: 'Charging',
  3: 'Discharging',
  4: 'Not charging',
  5: 'Full',
};

/**
 * The battery of the phone.
 *
 * The phone writes the health and the state as numbers, so they are turned
 * into the words a person can read.
 *
 * @param {string} text the answer of dumpsys battery
 * @return {object} the level, the state and the temperature
 */
function parseBattery(text) {
  const value = String(text || '');
  const level = Number(/^\s*level:\s*(\d+)/m.exec(value)?.[1]);
  const temperature = Number(/^\s*temperature:\s*(-?\d+)/m.exec(value)?.[1]);
  const plugged = /^\s*AC powered:\s*true/m.test(value) || /^\s*USB powered:\s*true/m.test(value)
    || /^\s*Wireless powered:\s*true/m.test(value);
  const status = Number(/^\s*status:\s*(\d+)/m.exec(value)?.[1]);
  // The health may also be a word on the older phones.
  const health = /^\s*health:\s*(\w+)/m.exec(value)?.[1] || '';
  const healthName = BATTERY_HEALTH[Number(health)] || health;
  return {
    level: Number.isFinite(level) ? level : undefined,
    temperatureC: Number.isFinite(temperature) ? Math.round(temperature / 10) : undefined,
    // A full battery is charging too, as far as the sound is concerned.
    charging: status === 2 || status === 5,
    plugged,
    health: healthName,
    status: BATTERY_STATUS[status] || '',
  };
}

// The types of the thermal service. The number says what the reading is
// about, and the name says which part. A phone with eight cores has eight
// readings of the type 0, one for each core.
//
//   0  the processor      the cores, so one number for all of them
//   1  the graphics       the units, so one number for all of them
//   2  the battery
//   3  the skin          the outside of the phone
//   6  the battery volts  a voltage, not a temperature
//   7  the battery amps  a current, not a temperature
//   8  the charger
//   9  the modem
//
// Only the first four are temperatures, so only they are shown.
const THERMAL_TYPES = { 0: 'CPU', 1: 'GPU', 2: 'BATTERY', 3: 'SKIN' };

/**
 * The temperatures of the parts of the phone.
 *
 * The thermal service prints the readings twice: once as they were cached
 * and once as they are now. The second block is the one that is true, so
 * only that one is read.
 *
 * @param {string} text the answer of dumpsys thermalservice
 * @return {object} the temperature of each part, in degrees
 */
function parseThermals(text) {
  const value = String(text || '');
  // The readings that are current start after this line. A phone that does
  // not have the line keeps all of them.
  const current = value.indexOf('Current temperatures from HAL:');
  const body = current >= 0 ? value.slice(current) : value;
  const found = {};
  const pattern = /Temperature\{([^}]*)\}/g;
  // The thermal service writes the fields with an "m" in front of them on
  // Android 10 and later, and without it on the older phones. Both are read.
  const field = (text_, name) => new RegExp('(?:^|[\\s{,])m?' + name + '=([^,\\s}]+)', 'i').exec(text_)?.[1];
  let match;
  while ((match = pattern.exec(body))) {
    const reading = match[1];
    const temperature = Number(field(reading, 'value'));
    const type = Number(field(reading, 'type'));
    const key = THERMAL_TYPES[type];
    if (!key || !Number.isFinite(temperature)) continue;
    // The processor has one reading per core and the graphics one per unit.
    // The hottest of them is the one that matters, so the number is kept.
    if (found[key] === undefined || temperature > found[key]) {
      found[key] = Math.round(temperature);
    }
  }
  return found;
}

/**
 * The readings of the meters.
 *
 * @param {string} output the answer of the meter command
 * @return {object} the readings
 */
function parseMeters(output) {
  const value = String(output || '');
  const part = (name) => new RegExp('(?:^|\\n)' + name + '=([\\s\\S]*?)(?=\\n[A-Z]+=|$)').exec(value)?.[1] || '';
  const cpu = parseCpuLoad(part('STAT'), part('ENDSTAT'));
  const memory = parseMemory(part('MEM'));
  const battery = parseBattery(part('BAT'));
  const thermals = parseThermals(part('THERM'));
  return {
    extra: telemetry.extraMeasurements(part),
    cpu: cpu < 0 ? undefined : Math.round(cpu * 100),
    memory,
    battery,
    thermals,
    // The temperature of the battery is the one the phone reports itself.
    temperatureC: battery.temperatureC !== undefined
      ? battery.temperatureC
      : thermals.BATTERY ?? thermals.BATTERY_1,
  };
}

/**
 * The formats the phone can encode and decode.
 *
 * The media player lists the codecs under their media types. It lists them
 * twice: once as the decoders and once as the encoders, and the two are
 * kept apart, because a phone can decode more than it can encode.
 *
 * @param {string} text the list of the codecs of the phone
 * @return {object} the encoders and the decoders
 */
function parseCodecs(text) {
  const value = String(text || '');
  // The names the codecs are known by. A phone calls the same codec different
  // things: AVC is H.264, and AV01 is AV1.
  const names = {
    avc: 'h264', h264: 'h264', avc1: 'h264',
    hevc: 'h265', h265: 'h265',
    av01: 'av1', av1: 'av1',
    vp8: 'vp8', vp9: 'vp9',
    'x-vnd.on2.vp8': 'vp8', 'x-vnd.on2.vp9': 'vp9',
  };
  const clean = (name) => names[name.toLowerCase()] || name.toLowerCase();
  // The command prints the media types and the codecs that belong to them:
  //   video/avc
  //   Encoder c2.qti.avc.encoder
  //   Decoder c2.qti.avc.decoder
  const decodes = new Set();
  const encodes = new Set();
  let type = '';
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    const mediaType = /^['"]?video\/[a-z0-9._-]+['"]?$/i.exec(trimmed);
    if (mediaType) {
      type = trimmed.replace(/['"]/g, '').toLowerCase();
      continue;
    }
    const codec = /^(Encoder|Decoder)\s+"?([^"\s]+)"?/.exec(trimmed);
    if (!codec || !type) continue;
    // The name of the codec carries the format, as in "c2.qti.avc.encoder".
    const named = /avc|hevc|av01|av1|vp8|vp9|h264|h265/i.exec(codec[2]);
    if (!named) continue;
    const name = clean(named[0]);
    if (codec[1] === 'Encoder') encodes.add(name);
    else decodes.add(name);
  }
  const all = [...new Set([...decodes, ...encodes])].sort();
  return {
    decodes: [...decodes].sort(),
    encodes: [...encodes].sort(),
    // A codec that is only a decoder is still something the phone can play.
    all,
  };
}

/**
 * What the phone is able to do.
 *
 * @param {string} output the answer of the capability command
 * @param {object} extra what the app already knows about the phone
 * @return {object} the capabilities
 */
function parseCapabilities(output, extra = {}) {
  const value = String(output || '');
  const part = (name) => new RegExp('(?:^|\\n)' + name + '=([\\s\\S]*?)(?=\\n[A-Z]+=|$)').exec(value)?.[1] || '';
  const features = part('FEATURES').split(',').map(name => name.trim()).filter(Boolean);
  const codecs = parseCodecs(part('CODECS'));
  const freeform = /^\s*1\s*$/m.test(part('FREEFORM'));
  // The level of the protected video cannot be read from a phone that is not
  // rooted, so it is reported as unknown rather than guessed at.
  const widevine = (/widevine\s+(\w+)/i.exec(part('WIDEVINE'))?.[1] || '').toLowerCase();
  const display = part('DISPLAY');
  const resolution = /Physical size:\s*(\d+x\d+)/.exec(display)?.[1] || '';
  const density = Number(/Physical density:\s*(\d+)/.exec(display)?.[1]) || 0;
  const api = Number(/^\s*(\d+)\s*$/m.exec(part('ABL'))?.[1]) || Number(extra.sdk) || 0;
  const hardware = part('HARDWARE').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  // The refresh rates the display runs at. The phone reports them all, so the
  // fastest one is the one worth telling the user about: it is the ceiling
  // the mirror can ever reach.
  const refreshRates = part('REFRESH')
    .split(',')
    .map(value => Number(/fps=([0-9.]+)/.exec(value.trim())?.[1]))
    .filter((value) => Number.isFinite(value) && value > 0)
    .sort((a, b) => b - a);
  const refreshHz = refreshRates[0] || 0;
  const capabilities = {
    api,
    android: extra.android || '',
    model: extra.model || '',
    manufacturer: extra.manufacturer || '',
    // The screen of the phone, which is the biggest resolution it can show.
    resolution,
    density,
    // The fastest the display runs, which is the ceiling of the mirror.
    refreshHz,
    refreshRates,
    // The number of pixels a frame holds. The mirror is limited by this and
    // by the encoder, so it is what the user needs to know.
    megapixels: resolution
      ? Math.round((resolution.split('x').reduce((product, value) => product * Number(value), 1)) / 1e6 * 10) / 10
      : 0,
    codecs,
    // The desktop mode needs the freeform windows, which came with Android 11.
    desktopMode: api >= 30 && freeform,
    freeformSetting: freeform,
    // The protected video. A phone without Widevine cannot play the streams
    // that the browser apps use.
    widevine: widevine || 'unknown',
    // The things the phone says it can do. The ones that matter for a mirror
    // are named, so the page does not have to know the whole list.
    features: {
      touchscreen: features.includes('android.hardware.touchscreen'),
      microphone: features.includes('android.hardware.microphone'),
      camera: features.includes('android.hardware.camera'),
      cameraFront: features.includes('android.hardware.camera.front'),
      wifi: features.includes('android.hardware.wifi'),
      bluetooth: features.includes('android.hardware.bluetooth'),
      nfc: features.includes('android.hardware.nfc'),
      gps: features.includes('android.hardware.location.gps'),
      usbHost: features.includes('android.hardware.usb.host'),
      // The widevine and the playready are the two the streaming uses.
      widevine: features.includes('android.software.widevine'),
      infrared: features.includes('android.hardware.consumerir'),
      sensor: features.includes('android.hardware.sensor.accelerometer'),
      vibrator: features.includes('android.hardware.vibrator'),
    },
    hardware,
    // The memory the system sees, in kilobytes.
    ramKiB: Number(/^MemTotal:\s*(\d+)\s+kB/m.exec(part('MEMTOTAL'))?.[1]) || undefined,
  };
  capabilities.components = components.componentInfo(part);
  return capabilities;
}

/**
 * The words that say what a meter is doing.
 *
 * The load is a share, so it is shown as one, and the memory is shown as the
 * share that is used, because that is what a person can compare.
 *
 * @param {object} meters the readings
 * @return {object} the words, by meter
 */
function meterSummary(meters = {}) {
  const rows = [];
  const cpu = meters.cpu;
  if (cpu !== undefined) {
    rows.push({
      id: 'cpu',
      label: 'Processor',
      value: cpu + '%',
      // The bar is a share of a hundred.
      percent: cpu,
      note: cpu > 85 ? 'The phone is working hard' : cpu > 50 ? 'Busy' : 'Idle',
    });
  }
  const memory = meters.memory || {};
  if (memory.totalKiB) {
    const used = Math.round((memory.usedKiB / memory.totalKiB) * 100);
    rows.push({
      id: 'memory',
      label: 'Memory',
      value: Math.round(memory.usedKiB / 1024 / 1024 * 10) / 10 + ' / '
        + Math.round(memory.totalKiB / 1024 / 1024) + ' GiB',
      percent: used,
      note: used > 90 ? 'Almost full' : used > 75 ? 'Filling up' : 'Room to spare',
    });
  }
  const battery = meters.battery || {};
  if (battery.level !== undefined) {
    rows.push({
      id: 'battery',
      label: 'Battery',
      value: battery.level + '%' + (battery.charging ? ' · charging' : ''),
      percent: battery.level,
      note: battery.health && battery.health !== 'Good' ? 'Health: ' + battery.health
        : battery.charging ? 'Charging' : battery.level < 20 ? 'Low' : '',
    });
  }
  if (meters.temperatureC !== undefined) {
    rows.push({
      id: 'temperature',
      label: 'Temperature',
      value: meters.temperatureC + ' °C',
      // A phone that is warmer than the hand is warm. The bar is the share of
      // the way to the point where the phone slows itself down.
      percent: Math.min(100, Math.round((meters.temperatureC / 50) * 100)),
      note: meters.temperatureC >= 45 ? 'Hot — the phone may slow down' : meters.temperatureC >= 38 ? 'Warm' : 'Cool',
    });
  }
  for (const [kind, value] of Object.entries(meters.thermals || {})) {
    if (kind !== 'BATTERY' && Number.isFinite(value)) rows.push({ id: 'sensor-'+kind, label: kind+' temperature',
      value: value+' °C', percent: Math.max(0, Math.min(100, value)), note: 'Thermal sensor' });
  }
  rows.push(...(meters.extra?.rows || []));
  return rows;
}

/**
 * The capabilities, with the words that explain them.
 *
 * @param {object} capabilities what the phone can do
 * @return {array} the lines, each with a title and the words
 */
function capabilitySummary(capabilities = {}) {
  const lines = [];
  const codecs = capabilities.codecs || {};
  const names = { h264: 'H.264', h265: 'H.265', av1: 'AV1', vp8: 'VP8', vp9: 'VP9' };
  const say = (name) => names[name] || name.toUpperCase();
  // The mirror asks for three codecs. The ones it can use are named first,
  // and the rest are said too, because a phone that can record more is
  // worth knowing about.
  const mirrorCodecs = ['h264', 'h265', 'av1'];
  const encodes = codecs.encodes || [];
  if (encodes.length) {
    const first = encodes.filter(name => mirrorCodecs.includes(name));
    const rest = encodes.filter(name => !mirrorCodecs.includes(name));
    lines.push({
      id: 'codecs',
      title: 'Video codecs it can record',
      text: [...first, ...rest].map(say).join(' · '),
      good: true,
    });
  }
  // The phone can decode more than it can encode, and the extra ones are
  // only worth a line when there are any.
  const onlyDecodes = (codecs.decodes || []).filter(name => !encodes.includes(name));
  if (onlyDecodes.length) {
    lines.push({
      id: 'decoders',
      title: 'Video it can play',
      text: onlyDecodes.map(say).join(' · '),
      good: true,
    });
  }
  if (capabilities.resolution) {
    lines.push({
      id: 'resolution',
      title: 'Screen',
      text: capabilities.resolution.replace('x', ' × ') + (capabilities.density ? ' · ' + capabilities.density + ' dpi' : ''),
      good: true,
    });
  }
  // The refresh rate is what the screen can do at its fastest. It is the
  // ceiling of the mirror, so it is worth naming next to the size.
  if (capabilities.refreshHz) {
    const all = capabilities.refreshRates || [];
    lines.push({
      id: 'refresh',
      title: 'Screen refresh',
      text: Math.round(capabilities.refreshHz) + ' Hz'
        + (all.length > 1 ? ' — the mirror can run at ' + Math.round(capabilities.refreshHz) + ' fps at most' : ''),
      good: true,
    });
  }
  if (capabilities.ramKiB) {
    lines.push({
      id: 'memory',
      title: 'Memory',
      text: Math.round(capabilities.ramKiB / 1024 / 1024) + ' GiB',
      good: true,
    });
  }
  if (capabilities.hardware?.length) {
    lines.push({
      id: 'hardware',
      title: 'Chip',
      text: capabilities.hardware.join(' · '),
      good: true,
    });
  }
  if (capabilities.desktopMode) {
    lines.push({ id: 'desktop', title: 'Desktop mode', text: 'Available — the apps can be opened as windows', good: true });
  } else if (capabilities.freeformSetting) {
    lines.push({ id: 'desktop', title: 'Desktop mode', text: 'The setting is on, but the phone is too old for floating windows', good: false });
  }
  if (capabilities.widevine && capabilities.widevine !== 'unknown') {
    lines.push({
      id: 'widevine',
      title: 'Protected video',
      text: capabilities.widevine.toUpperCase() + (capabilities.widevine === 'l1' ? ' — the streams of the browser apps play' : ' — the high levels do not play'),
      good: capabilities.widevine === 'l1',
    });
  } else if (capabilities.features?.widevine) {
    // The level cannot be read from a phone that is not rooted, so all that
    // is known is that the phone has the software for it.
    lines.push({
      id: 'widevine',
      title: 'Protected video',
      text: 'The phone has it, but the level cannot be read without root',
      good: false,
    });
  }
  const features = capabilities.features || {};
  const present = Object.entries(features).filter(([, on]) => on).map(([name]) => name);
  if (present.length) {
    lines.push({
      id: 'features',
      title: 'What it has',
      text: present.join(' · ').replace(/([a-z])([A-Z])/g, '$1 $2'),
      good: true,
    });
  }
  lines.push(...(capabilities.components || []));
  return lines;
}

module.exports = {
  capabilityCommand,
  meterCommand,
  parseBattery,
  parseCapabilities,
  parseCodecs,
  parseCpuLoad,
  parseMemory,
  parseMeters,
  parseThermals,
  capabilitySummary,
  meterSummary,
};
