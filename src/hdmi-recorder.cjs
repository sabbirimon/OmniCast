'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function createHdmiRecorder(chooseFile) {
  let active;
  let finalizing = false;

  async function start() {
    if (active || finalizing) throw new Error('An HDMI recording is already open.');
    const record = { id: randomUUID(), bytes: 0 };
    active = record;
    try {
      const target = await chooseFile();
      if (!target || active !== record) return null;
      record.target = target;
      record.part = path.join(path.dirname(target), '.' + record.id + '.webm.part');
      record.file = await fs.open(record.part, 'wx', 0o600);
      if (active !== record) {
        await record.file.close();
        await fs.rm(record.part, { force: true });
        return null;
      }
      return record.id;
    } finally {
      if (!record.file && active === record) active = undefined;
    }
  }

  async function append(id, bytes) {
    const record = active;
    if (!record?.file || record.id !== id || record.writing || record.error ||
        !(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 1024 * 1024) {
      throw new Error('Invalid HDMI recording chunk.');
    }
    record.writing = record.file.writeFile(bytes);
    try {
      await record.writing;
      record.bytes += bytes.length;
    } catch (error) {
      record.error = error;
      throw error;
    } finally {
      record.writing = undefined;
    }
  }

  async function finish(id, save) {
    const record = active;
    if (!record || record.id !== id) throw new Error('HDMI recording has closed.');
    active = undefined;
    if (!record.file) return;
    finalizing = true;
    try {
      try {
        await record.writing;
      } finally {
        await record.file.close();
      }
      if (save) {
        if (record.error) throw record.error;
        if (!record.bytes) throw new Error('The capture card produced no video data.');
        await fs.rename(record.part, record.target);
        return path.basename(record.target);
      }
    } finally {
      try { await fs.rm(record.part, { force: true }); }
      finally { finalizing = false; }
    }
  }

  function discard() {
    if (active) void finish(active.id, false).catch(() => {});
  }

  return { start, append, finish, discard, busy: () => Boolean(active?.file || finalizing) };
}

module.exports = { createHdmiRecorder };
