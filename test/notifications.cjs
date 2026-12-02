'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { notificationCommand, notificationsUnlocked, readNotifications, updateFeed } = require('../src/notifications.cjs');

const sample = 'Notification List:\n'
  + 'NotificationRecord(0x87ac: pkg=com.example.app user=UserHandle{0} id=1)\n'
  + '    mUpdateTimeMs=1794865212707(2026-11-17 03:40:12)\n'
  + '    android.title=String (A title)\n    android.text=SpannableString (Message to review)\n';

test('background notification reads use redacted metadata', () => {
  assert(!notificationCommand().includes('--noredact'));
  assert(notificationCommand(true).includes('--noredact'));
  const parsed = readNotifications(sample);
  assert.equal(parsed[0].title, 'A title');
  const [item] = updateFeed([], parsed);
  assert.equal(item.packageName, 'com.example.app');
  assert.equal(item.updated, 1794865212707);
  assert.equal(item.unread, true);
  assert.equal(item.title, undefined);
  assert.equal(item.text, undefined);
});

test('marking a notification read survives a poll and a repost turns the badge back on', () => {
  const parsed = readNotifications(sample);
  const previous = updateFeed([], parsed);
  previous[0].unread = false;
  assert.equal(updateFeed(previous, parsed)[0].unread, false);
  assert.equal(updateFeed(previous, [{ ...parsed[0], updated: parsed[0].updated + 2000 }])[0].unread, true);
  assert.deepEqual(updateFeed(previous, []), []);
});

test('an empty active list is distinct from an unsupported Android dump', () => {
  assert.deepEqual(readNotifications('  Notification List:\n'), []);
  assert.equal(readNotifications('Unknown command'), null);
});

test('previews require an explicitly unlocked Android device', () => {
  assert.equal(notificationsUnlocked('showingAndNotOccluded=true'), false);
  assert.equal(notificationsUnlocked('  showing=false\n    mIsShowing=false'), true);
  assert.equal(notificationsUnlocked('showing=true\n mIsShowing=false'), false);
  assert.equal(notificationsUnlocked('unknown lock state'), false);
});
