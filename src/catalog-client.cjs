'use strict';

const path = require('node:path');
const { Worker } = require('node:worker_threads');

// One worker owns the full index. Only rows for attached or saved devices
// cross into Electron's main process.
function createCatalogClient({ resources, folder, packaged, downloadUpdate }) {
  const pending = new Map();
  let worker;
  let sequence = 0;
  function request(action, data) {
    if (!worker) {
      const directory = packaged ? path.join(resources, 'app.asar.unpacked', 'src') : __dirname;
      const child = new Worker(path.join(directory, 'catalog-worker.cjs'), {
        workerData: { resources, folder },
      });
      worker = child;
      const fail = error => {
        if (worker !== child) return;
        worker = undefined;
        for (const job of pending.values()) job.reject(error);
        pending.clear();
      };
      child.on('error', fail);
      child.on('exit', () => fail(new Error('Catalog worker stopped.')));
      child.on('message', ({ refresh, id, result, error }) => {
        if (refresh) {
          downloadUpdate().then(bytes => {
            if (worker === child) return request('refresh', bytes);
          }).catch(() => {}); // The offline index remains available.
          return;
        }
        const job = pending.get(id);
        if (!job) return;
        pending.delete(id);
        if (error) job.reject(new Error(error)); else job.resolve(result);
      });
      child.unref();
    }
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      try { worker.postMessage({ id, action, data }); }
      catch (error) { pending.delete(id); reject(error); }
    });
  }
  return { request };
}
module.exports = { createCatalogClient };
