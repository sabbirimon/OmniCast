'use strict';

// The notifications of the app.
//
// The app says things that happened: a phone was connected, a phone was
// disconnected, a mirror stopped, a command failed, a phone is too old for
// something. Some of them are a popup that waits to be read, and some of
// them are only a line in the Logs page.
//
// A person can have several phones connected at the same time, so a
// notification that does not say which phone it is about is a notification
// they cannot act on. Every notice here carries the name of the phone and
// its model, so the person knows at once which phone it was.
//
// The module is in a file of its own because the rule of what a notice says
// has to be proved, and the page and the main process must not disagree
// about it.

// The kinds of notice.
//
//   info    — something happened. The phone connected, a mirror started.
//   caution — something did not work. The phone cannot do what was asked.
//   error   — something broke. The app or the phone failed outright.
//   success — something worked.
//
// The kinds are the same as the kinds of the popup, so a notice can be shown
// as one without a second table.
const KINDS = ['info', 'caution', 'error', 'success'];

// How many notices are kept.
//
// The list is short on purpose: it is a panel of what just happened, not a
// history. The Logs page holds the history.
const LIMIT = 40;

// The name of a phone, with its model.
//
// The name is what the person knows the phone by, and the model is what the
// phone says about itself. Both are shown, because a person with two phones
// of the same name — two Pixel 7s, one for work and one for home — tells
// them apart by the connection, and the model narrows it further.
function phoneLabel(phone) {
  const name = phone?.name || phone?.title || phone?.model || '';
  const model = phone?.model || '';
  if (!model || model === name) return name;
  return name + ' (' + model + ')';
}

// Make a notice.
//
// The phone is optional: a notice that is about the app itself and not about
// a phone carries no name.
//
// @param {object} options what the notice says
// @param {string} options.message what happened
// @param {string} [options.kind] the kind of notice
// @param {object} [options.phone] the phone it is about
// @param {string} [options.detail] the technical line under the message
// @param {string} [options.title] what it is about, in the person's words
// @return {object} the notice
function notice(options = {}) {
  const kind = KINDS.includes(options.kind) ? options.kind : 'info';
  const phone = options.phone || null;
  return {
    time: Number(options.time) || Date.now(),
    kind,
    // What happened. The phone is named in the message itself, so a notice
    // that is read on its own still says which phone it was about.
    message: String(options.message || ''),
    title: String(options.title || ''),
    detail: String(options.detail || ''),
    // The phone, named once more as its own field, so the page can put it in
    // a tag without having to take it out of the message.
    phone: phone ? phoneLabel(phone) : '',
    model: phone?.model || '',
  };
}

// The same notice twice is one notice.
//
// The person pressed the same button twice, or the phone said the same thing
// twice, and the app must not pile up the same line.
function sameNotice(one, other) {
  return Boolean(one && other) && one.kind === other.kind
    && one.message === other.message && one.phone === other.phone;
}

// Put a notice at the top of a list.
//
// The newest is on top, and the list is kept short.
function add(list, entry) {
  const answer = Array.isArray(list) ? [...list] : [];
  const index = answer.findIndex((item) => sameNotice(item, entry));
  if (index >= 0) answer.splice(index, 1);
  answer.unshift(entry);
  return answer.slice(0, LIMIT);
}

// The notices that are worth a popup.
//
// A success fades on its own, so it is not worth a notice that waits. An
// error and a caution wait to be read, and an information is worth one when
// the person is not looking at the app at that moment.
function worthPopup(entry) {
  return entry?.kind === 'error' || entry?.kind === 'caution';
}

module.exports = {
  KINDS,
  LIMIT,
  add,
  notice,
  phoneLabel,
  sameNotice,
  worthPopup,
};
