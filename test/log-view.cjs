'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  eventKinds,
  eventSummary,
  failureCount,
  filterEvents,
  filterReports,
  isFailure,
  reportCategories,
  reportSummary,
  rules,
} = require('../src/log-view.cjs');

const sample = [
  { time: 3, type: 'Connection', message: 'The phone connected over USB.' },
  { time: 2, type: 'Relay', message: 'The relay socket opened.' },
  { time: 1, type: 'Error', message: 'The mirror engine exited.' },
];

test('an event whose type says so is a failure', () => {
  assert.equal(isFailure(sample[2]), true);
  assert.equal(isFailure(sample[0]), false);
  assert.equal(isFailure(null), false);
});

test('a message that says the app could not do something is a failure', () => {
  assert.equal(isFailure({ type: 'Info', message: 'The clipboard could not be read.' }), true);
  assert.equal(isFailure({ type: 'Info', message: 'The phone refused that change.' }), true);
  assert.equal(isFailure({ type: 'Info', message: 'The transfer timed out.' }), true);
  assert.equal(isFailure({ type: 'Info', message: 'The phone connected over USB.' }), false);
});

test('the search finds a word in the type or the message', () => {
  assert.deepEqual(filterEvents(sample, { search: 'relay' }).map(event => event.type), ['Relay']);
  assert.deepEqual(filterEvents(sample, { search: 'USB' }).map(event => event.type), ['Connection']);
  assert.equal(filterEvents(sample, { search: 'nothing here' }).length, 0);
  assert.equal(filterEvents(sample, { search: '' }).length, 3);
});

test('the search does not care about capital letters', () => {
  assert.equal(filterEvents(sample, { search: 'RELAY' }).length, 1);
  assert.equal(filterEvents(sample, { search: 'relay' }).length, 1);
});

test('the kind filter keeps only that kind', () => {
  assert.deepEqual(filterEvents(sample, { kind: 'Relay' }).map(event => event.type), ['Relay']);
  assert.equal(filterEvents(sample, { kind: 'Nothing' }).length, 0);
});

test('the failures-only filter keeps only the failures', () => {
  const shown = filterEvents(sample, { failuresOnly: true });
  assert.equal(shown.length, 1);
  assert.equal(shown[0].type, 'Error');
});

test('the filters work together', () => {
  assert.equal(filterEvents(sample, { search: 'the', kind: 'Relay' }).length, 1);
  // The kind and the word must both be true, so a word that is in the
  // message of another kind does not come through.
  assert.equal(filterEvents(sample, { search: 'USB', kind: 'Error' }).length, 0);
  assert.equal(filterEvents(sample, { failuresOnly: true, kind: 'Relay' }).length, 0);
  assert.equal(filterEvents(sample, { failuresOnly: true, kind: 'Error' }).length, 1);
});

test('the kinds of the list come from the list itself, with their counts', () => {
  const kinds = eventKinds(sample);
  assert.deepEqual(kinds, [{ type: 'Connection', count: 1 }, { type: 'Error', count: 1 }, { type: 'Relay', count: 1 }]);
  assert.deepEqual(eventKinds([{ type: 'Relay', message: 'a' }, { type: 'Relay', message: 'b' }]),
    [{ type: 'Relay', count: 2 }]);
});

test('the kinds are ordered by how many there are', () => {
  const kinds = eventKinds([
    { type: 'Relay', message: 'a' }, { type: 'Relay', message: 'b' },
    { type: 'Connection', message: 'c' },
  ]);
  assert.equal(kinds[0].type, 'Relay');
  assert.equal(kinds[0].count, 2);
});

test('an empty log has no kinds', () => {
  assert.deepEqual(eventKinds([]), []);
  assert.deepEqual(eventKinds(null), []);
});

test('the reports are filtered by their kind and by a word', () => {
  const reports = [
    { time: 2, category: 'Renderer crash', title: 'The page failed', message: 'A canvas was missing.' },
    { time: 1, category: 'Main process failure', title: 'The engine died', message: 'The mirror engine exited.' },
  ];
  assert.equal(filterReports(reports, { category: 'Renderer crash' }).length, 1);
  assert.equal(filterReports(reports, { search: 'canvas' }).length, 1);
  assert.equal(filterReports(reports, { search: 'engine' }).length, 1);
  assert.equal(filterReports(reports, { category: 'Nothing' }).length, 0);
  assert.equal(filterReports(reports, {}).length, 2);
});

test('the categories of the reports come from the reports themselves', () => {
  const reports = [
    { category: 'Renderer crash' }, { category: 'Renderer crash' }, { category: 'Interface failure' },
  ];
  const kinds = reportCategories(reports);
  assert.equal(kinds[0].category, 'Renderer crash');
  assert.equal(kinds[0].count, 2);
  assert.equal(kinds.length, 2);
});

test('the number of failures in the events is counted', () => {
  assert.equal(failureCount(sample), 1);
  assert.equal(failureCount([]), 0);
  assert.equal(failureCount(null), 0);
});

test('the summary says how many are shown out of how many there are', () => {
  assert.equal(eventSummary([], 0), 'No events yet.');
  assert.equal(eventSummary(sample, 3), '3 events.');
  assert.equal(eventSummary(sample, 1), '1 of 3 events.');
  assert.equal(eventSummary([sample[0]], 1), '1 event.');
});

test('the summary of the reports says the same', () => {
  assert.equal(reportSummary([], 0), 'No bug or crash reports yet.');
  assert.equal(reportSummary([{ category: 'x' }], 1), '1 report.');
  assert.equal(reportSummary([{ category: 'x' }, { category: 'y' }], 2), '2 reports.');
  assert.equal(reportSummary([{ category: 'x' }, { category: 'y' }], 1), '1 of 2 reports.');
});

test('the rules are the ones the page is given', () => {
  const rule = rules();
  assert.ok(rule.failureTypes.includes('Error'));
  assert.ok(rule.failureTypes.includes('Crash'));
  assert.ok(rule.failureWords.includes('failed'));
  assert.ok(rule.reportCategories.includes('Renderer crash'));
  // The rules are a copy, so a page cannot change them for the main process.
  rule.failureTypes.push('Nonsense');
  assert.equal(rules().failureTypes.includes('Nonsense'), false);
});

test('the rules can be given to the page as they are', () => {
  const rule = rules();
  assert.deepEqual(JSON.parse(JSON.stringify(rule)), rule);
});
