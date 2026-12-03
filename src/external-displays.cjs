'use strict';

// The mirror accepts Android logical IDs. SurfaceFlinger's physical IDs use a different namespace.
function parseExternalDisplays(output) {
  const displays = new Map();
  let dumpId;
  let recognized = false;
  for (const row of output.split(/\r?\n/)) {
    const blockId = /^\s*mDisplayId=(\d+)\s*$/.exec(row);
    if (blockId) dumpId = Number(blockId[1]);
    const entry = /^\s*(?:Display id (\d+):\s*|mBaseDisplayInfo=)DisplayInfo\{"([^"]*)",\s*(.*)$/.exec(row);
    if (!entry) continue;
    const [, listId, name, fields] = entry;
    const id = Number(listId ?? /\bdisplayId (\d+)\b/.exec(fields)?.[1] ?? dumpId);
    if (!Number.isInteger(id) || id < 0 || id > 2147483647) continue;
    recognized = true;
    if (!/(?:^|, )type (?:EXTERNAL|HDMI)(?:,|})/.test(fields) || /\bisValid=false\b/.test(fields)) continue;
    const uniqueId = /\buniqueId "([^"]*)"/.exec(fields)?.[1] || '';
    const dimensions = /\breal (\d+) x (\d+)/.exec(fields);
    displays.set(id, { id, name: name || 'External display', uniqueId,
      size: dimensions ? dimensions[1] + ' × ' + dimensions[2] : '' });
  }
  return recognized ? [...displays.values()] : null;
}

async function listExternalDisplays(shell) {
  const listing = await shell(['cmd', 'display', 'get-displays']).catch(() => '');
  const displays = parseExternalDisplays(listing);
  if (displays) return displays;
  const dump = await shell(['dumpsys display | grep -E "mDisplayId=|mBaseDisplayInfo=DisplayInfo"']);
  const fallback = parseExternalDisplays(dump);
  if (!fallback) throw new Error('Android could not enumerate logical displays on this connection.');
  return fallback;
}

function selectedExternalDisplay(displays, selection) {
  const found = displays.find(display => display.id === selection?.id && display.uniqueId === selection?.uniqueId);
  if (!found) throw new Error('The selected wired display is unavailable. Reconnect it and refresh the list.');
  return found;
}

module.exports = { listExternalDisplays, parseExternalDisplays, selectedExternalDisplay };
