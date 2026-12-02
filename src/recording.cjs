'use strict';

const { open } = require('node:fs/promises');

async function* boxes(file, start, end) {
  const header = Buffer.alloc(16);
  for (let offset = start; offset + 8 <= end;) {
    const { bytesRead } = await file.read(header, 0, 8, offset);
    if (bytesRead !== 8) return;
    const type = header.toString('ascii', 4, 8);
    let size = header.readUInt32BE(0);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end || (await file.read(header, 8, 8, offset + 8)).bytesRead !== 8) return;
      size = Number(header.readBigUInt64BE(8));
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || size > end - offset) return;
    yield { type, start: offset + headerSize, end: offset + size };
    offset += size;
  }
}

async function hasTrack(filename, type) {
  const file = await open(filename, 'r');
  try {
    const { size } = await file.stat();
    for await (const movie of boxes(file, 0, size)) {
      if (movie.type !== 'moov') continue;
      for await (const track of boxes(file, movie.start, movie.end)) {
        if (track.type !== 'trak') continue;
        for await (const media of boxes(file, track.start, track.end)) {
          if (media.type !== 'mdia') continue;
          for await (const handler of boxes(file, media.start, media.end)) {
            if (handler.type !== 'hdlr' || handler.end - handler.start < 12) continue;
            const format = Buffer.alloc(4);
            const { bytesRead } = await file.read(format, 0, 4, handler.start + 8);
            if (bytesRead === 4 && format.toString('ascii') === type) return true;
          }
        }
      }
    }
    return false;
  } finally {
    await file.close();
  }
}

const hasAudioTrack = filename => hasTrack(filename, 'soun');
const hasVideoTrack = filename => hasTrack(filename, 'vide');
module.exports = { hasAudioTrack, hasVideoTrack };
