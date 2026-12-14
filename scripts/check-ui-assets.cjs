'use strict';

// Which of the files the page asks for are not served.
//
// The main process serves the page from a fixed list of files. A script that
// the page asks for but the list does not hold is a 404, and the feature it
// belongs to simply does not work in the shipped app.
//
// Run it with: node scripts/check-ui-assets.cjs

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

const names = [...html.matchAll(/(?:src|href)="([a-z0-9._-]+\.(?:js|css))"/g)].map((m) => m[1]);
const missing = [];
for (const name of [...new Set(names)].sort()) {
  const served = main.includes("'/" + name + "'") || main.includes("['/" + name + "'");
  if (!served) missing.push(name);
  console.log((served ? 'OK      ' : 'MISSING ') + name);
}

if (missing.length) {
  console.log('\nThese files are asked for by the page but are not served: '
    + missing.join(', '));
  process.exitCode = 1;
} else {
  console.log('\nEvery file the page asks for is served.');
}
