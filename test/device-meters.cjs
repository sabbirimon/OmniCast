'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  capabilityCommand,
  capabilitySummary,
  meterCommand,
  meterSummary,
  parseBattery,
  parseCapabilities,
  parseCodecs,
  parseCpuLoad,
  parseMemory,
  parseMeters,
  parseThermals,
} = require('../src/device-meters.cjs');

const root = path.resolve(__dirname, '..');

test('the meters are read in one call to the phone', () => {
  // One shell call means the numbers all belong to the same moment.
  assert.ok(meterCommand.includes('/proc/stat'));
  assert.ok(meterCommand.includes('/proc/meminfo'));
  assert.ok(meterCommand.includes('dumpsys battery'));
  assert.ok(meterCommand.includes('dumpsys thermalservice'));
});

test('the load of the processor is the share that was not idle', () => {
  // 100 ticks in all, 60 of them idle. The work is the other 40.
  const load = parseCpuLoad('cpu  30 0 10 60 0 0 0 0 0 0');
  assert.ok(Math.abs(load - 0.4) < 0.001, 'the load was ' + load);
});

test('a processor that did nothing has no load', () => {
  assert.equal(parseCpuLoad('cpu  0 0 0 1000 0 0 0 0 0 0'), 0);
});

test('a line that is not the processor is refused', () => {
  assert.equal(parseCpuLoad(''), -1);
  assert.equal(parseCpuLoad('intr 12345'), -1);
  assert.equal(parseCpuLoad('cpu 1 2'), -1);
});

test('the memory of the phone is read from meminfo', () => {
  const memory = parseMemory('MemTotal:       8093708 kB\nMemFree:         123456 kB\nMemAvailable:   3456789 kB');
  assert.equal(memory.totalKiB, 8093708);
  assert.equal(memory.availableKiB, 3456789);
  assert.equal(memory.usedKiB, 8093708 - 3456789);
});

test('a phone with no MemAvailable falls back to the free memory', () => {
  const memory = parseMemory('MemTotal:       1000 kB\nMemFree:          400 kB');
  assert.equal(memory.availableKiB, 400);
  assert.equal(memory.usedKiB, 600);
});

test('the battery is read with its state', () => {
  // The phone writes the health and the state as numbers, not as words.
  const battery = parseBattery('  AC powered: true\n  status: 2\n  health: 2\n  present: true\n  level: 72\n  scale: 100\n  voltage: 4360\n  temperature: 315');
  assert.equal(battery.level, 72);
  assert.equal(battery.temperatureC, 32);
  assert.equal(battery.charging, true);
  assert.equal(battery.plugged, true);
  assert.equal(battery.health, 'Good');
  assert.equal(battery.status, 'Charging');
});

test('a battery that is not healthy says what is wrong', () => {
  // The number 3 is the overheat, the number 7 is the cold.
  assert.equal(parseBattery('  status: 3\n  health: 3\n  level: 50').health, 'Overheating');
  assert.equal(parseBattery('  status: 3\n  health: 7\n  level: 50').health, 'Cold');
  // A phone that is not charging is not charging.
  assert.equal(parseBattery('  status: 3\n  health: 2\n  level: 50').charging, false);
});

test('a phone that is not charging says so', () => {
  const battery = parseBattery('  level: 50\n  status: 3\n  health: 2\n  temperature: 250');
  assert.equal(battery.charging, false);
  assert.equal(battery.plugged, false);
  assert.equal(battery.temperatureC, 25);
});

test('the temperatures of the parts are read', () => {
  // The type says what the reading is about: 0 is the processor, 1 the
  // graphics, 2 the battery and 3 the skin.
  const thermals = parseThermals([
    '  Temperature{mValue=42.0, mType=0, mName=CPU0, mStatus=0}',
    '  Temperature{mValue=39.5, mType=2, mName=battery, mStatus=0}',
    '  Temperature{mValue=44.0, mType=3, mName=skin, mStatus=2}',
  ].join('\n'));
  assert.equal(thermals.CPU, 42);
  assert.equal(thermals.BATTERY, 40);
  assert.equal(thermals.SKIN, 44);
});

test('the hottest core is the one that is shown', () => {
  // A phone with eight cores has eight readings of the processor. One
  // number is what a person wants.
  const thermals = parseThermals([
    '  Temperature{mValue=60.2, mType=0, mName=CPU0, mStatus=0}',
    '  Temperature{mValue=79.0, mType=0, mName=CPU5, mStatus=0}',
    '  Temperature{mValue=71.5, mType=0, mName=CPU4, mStatus=0}',
  ].join('\n'));
  assert.equal(thermals.CPU, 79);
});

