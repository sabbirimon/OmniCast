'use strict';

const net = require('node:net');
const fs = require('node:fs');
const { randomInt, createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { forGroup, members } = require('./group-control.cjs');

const serverHash = '764eb6f79811d5211fe9df341120882ba9994c7a61b897d7bf3fb662e53bc536';
const qualities = { compact: [480, 10, 700000], balanced: [720, 20, 1600000], detailed: [1080, 30, 4000000] };

// Version 5 video streams begin with a codec ID followed by 12-byte session or frame headers.
function videoReader(onSize, onFrame) {
  let rest = Buffer.alloc(0),
    codec = false,
    config;
  return (chunk) => {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    if (!codec) {
      if (rest.length < 4) return;
      if (rest.toString('ascii', 0, 4) !== 'h264')
        throw new Error('Android could not start the H.264 encoder.');
      codec = true;
      rest = rest.subarray(4);
    }
    while (rest.length >= 12) {
      const flags = rest[0];
      if (flags & 128) {
        const width = rest.readUInt32BE(4),
          height = rest.readUInt32BE(8);
        if (!width || !height || width > 8192 || height > 8192) throw new Error('Invalid video dimensions.');
        onSize(width, height);
        config = undefined;
        rest = rest.subarray(12);
        continue;
      }
      const length = rest.readUInt32BE(8);
      if (!length || length > 8 * 1024 * 1024) throw new Error('Invalid video packet length.');
      if (rest.length < 12 + length) return;
      const time = Number(rest.readBigUInt64BE() & ((1n << 61n) - 1n));
      let data = rest.subarray(12, 12 + length);
      rest = rest.subarray(12 + length);
      if (flags & 64) {
        config = Buffer.from(data);
        continue;
      }
      const keyframe = Boolean(flags & 32);
      if (keyframe && config) data = Buffer.concat([config, data]);
      onFrame({ time, keyframe, data });
    }
  };
}

function touchPacket(type, x, y, width, height, secondary = false) {
  const packet = Buffer.alloc(32);
  packet[0] = 2;
  packet[1] = { down: 0, up: 1, move: 2, cancel: 3 }[type];
  packet.writeBigInt64BE(secondary ? -1n : 0n, 2);
  if (secondary) {
    packet.writeUInt32BE(2, 24);
    packet.writeUInt32BE(type === 'down' ? 2 : 0, 28);
  }
  packet.writeUInt32BE(Math.round(x * (width - 1)), 10);
  packet.writeUInt32BE(Math.round(y * (height - 1)), 14);
  packet.writeUInt16BE(width, 18);
  packet.writeUInt16BE(height, 20);
  packet.writeUInt16BE(type === 'up' || type === 'cancel' ? 0 : 65535, 22);
  return packet;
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
          '5.0.1',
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
  function keyboard(id, keys, action, text) {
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
      packet = Buffer.alloc(28);
      packet.writeUInt32BE(code, 2);
      packet[15] = 1;
      packet.writeUInt32BE(code, 16);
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
