'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');

const maxPcmBytes = 0xffffffff - 37;
function waveHeader(bytes) {
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(bytes + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(48000, 24);
  header.writeUInt32LE(96000, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(bytes, 40);
  return header;
}
function limitPcm(onLimit, maximum = maxPcmBytes) {
  let bytes = 0;
  let notified = false;
  return new Transform({
    transform(chunk, _encoding, callback) {
      const count = Math.min(chunk.length, maximum - bytes);
      if (count > 0) {
        this.push(chunk.subarray(0, count));
        bytes += count;
      }
      if (bytes === maximum && !notified) {
        notified = true;
        onLimit();
      }
      callback();
    },
  });
}

function waveInfo(tags) {
  if (!tags) return Buffer.alloc(0);
  const fields = [['INAM', tags.title], ['ICRD', tags.creation_time], ['ICMT', tags.comment]];
  const chunks = [Buffer.from('INFO')];
  for (const [key, value] of fields) {
    const data = Buffer.from(value + '\0', 'utf8');
    const chunk = Buffer.alloc(8 + data.length + data.length % 2);
    chunk.write(key);
    chunk.writeUInt32LE(data.length, 4);
    data.copy(chunk, 8);
    chunks.push(chunk);
  }
  const content = Buffer.concat(chunks);
  const header = Buffer.from('LIST    ');
  header.writeUInt32LE(content.length, 4);
  return Buffer.concat([header, content]);
}
async function startVoipCapture({ adb, getTools, route, filename, tags }) {
  const remote = '/data/local/tmp/omnicast-voip-' + randomUUID() + '.dex';
  // Electron can read packaged resources inside app.asar. The external ADB
  // executable receives those bytes through stdin instead of an archive path.
  let child, timer;
  try {
    const helper = fs.readFileSync(path.join(__dirname, 'android-tools', 'voip-capture.dex'));
    await adb([...route, 'shell', '-T', 'umask 077; cat > ' + remote], { input: helper, timeout: 30000 });
    const { adb: executable, env } = getTools();
    fs.writeFileSync(filename, waveHeader(0), { mode: 0o600, flag: 'wx' });
    child = spawn(executable, [...route, 'shell', '-T', 'CLASSPATH=' + remote, 'exec', 'app_process', '/', 'tech.devline.omnicast.tools.VoipCapture'],
      { env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let messages = '', ready = false, accept, refuse;
    const armed = new Promise((resolve, reject) => { accept = resolve; refuse = reject; });
    const done = new Promise(resolve => {
      child.once('error', e => { refuse(e); resolve({ code: -1, output: e.message }); });
      child.once('close', code => {
        clearTimeout(timer);
        if (!ready) refuse(new Error(messages || 'Android did not arm app-call capture.'));
        resolve({ code, output: messages });
      });
    });
    child.stdin.on('error', () => {});
    const output = fs.createWriteStream(filename, { flags: 'a' });
    let streamError;
    let sizeLimitReached = false;
    const stopRemote = () => {
      child.stdin.end();
      if (!timer) timer = setTimeout(() => child.kill('SIGTERM'), 8000);
    };
    const bounded = limitPcm(() => {
      sizeLimitReached = true;
      stopRemote();
    });
    const copied = pipeline(child.stdout, bounded, output).catch(error => {
      streamError = error;
      stopRemote();
    });
    child.stderr.on('data', chunk => {
      messages = (messages + chunk.toString()).slice(-4000);
      if (!ready && messages.includes('OMNICAST_VOIP_READY')) { ready = true; accept(); }
    });
    timer = setTimeout(() => {
      refuse(new Error('Android did not arm app-call capture within 15 seconds.'));
      child.stdin.end();
      child.kill();
    }, 15000);
    await armed;
    clearTimeout(timer);
    timer = undefined;
    const finalized = done.then(async result => {
      try {
        await copied;
        const size = (await fs.promises.stat(filename)).size - 44;
        const length = Math.max(0, Math.min(maxPcmBytes, size - size % 2));
        const file = await fs.promises.open(filename, 'r+');
        try {
          const header = waveHeader(length);
          const info = waveInfo(tags);
          if (info.length && length + 36 + info.length <= 0xffffffff) {
            await file.write(info, 0, info.length, 44 + length);
            header.writeUInt32LE(36 + length + info.length, 4);
          }
          await file.write(header, 0, 44, 0);
        } finally {
          await file.close();
        }
        if (streamError) {
          return { code: -1, output: result.output + '\nCould not save app-call audio. ' + streamError.message };
        }
        if (sizeLimitReached) {
          return { code: -1, output: result.output + '\nThe remote audio reached the WAV format limit. The playable portion was preserved.' };
        }
        return result;
      } finally {
        await adb([...route, 'shell', 'rm', '-f', remote]).catch(() => {});
      }
    });
    let stopped = false;
    return { done: finalized, stop() {
      if (stopped || child.exitCode !== null || child.signalCode !== null) return;
      stopped = true;
      child.stdin.end();
      timer = setTimeout(() => child.kill('SIGTERM'), 8000);
    } };
  } catch (e) {
    child?.stdin.end();
    child?.kill();
    clearTimeout(timer);
    await adb([...route, 'shell', 'rm', '-f', remote]).catch(() => {});
    throw e;
  }
}
module.exports = { startVoipCapture, waveHeader, waveInfo, limitPcm };
