'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'src/main.cjs'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src/preload.cjs'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src/ui/renderer.js'), 'utf8');

// A pause is not a real hold on the picture: the engine cannot freeze a
// frame, so pausing stops the mirror and keeps the settings needed to start it
// again. These tests exist so that does not quietly turn into a lie — a row
// that says "paused" must be able to come back, and must not pretend a
// recording carried on across the gap.

const pause = main.slice(main.indexOf("handle('pause-session'"), main.indexOf("handle('resume-session'"));
const resume = main.slice(main.indexOf("handle('resume-session'"), main.indexOf("handle('pause-session'") > 0
  ? main.length : main.length);

test('pausing stops the mirror and keeps what is needed to start it again', () => {
  assert.match(pause, /pausedSessions\.set/, 'a pause must remember the session');
  assert.match(pause, /session\.mirror\?\.stop\(\)/, 'a pause must actually stop the mirror');
  assert.match(pause, /options: \{ \.\.\.session\.options \}/, 'a pause must keep the options');
  // Without this the engine would treat the exit as a dropped connection and
  // try to recover it, which would start a second mirror.
  assert.match(pause, /session\.stopping = true/, 'a pause must not look like a dropped connection');
});

test('resuming does not carry a recording or a capture across the gap', () => {
  // The file being written is finished when the mirror stops, so resuming
  // with the same setting would start a second file and the person would not
  // know the first had ended.
  assert.match(resume, /record: ''/, 'a resumed session must not silently start a new recording');
  assert.match(resume, /capture: undefined/, 'a resumed session must not silently restart a capture');
  assert.match(resume, /callCapture: undefined/, 'a resumed session must not silently restart a call capture');
  assert.match(resume, /goLive: false/, 'a resumed session must not silently go live again');
});

test('a resume that fails puts the session back rather than losing it', () => {
  assert.match(resume, /pausedSessions\.set\(id, paused\)/,
    'a failed resume must leave the row paused, not drop it');
});

test('stopping a paused session forgets it for good', () => {
  const stop = main.slice(main.indexOf("handle('stop'"), main.indexOf("handle('pause-session'"));
  assert.match(stop, /pausedSessions\.delete/, 'Stop on a paused row must forget it');
});

test('the paused sessions are published so the row survives a refresh', () => {
  assert.match(main, /paused: \[\.\.\.pausedSessions\.values\(\)\]/,
    'the page must be told about paused sessions or the row disappears');
});

test('the page offers pause on a live row and resume on a paused one', () => {
  assert.ok(preload.includes('pauseSession') && preload.includes('resumeSession'), 'the bridge is missing');
  assert.match(renderer, /data-pause-session/, 'a live row has no pause button');
  assert.match(renderer, /data-resume-session/, 'a paused row has no resume button');
  // A row that only says "paused" with no visible way back is a dead end.
  assert.match(renderer, /aria-label="Resume /, 'the resume button needs a label');
  assert.match(renderer, /aria-label="Pause /, 'the pause button needs a label');
});

test('the two icons are drawn, not typed', () => {
  // A letter would be read aloud as text and would not sit with the ×.
  assert.match(renderer, /class="pause-icon"/);
  assert.match(renderer, /class="play-icon"/);
  assert.ok(!/>II</.test(renderer), 'the pause control must not be the letters II');
});

test('a paused row says a recording was saved rather than implying it continues', () => {
  assert.match(renderer, /Paused · recording saved/,
    'a paused recording must say it ended, not look like it is still running');
});

test('pausing the only session does not take the card away with it', () => {
  // This is the bug that shipped: the card was hidden whenever nothing was
  // running, and a paused session is not running, so pausing the only mirror
  // removed the section holding the Resume button.
  const line = /\$\('active-mirrors'\)\.hidden = ([^;]+);/.exec(renderer);
  assert.ok(line, 'the visibility of the session card was not found');
  const condition = line[1];
  assert.match(condition, /paused/i,
    'the card must stay open while anything is paused, or the Resume button goes with it');
  // And it must still close when there is genuinely nothing to show.
  assert.match(condition, /state\.sessions\.length/);
});