test('the readings that are current are the ones that are read', () => {
  // The service prints the readings twice: once as they were cached and
  // once as they are now. The cached ones are older, so they are ignored.
  const thermals = parseThermals([
    'Cached temperatures:',
    '  Temperature{mValue=79.0, mType=0, mName=CPU5, mStatus=0}',
    'Current temperatures from HAL:',
    '  Temperature{mValue=38.3, mType=0, mName=CPU0, mStatus=0}',
  ].join('\n'));
  assert.equal(thermals.CPU, 38);
});

test('a reading that is not a temperature is left out', () => {
  // The type 6 is the battery in volts and the type 7 the battery in amps.
  // Neither is a temperature.
  const thermals = parseThermals([
    '  Temperature{mValue=4.185, mType=6, mName=vbat, mStatus=0}',
    '  Temperature{mValue=-0.39, mType=7, mName=ibat, mStatus=0}',
    '  Temperature{mValue=11.0, mType=8, mName=socd, mStatus=0}',
  ].join('\n'));
  assert.deepEqual(thermals, {});
});

test('the meters of a phone arrive together', () => {
  const output = [
    'STAT=cpu  600 0 300 0 100 0 0 0 0 0',
    'ENDSTAT=cpu 640 0 300 60 100 0 0 0 0 0',
    'MEM=MemTotal:       8000000 kB',
    'MemFree:         1000000 kB',
    'MemAvailable:    2000000 kB',
    'BAT=  level: 80',
    '  status: 3',
    '  health: 2',
    '  temperature: 300',
    'THERM=Current temperatures from HAL:',
    '  Temperature{mValue=45.0, mType=0, mName=CPU0, mStatus=0}',
  ].join('\n');
  const meters = parseMeters(output);
  assert.equal(meters.cpu, 40);
  assert.equal(meters.memory.totalKiB, 8000000);
  assert.equal(meters.battery.level, 80);
  assert.equal(meters.temperatureC, 30);
  assert.equal(meters.thermals.CPU, 45);
});

test('a phone that does not answer gives no numbers', () => {
  const meters = parseMeters('');
  assert.equal(meters.cpu, undefined);
  assert.equal(meters.memory.totalKiB, 0);
  assert.equal(meters.battery.level, undefined);
});

test('the codecs of the phone are read', () => {
  // This is the shape the media player writes them in.
  const codecs = parseCodecs([
    "'video/avc'",
    'Decoder "c2.qti.avc.decoder" supports',
    'Decoder "c2.qti.avc.decoder.low_latency" supports',
    "'video/av01'",
    'Decoder "c2.android.av1-dav1d.decoder" supports',
    "'video/x-vnd.on2.vp9'",
    'Decoder "c2.qti.vp9.decoder" supports',
    'Encoder "c2.qti.avc.encoder" supports',
    'Encoder "c2.android.av1.encoder" supports',
  ].join('\n'));
  // The names are the ones the mirror asks for, whatever the phone calls them.
  assert.ok(codecs.encodes.includes('h264'));
  assert.ok(codecs.encodes.includes('av1'));
  assert.ok(codecs.decodes.includes('h264'));
  assert.ok(codecs.decodes.includes('vp9'));
  // The phone can play more than it can record.
  assert.ok(!codecs.encodes.includes('vp9'));
});

test('the capabilities of a phone are read', () => {
  const output = [
    'CODECS=video/avc',
    'Decoder "c2.qti.avc.decoder" supports',
    'Encoder "c2.qti.avc.encoder" supports',
    'DISPLAY=Physical size: 1080x2400',
    'Physical density: 420',
    'REFRESH=fps=120.00001,fps=60.0,',
    'FREEFORM=1',
    'FEATURES=android.hardware.touchscreen,android.hardware.microphone,android.hardware.wifi,android.hardware.camera,',
    'HARDWARE=rhol',
    'rk3399',
    'MEMTOTAL=MemTotal:       8093708 kB',
    'ABL=34',
  ].join('\n');
  const capabilities = parseCapabilities(output, { sdk: 34, model: 'Pixel', manufacturer: 'Google' });
  assert.equal(capabilities.api, 34);
  assert.equal(capabilities.resolution, '1080x2400');
  assert.equal(capabilities.density, 420);
  assert.equal(capabilities.desktopMode, true);
  assert.equal(capabilities.features.touchscreen, true);
  assert.equal(capabilities.features.bluetooth, false);
  assert.equal(capabilities.megapixels, 2.6);
  assert.equal(capabilities.ramKiB, 8093708);
  assert.deepEqual(capabilities.hardware, ['rhol', 'rk3399']);
  // The fastest the screen runs, which is the ceiling of the mirror.
  assert.equal(capabilities.refreshHz, 120.00001);
  assert.equal(capabilities.refreshRates.length, 2);
});

test('a phone that does not say its refresh rate has none', () => {
  const capabilities = parseCapabilities('DISPLAY=Physical size: 1080x2400\nABL=34');
  assert.equal(capabilities.refreshHz, 0);
  assert.deepEqual(capabilities.refreshRates, []);
});

