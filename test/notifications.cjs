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

test('reading one version changes its unread count once and preserves a newer post', () => {
  const {markNotificationsRead} = require('../src/notifications.cjs');
  const feed = updateFeed([], [{key:'a', updated:1}, {key:'b', updated:2}]);
  for (let i = 0; i < 2; i++) markNotificationsRead(feed,'a',1);
  assert.equal(feed.filter(item => item.unread).length,1);
  markNotificationsRead(feed,'b',1);
  assert.equal(feed[1].unread,true);
  markNotificationsRead(feed,'b',2);
  assert.equal(feed.filter(item => item.unread).length,0);
});

test('Android notification keys survive object replacement and longer message text is retained', () => {
  const record = sample.replace('id=1)', 'id=1 key=0|com.example.app|1|null|42: Notification(channel=inbox))')
    + '    android.bigText=String (Longer message)\n';
  const [first] = readNotifications(record);
  const [replaced] = readNotifications(record.replace('0x87ac','0x1234'));
  assert.equal(first.key,replaced.key);
  assert.equal(first.bigText,'Longer message');
  assert.notEqual(first.key,readNotifications(record.replace('|1|null','|2|null'))[0].key);
});

test('expanded notification text preserves extra lines and ends at the next notification field', () => {
  const filtered = sample + '    android.bigText=String (First line\ncontinued>second line\ncontinued>third line)\n'
    + '    android.subText=String (Account)\n';
  const [item] = readNotifications(filtered);
  assert.equal(item.bigText,'First line\nsecond line\nthird line');
  assert.equal(item.subText,'Account');
  assert(!notificationCommand().includes('continued>'));
});

test('notification launches resolve an explicit component in the posting Android profile', async () => {
  const {resolveLauncher} = require('../src/devices.cjs');
  const pkg = 'com.glasswire.android';
  const entry = pkg + '/.presentation.activities.start.StartActivity';
  const route = ['-t','3'];
  const adb = async args => {
    assert.deepEqual(args,[...route,'shell','cmd','package','resolve-activity','--brief','--user','10',
      '-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-p',pkg]);
    return 'priority=0 preferredOrder=0\n' + entry + '\n';
  };
  assert.equal(await resolveLauncher(adb,route,pkg,['--user','10']),entry);
  for (const result of ['No activity found','another.package/.Launcher']) {
    await assert.rejects(resolveLauncher(async () => result,route,pkg),/no available launcher/);
  }
});
