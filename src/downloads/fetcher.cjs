'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { URL } = require('node:url');
const { pipeline } = require('node:stream/promises');
const { setTimeout: delay } = require('node:timers/promises');

/**
 * OmniCast media fetcher.
 *
 * The app has no runtime dependency, so the HTTP client is built on the
 * standard library only (node:http and node:https).
 *
 * The download is resumed, segmented and retryable:
 *
 *   - a `Range: bytes=0-0` probe tells whether the server supports ranges
 *     and how big the file is, in one round trip;
 *   - the file is split into parts, each part written into its own file, and
 *     the parts are concatenated at the end;
 *   - the connections are opened slowly (1, then 2, then 4, then the maximum),
 *     so a slow server is not hammered from the first second;
 *   - every part is written to disk as it arrives, and a sidecar file records
 *     what has been done, so an interrupted download can be resumed;
 *   - the sidecar also records the `ETag` and the `Last-Modified` of the
 *     file: if the server's copy changed since, the resume is abandoned,
 *     because splicing two different versions produces a corrupt file.
 *
 * The patterns come from the reference download managers (the slow start, the
 * resume sidecar, the retry allowance reset by any successful peer). None of
 * their code is used: they are all under a licence that cannot be shipped
 * here.
 */

/**
 * The smallest part that is worth splitting.
 *
 * Below this, the bookkeeping costs more than the parallel gain.
 */
const MIN_PART_SIZE = 512 * 1024;

/**
 * The default number of connections of a single download.
 */
const DEFAULT_CONNECTIONS = 8;

/**
 * The number of connections tried at the start.
 */
const SLOW_START = [1, 2, 4];

/**
 * The number of times a single connection is retried.
 */
const DEFAULT_RETRIES = 5;

/**
 * The longest a connection waits between two retries, in milliseconds.
 */
const MAX_RETRY_DELAY = 30_000;

/**
 * The number of redirects that are followed.
 */
const MAX_REDIRECTS = 5;

/**
 * The statuses that mean the resolved URL has expired.
 *
 * When one of them comes back, the original URL is tried again, because the
 * redirect (the signed URL of a CDN, most of the time) is no longer valid.
 */
const EXPIRED_STATUSES = new Set([401, 403, 410]);

/**
 * Split a range into parts.
 *
 * The parts cover the whole range, without a gap and without an overlap.
 */
function splitRange(size, count) {
  if (size <= 0 || count <= 0) {
    return [];
  }
  const parts = [];
  const chunk = Math.ceil(size / count);
  for (let start = 0; start < size; start += chunk) {
    parts.push({ start, end: Math.min(start + chunk, size) - 1 });
  }
  return parts;
}

/**
 * The parts that are still missing, given the sidecar.
 */
function missingParts(parts, done) {
  if (!done?.length) {
    return parts;
  }
  const finished = new Set(done.map((part) => part.start + ':' + part.end));
  return parts.filter((part) => !finished.has(part.start + ':' + part.end));
}

/**
 * The number of bytes that have been downloaded.
 */
function downloadedBytes(parts, done) {
  if (!done?.length) {
    return 0;
  }
  return done.reduce((total, part) => total + (part.end - part.start + 1), 0);
}

/**
 * The state of a download, as written in the sidecar.
 */
function makeSidecar({ url, size, etag, lastModified, parts, done }) {
  return {
    version: 1,
    url,
    size,
    etag: etag || '',
    lastModified: lastModified || '',
    parts,
    done,
  };
}

/**
 * Read a sidecar, ignoring a corrupted one.
 */
function readSidecar(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!data || typeof data !== 'object' || !Array.isArray(data.parts)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

/**
 * Write a sidecar atomically.
 */
function writeSidecar(file, sidecar) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(sidecar), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}

/**
 * The parts are written next to the output, in a directory of their own.
 */
function partPath(directory, index) {
  return path.join(directory, 'part-' + String(index).padStart(4, '0'));
}

/**
 * Open a request, following the redirects.
 *
 * The resolved URL is returned, so the caller can detect an expired redirect.
 */