test('the screen refresh is shown with words', () => {
  const lines = capabilitySummary({ refreshHz: 120, refreshRates: [120, 60] });
  const line = lines.find((item) => item.title === 'Screen refresh');
  assert.ok(line, 'the refresh rate is a line of its own.');
  assert.ok(line.text.includes('120 Hz'));
});

test('the protected video is unknown when it cannot be read', () => {
  // The level of the protected video needs root, so it is not guessed at.
  const capabilities = parseCapabilities('FREEFORM=1\nABL=34');
  assert.equal(capabilities.widevine, 'unknown');
});

test('a phone that is too old has no desktop mode', () => {
  const output = 'FREEFORM=1\nABL=29';
  const capabilities = parseCapabilities(output, { sdk: 29 });
  // The floating windows came with Android 11.
  assert.equal(capabilities.desktopMode, false);
  assert.equal(capabilities.freeformSetting, true);
});

test('the meters are shown with words', () => {
  const rows = meterSummary({
    cpu: 42,
    memory: { totalKiB: 8000000, availableKiB: 2000000, usedKiB: 6000000 },
    battery: { level: 80, charging: false, health: 'Good' },
    temperatureC: 30,
  });
  assert.equal(rows.length, 4);
  assert.equal(rows[0].id, 'cpu');
  assert.equal(rows[0].value, '42%');
  assert.equal(rows[0].percent, 42);
  assert.equal(rows[1].id, 'memory');
  assert.ok(rows[1].value.includes('GiB'));
  assert.equal(rows[2].id, 'battery');
  assert.equal(rows[2].value, '80%');
  assert.equal(rows[3].id, 'temperature');
  assert.equal(rows[3].value, '30 °C');
});

test('a phone that works hard says so', () => {
  const rows = meterSummary({ cpu: 92 });
  assert.equal(rows[0].note, 'The phone is working hard');
  const idle = meterSummary({ cpu: 4 });
  assert.equal(idle[0].note, 'Idle');
});

test('a hot phone is warned about', () => {
  const hot = meterSummary({ temperatureC: 47 });
  assert.ok(hot[0].note.includes('Hot'));
  const cool = meterSummary({ temperatureC: 29 });
  assert.equal(cool[0].note, 'Cool');
});

test('a phone with no readings shows no rows', () => {
  assert.deepEqual(meterSummary({}), []);
  assert.deepEqual(meterSummary(), []);
});

test('the capabilities are shown with words', () => {
  const lines = capabilitySummary({
    codecs: { encodes: ['h264', 'h265'], decodes: ['h264', 'h265'] },
    resolution: '1080x2400',
    density: 420,
    desktopMode: true,
    widevine: 'l1',
    features: { touchscreen: true, microphone: true, wifi: true },
  });
  assert.ok(lines.some(line => line.text.includes('H.264')));
  assert.ok(lines.some(line => line.text.includes('1080 × 2400')));
  assert.ok(lines.some(line => line.title === 'Desktop mode' && line.good === true));
  assert.ok(lines.some(line => line.title === 'Protected video' && line.good === true));
});

test('a phone without the protected video is told so', () => {
  const lines = capabilitySummary({ widevine: 'l3' });
  const line = lines.find(item => item.title === 'Protected video');
  assert.equal(line.good, false);
});

test('the main process offers the meters and the capabilities', () => {
  const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');
  assert.ok(main.includes("handle('meters'"));
  assert.ok(main.includes("handle('capabilities'"));
  // The rows are formatted in the main process, so the page only shows them.
  assert.ok(main.includes('rows: meterSummary(meters)'));
  assert.ok(main.includes('lines: capabilitySummary(value)'));
});

test('the preload offers the two channels', () => {
  const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
  assert.ok(preload.includes('meters:'));
  assert.ok(preload.includes('capabilities:'));
});

test('the page shows the meters and the capabilities', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes('renderPerformance(phone, route)'));
  assert.ok(renderer.includes('data-action="refreshMeters"'));
  assert.ok(renderer.includes('window.omni.meters('));
  assert.ok(renderer.includes('window.omni.capabilities('));
  // The panel says what the phone can do.
  assert.ok(renderer.includes('What this phone can do'));
});

test('the panel updates itself while it is open', () => {
  // The readings are taken again on a timer, so the numbers on the page are
  // the phone's numbers now and not a snapshot from when it was opened.
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes('refreshLiveReadings'));
  assert.ok(renderer.includes('setInterval(() =>'));
  assert.ok(renderer.includes("window.omni.deviceTileStates("));
});

test('the panel says what was measured', () => {
  const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
  assert.ok(renderer.includes('What was measured'));
  assert.ok(renderer.includes('function measuredRows('));
  // The measured lines name the quick settings that are on.
  assert.ok(renderer.includes('Quick settings on'));
});
