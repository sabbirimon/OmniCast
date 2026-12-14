'use strict';

const { spawn } = require('node:child_process');
const virtualHid = require('./virtual-hid.cjs');

function parseUsbPhones(output) {
  return output.split(/\r?\n/).flatMap(line => {
    const [id, kind, label, serial] = line.split('\t');
    if (!/^\d+-\d+-[0-9a-f]{4}-[0-9a-f]{4}$/.test(id) || !['android','apple'].includes(kind)) return [];
    return [{id,kind,label:label || (kind === 'apple' ? 'Apple mobile device' : 'Android phone'),serial}];
  });
}

function openUsbRelay(executable, env, id, name) {
  const child = spawn(executable, ['--omnicast-usb-hid',id], {env, stdio:['pipe','pipe','ignore']});
  let connected = false, closed = false;
  const done = new Promise(resolve => child.once('close', code => { connected = false; resolve(code); }));
  function send(packet) {
    if (closed || child.stdin.destroyed || child.stdin.writableLength > 65536) return false;
    const frame = Buffer.allocUnsafe(2 + packet.length);
    frame.writeUInt16BE(packet.length); packet.copy(frame, 2);
    child.stdin.write(frame);
    return true;
  }
  function close() {
    if (closed) return;
    closed = true;
    child.stdin.end();
    const kill = setTimeout(() => child.kill(), 3500);
    kill.unref();
    done.then(() => clearTimeout(kill));
  }
  const ready = new Promise((resolve,reject) => {
    const timer = setTimeout(() => { reject(new Error('USB input did not respond. Reconnect the phone and check USB access.')); close(); }, 6500);
    child.once('error', reject);
    child.stdin.on('error', () => { close(); });
    let output = '';
    child.stdout.on('data', data => {
      output = (output + data.toString()).slice(-100);
      if (!closed && /^READY\r?$/m.test(output)) { clearTimeout(timer); connected = true; resolve(); }
    });
    done.then(code => {
      clearTimeout(timer);
      reject(new Error(code === 2 ? 'This USB connection does not expose Android accessory HID.' : 'USB input closed. Check the cable, phone support and USB access.'));
    });
    for (const packet of virtualHid.attach(name)) send(packet);
  });
  return {ready,done,send,close,get connected(){return connected;}};
}
module.exports = {parseUsbPhones,openUsbRelay};
