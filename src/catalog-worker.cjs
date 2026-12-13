'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { parentPort, workerData } = require('node:worker_threads');
const { readCatalog, writeIndex } = require('./model-database.cjs');
const { bundledIndex, bundled } = require('./catalog-resource.cjs');
const catalogExport = require('./catalog-export.cjs');

const { resources, folder } = workerData;
const cache = path.join(folder, 'google-play-devices.index.json');
let index;
let fresh = false;
try {
  index = readCatalog(fs.readFileSync(cache));
  fresh = Date.now() - fs.statSync(cache).mtimeMs < 7 * 24 * 60 * 60 * 1000;
} catch { /* Use the built-in catalog on first launch. */ }
if (!index?.size) {
  for (const read of [bundledIndex, bundled]) {
    try { index = readCatalog(read(resources)); } catch { continue; }
    if (index?.size) break;
  }
}
index ||= new Map();

function replaceFile(target, data) {
  const tmp = target + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

parentPort.on('message', async ({ id, action, data }) => {
  try {
    let result;
    if (action === 'lookup') {
      result = new Map();
      for (const model of data) {
        const key = model.trim().toLowerCase().replace(/\s+/g, ' ');
        if (index.has(key)) result.set(key, index.get(key));
      }
    } else if (action === 'refresh') {
      const next = readCatalog(data);
      if (!next?.size) throw new Error('Empty catalog update.');
      replaceFile(path.join(folder, 'google-play-devices.csv'), data);
      replaceFile(cache, writeIndex(next));
      index = next;
    } else if (action === 'size') {
      result = index.size;
    } else if (action === 'export') {
      result = await catalogExport.write(data.file, index, { version: data.version });
    } else {
      throw new Error('Unknown catalog request.');
    }
    parentPort.postMessage({ id, result });
  } catch (error) {
    parentPort.postMessage({ id, error: error.message });
  }
});
if (!fresh) parentPort.postMessage({ refresh: true });
