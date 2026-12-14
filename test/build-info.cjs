'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { buildInfo, buildLabel, commitOf } = require('../src/build-info.cjs');

test('the corner of the window shows the version of the app', () => {
  const info = buildInfo({ version: '2.1.4' });
  assert.equal(info.label, 'OmniCast 2.1.4');
});

test('a build without a version is still named', () => {
  const info = buildInfo({});
  assert.equal(info.label, 'OmniCast');
});

test('the version of the native client is shown next to the version of the app', () => {
  const info = buildInfo({ version: '2.1.4', engine: '5.0.1' });
  assert.equal(buildLabel(info), 'OmniCast 2.1.4 · 5.0.1');
});

test('a build without a native client shows only the app', () => {
  assert.equal(buildLabel(buildInfo({ version: '2.1.4' })), 'OmniCast 2.1.4');
});

test('a label without a build at all still names the app', () => {
  assert.equal(buildLabel({}), 'OmniCast');
});

test('the About card lists every part of the build', () => {
  const info = buildInfo({
    version: '2.1.4',
    engine: '5.0.1',
    electron: '31.0.0',
    chrome: '126.0.0',
    node: '20.15.0',
    platform: 'darwin',
    arch: 'arm64',
    commit: 'abc1234',
  });
  const names = info.lines.map(([name]) => name);
  assert.deepEqual(names, ['Version', 'Commit', 'Native client', 'Electron', 'Chromium', 'Node', 'Platform']);
  assert.deepEqual(info.lines[0], ['Version', '2.1.4']);
  assert.deepEqual(info.lines[1], ['Commit', 'abc1234']);
  assert.deepEqual(info.lines[2], ['Native client', '5.0.1']);
  assert.deepEqual(info.lines[6], ['Platform', 'darwin · arm64']);
});

test('a part that is not known says so instead of being left out', () => {
  const info = buildInfo({ version: '2.1.4' });
  assert.deepEqual(info.lines[1], ['Commit', 'not a development build']);
  assert.deepEqual(info.lines[2], ['Native client', 'not loaded']);
  assert.deepEqual(info.lines[3], ['Electron', 'unknown']);
  assert.deepEqual(info.lines[6], ['Platform', 'unknown']);
});

test('a part that is not known is still listed', () => {
  // The card must not change its height when a part is missing, so every part
  // keeps its row and says that it is not known.
  const info = buildInfo({ version: '2.1.4' });
  assert.equal(info.lines.length, 7);
});

test('the platform is shown without the chip when the chip is not known', () => {
  const info = buildInfo({ platform: 'linux' });
  assert.deepEqual(info.lines[6], ['Platform', 'linux']);
});

test('the commit of a build is the short form of the hash', () => {
  // The commit is what tells two builds apart, because a version only moves
  // when there is a release and several builds can carry the same one.
  const info = buildInfo({ version: '2.1.5', commit: '3d4a197' });
  assert.equal(info.commit, '3d4a197');
  assert.deepEqual(info.lines[1], ['Commit', '3d4a197']);
});

test('a build with no repository says so instead of showing nothing', () => {
  // The shipped app has no .git folder, so there is no commit to read.
  const info = buildInfo({ version: '2.1.5' });
  assert.equal(info.commit, '');
  assert.deepEqual(info.lines[1], ['Commit', 'not a development build']);
});

test('the commit of a folder that is not a repository is empty', () => {
  assert.equal(commitOf('/nonexistent-folder-for-the-test'), '');
});

test('the numbers are trimmed so a stray space does not show', () => {
  const info = buildInfo({ version: '  2.1.4  ', engine: ' 5.0.1 ' });
  assert.equal(info.label, 'OmniCast 2.1.4');
  assert.equal(info.engine, '5.0.1');
});

test('a number that is not a number does not break the build', () => {
  const info = buildInfo({ version: 12 });
  assert.equal(info.label, 'OmniCast 12');
});
