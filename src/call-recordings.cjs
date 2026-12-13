'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { hasAudioTrack, hasVideoTrack } = require('./recording.cjs');

const callSources = ['voice-call', 'voice-call-uplink', 'voice-call-downlink', 'output', 'mic', 'both', 'voip', 'off'];
function callDetails(value) {
  if (!value || typeof value !== 'object') throw new Error('Enter the call details.');
  const text = (key, limit) => {
    if (value[key] !== undefined && typeof value[key] !== 'string') throw new Error('Invalid call ' + key + '.');
    return (value[key] || '').trim().slice(0, limit);
  };
  const type = text('type', 20);
  if (!['cellular', 'app-audio', 'app-video', 'meeting'].includes(type) || !callSources.includes(value.audio))
    throw new Error('Choose a call type and audio source.');
  const mode = value.mode === 'audio' ? 'audio' : 'video';
  if (mode === 'audio' && value.audio === 'off') throw new Error('Audio-only capture needs an audio source.');
  return { type, mode, audio: value.audio, contact: text('contact', 100), number: text('number', 80),
    app: text('app', 100), package: text('package', 180), notes: text('notes', 2000),
    direction: ['incoming', 'outgoing'].includes(value.direction) ? value.direction : 'unspecified',
    copyToPhone: value.copyToPhone === true };
}
const tracks = {
  'screen.mp4': ['01', 'screen'],
  'media.m4a': ['01', 'audio'],
  'mic.m4a': ['02', 'microphone'],
  'remote-voice.wav': ['03', 'remote-voice'],
  'combined.mp4': ['04', 'combined'],
  'combined.m4a': ['04', 'combined'],
};
function safeStem(value) {
  const cleaned = value.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '');
  return Array.from(cleaned).slice(0, 32).join('') || 'call';
}
function trackName(entry, template, label) {
  if (!entry?.recordingSerial) return template;
  const [number, role] = tracks[template];
  return [entry.fileTimestamp, safeStem(entry.sourceName), entry.recordingSerial + '-' + number,
    label ? safeStem(label) : role].join('_') + path.extname(template);
}
function trackInfo(entry, template) {
  if (!entry.recordingSerial) return {};
  const [number, role] = tracks[template];
  return { fileSerial: entry.recordingSerial + '-' + number, role, template };
}
function trackTags(entry, template) {
  if (!entry?.recordingSerial) return;
  return { title: entry.sourceName, creation_time: entry.startedAt, comment: trackInfo(entry, template).fileSerial };
}
async function writeMetadata(entry) {
  const filename = path.join(entry.directory, 'call.json');
  const staging = filename + '.tmp';
  await fs.writeFile(staging, JSON.stringify(entry, null, 2) + '\n', { mode: 0o600 });
  await fs.rename(staging, filename);
}
async function prepareCall(parent, details, device, name) {
  const id = randomUUID();
  const started = new Date();
  const sourceName = details.app || details.package || ({
    cellular: 'SIM call', 'app-audio': 'App voice call', 'app-video': 'App video call', meeting: 'Meeting',
  })[details.type];
  const startedAt = started.toISOString();
  const fileTimestamp = startedAt.slice(0, 19).replaceAll(':', '-') + 'Z';
  const recordingSerial = id.replaceAll('-', '').slice(0, 16);
  const directory = path.join(parent, fileTimestamp + '_' + recordingSerial);
  await fs.mkdir(directory, { mode: 0o700 });
  const entry = { version: 2, revision: 1, id, directory, ...details, sourceName, recordingSerial, fileTimestamp,
    device: { key: device.key, name, model: device.model },
    startedAt, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    status: 'starting', files: [], warnings: [], phoneCopy: details.copyToPhone ? 'pending' : 'not-requested' };
  await writeMetadata(entry);
  return entry;
}
async function inspectMedia(filename, { run, ffprobe } = {}) {
  try {
    const size = (await fs.stat(filename)).size;
    if (!size) return;
    if (ffprobe && run) {
      const report = JSON.parse(await run(ffprobe, ['-v','error','-show_entries',
        'stream=codec_type,codec_name,width,height,channels,sample_rate:format=duration','-of','json',filename], { timeout: 15000, stdoutOnly: true }));
      const video = report.streams?.find(track => track.codec_type === 'video');
      const audio = report.streams?.find(track => track.codec_type === 'audio');
      const durationSeconds = Number(report.format?.duration);
      if ((!video && !audio) || !(durationSeconds > 0)) return;
      return { name: path.basename(filename), bytes: size, audio: Boolean(audio), video: Boolean(video),
        durationSeconds, videoCodec: video?.codec_name, width: video?.width, height: video?.height,
        audioCodec: audio?.codec_name, channels: audio?.channels, sampleRate: Number(audio?.sample_rate) || undefined };
    }
    let audio, video;
    if (filename.endsWith('.wav')) {
      const handle = await fs.open(filename, 'r');
      const header = Buffer.alloc(44);
      try { await handle.read(header, 0, 44, 0); } finally { await handle.close(); }
      audio = header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WAVE' &&
        header.toString('ascii', 36, 40) === 'data' && header.readUInt32LE(40) > 0 && size >= 44 + header.readUInt32LE(40);
      video = false;
    } else [audio, video] = await Promise.all([hasAudioTrack(filename), hasVideoTrack(filename)]);
    if (!audio && !video) return;
    return { name: path.basename(filename), bytes: size, audio, video };
  } catch { return; }
}
async function copyCall(entry, adb, target) {
  if (!entry.files.length) throw new Error('This capture has no finished media to copy.');
  const root = entry.mode === 'audio' ? '/sdcard/Music/OmniCast/Calls' : '/sdcard/Movies/OmniCast/Calls';
  const suffix = entry.revision > 1 ? '-r' + entry.revision : '';
  const destination = root + '/' + entry.id + suffix;
  await adb([...target, 'shell', 'mkdir', '-p', destination]);
  const files = entry.files.map(f => path.join(entry.directory, f.name));
  await adb([...target, 'push', ...files, path.join(entry.directory, 'call.json'), destination + '/'], { timeout: 3600000 });
  return destination;
}
module.exports = { callDetails, prepareCall, writeMetadata, inspectMedia, copyCall, safeStem, trackName, trackInfo, trackTags };
