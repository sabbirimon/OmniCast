'use strict';

// The mark the app shows.
//
// There are three places the mark is needed, and each of them wants the file
// from a different place:
//
//   - the dock, when the app is running. On macOS the dock takes the icon
//     from the app bundle, and when the app runs from a development checkout
//     there is no bundle, so the icon has to be set by hand.
//   - the window, on Windows and Linux.
//   - the bundle itself, when the app is packaged.
//
// The one file is `assets/omnicast.icns` for macOS, `assets/omnicast.ico` for
// Windows and `assets/omnicast.png` for the rest. The picture is the same in
// all three, because it is one mark.
//
// The dock icon is set from the file that is next to the code, and from the
// resources folder of the bundle, whichever exists. Both are tried, because
// the code is inside the archive when the app is packaged and outside it when
// it is not.

const fs = require('node:fs');
const path = require('node:path');

// The picture of the mark, as a picture file Electron can read.
const ICON_FILES = ['omnicast.png', 'omnicast.ico', 'omnicast.icns'];

// Every place the mark might be, in the order they are tried.
//
// The folder of the code comes first, because that is where the picture is
// when the app runs from a checkout. The resources folder comes second,
// because that is where the bundle puts it when the app is packaged.
function iconCandidates(root, resourcesPath) {
  const list = [];
  if (root) {
    for (const name of ICON_FILES) {
      list.push(path.join(root, 'assets', name));
      list.push(path.join(root, '..', 'assets', name));
      list.push(path.join(root, 'ui', name));
      list.push(path.join(root, 'src', 'ui', name));
    }
  }
  if (resourcesPath) {
    for (const name of ICON_FILES) list.push(path.join(resourcesPath, name));
  }
  return list;
}

// The first mark that exists and can be read.
//
// A file that exists but cannot be read is not the mark, so it is skipped
// rather than used, because an icon that fails to load leaves the platform's
// own mark on the screen, which is the very thing this is here to stop.
function findIcon(root, resourcesPath) {
  for (const candidate of iconCandidates(root, resourcesPath)) {
    try {
      const stat = fs.statSync(candidate);
      if (!stat.isFile() || stat.size === 0) continue;
      return candidate;
    } catch { /* It is not there. */ }
  }
  return '';
}

module.exports = { ICON_FILES, iconCandidates, findIcon };
