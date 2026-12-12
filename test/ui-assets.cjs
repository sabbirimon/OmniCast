'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

// The files the page asks for. A script the page asks for but the main
// process does not serve is a 404, and the feature it belongs to silently
// does not work in the shipped app. That is how the capture page and the
// popup system were both missing from the release.
const asked = [...new Set(
  [...html.matchAll(/(?:src|href)="([a-z0-9._-]+\.(?:js|css))"/g)].map((m) => m[1]),
)];

test('the page asks for at least a few files', () => {
  assert.ok(asked.length > 10, 'The page asks for almost nothing, so the check is not looking at anything.');
});

test('every file the page asks for is served', () => {
  const missing = asked.filter((name) =>
    !main.includes("'/" + name + "'") && !main.includes("['/" + name + "'"));
  assert.deepEqual(missing, [],
    'These files are asked for by the page but are not served: ' + missing.join(', '));
});

test('the capture page script is served', () => {
  assert.ok(html.includes('src="capture-ui.js"'), 'The capture page script is not asked for.');
  assert.ok(main.includes("'/capture-ui.js'"), 'The capture page script is not served.');
});

test('the popup script is served', () => {
  assert.ok(html.includes('src="notice-ui.js"'), 'The popup script is not asked for.');
  assert.ok(main.includes("'/notice-ui.js'"), 'The popup script is not served.');
});
