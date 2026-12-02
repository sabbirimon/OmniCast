'use strict';

const { createHash } = require('node:crypto');

function notificationCommand(preview = false) {
  const details = preview ? '|^[[:space:]]*android\\.(title|text)=' : '';
  return 'dumpsys notification' + (preview ? ' --noredact' : '')
    + " | awk '/^[[:space:]]*Notification List:[[:space:]]*$/ { active=1; print; next }"
    + " active && /^[[:space:]]*(mArchive=|Snoozed notifications:|Enqueued Notifications:|Ranking Config:|Notification listeners:)/ { active=0 }"
    + ' active && /NotificationRecord\\(0x|^[[:space:]]*mUpdateTimeMs=' + details + "/ { print }'";
}

function readNotifications(output) {
  if (!/^\s*Notification List:\s*$/m.test(output)) return null;
  const items = [];
  let current;
  for (const line of output.split(/\r?\n/)) {
    const record = /^\s*NotificationRecord\(0x([a-f0-9]+):\s+pkg=([a-zA-Z0-9._]+)\b/.exec(line);
    if (record) {
      const [, instance, packageName] = record;
      const key = createHash('sha256').update(packageName + '|' + instance).digest('hex').slice(0, 20);
      current = { key, packageName, updated: 0 };
      items.push(current);
      continue;
    }
    if (!current) continue;
    const timestamp = /^\s*mUpdateTimeMs=(\d+)/.exec(line)?.[1];
    if (timestamp) current.updated = Number(timestamp);
    const text = /^\s*android\.(title|text)=[\w.$]+\s*\((.*)\)\s*$/.exec(line);
    if (text) current[text[1]] = text[2].trim().slice(0, 500);
  }
  return items.sort((a, b) => b.updated - a.updated);
}

function updateFeed(previous, notifications) {
  const byKey = new Map(previous.map((item) => [item.key, item]));
  return notifications.map(({ key, packageName, updated }) => {
    const prior = byKey.get(key);
    return { key, packageName, updated, unread: !prior || prior.updated !== updated || prior.unread };
  });
}

function notificationsUnlocked(policy) {
  const statuses = [...policy.matchAll(/^\s*(?:showingAndNotOccluded|mIsShowing|showing)=(true|false)\s*$/gm)];
  return statuses.length > 0 && statuses.every(([, showing]) => showing === 'false');
}

module.exports = { notificationCommand, notificationsUnlocked, readNotifications, updateFeed };
