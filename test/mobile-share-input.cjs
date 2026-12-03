'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const tls = require('node:tls');
const { once, EventEmitter } = require('node:events');
const { createReceiver } = require('../src/ios-receiver.cjs');

function packet(payload) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(payload.length);
  return Buffer.concat([length, payload]);
}
test('paired phone must grant live control; ordinary JPEG and revoked sessions stay view only', async t => {
  const events = new EventEmitter();
  const receiver = await createReceiver({
    address: '127.0.0.1', onFrame: () => events.emit('frame'),
    onStatus: (_id, message) => events.emit('status', message),
    onInput: (_id, granted, epoch) => events.emit('input', granted, epoch),
  });
  t.after(() => receiver.close());
  const url = new URL(receiver.url);
  assert.equal(url.searchParams.get('input'), '1');
  assert.throws(() => receiver.input(0, { action: 'back' }), /has not granted/);
  const socket = tls.connect({ host:'127.0.0.1', port:Number(url.searchParams.get('port')), rejectUnauthorized:false });
  t.after(() => socket.destroy());
  await once(socket, 'secureConnect');
  const jpeg = packet(Buffer.from([255, 216, 255, 217]));
  const frame = once(events, 'frame');
  socket.write(Buffer.concat([Buffer.from(url.searchParams.get('key'), 'hex'), jpeg]));
  await frame;
  assert.throws(() => receiver.input(0, {action: 'back'}), /has not granted/);
  function allow(enabled) {
    const change = once(events, 'input');
    const msg = packet(Buffer.concat([Buffer.from([0x10]), Buffer.from('input-v1:' + (enabled ? 'on' : 'off'))]));
    socket.write(msg.subarray(0,5));socket.write(msg.subarray(5));
    return change;
  }
  const [granted, epoch] = await allow(true);
  assert.equal(granted, true);
  assert.throws(() => receiver.input(epoch, {action:'tap',x:1.2,y:0.1,width:200,height:400}), /touch position/);
  assert.throws(() => receiver.input(epoch, {action:'arbitrary'}), /Unsupported/);
  const bytes = once(socket,'data');
  const swipe = {action:'swipe', x:0.4, y:0.2, width:540, height:1080, endX:0.7, endY:0.8, durationMs:300};
  assert.equal(receiver.input(epoch, swipe), true);
  const [out] = await bytes;
  assert.equal(out.readUInt32BE(),out.length - 4);
  assert.equal(out[4],0x11);
  assert.deepEqual(JSON.parse(out.subarray(5)),swipe);
  const [off, next] = await allow(false);
  assert.equal(off,false);
  assert.throws(() => receiver.input(next,{action:'home'}),/has not granted/);
  await allow(true);
  assert.throws(() => receiver.input(epoch,{action:'home'}),/has not granted/);
  receiver.close();
  assert.throws(() => receiver.input(next + 1,{action:'home'}),/has not granted/);
});
