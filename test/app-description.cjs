'use strict';

// The description of the app.
//
// It used to live in the package file, in the head of the page and in the
// readme, and the three drifted apart. There is one description now, and the
// places that show it read the same one.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const { appInfo } = require('../src/app-info.cjs');
const { buildInfo } = require('../src/build-info.cjs');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

test('the app has one description', () => {
  const about = appInfo();
  assert.ok(about.short.length > 80, 'the description is too short to say anything');
  assert.ok(about.short.length < 400, 'the description is too long for a summary');
  assert.ok(about.name.length > 0);
});

test('the package file says the same thing', () => {
  assert.equal(pkg.description, appInfo().short);
});

test('the build information carries the description', () => {
  const build = buildInfo({ version: '2.1.4' });
  assert.equal(build.description, appInfo().short);
  assert.equal(build.name, appInfo().name);
});

test('the page says the same thing', () => {
  const about = appInfo();
  assert.ok(html.includes('content="' + about.short + '"'),
    'the description in the page is not the one the app carries');
});

test('the page has the structured data a search engine reads', () => {
  assert.ok(html.includes('type="application/ld+json"'),
    'the page has no structured data');
  const block = html.slice(html.indexOf('type="application/ld+json"'));
  const json = block.slice(block.indexOf('>') + 1, block.indexOf('</script>'));
  const data = JSON.parse(json);
  assert.equal(data['@type'], 'SoftwareApplication');
  assert.equal(data.name, appInfo().name);
  assert.equal(data.description, appInfo().short);
  assert.ok(Array.isArray(data.featureList) && data.featureList.length >= 5,
    'the structured data does not list what the app does');
  // The version in the structured data has to be the real one, or a search
  // result says the app is a release behind.
  assert.equal(data.softwareVersion, pkg.version);
});

test('the page has the canonical address and the shared one', () => {
  assert.ok(html.includes('<link rel="canonical" href='), 'the page has no canonical address');
  assert.ok(html.includes('property="og:url"'), 'the page has no og:url');
});

test('the words are the ones the page uses for its keywords', () => {
  const about = appInfo();
  for (const topic of about.topics) {
    assert.ok(html.includes(topic), 'the page does not mention ' + topic);
  }
});

test('the description does not name a serial or a path', () => {
  // The description is published, so it can never carry anything that
  // identifies one phone or one computer.
  assert.ok(!/\/Users\/|\/home\/|[A-Z0-9]{12,}/.test(appInfo().short));
});
