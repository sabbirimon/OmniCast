'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createTaskQueue } = require('../src/task-queue.cjs');

function fixture(t, perform) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-tasks-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const options = { file: path.join(root, 'queue.json'), perform };
  const action = { type: 'key', key: 'wake' };
  const job = { name: 'Desk setup', due: Date.now(), repeat: 'once', keys: ['serial:A', 'serial:B'],
    steps: [{ waitMs: 0, action }, { waitMs: 0, action }] };
  return { options, job };
}
test('queue keeps failed phones out of later steps and persists per-phone outcomes', async t => {
  const calls = [];
  const { options, job } = fixture(t, async keys => {
    calls.push(keys);
    return keys.map(key => key.endsWith('A') ? { key, ok: true } : { key, ok: false, error: 'Offline' });
  });
  let q = createTaskQueue(options);
  q.enqueue(job);
  q = createTaskQueue(options);
  await Promise.all([q.tick(), q.tick()]);
  assert.deepEqual(calls, [job.keys, ['serial:A']]);
  const [saved] = createTaskQueue(options).list();
  assert.equal(saved.status, 'failed');
  assert.deepEqual(saved.history[0].rows.map(r => r.completed), [2,0]);
  q.manage(saved.id, 'retry');
  q.manage(saved.id, 'cancel');
  q.manage(saved.id, 'remove');
  assert.deepEqual(q.list(), []);
});
test('cancelling a timed wait prevents input and unfinished runs never restart automatically', async t => {
  const { options, job } = fixture(t, async () => assert.fail('Unexpected input'));
  const q = createTaskQueue(options);
  job.steps[0].waitMs = 20000;
  q.enqueue(job);
  const run = q.tick();
  q.manage(q.list()[0].id, 'cancel');
  await run;
  assert.equal(q.list()[0].status, 'cancelled');
  const [stored] = JSON.parse(fs.readFileSync(options.file));
  fs.writeFileSync(options.file, JSON.stringify([{ ...stored, status: 'running' }]));
  assert.equal(createTaskQueue(options).list()[0].status, 'interrupted');
});
test('recurring tasks run once after downtime and advance to the next future slot', async t => {
  const { options, job } = fixture(t, async keys => keys.map(key => ({ key, ok:true })));
  const q = createTaskQueue(options);
  q.enqueue({ ...job, due: job.due - 3 * 86400000, repeat: 'daily' });
  await q.tick();
  await q.tick();
  const [next] = q.list();
  assert.equal(next.history.length, 1);
  assert.equal(next.due, job.due + 86400000);
});
