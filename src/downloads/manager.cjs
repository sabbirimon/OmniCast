'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const { download, cleanup } = require('./fetcher.cjs');
const { merge, mergedName, needsMerge } = require('./muxer.cjs');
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
  resolve: resolveFormats = (url) => resolve(url, { run, ytDlp }),
  publish = () => {},
  // The folder a download is saved in when the user did not choose one.
  defaultDirectory = '',
  maxRunning = 5,
  connections = 8,
  connectionBudget = 16,
}) {
  const state = readStore(file);

  // A download that was running when the app closed cannot be running now.
  let jobs = state.jobs.map((job) => (job.status === 'running' || job.status === 'merging'
    ? { ...job, status: 'interrupted', updated: Date.now() }
    : job));

  const controllers = new Map();
  const running = new Map();
  // The address of the media of a job, while it is running.
  //
  // It is kept here and not on the record, because the address is often
  // signed: it expires, and it must not be written to the disk.
  const addresses = new Map();
  // The formats of a job, kept for as long as the download lasts.
  //
  // Resolving a link is a whole yt-dlp run, so it is not done twice for the
  // same download.
  const formats = new Map();

  function save() {
    writeStore(file, { jobs });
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
      speed: running.get(job.id)?.speed || 0,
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
  async function add({ url, title, videoFormat, audioFormat, directory }) {
    if (typeof url !== 'string' || !url.trim()) {
      throw new Error('Paste the URL of the video first.');
    }
    if (jobs.length >= 200) {
      throw new Error('Remove a finished download before adding another.');
    }

    const target = directory || defaultDirectory || path.join(root, 'files');
    fs.mkdirSync(target, { recursive: true });

    // The formats are resolved when they are not known yet.
    let resolved = null;
    let chosenVideo = videoFormat || null;
    let chosenAudio = audioFormat || null;
    let needs = Boolean(chosenVideo && chosenAudio);

    if (!chosenVideo || !chosenAudio) {
      resolved = await resolveFormats(url);
      chosenVideo ||= resolved.suggested.video;
      chosenAudio ||= resolved.suggested.audio;
      needs = resolved.suggested.needsMerge;
      title ||= resolved.title;
    }

    if (!chosenVideo && !chosenAudio) {
      throw new Error('No format was chosen for this download.');
    }

    const name = mergedName(title || url);
    const output = path.join(target, name);

    const job = makeJob({
      id: randomUUID(),
      url: url.trim(),
      title: title || url.trim(),
      output,
      videoFormat: chosenVideo,
      audioFormat: chosenAudio,
      merge: needs,
    });

    // The formats that were just resolved are kept, so the download does not
    // have to resolve the link a second time.
    if (resolved) {
      formats.set(job.id, resolved);
    }

    jobs = [...jobs, job];
    save();
    pump();
    return job;
  }

  /**
   * The direct media URL of a format.
   */
  async function mediaUrl(job) {
    const known = addresses.get(job.id);
    if (known) {
      return known;
    }
    const fresh = await resolveAddress(job, job.videoFormat || job.audioFormat);
    addresses.set(job.id, fresh);
    return fresh;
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
    const fresh = await resolveAddress(job, formatId);
    addresses.set(job.id, fresh);
    return fresh;
  }

  /**
   * Run one download.
   */
  async function perform(job) {
    const controller = new AbortController();
    controllers.set(job.id, controller);

    const directory = partsDirectory(root, job.id);
    const state = { speed: 0, received: 0, last: Date.now(), lastBytes: 0 };

    try {
      const url = await mediaUrl(job);

      if (job.merge && job.audioFormat) {
        // The video and the audio are two files: they are fetched separately,
        // then merged into one.
        const videoFile = path.join(directory, 'video.mp4');
        const audioFile = path.join(directory, 'audio.m4a');

        update(job.id, { status: 'running', error: '' });

        await download(url, {
          output: videoFile,
          directory: path.join(directory, 'video'),
          connections,
          signal: controller.signal,
          refresh: () => renewAddress(job, job.videoFormat),
          onProgress: (count) => {
            state.received += count;
            state.lastBytes += count;
          },
        });

        if (controller.signal.aborted) {
          return;
        }

        update(job.id, { status: 'merging', received: state.received });

        // The audio is fetched from the same source: it is a different
        // format of the same video.
        const audioUrl = await audioMediaUrl(job);
        await download(audioUrl, {
          output: audioFile,
          directory: path.join(directory, 'audio'),
          connections,
          signal: controller.signal,
          refresh: () => renewAddress(job, job.audioFormat),
        });

        if (controller.signal.aborted) {
          return;
        }

        await merge({
          video: videoFile,
          audio: audioFile,
          output: job.output,
          run,
          ffmpeg,
          ffprobe,
        });

        // The parts are only removed once the merge is verified.
        cleanup(directory);
        update(job.id, { status: 'done', received: state.received, error: '' });
        return;
      }

      update(job.id, { status: 'running', error: '' });

      const result = await download(url, {
        output: job.output,
        directory,
        connections,
        signal: controller.signal,
        refresh: () => renewAddress(job, job.videoFormat || job.audioFormat),
        onProgress: (count) => {
          state.received += count;
          state.lastBytes += count;
        },
      });

      if (controller.signal.aborted) {
        return;
      }

      // A file that has no audio track is merged with the audio track, when
      // there is one.
      if (ffprobe && await needsMerge({ file: job.output, run, ffprobe })) {
        update(job.id, { status: 'merging' });
        const audioUrl = await audioMediaUrl(job);
        const audioFile = path.join(directory, 'audio.m4a');
        await download(audioUrl, {
          output: audioFile,
          directory: path.join(directory, 'audio'),
          connections,
          signal: controller.signal,
          refresh: () => renewAddress(job, job.audioFormat),
        });
        await merge({ video: job.output, audio: audioFile, output: job.output + '.merged', run, ffmpeg, ffprobe });
        fs.renameSync(job.output + '.merged', job.output);
      }

      cleanup(directory);
      update(job.id, { status: 'done', received: result.bytes, error: '' });
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }
      update(job.id, { status: 'error', error: error.message });
    } finally {
      controllers.delete(job.id);
      running.delete(job.id);
      addresses.delete(job.id);
      formats.delete(job.id);
      pump();
    }
  }

  /**
   * The URL of the audio track of a download.
   */
  async function audioMediaUrl(job) {
    return resolveAddress(job, job.audioFormat);
  }

  /**
   * Start the downloads that are waiting, up to the limit.
   */
  function pump() {
    if (running.size >= maxRunning) {
      return;
    }
    const next = jobs.find((job) => job.status === 'queued');
    if (!next) {
      return;
    }
    running.set(next.id, { speed: 0 });
    perform(next).catch(() => {
      // The error is already reported in the job record.
    });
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
    cleanup(partsDirectory(root, id));
    addresses.delete(id);
    formats.delete(id);
    update(id, { status: 'cancelled', received: 0, error: '' });
  }

  /**
   * Remove a download from the list.
   */
  function remove(id) {
    const job = find(id);
    controllers.get(id)?.abort();
    cleanup(partsDirectory(root, id));
    addresses.delete(id);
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
    cleanup(partsDirectory(root, id));
    update(id, { status: 'queued', received: 0, error: '' });
    pump();
  }

  save();

  return {
    add,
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
