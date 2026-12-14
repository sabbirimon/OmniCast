'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const {
  TYPE,
  DEVICE_TYPE,
  ACTION,
  keycodePacket,
  textPacket,
  clipboardSetPacket,
  clipboardGetPacket,
  uhidCreatePacket,
  uhidInputPacket,
  uhidDestroyPacket,
  parseClipboardResponse,
  parseUhidPermission,
} = require('../src/control-protocol.cjs');

const root = path.resolve(__dirname, '..');
const scrcpy = path.join(root, 'third_party', 'scrcpy', 'app', 'src');

// The upstream sources the layouts are taken from.
const controlHeader = fs.readFileSync(path.join(scrcpy, 'control_msg.h'), 'utf8');
const controlSource = fs.readFileSync(path.join(scrcpy, 'control_msg.c'), 'utf8');

// The device message enum is read from the patched tree, because the engine
// builds the patched tree: the upstream checkout does not have the new
// messages yet. The patched tree is the pinned revision with
// scripts/omnicast-mirror.patch applied.
function patchedDeviceHeader() {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-device-msg.'));
  try {
    const upstream = path.join(root, 'third_party', 'scrcpy');
    // The revision is read from the index rather than from HEAD, because the
    // index is what the next commit records, and the patch has to match that.
    const revision = spawnSync('git', ['-C', root, 'ls-files', '-s', 'third_party/scrcpy'], { encoding: 'utf8' });
    const rev = (revision.stdout || '').trim().split(/\s+/)[1];
    const archive = spawnSync('git', ['-C', upstream, 'archive', rev], { maxBuffer: 1024 * 1024 * 256 });
    if (archive.status !== 0) throw new Error('The pinned revision could not be unpacked.');
    const tar = spawnSync('tar', ['-xf', '-', '-C', work], { input: archive.stdout, maxBuffer: 1024 * 1024 * 256 });
    if (tar.status !== 0) throw new Error('The pinned revision could not be unpacked.');
    const applied = spawnSync('patch', ['-s', '-d', work, '-p1'], {
      input: fs.readFileSync(path.join(root, 'scripts', 'omnicast-mirror.patch')),
      encoding: 'utf8',
    });
    if (applied.status !== 0) throw new Error('The patch does not apply: ' + (applied.stdout || '') + (applied.stderr || ''));
    return fs.readFileSync(path.join(work, 'app', 'src', 'device_msg.h'), 'utf8');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

const deviceHeader = patchedDeviceHeader();

// The names of the upstream control message types, in order.
function upstreamControlTypes() {
  const body = controlHeader.match(/enum sc_control_msg_type \{([\s\S]*?)\};/);
  assert.ok(body, 'The upstream control message enum was not found.');
  return body[1]
    .split('\n')
    .map(line => line.trim().replace(/,$/, ''))
    .filter(line => line.startsWith('SC_CONTROL_MSG_TYPE_'))
    .map(line => line.replace('SC_CONTROL_MSG_TYPE_', '').toLowerCase());
}

// The names of the upstream device message types, in order.
function upstreamDeviceTypes() {
  const body = deviceHeader.match(/enum sc_device_msg_type \{([\s\S]*?)\};/);
  assert.ok(body, 'The upstream device message enum was not found.');
  return body[1]
    .split('\n')
    .map(line => line.trim().replace(/,$/, ''))
    .filter(line => line.startsWith('DEVICE_MSG_TYPE_'))
    .map(line => line.replace('DEVICE_MSG_TYPE_', '').toLowerCase());
}

test('the control message types match the upstream enum', () => {
  // The upstream enum starts at zero, so the first type is 0 and the last is
  // the number of types minus one. A type that is out of step with upstream
  // reaches the device as the wrong message.
  const names = upstreamControlTypes();
  const expected = {};
  names.forEach((name, index) => { expected[name.toUpperCase()] = index; });

  for (const [name, value] of Object.entries(TYPE)) {
    assert.equal(value, expected[name], name + ' does not match the upstream enum.');
  }
  assert.equal(Object.keys(TYPE).length, names.length, 'The control message list is short or long.');
});

test('the device message types match the upstream enum', () => {
  // The device enum also starts at zero. The clipboard message is type 0.
  const names = upstreamDeviceTypes();
  const expected = {};
  names.forEach((name, index) => { expected[name.toUpperCase()] = index; });

  for (const [name, value] of Object.entries(DEVICE_TYPE)) {
    assert.equal(value, expected[name], name + ' does not match the upstream enum.');
  }
  assert.equal(Object.keys(DEVICE_TYPE).length, names.length, 'The device message list is short or long.');
});

test('the clipboard device message is type zero', () => {
  // The upstream enum lists the clipboard message first, so it is zero. An
  // off-by-one here makes every clipboard reply invisible.
  assert.equal(DEVICE_TYPE.CLIPBOARD, 0);
  assert.equal(DEVICE_TYPE.ACK_CLIPBOARD, 1);
  assert.equal(DEVICE_TYPE.UHID_OUTPUT, 2);
});

test('the keycode message matches the upstream layout', () => {
  // type(1) action(1) keycode(i32) repeat(i32) metaState(i32)
  const packet = keycodePacket({ action: ACTION.DOWN, keycode: 29, repeat: 2, metaState: 0x1000 });
  assert.equal(packet.length, 14, 'the keycode message has the wrong length');
  assert.equal(packet[0], TYPE.INJECT_KEYCODE);
  assert.equal(packet[1], ACTION.DOWN);
  assert.equal(packet.readInt32BE(2), 29, 'the keycode is in the wrong place');
  assert.equal(packet.readInt32BE(6), 2, 'the repeat count is in the wrong place');
  assert.equal(packet.readInt32BE(10), 0x1000, 'the meta state is in the wrong place');
});

test('the upstream source writes the keycode in the same order', () => {
  // app/src/control_msg.c writes the keycode, then the repeat, then the
  // meta state. If upstream changes, the packet must change with it.
  const body = controlSource.match(/case SC_CONTROL_MSG_TYPE_INJECT_KEYCODE:[\s\S]*?break;/);
  assert.ok(body, 'The upstream keycode writer was not found.');
  const code = body[0];
  const keycodeAt = code.indexOf('keycode');
  const repeatAt = code.indexOf('repeat');
  const metastateAt = code.indexOf('metastate');
  assert.ok(keycodeAt < repeatAt && repeatAt < metastateAt,
    'The upstream keycode order changed.');
});

test('the text message carries the text as utf-8', () => {
  const packet = textPacket('héllo');
  assert.equal(packet[0], TYPE.INJECT_TEXT);
  assert.equal(packet.readUInt32BE(1), Buffer.byteLength('héllo', 'utf8'),
    'the length is not the byte length');
  assert.equal(packet.subarray(5).toString('utf8'), 'héllo');
});

test('the clipboard set message carries the paste flag', () => {
  // type(1) sequence(u64) paste(1) length(u32) text
  const packet = clipboardSetPacket('hello', { paste: true, seq: 7n });
  assert.equal(packet[0], TYPE.SET_CLIPBOARD);
  assert.equal(packet.readBigUInt64BE(1), 7n, 'the sequence is in the wrong place');
  assert.equal(packet[9], 1, 'the paste flag is in the wrong place');
  assert.equal(packet.readUInt32BE(10), 5, 'the length is in the wrong place');
  assert.equal(packet.subarray(14).toString('utf8'), 'hello');
});

test('the clipboard set message can ask for no paste', () => {
  const packet = clipboardSetPacket('hello', { paste: false, seq: 1n });
  assert.equal(packet[9], 0, 'the paste flag is in the wrong place');
});

test('the clipboard set message counts its own sequence', () => {
  // The counter is a BigInt: it is written as an unsigned 64-bit number.
  // A Number here throws "Cannot mix BigInt and other types", so the very
  // first paste fails.
  const first = clipboardSetPacket('hello');
  const second = clipboardSetPacket('hello');
  assert.equal(typeof first.readBigUInt64BE(1), 'bigint', 'the sequence is not a 64-bit number.');
  assert.ok(second.readBigUInt64BE(1) > first.readBigUInt64BE(1), 'the sequence does not advance.');
  assert.ok(first.readBigUInt64BE(1) > 0n, 'the sequence is zero.');
});

test('the clipboard get message carries the copy key', () => {
  const packet = clipboardGetPacket();
  assert.equal(packet.length, 2);
  assert.equal(packet[0], TYPE.GET_CLIPBOARD);
  assert.equal(packet[1], 0, 'the copy key is in the wrong place');
});

test('the uhid messages carry their ids', () => {
  const create = uhidCreatePacket({ id: 0x1000, reportDesc: Buffer.alloc(4) });
  assert.equal(create[0], TYPE.UHID_CREATE);
  assert.equal(create.readUInt16BE(1), 0x1000, 'the id is in the wrong place');
  assert.equal(create.readUInt16BE(3), 0x18d1, 'the vendor id is in the wrong place');
  assert.equal(create.readUInt16BE(5), 0x4f57, 'the product id is in the wrong place');

  const input = uhidInputPacket(0x1000, Buffer.from([1, 2, 3]));
  assert.equal(input[0], TYPE.UHID_INPUT);
  assert.equal(input.readUInt16BE(1), 0x1000, 'the id is in the wrong place');
  assert.equal(input.readUInt16BE(3), 3, 'the size is in the wrong place');
  assert.deepEqual([...input.subarray(5)], [1, 2, 3]);

  const destroy = uhidDestroyPacket(0x1000);
  assert.equal(destroy[0], TYPE.UHID_DESTROY);
  assert.equal(destroy.readUInt16BE(1), 0x1000, 'the id is in the wrong place');
});

test('a clipboard reply is read out of a device message', () => {
  // A device message is type(1) length(u32) text, per app/src/device_msg.c.
  const text = 'from the phone';
  const utf8 = Buffer.from(text, 'utf8');
  const message = Buffer.alloc(5 + utf8.length);
  message[0] = DEVICE_TYPE.CLIPBOARD;
  message.writeUInt32BE(utf8.length, 1);
  utf8.copy(message, 5);
  assert.equal(parseClipboardResponse(message), text);
});

test('a clipboard reply with an empty text is read as an empty string', () => {
  const message = Buffer.alloc(5);
  message[0] = DEVICE_TYPE.CLIPBOARD;
  message.writeUInt32BE(0, 1);
  assert.equal(parseClipboardResponse(message), '');
});

test('a clipboard reply that is not complete is not read', () => {
  // The length says ten bytes, but only four are here.
  const message = Buffer.alloc(4);
  message[0] = DEVICE_TYPE.CLIPBOARD;
  message.writeUInt32BE(10, 0);
  assert.equal(parseClipboardResponse(message), null, 'a partial message was read as a whole.');
});

test('a frame that is not a clipboard message is not read', () => {
  assert.equal(parseClipboardResponse(Buffer.alloc(0)), null);
  assert.equal(parseClipboardResponse(Buffer.from([0xff, 0, 0, 0])), null);
  assert.equal(parseClipboardResponse('not a buffer'), null);
});

test('a clipboard reply behind an acknowledgement is still read', () => {
  // The device sends the acknowledgement of a paste before the reply to a
  // read, so the parser has to step over it.
  const ack = Buffer.alloc(9);
  ack[0] = DEVICE_TYPE.ACK_CLIPBOARD;
  ack.writeBigUInt64BE(3n, 1);

  const text = 'after the ack';
  const utf8 = Buffer.from(text, 'utf8');
  const message = Buffer.alloc(5 + utf8.length);
  message[0] = DEVICE_TYPE.CLIPBOARD;
  message.writeUInt32BE(utf8.length, 1);
  utf8.copy(message, 5);

  assert.equal(parseClipboardResponse(Buffer.concat([ack, message])), text);
});

test('an uhid output message is stepped over', () => {
  const output = Buffer.alloc(5 + 2);
  output[0] = DEVICE_TYPE.UHID_OUTPUT;
  output.writeUInt16BE(0x1000, 1);
  output.writeUInt16BE(2, 3);
  output[5] = 0x01;
  output[6] = 0x02;

  const text = 'after the output';
  const utf8 = Buffer.from(text, 'utf8');
  const message = Buffer.alloc(5 + utf8.length);
  message[0] = DEVICE_TYPE.CLIPBOARD;
  message.writeUInt32BE(utf8.length, 1);
  utf8.copy(message, 5);

  assert.equal(parseClipboardResponse(Buffer.concat([output, message])), text);
});

test('the uhid permission message is type three', () => {
  // It is a new device message, so it takes the next type of the upstream
  // enum. A wrong number makes the host read the wrong bytes.
  assert.equal(DEVICE_TYPE.UHID_PERMISSION, 3);
});

test('the uhid permission answer is read', () => {
  // type(1) allowed(1)
  const allowed = Buffer.from([DEVICE_TYPE.UHID_PERMISSION, 1]);
  const denied = Buffer.from([DEVICE_TYPE.UHID_PERMISSION, 0]);
  assert.equal(parseUhidPermission(allowed), true);
  assert.equal(parseUhidPermission(denied), false);
});

test('a frame with no uhid permission answer is not read', () => {
  assert.equal(parseUhidPermission(Buffer.alloc(0)), null);
  assert.equal(parseUhidPermission(Buffer.from([DEVICE_TYPE.UHID_PERMISSION])), null,
    'a partial answer was read as a whole.');
  assert.equal(parseUhidPermission('not a buffer'), null);
  assert.equal(parseUhidPermission(Buffer.from([0xff, 0])), null);
});

test('the uhid permission answer is found behind another message', () => {
  // The device may answer the permission before or after other messages, so
  // the parser has to step over them.
  const ack = Buffer.alloc(9);
  ack[0] = DEVICE_TYPE.ACK_CLIPBOARD;
  ack.writeBigUInt64BE(3n, 1);

  const permission = Buffer.from([DEVICE_TYPE.UHID_PERMISSION, 0]);
  assert.equal(parseUhidPermission(Buffer.concat([ack, permission])), false);
});

test('the uhid permission message is stepped over by the clipboard parser', () => {
  // The permission answer and the clipboard reply can arrive in the same
  // frame. The clipboard parser must step over the answer, not stop on it.
  const permission = Buffer.from([DEVICE_TYPE.UHID_PERMISSION, 1]);

  const text = 'after the permission';
  const utf8 = Buffer.from(text, 'utf8');
  const message = Buffer.alloc(5 + utf8.length);
  message[0] = DEVICE_TYPE.CLIPBOARD;
  message.writeUInt32BE(utf8.length, 1);
  utf8.copy(message, 5);

  assert.equal(parseClipboardResponse(Buffer.concat([permission, message])), text);
});
