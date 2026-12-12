'use strict';

// A measurement of the way a key reaches the phone.
//
// There are two ways a key can reach a phone.
//
// The first is the relay: the host holds a socket to the native client, and
// every key is a small frame written to that socket. The socket is open the
// whole time the mirror runs.
//
// The second is the shell: the host starts an "adb shell input keyevent"
// for every key. A process is started for each key, and the process waits
// for the phone to answer.
//
// The first is what the app does. This measures what each one costs, so the
// difference is a number and not a guess.
//
// Run it with:
//   node scripts/benchmark-input.cjs

const { spawn } = require('node:child_process');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const ADB = process.env.ADB || 'adb';
const ROUNDS = 20;

function adb(args, timeout = 10_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(ADB, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('adb timed out')); }, timeout);
    child.stdout.on('data', (chunk) => { out += chunk.toString(); });
    child.stderr.on('data', () => {});
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out }); });
  });
}

async function serial() {
  const { out } = await adb(['devices']);
  const line = out.split('\n').map((l) => l.trim()).find((l) => l.endsWith('device'));
  return line ? line.split(/\s+/)[0] : undefined;
}

// The cost of one write to a socket that is open, with nothing on the far
// end but the space to take it.
async function socketWrite() {
  const server = net.createServer((socket) => { socket.on('data', () => {}); });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const client = net.connect(port, '127.0.0.1');
  await new Promise((resolve) => client.once('connect', resolve));
  client.setNoDelay(true);
  const frame = Buffer.alloc(32);
  const samples = [];
  for (let i = 0; i < ROUNDS; i++) {
    const start = process.hrtime.bigint();
    client.write(frame);
    // The write is put on the wire; the wait for it to drain is what the
    // caller actually pays.
    await new Promise((resolve) => client.write(frame, resolve));
    samples.push(Number(process.hrtime.bigint() - start) / 1e6);
  }
  client.destroy();
  await new Promise((resolve) => server.close(resolve));
  return samples;
}

// The cost of one key event that travels the shell.
async function shellKey(id) {
  const start = process.hrtime.bigint();
  await adb(['shell', 'input', 'keyevent', String(id)], 20_000);
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

async function main() {
  const id = await serial();
  if (!id) {
    console.log('No phone is connected.');
    return;
  }
  console.log('phone:', id, '| rounds:', ROUNDS);

  const writes = await socketWrite();
  console.log('\nThe relay, one write of a small frame to an open socket');
  console.log('  median :', median(writes).toFixed(4), 'ms');
  console.log('  fastest:', Math.min(...writes).toFixed(4), 'ms');
  console.log('  slowest:', Math.max(...writes).toFixed(4), 'ms');

  // The first shell call starts a process and warms the connection, so it is
  // not counted.
  await shellKey(3);
  const shells = [];
  for (let i = 0; i < ROUNDS; i++) shells.push(await shellKey(3));
  console.log('\nThe shell, one "adb shell input keyevent"');
  console.log('  median :', median(shells).toFixed(1), 'ms');
  console.log('  fastest:', Math.min(...shells).toFixed(1), 'ms');
  console.log('  slowest:', Math.max(...shells).toFixed(1), 'ms');

  console.log('\nThe relay is', Math.round(median(shells) / median(writes)), 'times faster');
}

main().catch((error) => { console.error(error.message); process.exit(1); });
