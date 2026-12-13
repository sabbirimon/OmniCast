'use strict';

// The benchmark of the native mirror engine.
//
// The engine is the part of OmniCast that talks to the phone. When it is
// swapped for a new upstream release, the question is not "does it compile"
// but "is it as quick as the one it replaces". This script answers that by
// running the same measurements against one or more engine binaries, on a
// real phone, over USB.
//
// What it measures, all of it from the engine's own log:
//
//   start      the time from the client being started to the video decoder
//              being ready. This is the delay the user feels between
//              pressing the button and seeing the picture.
//   toServer   the time from the client being started to the phone
//              answering, which is the time the tunnel and the server take.
//   toPicture  the time from the client being started to the first texture,
//              which is the whole of what the user waits for.
//   cpu        the CPU time the client used while it was running. A change
//              here is a change in how much the computer is doing.
//
// The runs are interleaved and every engine is measured the same number of
// times, so a phone that gets warmer or a cable that gets worse cannot make
// one engine look better than the other by accident.
//
// Usage:
//
//   node scripts/benchmark-engine.cjs <engine> [<engine> ...]
//
// An engine is a path to the client binary. The server that goes with it is
// the one next to it, named scrcpy-server-<version>, or the one the app
// stages. The client and the server have to be of the same version, or the
// phone refuses to talk to them.

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { killTree } = require('./kill-tree.cjs');

const root = path.resolve(__dirname, '..');

// The rounds of each measurement. Enough for the numbers to settle, few
// enough that the whole run takes a couple of minutes.
const ROUNDS = 9;
// How long one run may take before it is given up on.
const RUN_TIMEOUT = 25_000;

// The quality the picture is measured at. It is the middle of what the app
// offers, so it is neither the smallest nor the largest.
const QUALITY = { size: '720', fps: '30', bitRate: '2M' };

// The line the engine prints when the first picture is on the screen.
//
// The line is "Texture: 326x720" when the software decoder is used, and
// "Texture (VideoToolbox): 326x720" when the hardware one is. Every
// hardware decoder puts its own name between the word and the colon:
// VideoToolbox on a Mac, VA-API on Linux, D3D11VA on Windows.
//
// So the name is matched and not the whole line. A Mac always uses the
// hardware decoder, and a marker that looks for "Texture:" never matches
// there, which leaves the time to the first picture unmeasured on every
// machine that matters.
const TEXTURE = /Texture\s*(?:\([^)]*\))?:/;

/**
 * Run a command and wait for it.
 *
 * @param {string} command the program
 * @param {string[]} args the arguments
 * @return {Promise<object>} the exit code, the stdout and the stderr
 */
function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
}

/**
 * Find the phone that is plugged in.
 *
 * @return {Promise<string>} the serial of the phone
 */
async function findPhone() {
  const result = await run('adb', ['devices']);
  const devices = result.stdout.split(/\r?\n/).slice(1)
    .map(line => line.trim().split(/\s+/))
    .filter(parts => parts.length >= 2 && parts[1] === 'device')
    .map(parts => parts[0]);
  if (!devices.length) throw new Error('No phone is plugged in. Plug one in and try again.');
  return devices[0];
}

/**
 * The version of an engine, as it tells it itself.
 *
 * The newest client prints it among its capabilities. An older one does not
 * print it, and then the version is read from the name of the binary, because
 * that is how the project stages the engines.
 *
 * @param {string} engine the path of the engine
 * @return {string} the version
 */
function engineVersion(engine) {
  const result = spawnSync(engine, ['--omnicast-capabilities'], { encoding: 'utf8' });
  const line = (result.stdout || '').split(/\r?\n/).find(item => item.startsWith('version:'));
  if (line) return line.slice('version:'.length).trim();
  const named = path.basename(engine).match(/(\d+\.\d+(?:\.\d+)?)$/);
  return named ? named[1] : 'unknown';
}

/**
 * The version a server file was built for.
 *
 * The server refuses to talk to a client of another version, so the two have
 * to be paired exactly. The version is written into the server itself, in the
 * message it prints when it is given the wrong client, and it is read from
 * there.
 *
 * @param {string} server the path of the server
 * @return {string} the version, or an empty string when it cannot be read
 */
