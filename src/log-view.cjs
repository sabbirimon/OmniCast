'use strict';

// The Logs page has two lists, and they answer two different questions.
//
//   The events are what happened: a phone connected, a mirror started, a
//   transfer finished. There are many of them, they come and go, and the
//   person reads them to see what the app was doing.
//
//   The bug reports are what went wrong: the app crashed, the interface
//   failed, the mirror engine died. There are few of them, each one is a
//   thing that should be reported, and the person reads them to decide
//   whether to file a report.
//
// Mixing them is why the page was hard to use: a failure was buried in a
//   list of ordinary events, and there was no way to say "only the failures".
// So the two lists are separate, each with its own filter.
//
// The rules are data, so the page can be given them in the state and use the
// very same rules the main process uses.

// The kinds of event that are a failure rather than an ordinary event.
//
// The list is a set of words, because the type of an event is written by
// hand at the place the event happens. A type that is not in this set is an
// ordinary event.
const FAILURE_TYPES = ['Error', 'Failure', 'Crash', 'USB warning'];

// The words that say an event was a failure, even under an ordinary type.
//
// The app uses these words when it gives up, so a message that holds one of
// them is a failure even if the type does not say so.
const FAILURE_WORDS = [
  'failed', 'failure', 'could not', 'cannot', 'unable', 'refused', 'denied', 'timed out', 'crashed',
];

// The categories of a crash report.
//
// The reporter files one of these, and the page shows it.
const REPORT_CATEGORIES = ['Interface failure', 'Renderer crash', 'Main process failure'];

// The rules, as the page receives them.
//
// The page cannot require() the module, so the rules are published in the
// state and the page uses these very same words.
function rules() {
  return {
    failureTypes: [...FAILURE_TYPES],
    failureWords: [...FAILURE_WORDS],
    reportCategories: [...REPORT_CATEGORIES],
  };
}

// Is this event a failure?
//
// A failure is an event whose type says so, or whose message says the app
// could not do something.
function isFailure(event, rule = rules()) {
  if (!event) return false;
  if (rule.failureTypes.includes(String(event.type || ''))) return true;
  const message = String(event.message || '').toLowerCase();
  return rule.failureWords.some((word) => message.includes(word));
}

// The events, newest first, with the ones that are not wanted removed.
//
// The search is a plain text search over the type and the message, so
// "relay" finds the relay events and "phone" finds any event that mentions
// the phone.
function filterEvents(events, { search = '', kind = '', failuresOnly = false } = {}, rule = rules()) {
  const list = Array.isArray(events) ? events : [];
  const needle = String(search || '').trim().toLowerCase();
  return list.filter((event) => {
    if (!event) return false;
    if (kind && String(event.type || '') !== kind) return false;
    if (failuresOnly && !isFailure(event, rule)) return false;
    if (!needle) return true;
    const type = String(event.type || '').toLowerCase();
    const message = String(event.message || '').toLowerCase();
    return type.includes(needle) || message.includes(needle);
  });
}

// The kinds of event in the list, with how many of each there are.
//
// The page builds the filter from this, so the choices are the ones the
// log actually holds rather than a list written out by hand.
function eventKinds(events) {
  const counts = new Map();
  for (const event of Array.isArray(events) ? events : []) {
    if (!event) continue;
    const type = String(event.type || 'Event');
    counts.set(type, (counts.get(type) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type));
}

// The bug and crash reports, newest first.
//
// A report is a failure that was filed, so it carries the category the
// reporter used and the time it happened.
function filterReports(reports, { search = '', category = '' } = {}) {
  const list = Array.isArray(reports) ? reports : [];
  const needle = String(search || '').trim().toLowerCase();
  const wanted = String(category || '').trim();
  return list.filter((report) => {
    if (!report) return false;
    if (wanted && String(report.category || '') !== wanted) return false;
    if (!needle) return true;
    const title = String(report.title || '').toLowerCase();
    const text = String(report.message || '').toLowerCase();
    const kind = String(report.category || '').toLowerCase();
    return title.includes(needle) || text.includes(needle) || kind.includes(needle);
  });
}

// The categories of report in the list.
//
// The page builds the second filter from this.
function reportCategories(reports) {
  const counts = new Map();
  for (const report of Array.isArray(reports) ? reports : []) {
    if (!report) continue;
    const category = String(report.category || 'Failure');
    counts.set(category, (counts.get(category) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

// How many of the events are failures.
//
// The page shows the number next to the failures filter, so the person knows
// there is something to look at before they click it.
function failureCount(events, rule = rules()) {
  return (Array.isArray(events) ? events : []).filter((event) => isFailure(event, rule)).length;
}

// The summary line of the events list.
//
// It says how many are shown out of how many there are, so a filter that
// hides something is never silent.
function eventSummary(events, shown) {
  const total = (Array.isArray(events) ? events : []).length;
  if (!total) return 'No events yet.';
  if (shown === total) return total + (total === 1 ? ' event.' : ' events.');
  return shown + ' of ' + total + ' events.';
}

// The summary line of the reports list.
function reportSummary(reports, shown) {
  const total = (Array.isArray(reports) ? reports : []).length;
  if (!total) return 'No bug or crash reports yet.';
  if (shown === total) return total + (total === 1 ? ' report.' : ' reports.');
  return shown + ' of ' + total + ' reports.';
}

module.exports = {
  FAILURE_TYPES,
  FAILURE_WORDS,
  REPORT_CATEGORIES,
  eventKinds,
  eventSummary,
  failureCount,
  filterEvents,
  filterReports,
  isFailure,
  reportCategories,
  reportSummary,
  rules,
};