function request(url, { headers = {}, method = 'GET', signal } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === 'https:' ? https : http;

    const req = client.request(parsed, {
      method,
      headers: { 'Accept-Encoding': 'identity', ...headers },
      signal,
    }, (res) => {
      resolve(res);
    });

    req.setTimeout(45_000, () => req.destroy(new Error('The media server stopped responding.')));
    req.once('error', reject);
    req.end();
  });
}

/**
 * Follow the redirects of a request.
 *
 * @return the response and the URL it finally came from
 */
async function requestFollowingRedirects(url, options = {}) {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; ++hop) {
    const res = await request(current, options);
    const location = res.headers.location;
    if (res.statusCode >= 300 && res.statusCode < 400 && location) {
      res.resume();
      current = new URL(location, current).toString();
      continue;
    }
    return { res, url: current };
  }
  throw new Error('The server redirected too many times.');
}

/**
 * Probe a URL with a one-byte range request.
 *
 * A 206 with a `Content-Range` header gives the total size and proves that
 * the server honours ranges, in one round trip. A 200 means the server
 * ignores the range, so the download must be a single stream.
 */
async function probe(url, { signal } = {}) {
  const { res, url: resolved } = await requestFollowingRedirects(url, {
    headers: { Range: 'bytes=0-0' },
    signal,
  });

  try {
    const status = res.statusCode;
    const range = res.headers['content-range'];
    const length = Number(res.headers['content-length']);
    if (status >= 200 && status < 300 && /^text\/html\b/i.test(res.headers['content-type'] || '')) {
      throw new Error('The media link returned a web page. Paste the original video page link.');
    }

    if (status === 206 && typeof range === 'string') {
      const match = /bytes\s+\d+-\d+\/(\d+|\*)/i.exec(range);
      const total = match && match[1] !== '*' ? Number(match[1]) : 0;
      res.resume();
      return {
        size: total,
        resumable: total > 0,
        etag: String(res.headers.etag || ''),
        lastModified: String(res.headers['last-modified'] || ''),
        url: resolved,
      };
    }

    if (status === 200) {
      // The server ignored the range. The whole body is the file.
      res.resume();
      return {
        size: Number.isFinite(length) ? length : 0,
        resumable: false,
        etag: String(res.headers.etag || ''),
        lastModified: String(res.headers['last-modified'] || ''),
        url: resolved,
      };
    }

    res.resume();
    const error = new Error('The server answered ' + status + ' instead of the file.');
    error.status = status;
    throw error;
  } finally {
    res.destroy();
  }
}

/**
 * Download one part into its own file.
 */
async function fetchPart(url, part, target, { signal, onProgress, onSuccess, ranged = true } = {}) {
  const headers = ranged ? { Range: 'bytes=' + part.start + '-' + part.end } : {};
  const { res } = await requestFollowingRedirects(url, { headers, signal });

  if (res.statusCode !== 206 && res.statusCode !== 200) {
    res.resume();
    // The status is kept on the error, so the caller can tell an expired
    // address from a real failure and ask for a fresh one.
    const error = new Error('The server answered ' + res.statusCode + ' for the range '
      + part.start + '-' + part.end + '.');
    error.status = res.statusCode;
    throw error;
  }

  if (ranged) {
    const range = /^bytes (\d+)-(\d+)\/(?:\d+|\*)$/i.exec(res.headers['content-range'] || '');
    if (res.statusCode !== 206 || Number(range?.[1]) !== part.start || Number(range?.[2]) !== part.end) {
      res.destroy();
      throw new Error('The server returned a different byte range than requested.');
    }
  }

  let written = 0;
  await pipeline(res, async function* countBytes(chunks) {
    for await (const chunk of chunks) {
      written += chunk.length;
      onProgress?.(chunk.length);
      yield chunk;
    }
  }, fs.createWriteStream(target), { signal });

  if (ranged && written !== part.end - part.start + 1) throw new Error('The media transfer was incomplete.');
  onSuccess?.();

  return written;
}

/**
 * Concatenate the parts into the output file.
 */