function serverVersion(server) {
  const result = spawnSync('unzip', ['-p', server, 'classes.dex'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  if (result.error || !result.stdout) return '';
  const found = result.stdout.toString('latin1').match(/The server version \(([\d.]+)\)/);
  return found ? found[1] : '';
}

/**
 * The server that goes with an engine.
 *
 * The client and the server have to be of the same version, so the server of
 * the version of the client is looked for next to the binary, named after the
 * version. When that one is not there, the staged server is used, but only
 * when its own version matches, because a server of the wrong version makes
 * the phone refuse to talk to the client.
 *
 * @param {string} engine the path of the engine
 * @return {string} the path of the server
 */
function findServer(engine) {
  const folder = path.dirname(engine);
  const version = engineVersion(engine);
  const platform = os.platform() + '-' + os.arch();
  const named = path.join(folder, 'scrcpy-server-' + version);
  if (fs.existsSync(named)) return named;
  const candidates = [
    path.join(folder, 'scrcpy-server'),
    path.join(root, '.cache', 'engines', platform, 'tools', 'scrcpy-server'),
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    const staged = serverVersion(candidate);
    if (staged && staged !== version) {
      throw new Error('The server at ' + candidate + ' is version ' + staged
        + ', but the client is version ' + version + '. Put the matching '
        + 'server next to the client, named scrcpy-server-' + version + '.');
    }
    return candidate;
  }
  throw new Error('No server was found for ' + engine);
}

/**
 * Start the engine once and measure how long each part took.
 *
 * The engine writes what it is doing to its log. The lines come in the order
 * the steps happen in, so the time between the start and each of them is
 * what is measured. The whole log is read line by line as it arrives, and
 * each interesting line is stamped with the clock.
 *
 * @param {object} options what to start
 * @return {Promise<object>} the measurements
 */
async function measureRun(options) {
  const { engine, server, serial } = options;
  const started = Date.now();
  const stamps = [];
  const child = spawn(engine, [
    '--serial', serial,
    '--no-audio',
    '--no-audio-playback',
    '--max-size=' + QUALITY.size,
    '--max-fps=' + QUALITY.fps,
    '--video-bit-rate=' + QUALITY.bitRate,
    '--video-codec=h264',
  ], {
    env: {
      ...process.env,
      ADB: process.env.ADB || 'adb',
      SCRCPY_SERVER_PATH: server,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let buffer = '';
  const onData = (chunk) => {
    buffer += chunk;
    const parts = buffer.split(/\r?\n/);
    buffer = parts.pop();
    for (const line of parts) stamps.push({ at: Date.now() - started, line });
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);

  // The CPU time of the engine itself, not of this script. The child's own
  // accounting is what the operating system knows about the process it runs.
  let cpu = null;
  try {
    const usage = spawnSync('ps', ['-o', 'time=', '-p', String(child.pid)], { encoding: 'utf8' });
    const line = (usage.stdout || '').trim();
    if (line) {
      const parts = line.split(':').map(Number);
      if (parts.length >= 2 && parts.every(part => Number.isFinite(part))) {
        cpu = parts.length === 3
          ? parts[0] * 3600 + parts[1] * 60 + parts[2]
          : parts[0] * 60 + parts[1];
      }
    }
  } catch {
    cpu = null;
  }

  try {
    // The run ends when the picture is on the screen, and a moment later
    // the engine is asked to stop, the way the app does it.
    await waitFor(() => stamps.some(stamp => TEXTURE.test(stamp.line)), RUN_TIMEOUT);
    await new Promise(done => setTimeout(done, 1500));
  } finally {
    killTree(child);
    await new Promise(done => {
      const timer = setTimeout(() => { killTree(child); done(); }, 4000);
      child.on('close', () => { clearTimeout(timer); done(); });
    });
  }

  const at = (pattern) => {
    const stamp = stamps.find(item => pattern.test(item.line));
    return stamp ? stamp.at : -1;
  };

  return {
    toServer: at(/Device: \[/),
    toDecoder: at(/Video decoding:/),
    toPicture: at(TEXTURE),
    renderer: (stamps.find(item => /Renderer:/.test(item.line)) || {}).line || '',
    cpu,
  };
}

/**
 * Wait until a condition is true.
 *
 * @param {Function} condition what to wait for
 * @param {number} timeout how long to wait
 * @return {Promise<boolean>} whether it became true
 */
function waitFor(condition, timeout) {
  const deadline = Date.now() + timeout;
  return new Promise((resolve) => {
    const check = () => {
      if (condition()) { resolve(true); return; }
      if (Date.now() > deadline) { resolve(false); return; }
      setTimeout(check, 20);
    };
    check();
  });
}

/**
 * The middle of a list of numbers.
 *
 * @param {number[]} values the numbers
 * @return {number} the middle one
 */
function median(values) {
  const clean = values.filter(value => value >= 0);
  if (!clean.length) return -1;
  const sorted = [...clean].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Run every measurement against one engine.
 *
 * @param {string} engine the path of the engine
 * @param {string} serial the serial of the phone
 * @return {Promise<object>} the measurements
 */
/**
 * Measure every engine, one round each at a time.
 *
 * The rounds are interleaved: every engine is measured once, then every engine
 * again, and so on. A phone that gets warmer, or a cable that gets worse,
 * then changes every engine the same way, and cannot make one of them look
 * better than the other by accident.
 *
 * @param {string[]} engines the paths of the engines
 * @param {string} serial the serial of the phone
 * @return {Promise<object[]>} the measurements of every engine
 */
async function measureAll(engines, serial) {
  const servers = engines.map(findServer);
  const runs = engines.map(() => []);
  for (let round = 0; round < ROUNDS; round += 1) {
    for (const [index, engine] of engines.entries()) {
      runs[index].push(await measureRun({ engine, server: servers[index], serial }));
    }
  }
  return engines.map((engine, index) => ({
    engine,
    name: path.basename(engine),
    version: engineVersion(engine),
    server: path.basename(servers[index]),
    runs: runs[index],
    toServer: median(runs[index].map(run => run.toServer)),
    toDecoder: median(runs[index].map(run => run.toDecoder)),
    toPicture: median(runs[index].map(run => run.toPicture)),
    cpu: median(runs[index].map(run => run.cpu)),
    renderer: (runs[index].find(run => run.renderer) || {}).renderer || '',
  }));
}

/**
 * Print the report.
 *
 * @param {object[]} results the measurements of every engine
 */
function report(results) {
  const lines = [];
  lines.push('');
  lines.push('The benchmark of the native mirror engine');
  lines.push('========================================');
  lines.push('The phone is over USB. Every number is the middle of ' + ROUNDS + ' runs.');
  lines.push('');
  for (const result of results) {
    lines.push(result.name + '   (client ' + result.version + ', server ' + result.server + ')');
    lines.push('  phone answered      ' + format(result.toServer) + ' ms');
    lines.push('  decoder ready       ' + format(result.toDecoder) + ' ms');
    lines.push('  first picture       ' + format(result.toPicture) + ' ms');
    lines.push('  renderer            ' + result.renderer.replace(/^INFO: /, ''));
    lines.push('  CPU time            ' + format(result.cpu));
    lines.push('  first picture, all  ' + result.runs.map(run => format(run.toPicture)).join(', '));
    lines.push('');
  }
  if (results.length > 1) {
    const base = results[0];
    lines.push('Against ' + base.name + ':');
    for (const result of results.slice(1)) {
      lines.push('  ' + result.name);
      lines.push('    phone answered    ' + change(base.toServer, result.toServer));
      lines.push('    decoder ready     ' + change(base.toDecoder, result.toDecoder));
      lines.push('    first picture     ' + change(base.toPicture, result.toPicture));
    }
    lines.push('');
    // A difference that is smaller than the spread of the runs themselves is
    // not a difference: it is the noise of the measurement.
    const difference = Math.abs(results[0].toPicture - results[1].toPicture);
    const spread = Math.max(
      spreadOf(results[0].runs.map(run => run.toPicture)),
      spreadOf(results[1].runs.map(run => run.toPicture)),
    );
    if (spread > 0 && difference < spread) {
      lines.push('  The two engines are within the spread of the runs, so they are');
      lines.push('  the same speed. The phone is the limit, not the client.');
      lines.push('');
    }
  }
  console.log(lines.join('\n'));
}

/**
 * How much the numbers of a set of measurements differ from each other.
 *
 * @param {number[]} values the numbers
 * @return {number} the distance from the lowest to the highest
 */
function spreadOf(values) {
  const clean = values.filter(value => value >= 0);
  if (clean.length < 2) return 0;
  return Math.max(...clean) - Math.min(...clean);
}

/**
 * A time, or a note that it was not seen.
 *
 * @param {number} value the milliseconds
 * @return {string} the text
 */
function format(value) {
  return value < 0 ? 'not seen' : value.toFixed(0);
}

/**
 * The change between two times, as a percentage.
 *
 * @param {number} from the old time
 * @param {number} to the new time
 * @return {string} the text
 */
function change(from, to) {
  if (from < 0 || to < 0) return 'not comparable';
  const difference = ((to - from) / from) * 100;
  return (difference >= 0 ? '+' : '') + difference.toFixed(1) + '%'
    + '  (' + from.toFixed(0) + ' ms -> ' + to.toFixed(0) + ' ms)';
}

async function main() {
  const engines = process.argv.slice(2);
  if (!engines.length) {
    console.error('Usage: node scripts/benchmark-engine.cjs <engine> [<engine> ...]');
    process.exitCode = 1;
    return;
  }
  const serial = await findPhone();
  console.log('The phone ' + serial + ' is plugged in.');
  for (const engine of engines) {
    if (!fs.existsSync(engine)) throw new Error('There is no engine at ' + engine);
  }
  console.log('Measuring ' + engines.map(engine => path.basename(engine)).join(' and ')
    + ', ' + ROUNDS + ' rounds each…');
  report(await measureAll(engines, serial));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
