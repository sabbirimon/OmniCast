'use strict';

// The probe of the app benchmark.
//
// This runs inside the Electron of the build being measured. It starts the
// app's own main process with the remote debugging port open, and then
// measures the app from the outside.
//
// The app is not changed in any way to be measured. A change to the app
// would make the two builds differ in code as well as in size, and the
// numbers would then say more about the instrumentation than about the app.
// Everything here is read from the outside: the page is asked for its own
// timings through the debugging protocol, and the cost of the processes is
// read from the operating system.
//
// Usage:
//   electron scripts/benchmark-app-probe.cjs <build> <out-file>

const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { exitWith } = require('./electron-exit.cjs');
const cdp = require('./cdp.cjs');
const { killTree } = require('./kill-tree.cjs');

// The build is made absolute before it is used. The child is started with the
// build as its working directory, so a relative path would be looked up
// inside itself and the app would never start.
const build = process.argv[2] ? path.resolve(process.argv[2]) : '';
const out = process.argv[3];
const PORT = 9333 + (process.pid % 500);

if (!build || !out) {
  console.error('Usage: electron scripts/benchmark-app-probe.cjs <build> <out-file>');
  exitWith(1);
}

const started = Date.now();

/**
 * Write the report and leave.
 *
 * @param {object} values the measurements
 */
function report(values) {
  try { fs.writeFileSync(out, JSON.stringify(values)); } catch { /* The console still has it. */ }
  exitWith(0);
}

app.disableHardwareAcceleration();

/**
 * The CPU time and the memory of a process, read from the operating system.
 *
 * @param {number} pid the process
 * @return {object} the cost
 */
function costOf(pid) {
  try {
    // The times of the process are read with ps, which reports the CPU time
    // in minutes and seconds, and the memory in kilobytes.
    const out = execFileSync('/bin/ps', ['-o', 'time=,rss=', '-p', String(pid)], { encoding: 'utf8' });
    const line = out.trim();
    const rss = Number(line.split(/\s+/).at(-1)) * 1024;
    const parts = line.split(/\s+/)[0].split(':');
    const seconds = Number(parts[parts.length - 1]) + (parts.length > 1 ? Number(parts[parts.length - 2]) * 60 : 0);
    return { cpu: Math.round(seconds * 1000), memory: rss };
  } catch {
    return { cpu: 0, memory: 0 };
  }
}

// The app is started as a child, so that the cost of the app can be read
// from the operating system and not from this process.
//
// Each run gets its own settings folder. The app refuses to start when
// another copy holds the single instance lock, and the installed app is
// often running, so the folder has to be its own. A fresh folder also means
// that no run inherits the cache of the one before it, which would make the
// later runs look quicker than the first.
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-bench-data-'));

const child = spawn(process.execPath, [
  path.join(build, 'src', 'main.cjs'),
  '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + userData,
  '--no-sandbox',
], {
  cwd: build,
  env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let log = '';
child.stdout.on('data', (chunk) => { log += chunk; });
child.stderr.on('data', (chunk) => { log += chunk; });

(async () => {
  const measures = {};
  try {
    const page = await cdp.waitForPage(PORT, 25_000);
    // The window is on the screen at this point, which is the first frame
    // the user sees.
    measures.start = Date.now() - started;

    const ws = await cdp.connect(page.webSocketDebuggerUrl);
    const client = cdp.client(ws);
    await client.send('Runtime.enable');

    // The page's own timings, measured by the page itself.
    //
    // The paint entry only exists once the page has painted, and the page
    // is still painting when the debugging connection opens. The timings
    // are read when they are there, so that the number is the real paint
    // and not a missing entry.
    const painted = JSON.parse(await client.evaluate(`(async () => {
      const deadline = performance.now() + 8000;
      for (;;) {
        const paints = performance.getEntriesByType('paint');
        const navigation = performance.getEntriesByType('navigation')[0];
        if (paints.length && navigation && navigation.loadEventEnd) break;
        if (performance.now() > deadline) break;
        await new Promise(done => setTimeout(done, 25));
      }
      const paints = performance.getEntriesByType('paint');
      const navigation = performance.getEntriesByType('navigation')[0] || {};
      return JSON.stringify({
        fcp: (paints.find(e => e.name === 'first-contentful-paint') || paints[0] || {}).startTime,
        domReady: navigation.domContentLoadedEventEnd,
        load: navigation.loadEventEnd,
      });
    })()`, true) || '{}');
    measures.firstPaint = painted.fcp ? Math.round(painted.fcp) : undefined;
    measures.domReady = painted.domReady ? Math.round(painted.domReady) : undefined;
    measures.load = painted.load ? Math.round(painted.load) : undefined;
    // The page's own timings count from the page's navigation, which is
    // later than the process being started. The time the user waits is the
    // sum of the two, so that is what is measured as well.
    if (painted.fcp) measures.firstPaintFromStart = measures.start + Math.round(painted.fcp);
    if (painted.load) measures.loadFromStart = measures.start + Math.round(painted.load);

    // The device list. The page asks the app for the state, exactly as it
    // does when it opens, and the time it takes is measured.
    const discovery = JSON.parse(await client.evaluate(`(async () => {
      const t0 = performance.now();
      const state = await window.omni.state();
      return JSON.stringify({ ms: Math.round(performance.now() - t0), phones: (state?.result?.phones || []).length });
    })()`, true) || '{}');
    measures.discover = discovery.ms;
    measures.phones = discovery.phones;

    // The app is asked to answer the state again, a few times, so that the
    // steady cost is seen and not only the first one.
    const steady = JSON.parse(await client.evaluate(`(async () => {
      const samples = [];
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now();
        await window.omni.state();
        samples.push(Math.round(performance.now() - t0));
      }
      samples.sort((a, b) => a - b);
      return JSON.stringify({ median: samples[2], samples });
    })()`, true) || '{}');
    measures.discoverSteady = steady.median;

    // The cost of the processes, once the app has settled.
    const mainCost = costOf(child.pid);
    measures.mainCpu = mainCost.cpu;
    measures.mainMemory = mainCost.memory;

    // What the page itself costs.
    const heap = JSON.parse(await client.evaluate(`JSON.stringify({
      used: performance.memory ? performance.memory.usedJSHeapSize : null,
      total: performance.memory ? performance.memory.totalJSHeapSize : null,
    })`) || '{}');
    measures.heapUsed = heap.used;
    measures.heapTotal = heap.total;
    measures.rendererMemory = heap.total;

    ws.close();
  } catch (error) {
    measures.error = error.message;
    measures.log = log.split('\n').filter(Boolean).slice(-6).join(' | ');
  }
  if (child && !child.killed) killTree(child);
  setTimeout(() => report({ ok: !measures.error, ...measures }), 400);
})();