async function joinParts(directory, parts, output, signal) {
  const temporary = output + '.tmp';
  try {
    for (let index = 0; index < parts.length; ++index) {
      await pipeline(fs.createReadStream(partPath(directory, index)),
        fs.createWriteStream(temporary, { flags: index ? 'a' : 'w' }), { signal });
    }
    signal?.throwIfAborted();
    await fs.promises.rename(temporary, output);
  } finally {
    await fs.promises.rm(temporary, { force: true });
  }
}

/**
 * The next delay before a retry: 1s, 2s, 4s... up to the cap.
 */
function retryDelay(attempt) {
  return Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY);
}

/**
 * The number of connections a download may use.
 *
 * The global budget is divided among the active downloads, so one download
 * cannot take the whole network.
 */
function shareOfBudget(activeCount, budget, maximum) {
  if (activeCount <= 0) {
    return maximum;
  }
  return Math.max(1, Math.min(maximum, Math.floor(budget / activeCount)));
}

/**
 * Download a file.
 *
 * @param {object} options
 * @param {string} options.url the URL to download
 * @param {string} options.output the path of the finished file
 * @param {string} options.directory the directory holding the parts
 * @param {number} [options.connections] the maximum number of connections
 * @param {number} [options.retries] the retry allowance of a connection
 * @param {AbortSignal} [options.signal] aborts the download
 * @param {function} [options.onProgress] called with the bytes received
 * @param {function} [options.onState] called when the state changes
 * @param {function} [options.refresh] asked for a fresh address when the
 *   current one has expired; it returns the new address, or nothing when the
 *   address cannot be renewed
 *
 * Returns an object with the bytes written, the path of the file and
 * whether the download was resumed.
 */
