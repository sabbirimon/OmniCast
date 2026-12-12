'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const root = path.resolve(__dirname, '..');

// The app benchmark measures the app from the outside, over the debugging
// protocol, so that the app itself is not changed to be measured. These
// tests are about the harness: they are what stop a broken harness from
// reporting numbers that mean nothing.

test('the probe makes the build absolute, because the build is the working directory', () => {
  // The child is started with the build as its working directory, so a
  // relative path would be looked up inside itself and the app would never
  // start. The probe has to resolve the path before it uses it.
  const probe = fs.readFileSync(path.join(root, 'scripts', 'benchmark-app-probe.cjs'), 'utf8');
  assert.ok(
    /path\.resolve\(\s*process\.argv\[2\]\s*\)/.test(probe),
    'the probe does not make the build path absolute.',
  );
});

test('the runner makes the builds absolute too', () => {
  const runner = fs.readFileSync(path.join(root, 'scripts', 'benchmark-app.cjs'), 'utf8');
  assert.ok(
    /builds\s*=\s*builds\.map\(\(build\)\s*=>\s*path\.resolve\(build\)\)/.test(runner),
    'the runner does not make the build paths absolute.',
  );
});

test('the runner refuses a folder that does not hold an app', () => {
  const runner = fs.readFileSync(path.join(root, 'scripts', 'benchmark-app.cjs'), 'utf8');
  assert.ok(
    runner.includes("path.join(build, 'src', 'main.cjs')"),
    'the runner does not check that the build holds an app.',
  );
});

test('the probe waits for the paint before it reads it', () => {
  // The paint entry does not exist until the page has painted, and the page
  // is still painting when the debugging connection opens. Reading it too
  // early gives a missing entry, which reads as zero.
  const probe = fs.readFileSync(path.join(root, 'scripts', 'benchmark-app-probe.cjs'), 'utf8');
  assert.ok(probe.includes('getEntriesByType(\'paint\')'), 'the paint is never read.');
  assert.ok(probe.includes('deadline'), 'the probe does not wait for the paint.');
});

test('the probe reports the failure when the page does not come up', () => {
  const probe = fs.readFileSync(path.join(root, 'scripts', 'benchmark-app-probe.cjs'), 'utf8');
  assert.ok(probe.includes('measures.error = error.message'), 'the failure is not reported.');
  assert.ok(probe.includes('ok: !measures.error'), 'the report does not carry the result.');
});

test('the runs are interleaved, so a busy machine hits every build the same', () => {
  const runner = fs.readFileSync(path.join(root, 'scripts', 'benchmark-app.cjs'), 'utf8');
  const loop = runner.match(/for \(let round[^}]*\{[\s\S]*?for \(const build of builds\)[\s\S]*?\n {4}\}/);
  assert.ok(loop, 'the rounds do not loop over the builds inside the round.');
});

test('the client of the debugging protocol needs nothing that is not built in', () => {
  // The app has no runtime dependencies, and the benchmark keeps that rule:
  // the WebSocket is the one Node has had for years.
  const client = fs.readFileSync(path.join(root, 'scripts', 'cdp.cjs'), 'utf8');
  assert.ok(client.includes('new WebSocket('), 'the client does not use the built-in WebSocket.');
  assert.ok(!client.includes("require('ws')"), 'the client pulls in a package.');
  assert.ok(!client.includes("require('electron')"), 'the client needs Electron, and it does not.');
});

test('the client is a module of its own, so the probe and the engine can share it', () => {
  const client = path.join(root, 'scripts', 'cdp.cjs');
  assert.ok(fs.existsSync(client), 'the client is missing.');
  const loaded = require(client);
  for (const name of ['client', 'connect', 'getJson', 'targets', 'waitForPage']) {
    assert.equal(typeof loaded[name], 'function', name + ' is not there.');
  }
});

test('the raw numbers are written where a later run can find them', () => {
  const runner = fs.readFileSync(path.join(root, 'scripts', 'benchmark-app.cjs'), 'utf8');
  assert.ok(runner.includes("'.cache', 'benchmark-app.json'"), 'the raw numbers are not saved.');
});

test('the engine benchmark and the app benchmark are two different questions', () => {
  const engine = path.join(root, 'scripts', 'benchmark-engine.cjs');
  assert.ok(fs.existsSync(engine), 'the engine benchmark is missing.');
  const engineText = fs.readFileSync(engine, 'utf8');
  assert.ok(!engineText.includes('benchmark-app'), 'the engine benchmark measures the app.');
});

test('the engine benchmark finds the first picture on every kind of decoder', () => {
  // The engine prints "Texture: 326x720" when the software decoder is used,
  // and "Texture (VideoToolbox): 326x720" when the hardware one is. Every
  // hardware decoder puts its own name between the word and the colon.
  //
  // A Mac always uses the hardware decoder, so a marker that looks for
  // "Texture:" never matches there, and the time to the first picture — the
  // number the person actually waits for — goes unmeasured on every machine
  // that matters.
  const source = fs.readFileSync(path.join(root, 'scripts', 'benchmark-engine.cjs'), 'utf8');
  const match = /const TEXTURE\s*=\s*(\/.*\/[a-z]*);/.exec(source);
  assert.ok(match, 'The engine benchmark has no marker for the first picture.');
  const marker = new RegExp(match[1].slice(1, -1));

  for (const line of [
    'INFO: Texture: 326x720',
    'INFO: Texture (VideoToolbox): 326x720',
    'INFO: Texture (VA-API): 1920x1080',
    'INFO: Texture (D3D11VA): 800x600',
  ]) {
    assert.ok(marker.test(line), 'The marker does not match the line ' + line);
  }
  for (const line of [
    'INFO: Renderer: metal',
    'INFO: Video decoding: videotoolbox',
    'INFO: Device: [HONOR] HONOR AAP-AN00 (Android 17)',
  ]) {
    assert.ok(!marker.test(line), 'The marker matches the wrong line: ' + line);
  }
});
