#!/usr/bin/env node
'use strict';

// The icon of the app.
//
// The mark is drawn once, in assets/omnicast.svg, and every platform's icon
// is made from it:
//
//   assets/omnicast.png   the picture the page and the mirror window show
//   assets/omnicast.icns  the bundle icon on macOS
//   assets/omnicast.ico   the bundle icon on Windows
//
// The icons are generated rather than drawn by hand, because a hand-drawn
// icon drifts from the mark: the .icns and the .png end up looking like two
// different apps. One source, one mark.
//
// The tools it needs are the ones macOS ships with — rsvg-convert for the
// drawing, iconutil for the bundle.
//
//   node scripts/build-icons.cjs

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const assets = path.join(root, 'assets');
const svg = path.join(assets, 'omnicast.svg');

// The sizes the macOS bundle wants. The name of the file is the size and
// the kind of picture, and iconutil reads the names, not the pictures.
const ICNS_SIZES = [
  ['icon_16x16.png', 16],
  ['icon_16x16@2x.png', 32],
  ['icon_32x32.png', 32],
  ['icon_32x32@2x.png', 64],
  ['icon_128x128.png', 128],
  ['icon_128x128@2x.png', 256],
  ['icon_256x256.png', 256],
  ['icon_256x256@2x.png', 512],
  ['icon_512x512.png', 512],
  ['icon_512x512@2x.png', 1024],
];

// The sizes the Windows bundle wants.
const ICO_SIZES = [16, 32, 48, 64, 128, 256];

// The size of the plain picture.
const PNG_SIZE = 512;

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error || result.status !== 0) {
    throw result.error || new Error(command + ' failed with ' + result.status);
  }
}

function have(command) {
  return spawnSync('which', [command], { stdio: 'ignore' }).status === 0;
}

/**
 * Draw the mark at a size.
 *
 * @param {string} file where the picture is written
 * @param {number} size how wide and high it is
 */
function draw(file, size) {
  run('rsvg-convert', ['-w', String(size), '-h', String(size), svg, '-o', file]);
}

/**
 * The Windows icon.
 *
 * The file holds a header, then one entry per picture, then the pictures
 * themselves. The pictures are PNGs, which Windows has understood for the
 * small sizes since Windows Vista, and which keep the mark sharp.
 *
 * @param {string} file where the icon is written
 * @param {string} folder the folder that holds the drawn pictures
 */
function writeIco(file, folder) {
  const pictures = ICO_SIZES.map((size) => fs.readFileSync(path.join(folder, size + '.png')));
  const header = Buffer.alloc(6 + 16 * pictures.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let offset = header.length;
  pictures.forEach((picture, index) => {
    const at = 6 + index * 16;
    const size = ICO_SIZES[index];
    // A size of 256 does not fit in a byte, so it is written as zero, which
    // is what the format says a zero means.
    header[at] = size >= 256 ? 0 : size;
    header[at + 1] = size >= 256 ? 0 : size;
    header[at + 2] = 0;
    header[at + 3] = 0;
    header.writeUInt16LE(1, at + 4);
    header.writeUInt16LE(32, at + 6);
    header.writeUInt32LE(picture.length, at + 8);
    header.writeUInt32LE(offset, at + 12);
    offset += picture.length;
  });
  fs.writeFileSync(file, Buffer.concat([header, ...pictures]));
}

function main() {
  if (!fs.existsSync(svg)) throw new Error('The mark is missing: ' + svg);
  if (!have('rsvg-convert')) {
    throw new Error('rsvg-convert is needed to draw the mark. Install librsvg with "brew install librsvg".');
  }

  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omnicast-icons.'));
  try {
    // The plain picture. It is written twice: once in the assets, for the
    // bundle and for the dock, and once in the page, for the brand in the
    // header, the mark of the empty state and the mark of the lock screen.
    // They are written from the same drawing in the same run, so the app
    // cannot show one mark in the dock and another in the window.
    draw(path.join(assets, 'omnicast.png'), PNG_SIZE);
    draw(path.join(root, 'src', 'ui', 'omnicast.png'), PNG_SIZE);

    // The macOS bundle icon.
    if (have('iconutil')) {
      const iconset = path.join(folder, 'omnicast.iconset');
      fs.mkdirSync(iconset);
      for (const [name, size] of ICNS_SIZES) draw(path.join(iconset, name), size);
      run('iconutil', ['-c', 'icns', iconset, '-o', path.join(assets, 'omnicast.icns')]);
      console.log('Wrote assets/omnicast.icns');
    } else {
      console.log('iconutil is not here, so assets/omnicast.icns was left alone.');
    }

    // The Windows bundle icon.
    const icoFolder = path.join(folder, 'ico');
    fs.mkdirSync(icoFolder);
    for (const size of ICO_SIZES) draw(path.join(icoFolder, size + '.png'), size);
    writeIco(path.join(assets, 'omnicast.ico'), icoFolder);
    console.log('Wrote assets/omnicast.ico');
    console.log('Wrote assets/omnicast.png');
    console.log('Wrote src/ui/omnicast.png');
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(error.message || error);
  process.exitCode = 1;
}
