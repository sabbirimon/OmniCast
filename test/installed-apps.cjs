'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { parseApps, deriveName, labelFor, validComponent, validPackage, NAMES } = require('../src/installed-apps.cjs');

// The real shape of what a phone answers with. `cmd package query-activities
// --brief` prints a header, a blank line, then one record per activity, and
// the activity line is indented under an "Activity #n:" heading. This is the
// output of a real phone, not a tidy version of it.
const REAL = `163 activities found:
  Activity #0:
    priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true
    com.android.chrome/com.google.android.apps.chrome.Main
  Activity #1:
    priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true
    com.android.settings/.Settings
  Activity #2:
    priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true
    com.google.android.apps.maps/com.google.android.maps.MapsActivity
`;

test('the real output of a phone becomes one entry per package', () => {
  const apps = parseApps(REAL);
  assert.equal(apps.length, 3);
  assert.deepEqual(apps.map(app => app.package).sort(),
    ['com.android.chrome', 'com.android.settings', 'com.google.android.apps.maps']);
  // The header, the blank line and the "priority=" lines are not apps.
  assert.ok(!apps.some(app => /activities found|Activity #|priority/.test(app.package)));
});

test('a package that answers with several activities is listed once', () => {
  const twice = REAL + `  Activity #3:
    priority=0
    com.android.chrome/com.google.android.apps.chrome.Main
    com.android.chrome/.OtherActivity
`;
  const apps = parseApps(twice);
  assert.equal(apps.filter(app => app.package === 'com.android.chrome').length, 1);
  // The first activity is the one the phone itself would open.
  assert.equal(apps.find(app => app.package === 'com.android.chrome').component,
    'com.android.chrome/com.google.android.apps.chrome.Main');
});

test('the names a derived label gets wrong are the ones in the table', () => {
  // These are the packages whose last segment is not what the app is called.
  for (const [pkg, label] of Object.entries({
    'com.android.vending': 'Play Store',
    'com.google.android.deskclock': 'Clock',
    'com.android.deskclock': 'Clock',
    'com.google.android.dialer': 'Phone',
    'com.google.android.gm': 'Gmail',
    'com.google.android.apps.messaging': 'Messages',
    'com.android.settings': 'Settings',
    'com.google.android.youtube': 'YouTube',
  })) {
    assert.equal(labelFor(pkg), label, pkg);
  }
});

test('an unknown package still gets a readable name', () => {
  assert.equal(labelFor('com.example.myapp'), 'Myapp');
  assert.equal(labelFor('net.omobio.airtelsc'), 'Airtelsc');
  // A segment that says nothing is skipped for the one before it.
  assert.equal(labelFor('com.example.notes.app'), 'Notes');
  assert.equal(labelFor('com.example.ui'), 'Example');
  // Camel case and underscores become words.
  assert.equal(labelFor('com.example.my_cool_app'), 'My Cool App');
  assert.equal(labelFor('com.example.myCoolApp'), 'My Cool App');
});

test('a name is never empty, whatever the package', () => {
  for (const pkg of ['a.b', 'com.android.app', 'com.android.apps.mobile', 'x.y.z.w', 'com.a.b.c.d.e']) {
    assert.ok(labelFor(pkg).length > 0, pkg);
  }
});

test('nothing on the list is invented, and every entry is launchable-shaped', () => {
  const apps = parseApps(REAL);
  for (const app of apps) {
    assert.ok(validPackage(app.package) === app.package, app.package);
    assert.ok(validComponent(app.component) === app.component, app.component);
    assert.ok(app.component.startsWith(app.package + '/'), app.component);
    assert.ok(app.label.length > 0);
  }
});

test('a hostile line cannot become an app', () => {
  const hostile = [
    'com.evil; rm -rf /sdcard/*/.Main',
    'com.evil`id`/.Main',
    'com.evil$(id)/.Main',
    'com.evil | id/.Main',
    '../../../etc/passwd/.x',
    'com.evil && id/.Main',
    '  com.evil\nid/.Main',
    '/.Main',
    'com.evil/',
  ].join('\n');
  const apps = parseApps(hostile);
  for (const app of apps) {
    assert.ok(validPackage(app.package) === app.package, 'accepted: ' + app.package);
    assert.ok(validComponent(app.component) === app.component, 'accepted: ' + app.component);
    assert.ok(!/[;|$`&\n]/.test(app.package + app.component), 'metacharacter survived: ' + app.component);
  }
});

test('a package name is refused unless it is really one', () => {
  for (const bad of ['', 'com', '1bad.name', 'com.x; id', 'com.x y', '../x', 'a.b|c', 'a.b`c`', 'a.b$(c)',
    'a.b\nc', '.com.x', 'com..x', null, undefined, 42, {}, [], true]) {
    assert.equal(validPackage(bad), '', JSON.stringify(bad));
  }
  for (const good of ['com.android.settings', 'com.x.y', 'jp.co.sharp.android.soundmemo', 'a.b.c.d.e']) {
    assert.equal(validPackage(good), good);
  }
});

test('a component is refused unless it is really one', () => {
  for (const bad of ['', 'com.x', 'com.x/', '/.Main', 'com.x/.Main; id', 'com.x/$(id)', 'com.x/.Main|x',
    null, undefined, 7, {}]) {
    assert.equal(validComponent(bad), '', JSON.stringify(bad));
  }
  assert.equal(validComponent('com.android.settings/.Settings'), 'com.android.settings/.Settings');
  assert.equal(validComponent('com.x/com.y.Main'), 'com.x/com.y.Main');
});

test('nothing that could reach a shell survives a label', () => {
  // The label is put into the page as text, but it is worth knowing that a
  // package cannot smuggle markup or a command through it.
  const apps = parseApps('    com.evil<script>/.Main\n    com.evil"onload="/.Main');
  for (const app of apps) {
    assert.ok(!/[<>"']/.test(app.label), app.label);
  }
});

test('an empty or broken answer is an empty list, not a throw', () => {
  for (const bad of ['', '   ', 'no activities found', 'Error: device offline', null, undefined, 42, {}]) {
    assert.deepEqual(parseApps(bad), [], JSON.stringify(bad));
  }
});

test('the list is sorted by the name a person reads', () => {
  const apps = parseApps(REAL);
  const labels = apps.map(app => app.label);
  assert.deepEqual(labels, [...labels].sort((a, b) => a.localeCompare(b)));
});

test('the table has no entry that is not a real package shape', () => {
  for (const pkg of Object.keys(NAMES)) {
    assert.equal(validPackage(pkg), pkg, pkg);
    assert.ok(NAMES[pkg].length > 0 && NAMES[pkg].length < 40, pkg);
  }
});

// The real phone, when one is connected. This is what proves the parser works
// against Android rather than against my own sample.
test('a connected phone lists its apps, if one is connected', { skip: !process.env.ADB_PATH }, () => {
  const out = execFileSync(process.env.ADB_PATH,
    ['shell', 'cmd', 'package', 'query-activities', '--brief', '-a', 'android.intent.action.MAIN',
      '-c', 'android.intent.category.LAUNCHER'], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const apps = parseApps(out);
  assert.ok(apps.length > 0, 'the phone answered with no apps');
  for (const app of apps) {
    assert.equal(validPackage(app.package), app.package);
    assert.equal(validComponent(app.component), app.component);
  }
});
