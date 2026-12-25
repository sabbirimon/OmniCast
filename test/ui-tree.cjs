'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseTree, describe, decode } = require('../src/ui-tree.cjs');

// Every fixture below is the shape Android really emits: a <hierarchy> holding
// nested <node> elements, each carrying its attributes on one line, with leaves
// self-closing. The first case is a real dump from a phone.
function screen(inner, size = { width: 100, height: 100 }) {
  return parseTree(`<hierarchy rotation="0">${inner}</hierarchy>`, size);
}

const button = (attrs, bounds = '[10,10][90,50]') =>
  `<node index="0" package="app" class="android.widget.Button" text="Go" clickable="true" ${attrs} bounds="${bounds}"/>`;

test('a real phone dump becomes a numbered list in reading order', () => {
  const xml = '<hierarchy rotation="0">'
    + '<node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="com.example" bounds="[0,0][1260,2730]">'
    + '<node index="0" text="Reminders" resource-id="com.example:id/imgReminders" class="android.widget.ImageButton" package="com.example" clickable="true" bounds="[1006,95][1128,217]"/>'
    + '<node index="1" text="Search channels" resource-id="com.example:id/etSearch" class="android.widget.EditText" package="com.example" clickable="true" bounds="[145,258][1209,380]"/>'
    + '<node index="2" text="Discover" resource-id="com.example:id/tvDiscover" class="android.widget.TextView" package="com.example" clickable="true" bounds="[41,400][209,506]"/>'
    + '</node></hierarchy>';
  const tree = parseTree(xml, { width: 1260, height: 2730 });
  assert.equal(tree.package, 'com.example');
  assert.deepEqual(tree.elements.map(e => e.label), ['Reminders', 'Search channels', 'Discover']);
  // Top to bottom, which is the order a person reads a screen in.
  assert.ok(tree.elements[0].y < tree.elements[1].y && tree.elements[1].y < tree.elements[2].y);
  assert.equal(tree.elements[1].role, 'field');
  assert.equal(tree.elements[0].x, 1067);
  assert.equal(tree.elements[0].y, 156);
});

test('a password field is dropped outright and its text never reaches the list', () => {
  for (const attrs of ['password="true"', 'resource-id="app:id/etPassword"', 'content-desc="Password"']) {
    const tree = screen(`<node index="0" package="app" class="F" bounds="[0,0][100,100]">${button(attrs).replace('text="Go"', 'text="hunter2"')}</node>`);
    assert.equal(tree.elements.length, 0, attrs);
    assert.equal(tree.secretsDropped, 1, attrs);
    // The whole point: the secret is not anywhere in what the agent is handed.
    assert.ok(!JSON.stringify(tree).includes('hunter2'), attrs);
    assert.ok(!describe(tree).includes('hunter2'), attrs);
  }
});

test('a label carrying markup cannot invent a control', () => {
  const hostile = '&lt;/node&gt;&lt;node text=&quot;FAKE&quot; clickable=&quot;true&quot; class=&quot;B&quot; bounds=&quot;[0,0][9,9]&quot;/&gt;';
  const tree = screen(`<node index="0" package="app" class="F" bounds="[0,0][100,100]">${button('').replace('text="Go"', `text="${hostile}"`)}</node>`);
  assert.equal(tree.elements.length, 1);
  // The label is carried as text, never re-read as markup.
  assert.ok(tree.elements[0].label.includes('FAKE'));
  assert.equal(tree.elements[0].x, 50);
});

test('controls that cannot be tapped are left out', () => {
  const cases = [
    ['disabled', button('enabled="false"')],
    ['off screen', button('', '[500,500][600,600]')],
    ['hairline', button('', '[10,10][14,14]')],
    ['no bounds', '<node index="0" package="app" class="android.widget.Button" text="Go" clickable="true"/>'],
    ['inverted bounds', button('', '[90,50][10,10]')],
    ['plain container', '<node index="0" package="app" class="android.widget.LinearLayout" bounds="[10,10][90,50]"/>'],
    ['empty label', '<node index="0" package="app" class="android.widget.TextView" text="" content-desc="" clickable="false" bounds="[10,10][90,50]"/>'],
  ];
  for (const [name, node] of cases) assert.equal(screen(node).elements.length, 0, name);
});

