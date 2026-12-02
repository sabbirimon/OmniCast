'use strict';

const { darkWallSample } = require('./ui/wall-handoff.js');

// Ordinary ADB screenshots contain Android's redacted output. Keep the frame
// in memory and return only whether the 16×16 thumbnail is nearly black.
function sampleScreenshot(bytes, nativeImage) {
  if (bytes.length < 24 || bytes.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
  if (!width || !height || width * height > 32 * 1024 * 1024) return null;
  const image = nativeImage.createFromBuffer(bytes);
  if (image.isEmpty()) return null;
  // Status icons and the navigation bar can remain bright around a dark app.
  const thumbnail = image.resize({ width: 20, height: 20, quality: 'good' });
  const bitmap = thumbnail.crop({ x: 2, y: 2, width: 16, height: 16 }).toBitmap();
  return bitmap.length === 16 * 16 * 4 ? darkWallSample(bitmap) : null;
}

function createNativeScreenSampler({ sessionFor, routeFor, visible, sample, now = Date.now }) {
  let busy = false, next = 0;
  return async (key, kind, transport, id) => {
    if (!id || busy || now() < next || !visible()) return null;
    const session = sessionFor(key, kind);
    function current() {
      return session?.screenSampleId === id && session.mirror && !session.stopping && !session.ending
        && !session.finalizing && sessionFor(key, kind) === session
        && session.target.transport === transport && routeFor(key, kind)?.transport === transport;
    }
    try {
      if (!current()) return null;
      busy = true;
      next = now() + 4000;
      try {
        const dark = await sample(session.target);
        return visible() && current() ? dark : null;
      } finally {
        busy = false;
      }
    } catch { return null; }
  };
}

module.exports = { createNativeScreenSampler, sampleScreenshot };
