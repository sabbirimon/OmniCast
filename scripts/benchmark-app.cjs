'use strict';

// The benchmark of the whole app.
//
// The engine benchmark (scripts/benchmark-engine.cjs) answers "is the new
// mirror engine as quick as the one it replaces". This one answers the
// other question: "is the app around it still as quick as it was".
//
// A mirror is the easy part of OmniCast. The hard part is the app that
// lists the phone, draws the page, answers the taps and keeps the window
// alive while a video is running. Every release adds to that: a new page, a
// new panel, a new device query. The size of the app grows, and growth in
// the startup path is felt every single time the user opens it.
//
// What it measures:
//
//   start        the time from the process being started to the first frame
//                the user can see. This is the delay the user waits with an
//                empty screen.
//   ready        the time from the process being started to the page having
//                finished its first draw and the device list being on the
//                screen.
//   discover     the time the device list takes on its own. This is the ADB
//                round trip and the model lookup for every phone.
//   main         the CPU time and the memory of the main process after the
//                app has settled. A leak or a runaway poll shows up here.
//   renderer     the CPU time and the memory of the page. The page is what
//                the user touches, so a slow page is a slow app.
//   heap         the memory the main process has claimed from the system.
//                The page grows with every panel that is added.
//
// The runs are interleaved and every build is measured the same number of
// times, so a machine that gets busy or a phone that gets warmer cannot make
// one build look better than the other by accident.
//
// Usage:
//
//   node scripts/benchmark-app.cjs <build> [<build> ...]
//
// A build is a directory that holds the app: a "src" folder, a "package.json"
// and the Electron to run it with. The tree of the previous release can be
// made with:
//
//   git worktree add .cache/bench-prev <revision>
//
// The two builds are run against the same phone, over the same cable, with
// the same Electron, and the numbers are printed side by side.

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { killTree } = require('./kill-tree.cjs');

const root = path.resolve(__dirname, '..');

// The rounds of each measurement. Enough for the numbers to settle, few
// enough that the whole run takes a couple of minutes.
//
// The machine is busy at times, and a busy machine makes one run slow. The
// median of the rounds throws those out, and more rounds means more of
// them are thrown out.
const ROUNDS = 11;

// How long one run may take before it is given up on.
const RUN_TIMEOUT = 60_000;

// The Electron that runs both builds. It is the one the app is built
// against, so that the difference between the builds is the app and not the
// browser underneath it.
const ELECTRON = path.join(root, 'node_modules', '.bin', 'electron');

// The driver that runs inside the Electron. It opens the app's own page,
// waits for it to settle and reports what it measured.
const PROBE = path.join(__dirname, 'benchmark-app-probe.cjs');

/**
 * The Electron to run a build with.
 *
 * @param {string} build the directory of the build
 * @return {string} the path of the Electron
 */
function electronFor(build) {
  // A build may carry its own Electron, in the shape the packager leaves it.
  const own = path.join(build, 'node_modules', '.bin', 'electron');
  if (fs.existsSync(own)) return own;
  const packaged = path.join(build, 'OmniCast.app', 'Contents', 'MacOS', 'OmniCast');
  if (fs.existsSync(packaged)) return packaged;
  return ELECTRON;
}

/**
 * Run one build once and measure it.
 *
 * @param {string} build the directory of the build
 * @param {number} round which round this is
 * @return {Promise<object>} the measurements
 */
