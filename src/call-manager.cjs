'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { callDetails, prepareCall, writeMetadata, inspectMedia, copyCall } = require('./call-recordings.cjs');

function createCallManager({ app, dialog, getWindow, adb, adbTarget, requireDevice, run, publish, localFFmpeg, localFFprobe }) {
  const file = path.join(app.getPath('userData'), 'call-recordings.json');
  const library = new Map();
  const transfers = new Set();
  let writes = Promise.resolve();
  try {
    const entries = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Array.isArray(entries)) for (const e of entries) {
      if (typeof e.id !== 'string' || !path.isAbsolute(e.directory || '') || !Array.isArray(e.files)) continue;
      if (['starting', 'recording'].includes(e.status)) {
        e.status = 'interrupted';
        e.warnings = ['Studio ended during capture. Check the folder for recoverable media.'];
      }
      library.set(e.id, e);
    }
  } catch { /* A new profile starts with an empty library. */ }
  async function save(entry) {
    writes = writes.catch(() => {}).then(async () => {
      await writeMetadata(entry);
      library.set(entry.id, entry);
      await fs.promises.writeFile(file + '.tmp', JSON.stringify([...library.values()]), { mode: 0o600 });
      await fs.promises.rename(file + '.tmp', file);
    });
    await writes;
    publish();
  }
  async function prepare(details, target, name) {
    const answer = await dialog.showOpenDialog(getWindow(), { title: 'Choose call recording folder on computer', properties: ['openDirectory', 'createDirectory'] });
    if (answer.canceled) return;
    const entry = await prepareCall(answer.filePaths[0], details, target, name);
    await save(entry);
    return entry;
  }
  async function exportToPhone(id, key, kind) {
    const entry = library.get(id);
    if (!entry || !['saved', 'partial'].includes(entry.status)) throw new Error('Choose a finished capture.');
    if (transfers.has(id)) throw new Error('This capture is already being copied.');
    const target = requireDevice(key, kind);
    transfers.add(id);
    publish();
    try {
      const destination = await copyCall(entry, adb, adbTarget(target));
      entry.phoneCopy = 'copied';
      entry.phonePath = destination;
      entry.phoneDevice = key;
      delete entry.phoneError;
      await save(entry);
      await adb([...adbTarget(target), 'push', path.join(entry.directory, 'call.json'), destination + '/'], { timeout: 30000 });
      return destination;
    } catch (e) {
      entry.phoneCopy = 'failed';
      entry.phoneError = e.message;
      await save(entry);
      throw e;
    } finally { transfers.delete(id); publish(); }
  }
  async function finish(session, result) {
    const entry = session.callEntry;
    entry.endedAt = new Date(session.endedAt || Date.now()).toISOString();
    entry.durationKind = 'capture-session';
    entry.durationSeconds = Math.max(0, Math.round(((session.endedAt || Date.now()) - (session.recordingStartedAt || session.clock)) / 1000));
    const warnings = [];
    if (session.farError) warnings.push('Remote app voice was unavailable. ' + session.farError.slice(-500));
    if (session.farResult?.code) warnings.push('Remote app voice ended with an error. ' + session.farResult.output.slice(-500));
    const ffprobe = localFFprobe?.();
    const inspect = filename => inspectMedia(filename, { run, ffprobe });
    const files = [];
    for (const name of ['screen.mp4', 'media.m4a', 'mic.m4a', 'remote-voice.wav']) {
      const media = await inspect(path.join(entry.directory, name));
      if (media) files.push(media);
    }
    if (entry.audio === 'voip' && files.some(f => f.name === 'remote-voice.wav')) {
      if (!session.mix) warnings.push('App-call tracks are separate. FFmpeg is needed to combine remote voice with the screen and microphone.');
      entry.audioChannels = { near: entry.mode === 'audio' ? 'media.m4a' : 'screen.mp4', remote: 'remote-voice.wav' };
    }
    if (session.mix) {
      const primary = files.find(file => file.name === path.basename(session.mix.media));
      const secondary = files.find(file => file.name === path.basename(session.mix.mic));
      if (secondary?.audio && (primary?.audio || primary?.video)) {
        const combined = path.join(entry.directory, entry.mode === 'audio' ? 'combined.m4a' : 'combined.mp4');
        const temporary = combined.replace(/(\.[^.]+)$/, '.partial$1');
        try {
          const videoArgs = primary.video ? ['-map', '0:v:0', '-c:v', 'copy'] : [];
          const secondaryStart = session.farStartedAt || session.micStartedAt;
          const offset = secondaryStart && session.primaryStartedAt ? Math.round(secondaryStart - session.primaryStartedAt) : 0;
          const trim = offset < 0 ? ['-ss', String(-offset / 1000)] : [];
          const delay = 'adelay=' + Math.max(0, offset) + ':all=1';
          const filter = primary.audio ? '[1:a:0]' + delay + '[second];[0:a:0][second]amix=inputs=2:duration=longest:normalize=1[a]'
            : '[1:a:0]' + delay + '[a]';
          await run(session.mix.ffmpeg, ['-nostdin', '-hide_banner', '-loglevel', 'error',
            '-i', session.mix.media, ...trim, '-i', session.mix.mic, '-filter_complex', filter,
            ...videoArgs, '-map', '[a]', '-c:a', 'aac', '-movflags', '+faststart', temporary], { timeout: 300000 });
          const media = await inspect(temporary);
          if (!media?.audio || (primary.video && !media.video)) throw new Error('Combined file is missing a requested track.');
          await fs.promises.rename(temporary, combined);
          files.unshift({ ...media, name: path.basename(combined) });
          if (secondaryStart) entry.secondaryOffsetMs = offset;
          if (!primary.audio) warnings.push('Only the secondary audio source was available with the screen.');
        } catch (e) { warnings.push('Mixing failed. Original tracks were retained. ' + e.message.slice(-200)); }
        finally { await fs.promises.rm(temporary, { force: true }).catch(() => {}); }
      } else warnings.push('One or both requested audio tracks were unavailable. Available media was retained.');
    }
    if (entry.mode === 'video' && !files.some(f => f.video)) warnings.push('Android returned no usable video track.');
    if (entry.audio !== 'off' && !files.some(f => f.audio)) warnings.push('Android returned no usable audio track.');
    if (!session.stopping && result.code !== 0) warnings.push('Capture ended unexpectedly. Review the recovered media.');
    const errors = result.output.split(/\r?\n/).filter(l => /ERROR:|audio.*(fail|denied|disable)/i.test(l));
    entry.engineMessage = errors.length ? errors.slice(-4).join('\n').slice(-1600) : result.output.slice(-4000);
    entry.files = files;
    if (files[0]?.durationSeconds) entry.mediaDurationSeconds = files[0].durationSeconds;
    entry.audioStatus = files.some(f => f.audio) ? 'track-present-unverified' : 'no-audio-track';
    const sound = files.find(f => f.audio);
    const ffmpeg = localFFmpeg?.();
    if (entry.audio === 'voip' && files.some(f => f.name === 'remote-voice.wav') && ffmpeg) {
      try {
        const probe = await run(ffmpeg, ['-nostdin','-hide_banner','-i',path.join(entry.directory,'remote-voice.wav'),'-t','30','-af','volumedetect','-f','null','-'], { timeout:45000 });
        const peak = /max_volume:\s*(-?(?:\d+(?:\.\d+)?|inf)) dB/.exec(probe)?.[1];
        entry.remoteAudioProbe = { peakDb: peak, checkedWindowSeconds:30 };
        if (peak === '-inf' || Number(peak) < -60) warnings.push('Remote voice has little or no audible signal in the first 30 seconds. This capture may contain only your voice.');
      } catch { warnings.push('Remote voice could not be checked. Listen to both tracks.'); }
    }
    if (entry.audio === 'voip' && files.some(f => f.name === (entry.mode === 'audio' ? 'media.m4a' : 'screen.mp4')) && ffmpeg) {
      try {
        const nearFile = entry.mode === 'audio' ? 'media.m4a' : 'screen.mp4';
        const probe = await run(ffmpeg, ['-nostdin','-hide_banner','-i',path.join(entry.directory,nearFile),'-t','30','-vn','-af','volumedetect','-f','null','-'], { timeout:45000 });
        const peak = /max_volume:\s*(-?(?:\d+(?:\.\d+)?|inf)) dB/.exec(probe)?.[1];
        entry.localAudioProbe = { peakDb: peak, checkedWindowSeconds:30 };
        if (peak === '-inf' || Number(peak) < -60) warnings.push('Local microphone has little or no audible signal in the first 30 seconds. Your voice may be missing.');
      } catch { warnings.push('Local microphone could not be checked. Listen to both tracks.'); }
    }
    if (sound && ffmpeg) {
      try {
        const info = await run(ffmpeg, ['-nostdin', '-hide_banner', '-i', path.join(entry.directory, sound.name),
          '-t', '30', '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { timeout: 45000 });
        const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(info);
        if (duration) entry.mediaDurationSeconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
        const peak = /max_volume:\s*(-?(?:\d+(?:\.\d+)?|inf)) dB/.exec(info)?.[1];
        if (peak !== undefined) {
          entry.audioProbe = { peakDb: peak, checkedWindowSeconds: 30 };
          if (peak === '-inf' || Number(peak) < -60) warnings.push('The first 30 seconds contain little or no audible signal. Listen before relying on this capture.');
        }
      } catch { /* A finished media track remains playable if audio analysis is unavailable. */ }
    }
    entry.status = !files.length ? 'failed' : warnings.length ? 'partial' : 'saved';
    if (files.some(f => f.audio)) warnings.push('An audio track exists. Listen to verify speech and both participants.');
    entry.warnings = warnings;
    await save(entry);
    if (entry.copyToPhone && files.length) {
      try { await exportToPhone(entry.id, session.key, session.kind); }
      catch { /* The library retains the copy error and offers retry. */ }
    }
    return files.length ? path.join(entry.directory, files[0].name) : undefined;
  }
  function entryFor(id) {
    const entry = library.get(id);
    if (!entry) throw new Error('Capture no longer exists.');
    return entry;
  }
  return { prepare, save, finish, exportToPhone, entryFor,
    snapshot: () => ({ calls: [...library.values()].slice(-200).reverse(), callTransfers: [...transfers] }) };
}
module.exports = { createCallManager, callDetails };
