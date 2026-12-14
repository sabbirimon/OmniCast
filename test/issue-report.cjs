const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {createReporter} = require('../src/issue-report.cjs');

test('optional public issue drafts and minimal opt-in crash reporting', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-report-'));
  t.after(() => fs.rmSync(dir, {recursive:true,force:true}));
  const sent = [], opened = [];
  const reporter = createReporter({dir, version:'fixture', send: (...args) => sent.push(args), openExternal: url => opened.push(url)});
  const {handle, record} = reporter;
  record('Renderer crash');
  await handle('flush');
  assert.equal(await handle('status'), 'false');
  assert.equal(sent.length, 0);
  await handle('browser', 'Broken image & photo', 'Approved log only');
  assert.equal(new URL(opened[0]).searchParams.get('title'), 'Broken image & photo');
  await handle('submit', 'Issue title', 'Only this log');
  assert.deepEqual(sent[0], ['Issue title','Only this log']);
  await assert.rejects(handle('submit', '', 'details'));
  await handle('enable');
  record('Private path or stack');
  await handle('flush');
  assert.equal(sent.length, 1);
  record('Renderer crash');
  await handle('flush');
  assert.deepEqual(sent[1], ['Automatic crash report', 'OmniCast fixture\nPlatform: ' + process.platform + '\nCategory: Renderer crash']);
  record('Renderer crash');
  await handle('flush');
  assert.equal(sent.length, 2);
  await handle('disable');
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('the reports that were filed are kept, so the Logs page can show them', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-reports-'));
  const reporter = createReporter({dir, version:'fixture', send: () => {}, openExternal: () => {}});
  assert.deepEqual(reporter.reports(), []);
  reporter.record('Renderer crash');
  reporter.record('Interface failure');
  const reports = reporter.reports();
  assert.equal(reports.length, 2);
  assert.equal(reports[0].category, 'Interface failure');
  assert.equal(reports[1].category, 'Renderer crash');
  assert.ok(reports[0].time > 0);
  assert.equal(reports[0].title, 'Interface failure');
});

test('a category that is not one of the known ones is not kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-reports-'));
  const reporter = createReporter({dir, version:'fixture', send: () => {}, openExternal: () => {}});
  reporter.record('Something else entirely');
  assert.deepEqual(reporter.reports(), []);
});

test('the reports do not carry a serial or a path', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-reports-'));
  const reporter = createReporter({dir, version:'fixture', send: () => {}, openExternal: () => {}});
  reporter.record('Main process failure');
  const [report] = reporter.reports();
  assert.ok(!/\/Users\/|\/home\/|[A-Z0-9]{8,}/.test(report.message));
});
