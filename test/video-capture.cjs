'use strict';

// The capture dialog is a *video input* dialog, not an HDMI dialog.
//
// The task it was surveyed for — "USB-C direct video capture (no ADB)" — was
// written down as infeasible, because the survey found that scrcpy can only
// write to a v4l2 device and never read from one. That was true of scrcpy and
// irrelevant to the app: the capture path never goes through scrcpy. It is
// the browser's own capture API, and it has always listed every video input
// the computer reports.
//
// These checks hold that truth in place. A filter that said "only HDMI
// cards" would quietly make the USB-C route impossible again, and the words
// on the page would send people looking for the wrong thing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const input = fs.readFileSync(path.join(root, 'src', 'ui', 'hdmi-input.js'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

test('every video input the computer reports is offered', () => {
  // The list is built from the devices of the kind "videoinput", and from
  // nothing else. There is no test on the name of the device, so a USB-C
  // capture device is offered beside an HDMI capture card.
  assert.ok(input.includes("kind === 'videoinput'"), 'The video inputs are not looked for.');

  // The one line that builds the list is read, and nothing in it may depend
  // on the name of the device. A filter on the label is what would make the
  // USB-C route impossible again, so it is looked for by shape: any test of
  // the label or the name of the device inside that line.
  const line = input.split('\n').find(item => item.includes('enumerateDevices()'));
  assert.ok(line, 'The devices are never enumerated.');
  assert.ok(!/label/.test(line), 'The list is filtered by the name of the device: ' + line.trim());
  assert.ok(!/deviceId\s*&&\s*!/.test(line), 'The list is filtered by more than the kind: ' + line.trim());
  // A test of its own, of anything but the kind and the presence of an id.
  const conditions = line.match(/\.filter\(([^)]*)\)/);
  assert.ok(conditions, 'The devices are not filtered at all.');
  const body = conditions[1].replace(/^\s*d\s*=>\s*/, '');
  for (const condition of body.split('&&')) {
    const trimmed = condition.trim();
    const allowed = /^d\.kind\s*===\s*'videoinput'$/.test(trimmed)
      || /^d\.deviceId$/.test(trimmed);
    assert.ok(allowed, 'The list is filtered by something of its own: ' + trimmed);
  }
});

test('the input the person chooses is opened with its own id', () => {
  assert.ok(input.includes('deviceId: { exact: inputs.value }'), 'The chosen input is not the one that is opened.');
});

test('the button that opens the dialog says what it does', () => {
  assert.ok(html.includes('id="hdmi-open"'), 'There is no button that opens the capture dialog.');
  const button = html.match(/<button[^>]*id="hdmi-open"[^>]*>([^<]*)</);
  assert.ok(button, 'The button has no name.');
  assert.ok(!/HDMI/i.test(button[1]), 'The button still speaks of HDMI only: ' + button[1]);
});

test('the dialog offers both routes to a phone without ADB', () => {
  assert.ok(/USB-C directly/i.test(html), 'The direct USB-C route is not offered.');
  assert.ok(/HDMI capture card/i.test(html), 'The HDMI capture card route is not offered.');
});

test('the dialog says the route is video only', () => {
  // A person must not think they can tap the phone through this.
  assert.ok(/video only/i.test(html), 'The dialog does not say the capture is video only.');
  assert.ok(/no way to send touches or keys back/i.test(html), 'The dialog does not say that nothing goes back to the phone.');
});

test('the words the page uses are about a video input, not a card', () => {
  assert.ok(!/Choose capture card/.test(html), 'The picker still asks for a capture card.');
  assert.ok(!/Choose capture card/.test(input), 'The picker still asks for a capture card.');
  assert.ok(!/Recording HDMI video/.test(input), 'The recorder still speaks of HDMI only.');
  assert.ok(!/Opening the selected capture card/.test(input), 'The preview still speaks of a capture card.');
});

test('the saved video is named for a capture, not for HDMI', () => {
  assert.ok(!/OmniCast-HDMI\.webm/.test(main), 'The saved file is still named for HDMI.');
  assert.ok(!/Record HDMI video/.test(main), 'The save dialog still speaks of HDMI only.');
});
