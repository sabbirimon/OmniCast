'use strict';

// The buttons of the phone panel.
//
// The panel is a row of buttons, and a button that is styled as a link in the
// middle of them looks like text that fell between two buttons. This checks
// that the buttons of the row are all buttons.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');

test('the row of the phone panel is all buttons', () => {
  // Every button of the action row is a real button. A link in the middle of
  // a row of buttons reads as text that was left behind.
  const start = renderer.indexOf("data-action=\"mirror\"");
  const end = renderer.indexOf("+ '</div>' + launchOptions(lock)", start);
  assert.ok(start > 0 && end > start, 'the action row of the phone panel was not found');
  const row = renderer.slice(start, end);
  const links = row.match(/class="link"/g) || [];
  assert.equal(links.length, 0, 'the action row holds a link: ' + links.join(', '));
});

test('the check screen button is a button', () => {
  assert.ok(renderer.includes('<button type="button" class="button secondary" data-action="checkDisplay"'),
    'the check screen button is not a button');
  assert.ok(!renderer.includes('class="link" data-action="checkDisplay"'),
    'the check screen button is still styled as a link');
});

test('the buttons of the row say what they do', () => {
  // The buttons that turn something on or off say which way they are, so
  // the user can tell from the label.
  assert.ok(renderer.includes("(desktopSession ? 'Close desktop mode' : 'Desktop mode')"));
  assert.ok(renderer.includes("(talkBackOn ? 'Stop TalkBack' : 'Start TalkBack')"));
});
