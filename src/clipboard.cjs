'use strict';

// The clipboard of OmniCast.
//
// The clipboard travels over the control relay, because the native scrcpy
// client owns the only control socket the device server accepts. The relay
// forwards any scrcpy control message verbatim, so SET_CLIPBOARD and
// GET_CLIPBOARD work without any change to the native client.
//
// The clipboard content is user data. It is never written to a log, never
// written to a file, and never leaves the desktop and the paired phone.

const {
  clipboardGetPacket,
  clipboardSetPacket,
  parseClipboardResponse,
} = require('./control-protocol.cjs');
const { unsupported } = require('./unsupported.cjs');

// How long a read waits for the reply of the device. The device answers a
// GET_CLIPBOARD within a moment; if it does not, the read gives up rather
// than hanging the window.
const READ_TIMEOUT = 5000;

// The longest clipboard text that is accepted. The scrcpy control message
// carries it as a 32-bit length, and the relay frame is bounded, so a very
// long text has no room.
const MAX_LENGTH = 1024 * 1024;

// The clipboard service.
//
// It is created once for the application and is told how to find the relay of
// a phone. A phone without a relay (an older native client, or a session that
// is not controllable) simply has no clipboard.
function createClipboard({ relayFor, timeout = READ_TIMEOUT }) {
  // The pending reads, by phone key. A read waits for the reply of the
  // device, and the reply arrives on the device message path.
  const pending = new Map();

  // The clipboard service sends a control message to the phone. It returns
  // false when there is no relay, so the caller can tell the user.
  function send(key, kind, packet) {
    const relay = relayFor(key, kind);
    if (!relay || !relay.connected) return false;
    return relay.sendControl(packet);
  }

  /**
   * Put text on the clipboard of the phone.
   *
   * With paste set, the device applies the clipboard and pastes it into the
   * focused field. That is the "copy on the computer, paste on the phone"
   * path.
   */
  function set(key, kind, text, { paste = true } = {}) {
    if (typeof text !== 'string') throw new Error('The clipboard needs text.');
    if (text.length > MAX_LENGTH) throw new Error('The clipboard text is too long.');
    if (!send(key, kind, clipboardSetPacket(text, { paste }))) {
      throw unsupported('This phone is not connected with control. Start a mirror session and try again.');
    }
    return true;
  }

  /**
   * Read the clipboard of the phone.
   *
   * The reply is a device message, which arrives on the device path of the
   * relay. The read waits for it.
   */
  function get(key, kind) {
    return new Promise((resolve, reject) => {
      const relay = relayFor(key, kind);
      if (!relay || !relay.connected) {
        reject(new Error('This phone is not connected with control. Start a mirror session and try again.'));
        return;
      }
      if (!relay.sendControl(clipboardGetPacket())) {
        reject(new Error('The phone did not accept the clipboard request. Try again.'));
        return;
      }
      const key2 = key + '|' + kind;
      const timer = setTimeout(() => {
        pending.delete(key2);
        reject(new Error('The phone did not answer the clipboard request.'));
      }, timeout);
      pending.set(key2, { resolve, reject, timer });
    });
  }

  /**
   * A device message arrived. It may be the reply to a pending read.
   *
   * The clipboard reply is the only device message the app asks for, so a
   * message that is not a clipboard reply is ignored.
   */
  function deliver(key, kind, payload) {
    const id = key + '|' + kind;
    const waiting = pending.get(id);
    if (!waiting) return false;
    const text = parseClipboardResponse(payload);
    if (text === null) return false;
    pending.delete(id);
    clearTimeout(waiting.timer);
    waiting.resolve(text);
    return true;
  }

  // Drop a pending read, so a closing session does not leave the window
  // waiting for a reply that will never come.
  function forget(key, kind) {
    const id = key + '|' + kind;
    const waiting = pending.get(id);
    if (!waiting) return;
    pending.delete(id);
    clearTimeout(waiting.timer);
    waiting.reject(new Error('The mirror session ended before the phone answered.'));
  }

  return { deliver, forget, get, set };
}

module.exports = { MAX_LENGTH, READ_TIMEOUT, createClipboard };
