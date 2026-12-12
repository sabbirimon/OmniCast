'use strict';

// The OmniCast control relay, host side.
//
// The native scrcpy client owns the only control socket the device server
// accepts, so the desktop host cannot open a second connection to inject
// input. The native client therefore opens a loopback TCP server and passes
// its address on the command line; the client connects out to it.
//
//   host  --[ control message ]-->  native  --[ control message ]-->  device
//   host  <--[ device message  ]--  native  <--[ device message  ]--  device
//
// Framing: a 4-byte big-endian length followed by that many bytes.
//
// The relay carries two kinds of frame:
//
//  - A scrcpy control message (type 0 to 22). It is forwarded to the device
//    verbatim, so every control message type works without any code here.
//
//  - An OmniCast extension (type 0x80 and up). The scrcpy protocol does not
//    use that range, so it is free for OmniCast's own messages. The native
//    side handles these; they never reach the device.

const net = require('node:net');

const { TYPE } = require('./control-protocol.cjs');

// The OmniCast control extension types. They mirror the enum in
// app/src/omnicast_relay.h.
const OMNICAST_TYPE = {
  KEY: 0x80,
};

// The maximum frame size. The native side accepts frames up to 256 KiB,
// which matches SC_CONTROL_MSG_MAX_SIZE: a paste can carry a long string.
const MAX_FRAME = 256 * 1024;

// A key event for the OmniCast virtual keyboard:
//
//   type(1) action(1) keyIdLen(1) modifiers(1) keyId(keyIdLen)
//
// The action is 0 for a key press and 1 for a key release. The key id is one
// of the ids in the OmniCast key table ("a", "enter", "f5", "star"). The
// modifiers are the OmniCast modifier bitmask.
function keyEventPacket(action, keyId, modifiers = 0) {
  if (typeof keyId !== 'string' || !keyId.length) {
    throw new Error('A key id is required.');
  }
  if (keyId.length > 255) {
    throw new Error('The key id is too long.');
  }
  const id = Buffer.from(keyId, 'utf8');
  const packet = Buffer.alloc(4 + id.length);
  packet[0] = OMNICAST_TYPE.KEY;
  packet[1] = action ? 1 : 0;
  packet[2] = id.length;
  packet[3] = modifiers & 0xff;
  id.copy(packet, 4);
  return packet;
}

// Frame a payload with its 4-byte big-endian length.
//
// An empty payload is rejected: the native side treats a zero length as an
// invalid frame, so sending one would only desynchronise the two ends.
function frame(payload) {
  if (!Buffer.isBuffer(payload)) throw new Error('A payload buffer is required.');
  if (!payload.length) throw new Error('The relay frame is empty.');
  if (payload.length > MAX_FRAME) throw new Error('The relay frame is too large.');
  const header = Buffer.alloc(4);
  header.writeUInt32BE(payload.length, 0);
  return Buffer.concat([header, payload]);
}

/**
 * A relay server bound to the loopback interface.
 *
 * The native client connects out to it, so there is no race on the listening
 * port: the server is already listening when the client is started.
 */
class RelayServer {
  constructor() {
    this.server = null;
    this.socket = null;
    this.port = 0;
    this.pending = Buffer.alloc(0);
    this.onDeviceBytes = null;
    this.onError = null;
    // Called with the milliseconds a write took, so the app can time its
    // own input path while the mirror runs.
    this.onSent = null;
  }

  /**
   * Start listening on an ephemeral loopback port.
   *
   * Returns the port to pass to the native client as
   * --control-relay=127.0.0.1:<port>.
   */
  listen() {
    return new Promise((resolve, reject) => {
      const server = net.createServer((socket) => {
        // Only one client: the native scrcpy client.
        if (this.socket) {
          socket.destroy();
          return;
        }
        this.socket = socket;
        socket.setNoDelay(true);
        socket.on('data', (chunk) => this.#consume(chunk));
        socket.on('error', () => this.#drop());
        socket.on('close', () => this.#drop());
      });

      server.on('error', reject);
      server.listen(0, '127.0.0.1', () => {
        this.server = server;
        this.port = server.address().port;
        resolve(this.port);
      });
    });
  }

  #drop() {
    if (this.socket) {
      this.socket = null;
      this.pending = Buffer.alloc(0);
    }
  }

  #consume(chunk) {
    this.pending = this.pending.length ? Buffer.concat([this.pending, chunk]) : chunk;

    // A frame may be split across chunks, or several frames may arrive in
    // one chunk.
    for (;;) {
      if (this.pending.length < 4) return;
      const length = this.pending.readUInt32BE(0);
      if (!length || length > MAX_FRAME) {
        this.#fail('The native client sent an invalid frame length.');
        return;
      }
      if (this.pending.length < 4 + length) return;
      const payload = this.pending.subarray(4, 4 + length);
      this.pending = this.pending.subarray(4 + length);
      if (this.onDeviceBytes) {
        try {
          this.onDeviceBytes(Buffer.from(payload));
        } catch (error) {
          this.#fail(error.message);
          return;
        }
      }
    }
  }

  #fail(message) {
    if (this.onError) this.onError(new Error(message));
    this.close();
  }

  /**
   * Send a payload to the native client.
   *
   * Returns false when the client is not connected yet, so the caller can
   * decide whether to retry or drop the message.
   */
  send(payload) {
    if (!this.socket || this.socket.destroyed) return false;
    const buffer = frame(payload);
    // The time is taken around the write and the wait for it to drain. That
    // wait is what the caller actually pays, so it is the number that goes
    // into the reading.
    if (!this.onSent) return this.socket.write(buffer);
    const startedAt = process.hrtime.bigint();
    const done = () => {
      const ms = Number(process.hrtime.bigint() - startedAt) / 1e6;
      try { this.onSent(ms); } catch { /* a reading must never break the input */ }
    };
    this.socket.write(buffer, done);
    return true;
  }

  /**
   * Send a scrcpy control message to the device.
   */
  sendControl(packet) {
    return this.send(packet);
  }

  /**
   * Send a key event to the OmniCast virtual keyboard.
   */
  sendKey(action, keyId, modifiers = 0) {
    return this.send(keyEventPacket(action, keyId, modifiers));
  }

  /** Whether the native client is connected. */
  get connected() {
    return Boolean(this.socket && !this.socket.destroyed);
  }

  /** Stop the server and close the client connection. */
  close() {
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    this.pending = Buffer.alloc(0);
  }
}

module.exports = {
  MAX_FRAME,
  OMNICAST_TYPE,
  RelayServer,
  frame,
  keyEventPacket,
  TYPE,
};
