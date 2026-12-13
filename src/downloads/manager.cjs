'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const { download, cleanup } = require('./fetcher.cjs');
const { merge, mergedName } = require('./muxer.cjs');
const { mediaUrl: resolveMediaUrl, resolve } = require('./resolver.cjs');
const { isResumable, makeJob, partsDirectory, readStore, writeStore } = require('./store.cjs');

/**
 * OmniCast download manager.
 *
 * The manager owns a queue of downloads. Several of them run at the same
 * time, up to a limit, and the others wait. Each download can be paused,
 * resumed and stopped.
 *
 * The scheduler is a first-in first-out queue with a fixed number of slots:
 * when a slot frees, the download that has been waiting the longest starts.
 *
 * The state is persisted, so a download interrupted by a restart comes back
 * as "interrupted" and can be resumed.
 */
function createDownloadManager({
  file,
  root,
  run,
  ffmpeg,
  ffprobe,
  ytDlp,
  // The resolver can be replaced, so the queue can be exercised without a
  // network. By default the real one is used.
  resolve: resolveFormats = (url, signal) => resolve(url, { run, ytDlp, signal }),
  publish = () => {},
  // The folder a download is saved in when the user did not choose one.
  defaultDirectory = '',
  maxRunning = 5,
  connections = 8,
  connectionBudget = 16,
}) {
  const state = readStore(file);
  if ([1, 2, 3, 5].includes(state.parallel)) maxRunning = state.parallel;

  // A download that was running when the app closed cannot be running now.
  let jobs = state.jobs.map((job) => (job.status === 'running' || job.status === 'merging'
    ? { ...job, status: 'interrupted', updated: Date.now() }
    : job));

  const controllers = new Map();
  const running = new Map();
  const discardParts = new Set();
  // The formats of a job, kept for as long as the download lasts.
  //
  // Resolving a link is a whole yt-dlp run, so it is not done twice for the
  // same download.
  const formats = new Map();

  function save() {
    writeStore(file, { jobs, parallel: maxRunning });
    publish();
  }

  function update(id, changes) {
    jobs = jobs.map((job) => (job.id === id ? { ...job, ...changes, updated: Date.now() } : job));
    save();
  }

  function find(id) {
    const job = jobs.find((item) => item.id === id);
    if (!job) {
      throw new Error('That download no longer exists.');
    }
    return job;
  }

  /**
   * The list of the downloads, as the interface shows it.
   */
  function list() {
    return jobs.map((job) => ({
      ...job,
      ...(job.status === 'running' && running.has(job.id) ? running.get(job.id) : { speed: 0 }),
    }));
  }

  /**
   * Add a download.
   *
   * @param {object} request
   * @param {string} request.url the URL of the video
   * @param {string} [request.title] the title of the video
   * @param {string} [request.videoFormat] the id of the video format
   * @param {string} [request.audioFormat] the id of the audio format
   * @param {string} [request.directory] the directory the file is saved in
   */
  async function add({ url, title, videoFormat, audioFormat, directory, merge: mergeChoice }) {
    if (typeof url !== 'string' || !url.trim()) {
      throw new Error('Paste the URL of the video first.');
    }
    if (jobs.length >= 200) {
      throw new Error('Remove a finished download before adding another.');
    }

    const target = directory || defaultDirectory || path.join(root, 'files');
    fs.mkdirSync(target, { recursive: true });

    // The formats are resolved when they are not known yet.
    const resolved = await resolveFormats(url);
    if (jobs.length >= 200) throw new Error('Remove a finished download before adding another.');
    const job = prepare(url, target, resolved, { title, videoFormat, audioFormat, mergeChoice });
    // The formats that were just resolved are kept, so the download does not
    // have to resolve the link a second time.
    formats.set(job.id, resolved);

    jobs = [...jobs, job];
    save();
    pump();
    return job;
  }

  function prepare(url, target, resolved, { title, videoFormat, audioFormat, mergeChoice } = {}) {
    const chosenVideo = videoFormat || resolved.suggested.video;
    let chosenAudio = audioFormat || resolved.suggested.audio;
    if (mergeChoice === false && chosenVideo) chosenAudio = null;
    const video = resolved.videos.find(format => format.id === chosenVideo);
    const audio = resolved.audios.find(format => format.id === chosenAudio);
    if (!resolved.direct && ((!video && !audio) || (chosenVideo && !video) || (chosenAudio && !audio))) {
      throw new Error('The selected format is unavailable. Open the quality picker again.');
    }
    const needs = Boolean(video && audio && (mergeChoice ?? (videoFormat && audioFormat ? true : resolved.suggested.needsMerge)));
    title ||= resolved.title || url;
    const directExt = path.extname(resolved.title || '');
    const ext = resolved.direct ? directExt : (needs ? '.mp4' : '.' + (video?.ext || audio?.ext || 'mp4'));
    const safeExt = /^\.[a-z0-9]{1,6}$/i.test(ext) ? ext : '.mp4';
    const stem = mergedName(resolved.direct && title.endsWith(safeExt) ? title.slice(0, -safeExt.length) : title, '');
    let output = path.join(target, stem + safeExt);
    for (let n = 2; fs.existsSync(output) || jobs.some(job => job.output === output); n++) {
      output = path.join(target, stem + ' (' + n + ')' + safeExt);
    }
    return makeJob({ id: randomUUID(), url: url.trim(), title, output,
      videoFormat: chosenVideo, audioFormat: chosenAudio, merge: needs,
      size: (video?.size || 0) + ((needs || !video) ? audio?.size || 0 : 0) });
  }

  function addBatch(urls, directory) {
    if (!Array.isArray(urls) || !urls.length || urls.length > 200) throw new Error('Enter up to 200 links.');
    const unique = [...new Set(urls.map(value => {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Enter HTTP or HTTPS video links.');
      return url.href;
    }))];
    if (jobs.length + unique.length > 200) throw new Error('Remove finished downloads to make room for this batch.');
    const target = directory || defaultDirectory || path.join(root, 'files');
    fs.mkdirSync(target, { recursive: true });
    jobs.push(...unique.map(url => ({ ...makeJob({ id: randomUUID(), url, title: url, output: '' }), directory: target, pendingFormats: true })));
    save();
    pump();
    return unique.length;
  }

  function queueAction(action, value) {
    if (action === 'parallel' && [1, 2, 3, 5].includes(value)) maxRunning = value;
    else if (action === 'pause') {
      jobs = jobs.map(job => {
        if (!['running', 'queued', 'merging'].includes(job.status)) return job;
        controllers.get(job.id)?.abort();
        return { ...job, status: 'paused' };
      });
    } else if (action === 'resume') {
      jobs = jobs.map(job => ['paused', 'interrupted'].includes(job.status) ? { ...job, status: 'queued' } : job);
    } else throw new Error('Unknown queue action.');
    save();
    pump();
  }

  /**
   * The address of a format's media.
   *
   * Most formats carry their address. The ones whose signature has to be
   * renewed do not, and their address is asked for on its own.
   */
  async function resolveAddress(job, formatId) {
    let resolved = formats.get(job.id);
    if (!resolved) {
      resolved = await resolveFormats(job.url);
      formats.set(job.id, resolved);
    }
    if (resolved.direct) return resolved.url;
    const video = resolved.videos.find((format) => format.id === formatId);
    const audio = resolved.audios.find((format) => format.id === formatId);
    const chosen = video || audio;
    if (!chosen) {
      throw new Error('The chosen format is not available any more.');
    }
    return chosen.url || await resolveMediaUrl(job.url, chosen.id, { run, ytDlp });
  }

  /**
   * A fresh address for a format whose address has expired.
   *
   * The address of a media file is often signed, and it stops working after
   * a while. When the server refuses it, the address is asked for again.
   */
  async function renewAddress(job, formatId) {
    formats.delete(job.id);
    return resolveAddress(job, formatId);
  }

  /**
   * Run one download.
   */
  async function perform(job) {
    const controller = new AbortController();
    controllers.set(job.id, controller);

    const directory = partsDirectory(root, job.id);
    const progress = running.get(job.id);
    let staging;
    let last = Date.now();
    let lastBytes = 0;
    const tracking = {
      connections, budget: connectionBudget, activeCount: running.size, signal: controller.signal,
      onState(info) { if (info.phase === 'probing') progress.size = info.size; },
      onProgress(bytes) {
        progress.received += bytes;
        const now = Date.now();
        if (now - last < 500) return;
        progress.speed = Math.round((progress.received - lastBytes) * 1000 / (now - last));
        lastBytes = progress.received;
        last = now;
        publish();
      },
    };

    try {
      let resolved = formats.get(job.id);
      if (!resolved) {
        resolved = await resolveFormats(job.url, controller.signal);
        if (controller.signal.aborted) return;
        formats.set(job.id, resolved);
      }
      if (job.pendingFormats) {
        job = { ...prepare(job.url, job.directory, resolved), id: job.id, created: job.created, pendingFormats: false };
        update(job.id, job);
      }
      progress.size = job.size || 0;
      staging = path.join(path.dirname(job.output), '.' + job.id + path.extname(job.output));
      fs.mkdirSync(directory, { recursive: true });
      update(job.id, { status: 'running', error: '' });

      const getTrack = async (formatId, output, partName) => {
        controller.signal.throwIfAborted();
        if (ytDlp && !resolved.direct) {
          // The extractor carries the request headers and assembles HLS/DASH fragments.
          const filename = job.merge ? output : path.join(directory, partName + path.extname(output));
          let previous = 0;
          let buffer = '';
          await run(ytDlp, [
            '--ignore-config', '--no-playlist', '--playlist-items', '1', '--continue', '--abort-on-unavailable-fragments',
            '--concurrent-fragments', String(Math.max(1, Math.min(4, Math.floor(connectionBudget / maxRunning)))),
            '--newline', '--progress', '--progress-template', 'download:bytes %(progress.downloaded_bytes)s',
            ...(ffmpeg ? ['--ffmpeg-location', path.dirname(ffmpeg)] : []),
            '-f', formatId, '-o', filename.replace(/%/g, '%%'), '--', job.url,
          ], { timeout: 0, signal: controller.signal, onStdout(chunk) {
            const lines = (buffer + chunk).split(/\r?\n/);
            buffer = lines.pop();
            for (const line of lines) {
              const match = /^bytes (\d+)$/.exec(line.trim());
              if (match) {
                const count = Number(match[1]);
                tracking.onProgress(count - previous);
                previous = count;
              }
            }
          } });
          controller.signal.throwIfAborted();
          if (filename !== output) await fs.promises.copyFile(filename, output);
        } else {
          const url = await resolveAddress(job, formatId);
          await download(url, { ...tracking, output, directory: path.join(directory, partName + '-parts'),
            refresh: () => renewAddress(job, formatId) });
        }
      };
      if (job.merge && job.audioFormat) {
        const video = path.join(directory, 'video.mp4');
        const audio = path.join(directory, 'audio.m4a');
        await getTrack(job.videoFormat, video, 'picture');
        await getTrack(job.audioFormat, audio, 'sound');
        controller.signal.throwIfAborted();
        update(job.id, { status: 'merging', received: progress.received });
        await merge({ video, audio, output: staging, run, ffmpeg, ffprobe, signal: controller.signal });
      } else {
        await getTrack(job.videoFormat || job.audioFormat, staging, 'media');
      }
      controller.signal.throwIfAborted();
      const size = fs.statSync(staging).size;
      fs.renameSync(staging, job.output);
      cleanup(directory);
      update(job.id, { status: 'done', received: size, size, error: '' });
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      update(job.id, { status: 'error', error: error.message });
    } finally {
      controllers.delete(job.id);
      running.delete(job.id);
      if (staging) fs.rmSync(staging, { force: true });
      if (discardParts.delete(job.id)) cleanup(directory);
      formats.delete(job.id);
      pump();
    }
  }

  /**
   * Start the downloads that are waiting, up to the limit.
   */
  function pump() {
    while (running.size < maxRunning) {
      const next = jobs.find(job => job.status === 'queued' && !running.has(job.id));
      if (!next) return;
      running.set(next.id, { speed: 0, received: 0, size: 0 });
      perform(next).catch(() => {});
    }
  }

  /**
   * Pause a download.
   */
  function pause(id) {
    const job = find(id);
    if (job.status === 'running' || job.status === 'merging') {
      controllers.get(id)?.abort();
      update(id, { status: 'paused' });
      return;
    }
    if (job.status === 'queued') {
      controllers.get(id)?.abort();
      update(id, { status: 'paused' });
      return;
    }
    throw new Error('This download cannot be paused.');
  }

  /**
   * Resume a download.
   */
  function resume(id) {
    const job = find(id);
    if (!isResumable(job)) {
      throw new Error('This download cannot be resumed.');
    }
    update(id, { status: 'queued', error: '' });
    pump();
  }

  /**
   * Stop a download and remove its parts.
   */
  function stop(id) {
    const job = find(id);
    controllers.get(id)?.abort();
    if (running.has(id)) discardParts.add(id);
    else cleanup(partsDirectory(root, id));
    formats.delete(id);
    update(id, { status: 'cancelled', received: 0, error: '' });
  }

  /**
   * Remove a download from the list.
   */
  function remove(id) {
    const job = find(id);
    controllers.get(id)?.abort();
    if (running.has(id)) discardParts.add(id);
    else cleanup(partsDirectory(root, id));
    formats.delete(id);
    jobs = jobs.filter((item) => item.id !== id);
    save();
    return job;
  }

  /**
   * Retry a failed download from the beginning.
   */
  function retry(id) {
    const job = find(id);
    if (!['error', 'cancelled'].includes(job.status)) {
      throw new Error('This download cannot be retried.');
    }
    if (running.has(id)) discardParts.add(id);
    else cleanup(partsDirectory(root, id));
    update(id, { status: 'queued', received: 0, error: '' });
    pump();
  }

  save();
  if (jobs.some(job => job.status === 'queued')) setImmediate(pump);

  return {
    add, addBatch, queueAction, parallel: () => maxRunning,
    list,
    pause,
    remove,
    resume,
    retry,
    stop,
    busy: () => running.size > 0,
    jobs: () => jobs,
  };
}

module.exports = { createDownloadManager };
