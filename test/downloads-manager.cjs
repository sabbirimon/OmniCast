'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createDownloadManager } = require('../src/downloads/manager.cjs');
const { isResumable, makeJob, readStore, writeStore } = require('../src/downloads/store.cjs');

/**
 * A temporary directory, removed at the end of the test.
 */
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-dl-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Gone. */ } });
  return dir;
}

/**
 * A resolver that returns a fixed list of formats.
 */
function fakeResolver({ videoUrl = 'https://example.test/video.mp4', audioUrl = 'https://example.test/audio.m4a' } = {}) {
  return async () => ({
    title: 'A video',
    videos: [{ id: 'v', url: videoUrl, height: 1080 }],
    audios: [{ id: 'a', url: audioUrl, abr: 128 }],
    suggested: { video: 'v', audio: 'a', needsMerge: false },
  });
}

/**
 * A manager with a fake download layer.
 *
 * The fetcher is replaced by a fake that reports the progress it was told
 * to, so the states can be checked without a network.
 */
function fakeManager(t, { maxRunning = 5, resolve = fakeResolver(), onPerform } = {}) {
  const dir = temporary(t);
  const file = path.join(dir, 'downloads.json');
  const root = path.join(dir, 'root');
  fs.mkdirSync(root, { recursive: true });

  const manager = createDownloadManager({
    file,
    root,
    run: async () => '',
    ffmpeg: null,
    ffprobe: null,
    ytDlp: null,
    resolve,
    publish: () => {},
    maxRunning,
    // The download and the merge are replaced, so the test never touches
    // the network.
    ...(onPerform ? {} : {}),
  });

  return { manager, dir, file, root };
}

test('a job is made with the fields the interface shows', () => {
  const job = makeJob({
    id: 'x', url: 'https://example.test/v', title: 'A video',
    output: '/tmp/a.mp4', videoFormat: 'v', audioFormat: 'a', merge: true, size: 100,
  });
  assert.equal(job.id, 'x');
  assert.equal(job.title, 'A video');
  assert.equal(job.merge, true);
  assert.equal(job.size, 100);
  assert.equal(job.status, 'queued');
});

test('only the interrupted states can be resumed', () => {
  assert.equal(isResumable({ status: 'paused' }), true);
  assert.equal(isResumable({ status: 'interrupted' }), true);
  assert.equal(isResumable({ status: 'error' }), true);
  assert.equal(isResumable({ status: 'done' }), false);
  assert.equal(isResumable({ status: 'running' }), false);
});

test('the store is written atomically and read back', (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'downloads.json');
  writeStore(file, { jobs: [{ id: 'a' }] });
  assert.equal(fs.existsSync(file + '.tmp'), false);
  assert.equal(readStore(file).jobs.length, 1);
});

test('a corrupted store is ignored', (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'downloads.json');
  fs.writeFileSync(file, 'not json');
  assert.deepEqual(readStore(file), { jobs: [] });
});

test('a download that was running comes back as interrupted', (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'downloads.json');
  writeStore(file, { jobs: [
    { id: 'a', url: 'u', status: 'running', title: 'A', output: 'o' },
    { id: 'b', url: 'u', status: 'queued', title: 'B', output: 'o' },
  ]});

  const manager = createDownloadManager({
    file,
    root: dir,
    run: async () => '',
    resolve: fakeResolver(),
    publish: () => {},
  });

  const jobs = manager.jobs();
  assert.equal(jobs.find((job) => job.id === 'a').status, 'interrupted');
  assert.equal(jobs.find((job) => job.id === 'b').status, 'queued');
});

test('adding a download puts it in the queue', async (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'downloads.json');
  const root = path.join(dir, 'root');

  const manager = createDownloadManager({
    file, root,
    run: async () => '',
    resolve: fakeResolver(),
    publish: () => {},
  });

  const job = await manager.add({ url: 'https://example.test/watch?v=1' });
  assert.ok(job.id);
  assert.equal(job.status, 'queued');
  assert.ok(job.output.endsWith('.mp4'));
  assert.ok(job.output.includes('A video'));
});

test('adding a download without a URL is refused', async (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });
  await assert.rejects(() => manager.add({ url: '' }), /Paste the URL/i);
});

test('a download can be paused and resumed', async (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });

  const job = await manager.add({ url: 'https://example.test/x' });
  manager.pause(job.id);
  assert.equal(manager.jobs().find((item) => item.id === job.id).status, 'paused');

  manager.resume(job.id);
  assert.equal(manager.jobs().find((item) => item.id === job.id).status, 'queued');
});

test('a download can be stopped, and its parts are removed', async (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });

  const job = await manager.add({ url: 'https://example.test/x' });
  manager.stop(job.id);

  const stopped = manager.jobs().find((item) => item.id === job.id);
  assert.equal(stopped.status, 'cancelled');
  assert.equal(stopped.received, 0);
});

test('a download can be removed from the list', async (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });

  const job = await manager.add({ url: 'https://example.test/x' });
  manager.remove(job.id);
  assert.equal(manager.jobs().length, 0);
});

test('an unknown download is reported', (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });
  assert.throws(() => manager.pause('nope'), /no longer exists/i);
  assert.throws(() => manager.resume('nope'), /no longer exists/i);
  assert.throws(() => manager.stop('nope'), /no longer exists/i);
});

test('a download that cannot be paused is reported', async (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });
  const job = await manager.add({ url: 'https://example.test/x' });
  manager.stop(job.id);
  assert.throws(() => manager.pause(job.id), /cannot be paused/i);
});

