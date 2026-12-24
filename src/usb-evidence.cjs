'use strict';
const { execFile } = require('node:child_process');

function location(path) {
  const value = /^(\d{1,10})X?$/.exec(path || '')?.[1];
  return value > 0 && value <= 0xffffffff ? Number(value).toString(16).padStart(8,'0') : '';
}

// Only retain a diagnosis. Never copy the system log or device identifiers into the event.
function match(output, link, time) {
  const path = location(link.usbPath);
  if (!path || !Number.isFinite(time)) return null;
  let transaction = null;
  for (const line of output.split('\n').reverse()) {
    const stamp = line.match(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d{3})/);
    if (!stamp || !line.includes('[com.apple.usb:')) continue;
    const age = time - Date.parse(stamp[1]+'T'+stamp[2]);
    if (!(age >= 0 && age <= 8000)) continue;
    const address = line.match(/(?:\b([A-Z]{2}\d{2}))?@([a-f\d]{8})\b/i);
    if (!address || address[2].toLowerCase() !== path) continue;
    const model = line.match(/\(([^()@]+)(?:@\w+\) endpoint|\): hardware connection lost)/i)?.[1];
    if (model && link.model && link.model !== 'Android device' &&
        model.toLowerCase() !== link.model.toLowerCase()) continue;
    const port = (address[1] ? address[1]+' · ' : '')+'0x'+path;
    if (/hardware connection lost/i.test(line)) return {
      title:'USB hardware connection lost',
      detail:'macOS reported a lost USB link on '+port+'. The log cannot identify the faulty component.',
      solution:'If unexpected, try a known-good data cable directly, then test another port.',
    };
    if (/transaction error/i.test(line)) transaction = {
      title:'USB transfer error',
      detail:'macOS recorded a transfer error on '+port+' shortly before the disconnect. The underlying cause is unknown.',
      solution:'Check the cable and USB port. If using a hub, try a direct connection.',
    };
  }
  return transaction;
}

function diagnose(link, time, callback, run = execFile, platform = process.platform) {
  if (platform !== 'darwin' || !location(link.usbPath)) return callback(null);
  const predicate = 'process == "kernel" AND (eventMessage CONTAINS[c] "hardware connection lost" OR eventMessage CONTAINS[c] "transaction error")';
  run('/usr/bin/log', ['show','--style','compact','--last','15s','--predicate',predicate],
    {timeout:5000, maxBuffer:262144, encoding:'utf8'},
    (err, output) => callback(err ? null : match(output, link, time)));
}
module.exports = {location, match, diagnose};