async function download(url, {
  output,
  directory,
  connections = DEFAULT_CONNECTIONS,
  retries = DEFAULT_RETRIES,
  signal,
  onProgress,
  onState,
  refresh,
  budget = 16,
  activeCount = 1,
} = {}) {
  fs.mkdirSync(directory, { recursive: true });

  const sidecarFile = path.join(directory, 'state.json');
  const stored = readSidecar(sidecarFile);

  // The address of the media. It is renewed when it expires, because a
  // signed address of a CDN stops working after a while.
  let current = url;

  // The probe tells the size and whether the server honours ranges.
  //
  // The address can already be expired when the download starts, so the
  // probe is given a chance to renew it too.
  let info;
  for (let attempt = 0; ; ++attempt) {
    try {
      info = await probe(current, { signal });
      break;
    } catch (error) {
      if (!EXPIRED_STATUSES.has(error.status) || !refresh || attempt >= 2) {
        throw error;
      }
      const fresh = await refresh(current).catch(() => null);
      if (!fresh || fresh === current) {
        throw error;
      }
      current = fresh;
      onState?.({ phase: 'renewing', reason: 'The address of the media had expired.' });
    }
  }
  onState?.({ phase: 'probing', size: info.size, resumable: info.resumable });

  // The resume is only valid when the file has not changed since.
  const validatorChanged = stored
    && (stored.etag !== info.etag || stored.lastModified !== info.lastModified);

  let parts;
  let done = [];
  let resumed = false;

  if (stored && !validatorChanged && stored.size === info.size && stored.parts?.length) {
    parts = stored.parts;
    done = stored.done || [];
    resumed = done.length > 0;
  } else if (validatorChanged && stored) {
    onState?.({ phase: 'restarting', reason: 'The file changed on the server.' });
    // The old parts belong to a different version of the file: they must go.
    for (const file of fs.readdirSync(directory)) {
      if (file.startsWith('part-')) {
        try { fs.rmSync(path.join(directory, file)); } catch { /* Already gone. */ }
      }
    }
  }

  if (!parts) {
    if (!info.resumable) {
      // The server ignores the ranges: the whole file is fetched in one go.
      parts = [{ start: 0, end: Math.max(0, info.size - 1) }];
    } else {
      // A part smaller than the minimum is not worth its bookkeeping, so the
      // number of parts is capped by the size of the file.
      const wanted = Math.min(
        shareOfBudget(activeCount, budget, connections),
        Math.max(1, Math.floor(info.size / MIN_PART_SIZE)));
      parts = splitRange(info.size, wanted);
    }
  }

  // The parts that are already done must exist on disk.
  done = done.filter((part) => {
    const index = parts.findIndex((p) => p.start === part.start && p.end === part.end);
    if (index < 0) {
      return false;
    }
    try {
      return fs.statSync(partPath(directory, index)).size === part.end - part.start + 1;
    } catch {
      return false;
    }
  });

  const outstanding = missingParts(parts, done);

  if (!outstanding.length) {
    await joinParts(directory, parts, output, signal);
    writeSidecar(sidecarFile, makeSidecar({
      url: current, size: info.size, etag: info.etag, lastModified: info.lastModified,
      parts, done: parts,
    }));
    onProgress?.(0);
    return { bytes: downloadedBytes(parts, parts), output, resumed, parts: parts.length };
  }

  // The connections are opened slowly: a slow server is not hammered.
  const ramp = SLOW_START.filter((count) => count <= outstanding.length);
  if (ramp[ramp.length - 1] !== outstanding.length && outstanding.length > 1) {
    ramp.push(outstanding.length);
  }

  const completed = new Map();
  for (const part of done) {
    completed.set(part.start + ':' + part.end, part);
  }

  let allowance = retries;
  const queue = [...outstanding];
  let bytes = downloadedBytes(parts, done);
  if (bytes) onProgress?.(bytes);

  const save = () => {
    writeSidecar(sidecarFile, makeSidecar({
      url: current, size: info.size, etag: info.etag, lastModified: info.lastModified,
      parts, done: [...completed.values()],
    }));
  };

  /**
   * Run one part, with its retries.
   */
  async function runPart(part, index) {
    const target = partPath(directory, index);
    for (let attempt = 0; attempt <= allowance; ++attempt) {
      if (signal?.aborted) {
        throw new Error('The download was stopped.');
      }
      let attemptBytes = 0;
      try {
        await fetchPart(current, part, target, {
          signal, ranged: info.resumable,
          onProgress: (count) => {
            attemptBytes += count;
            bytes += count;
            onProgress?.(count);
          },
          // Any success gives the other connections their allowance back.
          onSuccess: () => { allowance = retries; },
        });
        completed.set(part.start + ':' + part.end, part);
        save();
        return;
      } catch (error) {
        bytes -= attemptBytes;
        if (attemptBytes) onProgress?.(-attemptBytes);
        if (signal?.aborted) {
          throw error;
        }
        // The address has expired: a fresh one is asked for, and the part is
        // fetched again from it. The parts already done are kept: the file
        // did not change, only the address did.
        if (EXPIRED_STATUSES.has(error.status) && refresh) {
          const fresh = await refresh(current).catch(() => null);
          if (fresh && fresh !== current) {
            current = fresh;
            onState?.({ phase: 'renewing', reason: 'The address of the media had expired.' });
            // The renewal does not count as a failed attempt.
            if (attempt < allowance) continue;
            throw error;
          }
        }
        if (attempt >= allowance) {
          throw error;
        }
        await delay(retryDelay(attempt), undefined, { signal });
      }
    }
  }

  /**
   * Run the parts, opening the connections by ramp.
   */
  for (const count of ramp) {
    const batch = queue.splice(0, count);
    const results = await Promise.allSettled(batch.map(part => runPart(part, parts.indexOf(part))));
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }

  await joinParts(directory, parts, output, signal);
  writeSidecar(sidecarFile, makeSidecar({
    url: current, size: info.size, etag: info.etag, lastModified: info.lastModified,
    parts, done: parts,
  }));

  return { bytes, output, resumed, parts: parts.length };
}

/**
 * Remove the parts and the sidecar of a download.
 */
function cleanup(directory) {
  try {
    fs.rmSync(directory, { recursive: true, force: true });
  } catch { /* The files are already gone. */ }
}

module.exports = {
  DEFAULT_CONNECTIONS,
  DEFAULT_RETRIES,
  EXPIRED_STATUSES,
  MAX_REDIRECTS,
  MIN_PART_SIZE,
  SLOW_START,
  cleanup,
  download,
  downloadedBytes,
  fetchPart,
  joinParts,
  makeSidecar,
  missingParts,
  partPath,
  probe,
  readSidecar,
  requestFollowingRedirects,
  retryDelay,
  shareOfBudget,
  splitRange,
  writeSidecar,
};
