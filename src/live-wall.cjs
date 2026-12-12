'use strict';

const net = require('node:net');
const fs = require('node:fs');
const { randomInt, createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { forGroup, members } = require('./group-control.cjs');
// The touch layout lives in one place: the live wall and the group mirror
// both send touches, and a second copy is a second chance to be wrong.
const { touchPacket } = require('./touch-packet.cjs');

// The server the live wall starts on the phone by itself, rather than
// through the native client. The version and the hash have to be the ones of
// the server that ships with the app, or the phone refuses to talk to it.
const serverVersion = '5.1';
const serverHash = '7adb82c9634e015df3b34d7eef44a2a0fde4cd2a5d302a886e438e47f15c1739';
const qualities = { compact: [480, 10, 700000], balanced: [720, 20, 1600000], detailed: [1080, 30, 4000000] };

// Version 5 video streams begin with a codec ID followed by 12-byte session or frame headers.
//
// The stream is read as a byte pipe, so a chunk can end mid-header. The
// leftover bytes are kept in a preallocated buffer and the incoming chunk is
// copied in: concatenating the two on every chunk would copy the whole
// leftover each time, which is quadratic in the number of chunks.
function videoReader(onSize, onFrame) {
  const INITIAL_CAPACITY = 256 * 1024;
  let buffer = Buffer.allocUnsafe(INITIAL_CAPACITY);
  let length = 0; // bytes valid in `buffer`
  let codec = false;
  let config;

  // Discard the first `count` bytes, moving the remainder to the front.
  function consume(count) {
    length -= count;
    if (length) buffer.copy(buffer, 0, count, count + length);
  }

  // Make room for `extra` more bytes, growing the buffer if needed.
  function reserve(extra) {
    const needed = length + extra;
    if (needed <= buffer.length) return;
    let capacity = buffer.length;
    while (capacity < needed) capacity *= 2;
    const grown = Buffer.allocUnsafe(capacity);
    buffer.copy(grown, 0, 0, length);
    buffer = grown;
  }

  return (chunk) => {
    reserve(chunk.length);
    chunk.copy(buffer, length);
    length += chunk.length;

    if (!codec) {
      if (length < 4) return;
      if (buffer.toString('ascii', 0, 4) !== 'h264')
        throw new Error('Android could not start the H.264 encoder.');
      codec = true;
      consume(4);
    }
    while (length >= 12) {
      const flags = buffer[0];
      if (flags & 128) {
        const width = buffer.readUInt32BE(4),
          height = buffer.readUInt32BE(8);
        if (!width || !height || width > 8192 || height > 8192) throw new Error('Invalid video dimensions.');
        onSize(width, height);
        config = undefined;
        consume(12);
        continue;
      }
      const frameLength = buffer.readUInt32BE(8);
      if (!frameLength || frameLength > 8 * 1024 * 1024) throw new Error('Invalid video packet length.');
      if (length < 12 + frameLength) return;
      const time = Number(buffer.readBigUInt64BE() & ((1n << 61n) - 1n));
      let data = buffer.subarray(12, 12 + frameLength);
      if (flags & 64) {
        config = Buffer.from(data);
        consume(12 + frameLength);
        continue;
      }
      const keyframe = Boolean(flags & 32);
      // The config packet must be copied out: the buffer is reused.
      if (keyframe && config) data = Buffer.concat([config, data]);
      else data = Buffer.from(data);
      consume(12 + frameLength);
      onFrame({ time, keyframe, data });
    }
  };
}

function createLiveWall({ getTools, targetFor, adbTarget, adb, send }) {
  let wall;
  function emit(session, device, type, data) {
    if (wall === session) send({ id: session.id, key: device.key, type, ...data });
  }
  async function closeDevice(d) {
    if (d.closed) return;
    d.closed = true;
    clearTimeout(d.timeout);
    d.rejectReady?.(new Error('Screen closed.'));
    for (const socket of d.sockets) socket.destroy();
    if (d.listener?.listening) d.listener.close();
    d.child?.kill();
    d.finish?.();
  }
  function stop() {
    const previous = wall;
    wall = undefined;
    if (previous) for (const d of previous.devices.values()) void closeDevice(d);
  }
  async function open(session, d, env, executable, server, quality) {
    const serial = adbTarget(targetFor(d.key));
    const scid = randomInt(1, 0x7fffffff).toString(16).padStart(8, '0');
    const socketName = 'localabstract:scrcpy_' + scid;
    const jar = '/data/local/tmp/omnicast-wall-' + scid + '.jar';
    let pushed = false,
      reversed = false;
    let finish;
    const ended = new Promise((resolve) => {
      finish = resolve;
    });
    function fail(message) {
      if (!d.closed) emit(session, d, 'status', { message });
      void closeDevice(d);
      finish();
    }
    const ready = new Promise((resolve, reject) => {
      d.ready = resolve;
      d.rejectReady = reject;
    });
    ready.catch(() => {});
    const stream = videoReader(
      (width, height) => {
        d.width = width;
        d.height = height;
        d.waitKey = true;
        emit(session, d, 'size', { width, height });
      },
      (frame) => {
        if (d.inFlight >= 4) {
          d.waitKey = true;
          return;
        }
        if (d.waitKey && !frame.keyframe) return;
        d.waitKey = false;
        d.inFlight++;
        emit(session, d, 'frame', frame);
        d.receivedVideo = true;
        if (d.control) d.ready();
      },
    );
    d.timeout = setTimeout(() => fail('Timed out waiting for Android video.'), 18000);
    try {
      await adb([...serial, 'push', server, jar], { timeout: 12000 });
      pushed = true;
      if (d.closed) throw new Error('Screen closed.');
      d.listener = net.createServer((socket) => {
        if (d.closed || d.sockets.length >= 2) {
          socket.destroy();
          return;
        }
        d.sockets.push(socket);
        socket.setNoDelay(true);
        socket.on('error', () => fail('Android video connection failed.'));
        socket.on('close', () => fail('Android disconnected.'));
        if (d.sockets.length === 1) {
          socket.on('data', (chunk) => {
            try {
              stream(chunk);
            } catch (e) {
              fail(e.message);
            }
          });
        } else {
          d.control = socket;
          socket.resume();
          if (d.receivedVideo) d.ready();
          d.listener.close();
        }
      });
      await new Promise((resolve, reject) => {
        d.listener.once('error', reject);
        d.listener.listen(0, '127.0.0.1', resolve);
      });
      if (d.closed) throw new Error('Screen closed.');
      await adb([...serial, 'reverse', socketName, 'tcp:' + d.listener.address().port]);
      reversed = true;
      if (d.closed) throw new Error('Screen closed.');
      const [size, fps, rate] = quality;
      d.child = spawn(
        executable,
        [
          ...serial,
          'shell',
          '-tt',
          'CLASSPATH=' + jar,
          'exec',
          'app_process',
          '/',
          'com.genymobile.scrcpy.Server',
          serverVersion,
          'scid=' + scid,
          'audio=false',
          'send_device_meta=false',
          'clipboard_autosync=false',
          'stay_awake=true',
          'max_size=' + size,
          'max_fps=' + fps,
          'video_bit_rate=' + rate,
          'video_codec_options=i-frame-interval:int=1',
        ],
        { env, windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] },
      );
      d.child.once('error', () => fail('Could not start the Android video server.'));
      d.child.once('exit', () => fail('Android video server ended.'));
      await ready;
      clearTimeout(d.timeout);
      d.rejectReady = undefined;
      emit(session, d, 'status', { message: 'Live' });
      // Release the exclusive ADB mapping once the two persistent sockets are established.
      await adb([...serial, 'reverse', '--remove', socketName])
        .then(() => {
          reversed = false;
        })
        .catch(() => {});
      d.finish = finish;
      if (d.closed) finish();
      // The cleanup belongs to this specific session, including a stop during setup.
      void ended.then(async () => {
        if (reversed) await adb([...serial, 'reverse', '--remove', socketName]).catch(() => {});
        await adb([...serial, 'shell', 'rm', '-f', jar]).catch(() => {});
      });
    } catch (error) {
      await closeDevice(d);
      if (d.listener?.listening) d.listener.close();
      if (reversed) await adb([...serial, 'reverse', '--remove', socketName]).catch(() => {});
      if (pushed) await adb([...serial, 'shell', 'rm', '-f', jar]).catch(() => {});
      throw error;
    }
  }
  async function start(id, keys, qualityName) {
    keys = members(keys);
    if (wall) throw new Error('Stop the current live wall first.');
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(id) || !Object.hasOwn(qualities, qualityName))
      throw new Error('Invalid wall settings.');
    const { env, adb: executable } = getTools(),
      server = env.SCRCPY_SERVER_PATH;
    if (!server || createHash('sha256').update(fs.readFileSync(server)).digest('hex') !== serverHash)
      throw new Error('Install the matching OmniCast Mirror server to open the live wall.');
    const session = { id, devices: new Map() };
    wall = session;
    const results = await forGroup(keys, async (key) => {
      if (wall !== session) throw new Error('Wall stopped.');
      const d = { key, sockets: [], inFlight: 0, waitKey: true };
      session.devices.set(key, d);
      try {
        await open(session, d, env, executable, server, qualities[qualityName]);
      } catch (e) {
        emit(session, d, 'status', { message: e.message });
        throw e;
      }
    });
    if (wall === session && !results.some((row) => row.ok)) stop();
    return results;
  }
  function ack(id, key) {
    const d = wall?.id === id && wall.devices.get(key);
    if (d && d.inFlight) d.inFlight--;
  }
  function input(id, source, sync, type, x, y) {
    if (
      wall?.id !== id ||
      !wall.devices.has(source) ||
      !['down', 'move', 'up', 'cancel'].includes(type) ||
      ![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    )
      return;
    if (type === 'down') {
      if (wall.pointer) return;
      wall.pointer = {
        source,
        targets: [...wall.devices.values()].filter(
          (d) => !d.closed && d.width && d.control && (sync === true || d.key === source),
        ),
      };
    }
    if (wall.pointer?.source !== source) return;
    for (const d of wall.pointer.targets) {
      if (d.closed || !d.control?.writable) continue;
      if (d.control.writableLength > 65536) {
        void closeDevice(d);
        emit(wall, d, 'status', { message: 'Control connection stalled.' });
        continue;
      }
      d.control.write(touchPacket(type, x, y, d.width, d.height));
    }
    if (type === 'up' || type === 'cancel') wall.pointer = undefined;
  }
  function scroll(id, source, sync, dx, dy, x, y) {
    if (
      wall?.id !== id ||
      !wall.devices.has(source) ||
      ![dx, dy].every((n) => [-1, 0, 1].includes(n)) ||
      ![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    )
      return;
    for (const d of wall.devices.values()) {
      if (
        (sync !== true && d.key !== source) ||
        d.closed ||
        !d.width ||
        !d.control?.writable ||
        d.control.writableLength > 65536
      )
        continue;
      const b = Buffer.alloc(21);
      b[0] = 3;
      b.writeUInt32BE(Math.round(x * (d.width - 1)), 1);
      b.writeUInt32BE(Math.round(y * (d.height - 1)), 5);
      b.writeUInt16BE(d.width, 9);
      b.writeUInt16BE(d.height, 11);
      b.writeInt16BE(dx * 2048, 13);
      b.writeInt16BE(dy * 2048, 15);
      d.control.write(b);
    }
  }
  function secondary(id, source, sync, x, y) {
    if (wall?.id !== id || !wall.devices.has(source) || wall.pointer ||
        ![x, y].every(n => Number.isFinite(n) && n >= 0 && n <= 1)) throw new Error('Live screen unavailable.');
    const targets = sync === true ? [...wall.devices.values()] : [wall.devices.get(source)];
    return targets.map(d => {
      if (d.closed || !d.width || !d.control?.writable || d.control.writableLength > 65536)
        return { key: d.key, ok: false, error: 'Control connection unavailable.' };
      const packets = ['down', 'up'].map(type => touchPacket(type, x, y, d.width, d.height, true));
      d.control.write(Buffer.concat(packets));
      return { key: d.key, ok: true };
    });
  }
  function keyboard(id, keys, action, text, metaState) {
    keys = members(keys);
    if (wall?.id !== id || keys.some((key) => !wall.devices.has(key)))
      throw new Error('Live screen unavailable.');
    let packet;
    if (action === 'text' && typeof text === 'string' && text.length > 0 && text.length <= 1024) {
      // Single printable keys use Android text injection. Explicit Unicode paste uses the device clipboard.
      const utf8 = Buffer.from(text);
      if (/^[ -~]$/.test(text)) {
        packet = Buffer.alloc(5 + utf8.length);
        packet[0] = 1;
        packet.writeUInt32BE(utf8.length, 1);
        utf8.copy(packet, 5);
      } else {
        packet = Buffer.alloc(14 + utf8.length);
        packet[0] = 9;
        packet[9] = 1;
        packet.writeUInt32BE(utf8.length, 10);
        utf8.copy(packet, 14);
      }
    } else {
      const code = new Map(
        Object.entries({ delete: 67, enter: 66, back: 4, left: 21, right: 22, up: 19, down: 20, tab: 61 }),
      ).get(action);
      if (!code) throw new Error('Unsupported key.');
      // INJECT_KEYCODE is 14 bytes: type(1) action(1) keycode(i32) repeat(i32)
      // metaState(i32). See third_party/scrcpy/app/src/control_msg.c:107-112.
      packet = Buffer.alloc(14);
      packet[0] = 0;
      packet[1] = 1;
      packet.writeInt32BE(code, 2);
      packet.writeInt32BE(0, 6);
      packet.writeInt32BE(Number.isInteger(metaState) ? metaState : 0, 10);
    }
    return keys.map((key) => {
      const d = wall.devices.get(key);
      if (d.closed || !d.control?.writable || d.control.writableLength > 65536)
        return { key, ok: false, error: 'Control connection unavailable.' };
      d.control.write(packet);
      return { key, ok: true };
    });
  }
  return { start, stop, ack, input, scroll, secondary, keyboard, active: () => Boolean(wall) };
}

module.exports = { createLiveWall, videoReader, touchPacket };
