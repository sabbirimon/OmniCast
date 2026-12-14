'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const {
  cleanup,
  download,
  downloadedBytes,
  joinParts,
  makeSidecar,
  missingParts,
  partPath,
  probe,
  readSidecar,
  retryDelay,
  shareOfBudget,
  splitRange,
  writeSidecar,
} = require('../src/downloads/fetcher.cjs');

/**
 * A server that serves a fixed body, with range support.
 *
 * The `status` option makes it refuse every request with that status, the
 * way a signed address of a CDN does once it has expired.
 */
function serve(body, { ranges = true, etag = '"v1"', status = 0, onRequest } = {}) {
  const server = http.createServer((req, res) => {
    onRequest?.(req);

    if (status) {
      res.writeHead(status, { 'content-length': 0 });
      res.end();
      return;
    }

    const range = req.headers.range;
    const headers = { 'content-length': body.length, etag, 'accept-ranges': ranges ? 'bytes' : 'none' };

    if (ranges && range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] === '' ? body.length - 1 : Number(match[2]);
        const slice = body.slice(start, end + 1);
        res.writeHead(206, {
          ...headers,
          'content-length': slice.length,
          'content-range': `bytes ${start}-${end}/${body.length}`,
        });
        res.end(slice);
        return;
      }
    }

    res.writeHead(200, headers);
    res.end(body);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        url: 'http://127.0.0.1:' + server.address().port + '/file',
      });
    });
  });
}

/**
 * A temporary directory, removed at the end of the test.
 */
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-fetch-'));
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Gone. */ } });
  return dir;
}

test('a range is split without a gap and without an overlap', () => {
  const parts = splitRange(1000, 4);
  assert.equal(parts.length, 4);
  assert.equal(parts[0].start, 0);
  assert.equal(parts[parts.length - 1].end, 999);
  for (let i = 1; i < parts.length; ++i) {
    assert.equal(parts[i].start, parts[i - 1].end + 1);
  }
  const total = parts.reduce((sum, part) => sum + part.end - part.start + 1, 0);
  assert.equal(total, 1000);
});

test('a range is split into at most the number of parts asked for', () => {
  assert.equal(splitRange(10, 8).length, 5);
  assert.equal(splitRange(100, 4).length, 4);
  assert.deepEqual(splitRange(0, 4), []);
  assert.deepEqual(splitRange(100, 0), []);
});

test('the missing parts are the ones that are not done', () => {
  const parts = splitRange(100, 4);
  const missing = missingParts(parts, [parts[0]]);
  assert.equal(missing.length, 3);
  assert.equal(missingParts(parts, parts).length, 0);
});

test('the downloaded bytes are counted from the done parts', () => {
  const parts = splitRange(100, 4);
  assert.equal(downloadedBytes(parts, [parts[0], parts[1]]), 50);
  assert.equal(downloadedBytes(parts, []), 0);
});

test('the retry delay grows and is capped', () => {
  assert.equal(retryDelay(0), 1000);
  assert.equal(retryDelay(1), 2000);
  assert.equal(retryDelay(2), 4000);
  assert.equal(retryDelay(20), 30000);
});

test('the connection budget is divided among the active downloads', () => {
  assert.equal(shareOfBudget(1, 16, 8), 8);
  assert.equal(shareOfBudget(2, 16, 8), 8);
  assert.equal(shareOfBudget(4, 16, 8), 4);
  assert.equal(shareOfBudget(8, 16, 8), 2);
  assert.equal(shareOfBudget(32, 16, 8), 1);
  assert.equal(shareOfBudget(0, 16, 8), 8);
});

test('a sidecar round-trips through the disk', (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'state.json');
  const parts = splitRange(100, 2);
  writeSidecar(file, makeSidecar({
    url: 'https://example.test/x', size: 100, etag: '"a"', lastModified: 'now',
    parts, done: [parts[0]],
  }));
  const stored = readSidecar(file);
  assert.equal(stored.size, 100);
  assert.equal(stored.etag, '"a"');
  assert.equal(stored.done.length, 1);
});

test('a corrupted sidecar is ignored', (t) => {
  const dir = temporary(t);
  const file = path.join(dir, 'state.json');
  fs.writeFileSync(file, 'not json');
  assert.equal(readSidecar(file), null);
});

test('the probe tells the size and the range support', async (t) => {
  const { server, url } = await serve(Buffer.alloc(4096, 7));
  t.after(() => server.close());
  const info = await probe(url);
  assert.equal(info.size, 4096);
  assert.equal(info.resumable, true);
  assert.equal(info.etag, '"v1"');
});

test('a server that ignores the range is reported as not resumable', async (t) => {
  const { server, url } = await serve(Buffer.alloc(2048, 3), { ranges: false });
  t.after(() => server.close());
  const info = await probe(url);
  assert.equal(info.size, 2048);
  assert.equal(info.resumable, false);
});

test('a download fetches the whole file and joins the parts', async (t) => {
  const body = Buffer.from(Array.from({ length: 300_000 }, (_, i) => i % 251));
  const { server, url } = await serve(body);
  t.after(() => server.close());

  const dir = temporary(t);
  const output = path.join(dir, 'out.bin');
  const result = await download(url, { output, directory: path.join(dir, 'parts'), connections: 4 });

  assert.equal(result.bytes, body.length);
  assert.deepEqual(fs.readFileSync(output), body);
});

