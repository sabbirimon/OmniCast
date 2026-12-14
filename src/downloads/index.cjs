'use strict';

const path = require('node:path');

const { createDownloadManager } = require('./manager.cjs');
const { resolve } = require('./resolver.cjs');

/**
 * The public surface of the download manager.
 *
 * The main process uses this module, so the internals of the manager stay
 * private: the interface only knows the four operations the interface needs
 * (resolve, add, change, reveal).
 */

/**
 * Create the download manager.
 *
 * @param {object} options
 * @param {string} options.file the file the state is written in
 * @param {string} options.root the directory the downloads live in
 * @param {function} options.run the subprocess runner
 * @param {string} options.ffmpeg the path of the ffmpeg binary
 * @param {string} options.ffprobe the path of the ffprobe binary
 * @param {string} options.ytDlp the path of the yt-dlp binary
 * @param {function} options.publish called when the state changes
 * @param {string} [options.defaultDirectory] the folder a download is saved
 *   in when the user did not choose one
 */
function createDownloads({ file, root, run, ffmpeg, ffprobe, ytDlp, publish, defaultDirectory }) {
  let preview;
  const manager = createDownloadManager({
    file,
    root,
    run,
    ffmpeg,
    ffprobe,
    ytDlp,
    // The manager resolves the formats itself, so it can ask for the address
    // of a format that does not carry one.
    resolve: (url, signal) => {
      if (preview?.url === url && preview.expires > Date.now()) {
        const formats = preview.formats;
        preview = undefined;
        return formats;
      }
      return resolve(url, { run, ytDlp, signal });
    },
    publish,
    defaultDirectory,
  });

  return {
    list: manager.list, parallel: manager.parallel, addBatch: manager.addBatch, queueAction: manager.queueAction,
    async resolve(url) {
      const formats = await resolve(url, { run, ytDlp });
      preview = { url, formats, expires: Date.now() + 60_000 };
      return formats;
    },
    add: (job) => manager.add(job),
    change: (id, action) => {
      switch (action) {
        case 'pause': return manager.pause(id);
        case 'resume': return manager.resume(id);
        case 'stop': return manager.stop(id);
        case 'retry': return manager.retry(id);
        case 'remove': return manager.remove(id);
        default: throw new Error('Unknown download action.');
      }
    },
    outputOf: (id) => manager.jobs().find((job) => job.id === id)?.output || '',
  };
}

module.exports = { createDownloads };