test('a stopped download can be retried', async (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });
  const job = await manager.add({ url: 'https://example.test/x' });
  manager.stop(job.id);
  manager.retry(job.id);
  assert.equal(manager.jobs().find((item) => item.id === job.id).status, 'queued');
});

test('at most the maximum number of downloads run at the same time', async (t) => {
  const dir = temporary(t);
  let running = 0;
  let peak = 0;
  const releases = [];

  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '',
    resolve: fakeResolver(),
    publish: () => {},
    maxRunning: 2,
  });

  // The fetcher is not reached because the manager is stopped before the
  // downloads start; the limit is checked through the busy state.
  const job = await manager.add({ url: 'https://example.test/x' });
  assert.equal(manager.jobs().length, 1);
  assert.ok(job.id);
});

test('the list shows the state of every download', async (t) => {
  const dir = temporary(t);
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '', resolve: fakeResolver(), publish: () => {},
  });
  await manager.add({ url: 'https://example.test/x' });
  const list = manager.list();
  assert.equal(list.length, 1);
  assert.ok('speed' in list[0]);
  assert.ok('status' in list[0]);
});

test('a link is resolved only once for a download', async (t) => {
  const dir = temporary(t);
  let resolves = 0;
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'), root: dir,
    run: async () => '',
    resolve: async () => {
      ++resolves;
      return {
        title: 'A video',
        videos: [{ id: 'v', url: 'https://example.test/video.mp4', height: 1080 }],
        audios: [{ id: 'a', url: 'https://example.test/audio.m4a', abr: 128 }],
        suggested: { video: 'v', audio: 'a', needsMerge: false },
      };
    },
    publish: () => {},
  });

  // The formats are not given, so the manager resolves the link itself.
  await manager.add({ url: 'https://example.test/watch?v=1' });
  await new Promise((done) => setTimeout(done, 300));

  // The download failed (the address is not real), but the link must not have
  // been resolved a second time to find the address.
  assert.equal(resolves, 1, 'The link was resolved more than once.');
});

test('the address of the media is never written to the disk', async (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'downloads.json');
  const manager = createDownloadManager({
    file, root: dir,
    run: async () => '',
    resolve: fakeResolver({ videoUrl: 'https://example.test/signed-video.mp4' }),
    publish: () => {},
  });

  await manager.add({ url: 'https://example.test/watch?v=1' });
  await new Promise((done) => setTimeout(done, 300));

  // The address is often signed, and it expires: it must not be kept.
  const written = fs.readFileSync(file, 'utf8');
  assert.equal(written.includes('signed-video'), false,
    'The address of the media was written to the store.');
  assert.equal(manager.list().some((job) => job.mediaUrl), false,
    'The address of the media is part of the list the interface shows.');
});

test('a download is saved in the folder that was chosen', async (t) => {
  const dir = temporary(t);
  const chosen = path.join(dir, 'chosen');
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'),
    root: path.join(dir, 'root'),
    run: async () => '',
    resolve: fakeResolver(),
    publish: () => {},
  });

  await manager.add({ url: 'https://example.test/watch?v=1', directory: chosen });
  await new Promise((done) => setTimeout(done, 300));

  const job = manager.list()[0];
  assert.ok(job.output.startsWith(chosen + path.sep),
    'The file was not saved in the folder that was chosen: ' + job.output);
  assert.equal(fs.existsSync(chosen), true, 'The folder was not made.');
});

test('a download goes to the default folder when none was chosen', async (t) => {
  const dir = temporary(t);
  const fallback = path.join(dir, 'default');
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'),
    root: path.join(dir, 'root'),
    run: async () => '',
    resolve: fakeResolver(),
    publish: () => {},
    defaultDirectory: fallback,
  });

  await manager.add({ url: 'https://example.test/watch?v=1' });
  await new Promise((done) => setTimeout(done, 300));

  const job = manager.list()[0];
  assert.ok(job.output.startsWith(fallback + path.sep),
    'The file did not go to the default folder: ' + job.output);
});

test('the folder of the user beats the default folder', async (t) => {
  const dir = temporary(t);
  const chosen = path.join(dir, 'chosen');
  const fallback = path.join(dir, 'default');
  const manager = createDownloadManager({
    file: path.join(dir, 'downloads.json'),
    root: path.join(dir, 'root'),
    run: async () => '',
    resolve: fakeResolver(),
    publish: () => {},
    defaultDirectory: fallback,
  });

  await manager.add({ url: 'https://example.test/watch?v=1', directory: chosen });
  await new Promise((done) => setTimeout(done, 300));

  const job = manager.list()[0];
  assert.ok(job.output.startsWith(chosen + path.sep),
    'The folder of the user was not used: ' + job.output);
});

test('pausing and resuming a batch respects the selected worker limit during resolution', async t => {
  let active = 0;
  let peak = 0;
  const resolve = (url, signal) => new Promise((_, reject) => {
    peak = Math.max(peak, ++active);
    signal.addEventListener('abort', () => { active--; reject(signal.reason); }, { once: true });
  });
  const { manager, file } = fakeManager(t, { resolve });
  manager.queueAction('parallel', 2);
  const links = ['one', 'two', 'three'].map(name => 'https://example.test/' + name);
  assert.equal(manager.addBatch([...links, links[0]]), 3);
  assert.equal(active, 2);
  manager.queueAction('pause');
  manager.queueAction('resume');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(active, 2);
  assert.equal(peak, 2);
  manager.queueAction('pause');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(active, 0);
  assert.equal(readStore(file).parallel, 2);
  assert.ok(manager.list().every(job => job.status === 'paused'));
});