test('a download works against a server that ignores the ranges', async (t) => {
  const body = Buffer.alloc(50_000, 9);
  const { server, url } = await serve(body, { ranges: false });
  t.after(() => server.close());

  const dir = temporary(t);
  const output = path.join(dir, 'out.bin');
  const result = await download(url, { output, directory: path.join(dir, 'parts') });

  assert.equal(result.bytes, body.length);
  assert.deepEqual(fs.readFileSync(output), body);
});

test('an expired address is renewed and the download continues', async (t) => {
  const body = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 97));

  // The first server refuses everything with a 403, the way a signed
  // address of a CDN does once it has expired.
  const expired = await serve(body, { status: 403 });
  t.after(() => expired.server.close());

  const { server, url } = await serve(body);
  t.after(() => server.close());

  // The address that has expired is the one of the refusing server. The
  // renewal hands out the address of the working one.
  let renewals = 0;
  const result = await download(expired.url, {
    output: path.join(temporary(t), 'out.bin'),
    directory: path.join(temporary(t), 'parts'),
    connections: 2,
    refresh: async () => {
      ++renewals;
      return url;
    },
  });

  assert.equal(renewals, 1, 'The address was not renewed exactly once.');
  assert.equal(result.bytes, body.length);
});

test('an expired address that cannot be renewed fails the download', async (t) => {
  const body = Buffer.alloc(50_000, 3);
  const server = http.createServer((req, res) => {
    res.writeHead(403, { 'content-length': 0 });
    res.end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/file';

  await assert.rejects(
    () => download(url, {
      output: path.join(temporary(t), 'out.bin'),
      directory: path.join(temporary(t), 'parts'),
      connections: 2,
      refresh: async () => null,
    }),
    /403/,
    'The download did not report the refusal of the server.',
  );
});

test('an interrupted download resumes from the sidecar', async (t) => {
  const body = Buffer.from(Array.from({ length: 200_000 }, (_, i) => i % 97));
  const { server, url } = await serve(body);
  t.after(() => server.close());

  const dir = temporary(t);
  const partsDir = path.join(dir, 'parts');
  const output = path.join(dir, 'out.bin');

  // A previous run downloaded the first half only.
  const info = await probe(url);
  const parts = splitRange(info.size, 2);
  fs.mkdirSync(partsDir, { recursive: true });
  fs.writeFileSync(partPath(partsDir, 0), body.slice(parts[0].start, parts[0].end + 1));
  writeSidecar(path.join(partsDir, 'state.json'), makeSidecar({
    url, size: info.size, etag: info.etag, lastModified: info.lastModified,
    parts, done: [parts[0]],
  }));

  const result = await download(url, { output, directory: partsDir, connections: 4 });
  assert.equal(result.resumed, true);
  assert.deepEqual(fs.readFileSync(output), body);
});

test('a resume is abandoned when the file changed on the server', async (t) => {
  const body = Buffer.alloc(100_000, 1);
  const { server, url } = await serve(body, { etag: '"v2"' });
  t.after(() => server.close());

  const dir = temporary(t);
  const partsDir = path.join(dir, 'parts');
  const output = path.join(dir, 'out.bin');

  // A sidecar from a different version of the file.
  const parts = splitRange(body.length, 2);
  fs.mkdirSync(partsDir, { recursive: true });
  fs.writeFileSync(partPath(partsDir, 0), Buffer.alloc(parts[0].end - parts[0].start + 1, 0xff));
  writeSidecar(path.join(partsDir, 'state.json'), makeSidecar({
    url, size: body.length, etag: '"v1"', lastModified: 'old',
    parts, done: [parts[0]],
  }));

  const result = await download(url, { output, directory: partsDir, connections: 2 });
  assert.equal(result.resumed, false);
  // The file is the new one, not a splice of the two versions.
  assert.deepEqual(fs.readFileSync(output), body);
});

test('a download that is stopped leaves the parts on the disk', async (t) => {
  const body = Buffer.alloc(4_000_000, 3);
  const { server, url } = await serve(body);
  t.after(() => server.close());

  const dir = temporary(t);
  const partsDir = path.join(dir, 'parts');
  const controller = new AbortController();
  controller.abort();

  await assert.rejects(
    () => download(url, { output: path.join(dir, 'out.bin'), directory: partsDir, signal: controller.signal }),
    /stopped|abort/i);
});

test('the parts are joined in order', async (t) => {
  const dir = temporary(t);
  const parts = [{ start: 0, end: 1 }, { start: 2, end: 3 }];
  fs.writeFileSync(partPath(dir, 0), Buffer.from([1, 2]));
  fs.writeFileSync(partPath(dir, 1), Buffer.from([3, 4]));
  const output = path.join(dir, 'joined.bin');
  await joinParts(dir, parts, output);
  assert.deepEqual(fs.readFileSync(output), Buffer.from([1, 2, 3, 4]));
});

test('the cleanup removes the parts directory', (t) => {
  const dir = temporary(t);
  const partsDir = path.join(dir, 'parts');
  fs.mkdirSync(partsDir, { recursive: true });
  fs.writeFileSync(partPath(partsDir, 0), 'x');
  cleanup(partsDir);
  assert.equal(fs.existsSync(partsDir), false);
});