function runOnce(build, round) {
  return new Promise((resolve) => {
    const electron = electronFor(build);
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-bench-'));
    const out = path.join(userData, 'measure.json');
    const child = spawn(electron, [PROBE, build, out], {
      env: {
        ...process.env,
        OMNICAST_BENCH_USER_DATA: userData,
        ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.stdout.on('data', (chunk) => { stderr += chunk; });
    const timer = setTimeout(() => killTree(child), RUN_TIMEOUT);
    child.on('close', (code) => {
      clearTimeout(timer);
      killTree(child);
      let report = null;
      try { report = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* The run failed. */ }
      fs.rmSync(userData, { recursive: true, force: true });
      resolve({
        round,
        build,
        ok: Boolean(report) && code === 0 && report.ok !== false,
        code,
        stderr: stderr.split('\n').filter(Boolean).slice(-6).join(' | '),
        ...(report || {}),
      });
    });
  });
}

/**
 * The middle of a list of numbers.
 *
 * @param {number[]} numbers the numbers
 * @return {number} the middle one
 */
function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  if (!sorted.length) return 0;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * The spread of a list of numbers.
 *
 * @param {number[]} numbers the numbers
 * @return {number} the biggest minus the smallest
 */
function spread(numbers) {
  if (!numbers.length) return 0;
  return Math.max(...numbers) - Math.min(...numbers);
}

/**
 * A number with its unit, for the report.
 *
 * @param {number} value the number
 * @param {string} unit the unit
 * @return {string} the text
 */
function ms(value, unit = 'ms') {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(0) + ' ' + unit;
}

/**
 * A memory number, in megabytes.
 *
 * @param {number} value the number of bytes
 * @return {string} the text
 */
function mb(value) {
  if (!Number.isFinite(value)) return '—';
  return (value / 1024 / 1024).toFixed(1) + ' MB';
}

async function main() {
  let builds = process.argv.slice(2);
  if (!builds.length) {
    console.error('Usage: node scripts/benchmark-app.cjs <build> [<build> ...]');
    process.exit(1);
  }
  for (const build of builds) {
    if (!fs.existsSync(path.join(build, 'src', 'main.cjs'))) {
      console.error(build + ' does not hold an app: src/main.cjs is missing.');
      process.exit(1);
    }
  }
  // The builds are made absolute, so that the label of a build is the name
  // of the folder and not the whole path, and so that the probe can start
  // the app whatever the working directory is.
  builds = builds.map((build) => path.resolve(build));
  if (!fs.existsSync(ELECTRON)) {
    console.error('Electron is missing: run npm install first.');
    process.exit(1);
  }

  console.log('Measuring ' + builds.length + ' build(s), ' + ROUNDS + ' rounds each.');
  console.log('');

  // The runs are interleaved: round one of every build, then round two of
  // every build, and so on. A machine that gets busy for a moment hits
  // every build equally, instead of hitting the one that ran last.
  const results = new Map(builds.map((build) => [build, []]));
  for (let round = 1; round <= ROUNDS; round++) {
    for (const build of builds) {
      const result = await runOnce(build, round);
      results.get(build).push(result);
      const label = path.basename(build);
      if (!result.ok) {
        console.log('  round ' + round + '  ' + label.padEnd(14) + '  failed (' + (result.code ?? '?') + ')');
        if (result.error) console.log('      ' + result.error);
        if (result.stderr) console.log('      ' + result.stderr);
      } else {
        console.log('  round ' + round + '  ' + label.padEnd(14)
          + '  start ' + ms(result.start) + '  paint ' + ms(result.firstPaint)
          + '  discover ' + ms(result.discover)
          + '  steady ' + ms(result.discoverSteady)
          + '  cpu ' + ms(result.mainCpu, 'ms')
          + '  heap ' + mb(result.heapUsed));
      }
    }
  }

  // The report.
  console.log('');
  console.log('=== the app, measured ===');
  console.log('');

  const metrics = [
    ['start', 'Start to the window being up', (r) => r.start, ms],
    ['firstPaintFromStart', 'Start to the first paint', (r) => r.firstPaintFromStart, ms],
    ['loadFromStart', 'Start to the page loaded', (r) => r.loadFromStart, ms],
    ['domReady', 'The page ready', (r) => r.domReady, ms],
    ['discover', 'The device list, first time', (r) => r.discover, ms],
    ['discoverSteady', 'The device list, steady', (r) => r.discoverSteady, ms],
    ['mainCpu', 'Main process CPU', (r) => r.mainCpu, (v) => ms(v, 'ms')],
    ['mainMemory', 'Main process memory', (r) => r.mainMemory, mb],
    ['heapUsed', 'The page heap used', (r) => r.heapUsed, mb],
  ];

  const rows = [];
  for (const [key, label, pick, format] of metrics) {
    const row = { label, key, values: {} };
    for (const build of builds) {
      const numbers = results.get(build).filter((r) => r.ok).map(pick).filter(Number.isFinite);
      row.values[build] = {
        median: median(numbers),
        spread: spread(numbers),
        text: format(median(numbers)),
      };
    }
    rows.push(row);
  }

  const width = Math.max(...rows.map((r) => r.label.length));
  const columns = builds.map((b) => path.basename(b).length);
  let head = '  ' + 'Measure'.padEnd(width);
  builds.forEach((b, i) => { head += '  ' + path.basename(b).padStart(columns[i]); });
  console.log(head);
  console.log('  ' + '-'.repeat(head.length - 2));

  for (const row of rows) {
    let line = '  ' + row.label.padEnd(width);
    builds.forEach((b, i) => {
      const value = row.values[b];
      const extra = value.spread > 0 ? ' ±' + Math.round(value.spread) : '';
      line += '  ' + (value.text + extra).padStart(columns[i]);
    });
    console.log(line);
  }

  // The comparison. The first build is the base, and every other build is
  // compared with it, because that is the question: did the new build get
  // slower than the one it replaces.
  if (builds.length > 1) {
    const base = builds[0];
    console.log('');
    console.log('=== against ' + path.basename(base) + ' ===');
    console.log('');
    for (const build of builds.slice(1)) {
      console.log('  ' + path.basename(build));
      for (const row of rows) {
        const before = row.values[base].median;
        const after = row.values[build].median;
        if (!Number.isFinite(before) || !Number.isFinite(after) || before === 0) continue;
        const change = ((after - before) / before) * 100;
        const mark = Math.abs(change) < 3 ? 'the same' : (change > 0 ? 'slower' : 'faster');
        console.log('    ' + row.label.padEnd(width) + '  ' + (change > 0 ? '+' : '') + change.toFixed(1)
          + '%  ' + mark);
      }
    }
  }

  // The raw numbers are written next to the script, so that a run can be
  // compared with a later one without keeping the console output.
  const report = {
    rounds: ROUNDS,
    builds: builds.map((build) => ({
      build,
      runs: results.get(build).map((r) => ({
        round: r.round,
        ok: r.ok,
        start: r.start,
        ready: r.ready,
        firstPaint: r.firstPaint,
        firstPaintFromStart: r.firstPaintFromStart,
        loadFromStart: r.loadFromStart,
        domReady: r.domReady,
        discover: r.discover,
        discoverSteady: r.discoverSteady,
        mainCpu: r.mainCpu,
        rendererCpu: r.rendererCpu,
        mainMemory: r.mainMemory,
        rendererMemory: r.rendererMemory,
        heapUsed: r.heapUsed,
      })),
    })),
  };
  const file = path.join(root, '.cache', 'benchmark-app.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(report, null, 2));
  console.log('');
  console.log('The raw numbers are in ' + path.relative(root, file));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
