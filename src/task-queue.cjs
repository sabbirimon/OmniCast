'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { checkAction, members } = require('./group-control.cjs');

function validateSequence(name, steps) {
  if (typeof name !== 'string' || !name.trim() || name.length > 64 ||
      !Array.isArray(steps) || !steps.length || steps.length > 256)
    throw new Error('Choose a named sequence with 1 to 256 actions.');
  for (const step of steps) {
    if (!Number.isInteger(step?.waitMs) || step.waitMs < 0 || step.waitMs > 30000)
      throw new Error('Each delay must be between 0 and 30 seconds.');
    checkAction(step.action);
  }
}

function createTaskQueue({ file, perform, publish = () => {} }) {
  let jobs = [];
  let running;
  if (fs.existsSync(file)) {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(stored) || stored.some(job => !Array.isArray(job?.history) || !Array.isArray(job.keys) || !Array.isArray(job.steps)))
      throw new Error('Invalid task queue file.');
    jobs = stored;
  }
  function save(next) {
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    jobs = next;
    publish();
  }
  if (jobs.some(job => job.status === 'running')) {
    save(jobs.map(job => job.status === 'running' ? { ...job, status: 'interrupted' } : job));
  }
  function update(id, changes) {
    save(jobs.map(job => job.id === id ? { ...job, ...changes } : job));
  }
  function enqueue({ name, steps, keys, due, repeat }) {
    validateSequence(name, steps);
    const targets = members(keys);
    if (!Number.isSafeInteger(due) || due < 0 || due > 8640000000000000 ||
        !['once', 'daily'].includes(repeat)) throw new Error('Choose a valid run time and frequency.');
    if (targets.some(k => !/^(serial|wireless|emulator):/.test(k))) throw new Error('Scheduling requires stable device identities.');
    if (jobs.length >= 100) throw new Error('Remove a finished task before adding another.');
    save([...jobs, { id: randomUUID(), name: name.trim(), steps, keys: targets, due,
      repeat, status: 'queued', history: [] }]);
  }
  function manage(id, action) {
    const job = jobs.find(item => item.id === id);
    if (!job) throw new Error('Task no longer exists.');
    if (action === 'cancel' && job.status === 'running') { running?.abort(); return; }
    if (action === 'cancel' && job.status === 'queued') return update(id, { status: 'cancelled' });
    if (['running', 'queued'].includes(job.status)) throw new Error('Cancel the task first.');
    if (action === 'retry') return update(id, { due: Date.now(), status: 'queued' });
    if (action === 'remove') return save(jobs.filter(item => item.id !== id));
    throw new Error('Unknown task action.');
  }
  function list() {
    return jobs.map(({ steps, ...job }) => ({ ...job, count: steps.length }));
  }
  async function tick(now = Date.now()) {
    if (running) return;
    const job = jobs.filter(j => j.status === 'queued' && j.due <= now).sort((a,b) => a.due-b.due)[0];
    if (!job) return;
    const controller = new AbortController();
    running = controller;
    const results = new Map(job.keys.map(key => [key, { key, completed: 0 }]));
    try {
      update(job.id, { status: 'running' });
      let keys = job.keys;
      for (const step of job.steps) {
        if (step.waitMs) await delay(step.waitMs, undefined, { signal: controller.signal });
        if (controller.signal.aborted) break;
        const rows = await perform(keys, step.action);
        for (const row of rows) {
          const result = results.get(row.key);
          if (row.ok) result.completed++;
          else result.error = row.error;
        }
        keys = rows.filter(row => row.ok).map(row => row.key);
        if (!keys.length) break;
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        for (const row of results.values()) row.error ||= error.message;
      }
    } finally {
      try {
        const rows = [...results.values()];
        const status = controller.signal.aborted ? 'cancelled' : rows.some(r => r.error) ? 'failed' : 'completed';
        const finished = Date.now();
        const history = [...job.history, { finished, status, rows }].slice(-10);
        if (status === 'completed' && job.repeat === 'daily') {
          const period = 24 * 60 * 60 * 1000;
          const due = job.due + (1 + Math.floor((finished - job.due) / period)) * period;
          update(job.id, { status: 'queued', due, history });
        } else update(job.id, { status, history });
      } finally { running = undefined; }
    }
  }
  return { enqueue, manage, list, tick, busy: () => Boolean(running) };
}

module.exports = { createTaskQueue, validateSequence };
