'use strict';
// Playing a recording or a media file.
//
// VLC is the player. It is not bundled: it is a GPL program, and OmniCast has
// no licence of its own, so shipping VLC inside the app would make the whole
// app GPL. The installed VLC is started as a program of its own instead, which
// is the same thing a person does when they double-click a file. Nothing of
// VLC is copied into this repository, and nothing here links against it.
//
// When VLC is not installed the file is handed to the system the way it always
// was, so a machine without VLC still opens the recording in whatever it has.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

// The places VLC is found on each system. The first one that exists is used.
const LOCATIONS = {
  darwin: ['/Applications/VLC.app/Contents/MacOS/VLC'],
  win32: [
    path.join(process.env['PROGRAMFILES'] || 'C:\\Program Files', 'VideoLAN\\VLC\\vlc.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'VideoLAN\\VLC\\vlc.exe'),
  ],
  linux: ['/usr/bin/vlc', '/usr/local/bin/vlc', '/snap/bin/vlc', '/var/lib/flatpak/exports/bin/org.videolan.VLC'],
};

// The kinds of file that are worth handing to VLC. A picture or a text file
// is opened by the system as before.
const MEDIA = /\.(mp4|m4a|mkv|webm|mov|avi|flv|wmv|3gp|ts|m2ts|mpg|mpeg|vob|ogv|opus|ogg|wav|flac|aac|mp3|amr|aiff?|m4b|weba)$/i;

function isMedia(name) {
  return MEDIA.test(String(name || ''));
}

// Where VLC is, or null when it is not installed.
function find(platform = process.platform, exists = fs.existsSync) {
  for (const candidate of LOCATIONS[platform] || []) {
    if (candidate && exists(candidate)) return candidate;
  }
  return null;
}

// Start VLC on the file. It is detached and left running on its own, so that
// closing OmniCast does not close the video the person is watching.
//
// Only the options every platform accepts are passed. The Qt ones that are
// often seen in examples -- --no-qt-privacy-ask, --no-qt-updates-notif -- are
// refused by the macOS build, which made VLC print "unknown option" and quit
// before the file was opened.
function open(file, platform = process.platform, exists = fs.existsSync, start = spawn) {
  const player = find(platform, exists);
  if (!player) return null;
  const args = ['--play-and-exit', file];
  const child = start(player, args, { detached: true, stdio: 'ignore' });
  child.unref?.();
  return { player, args };
}

module.exports = { LOCATIONS, MEDIA, isMedia, find, open };