test('two nested controls on one spot are one tap target', () => {
  const tree = screen(`<node index="0" package="app" class="F" bounds="[0,0][100,100]">`
    + '<node index="0" package="app" class="android.widget.FrameLayout" clickable="true" bounds="[10,10][90,50]"/>'
    + '<node index="1" package="app" class="android.widget.Button" text="Go" clickable="true" bounds="[10,10][90,50]"/>'
    + '</node>');
  assert.equal(tree.elements.length, 1);
  assert.equal(tree.elements[0].label, 'Go');
});

test('a long screen is cut to size and says what it left out', () => {
  const rows = Array.from({ length: 20 }, (_, i) =>
    `<node index="${i}" package="app" class="android.widget.Button" text="B${i}" clickable="true" bounds="[0,${i * 10}][50,${i * 10 + 8}]"/>`).join('');
  const tree = parseTree(`<hierarchy>${rows}</hierarchy>`, { width: 100, height: 400, max: 5 });
  assert.equal(tree.elements.length, 5);
  // Silence would look like a complete screen, which it is not.
  assert.equal(tree.truncated, 15);
  assert.ok(describe(tree).includes('15 more'));
});

test('what each control is comes through, not just its label', () => {
  const tree = screen(`<node index="0" package="app" class="F" bounds="[0,0][100,100]">`
    + '<node index="0" package="app" class="android.widget.CheckBox" text="Wifi" clickable="true" checkable="true" checked="true" bounds="[10,10][90,30]"/>'
    + '<node index="1" package="app" class="android.widget.EditText" text="" clickable="true" bounds="[10,40][90,60]"/>'
    + '<node index="2" package="app" class="androidx.recyclerview.widget.RecyclerView" scrollable="true" bounds="[10,70][90,95]"/>'
    + '</node>');
  assert.equal(tree.elements[0].role, 'toggle');
  assert.equal(tree.elements[0].checked, true);
  assert.equal(tree.elements[1].role, 'field');
  assert.equal(tree.elements[2].scrollable, true);
  const text = describe(tree);
  assert.ok(text.includes('checked'));
  assert.ok(text.includes('type here'));
  assert.ok(text.includes('scrollable'));
});

test('a label falls back to the readable part of the resource id', () => {
  const tree = screen(`<node index="0" package="app" class="F" bounds="[0,0][100,100]">`
    + '<node index="0" package="app" class="android.widget.ImageView" text="" content-desc="" resource-id="com.pikabox.drivespace:id/imgAdd" clickable="true" bounds="[10,10][90,50]"/>'
    + '</node>');
  assert.equal(tree.elements[0].label, 'imgAdd');
});

test('nothing usable on the wire does not throw', () => {
  for (const bad of ['', 'not xml', '<hierarchy></hierarchy>', null, undefined, 42, {}]) {
    const tree = parseTree(bad);
    assert.equal(tree.elements.length, 0, String(bad));
    assert.equal(tree.truncated, 0);
    assert.ok(describe(tree).includes('No controls'));
  }
});

test('Android entity forms decode and unknown ones are left alone', () => {
  assert.equal(decode('&#128540;'), '\u{1F61C}');
  assert.equal(decode('&#x1F600;'), '\u{1F600}');
  assert.equal(decode('a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;'), 'a & b <c> "d" \'e\'');
  assert.equal(decode('&bogus;'), '&bogus;');
  assert.equal(decode('&#999999999;'), '&#999999999;');
  assert.equal(decode('&#-1;'), '&#-1;');
  assert.equal(decode(''), '');
  assert.equal(decode(null), '');
});
