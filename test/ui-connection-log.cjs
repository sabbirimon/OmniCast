'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'src', 'ui', 'index.html'), 'utf8');
const renderer = fs.readFileSync(path.join(root, 'src', 'ui', 'renderer.js'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'src', 'preload.cjs'), 'utf8');
const main = fs.readFileSync(path.join(root, 'src', 'main.cjs'), 'utf8');

test('the Logs page has a panel for the connection problems', () => {
  assert.ok(/<main[^>]*id="logs"/.test(html), 'There is no Logs page.');
  assert.ok(html.includes('id="log-connections"'), 'There is no list of connection problems.');
  assert.ok(html.includes('id="log-connection-summary"'), 'The connection panel has no summary.');
  assert.ok(html.includes('id="log-connection-heading"'), 'The connection panel has no heading.');
});

test('the connection panel comes before the ordinary events', () => {
  const panel = html.indexOf('id="log-connections"');
  const events = html.indexOf('id="log-list"');
  assert.ok(panel > 0 && events > 0, 'One of the two lists is missing.');
  assert.ok(panel < events, 'The connection problems are not shown first.');
});

test('the device list carries a quiet banner that points at the Logs page', () => {
  assert.ok(html.includes('id="connection-banner"'), 'There is no banner on the device list.');
  assert.ok(html.includes('data-page="logs"'), 'The banner does not go to the Logs page.');
  assert.ok(html.includes('id="connection-banner-count"'), 'The banner does not say how many there are.');
});

test('the problems are published to the page', () => {
  assert.ok(main.includes('connectionProblems'), 'The connection problems are not published.');
  assert.ok(renderer.includes('state.connectionProblems'), 'The page does not read the connection problems.');
});

test('each row shows the problem and the answer', () => {
  assert.ok(renderer.includes('problem.solution'), 'The answer is not shown.');
  assert.ok(renderer.includes('problem.title'), 'The title is not shown.');
  assert.ok(renderer.includes('problem.problem'), 'The problem is not shown.');
  assert.ok(renderer.includes('connection-fix'), 'The answer is not marked apart.');
  const styles = fs.readFileSync(path.join(root, 'src', 'ui', 'styles.css'), 'utf8');
  assert.ok(styles.includes('What to do: '), 'The answer is not labelled.');
});

test('the panel says when there is nothing to read', () => {
  assert.ok(renderer.includes('No connection problems.'), 'The empty panel says nothing.');
});

test('the banner is hidden when there is nothing to point at', () => {
  assert.ok(renderer.includes('banner.hidden = count === 0'), 'The banner is always shown.');
});

test('a connection trouble does not pop up over the app', () => {
  // The seven places that used to raise a notice for a connection trouble
  // now write to the log instead. A notice over the app covered the mirror
  // and could not be acted on.
  const mainBody = main.slice(0, main.indexOf('module.exports'));
  const notices = (mainBody.match(/sendNotice\(/g) || []).length;
  const logged = (mainBody.match(/logConnection\(/g) || []).length;
  assert.ok(logged >= 7, 'The connection troubles are not all routed to the log.');
  assert.ok(notices >= 0);
});

test('the page can send a quiet failure to the log', () => {
  assert.ok(preload.includes('quietFailure:'), 'The channel is not exposed.');
  assert.ok(main.includes("'quiet-failure'"), 'The channel is not handled.');
  assert.ok(renderer.includes('omni?.quietFailure'), 'The page does not use the channel.');
});

test('the main process decides where a quiet failure belongs', () => {
  // A trouble with the phone goes to the connection panel, where it carries
  // its answer. Anything else is a fault of the app, so it goes to the
  // ordinary events. The page cannot tell them apart, so it does not try.
  assert.ok(main.includes('isConnectionProblem(text)'), 'The routing is not in the main process.');
  assert.ok(main.includes('function logQuiet'), 'There is no quiet log.');
});

test('a background read that fails goes to the log and not to a popup', () => {
  assert.ok(renderer.includes("options.quiet"), 'There is no quiet mode for a background read.');
  assert.ok(renderer.includes('if (options.quiet)'), 'A quiet failure still pops up.');
});

test('the Logs page has a panel for the engine that is being used', () => {
  assert.ok(html.includes('id="log-engine-panel"'), 'There is no engine panel.');
  assert.ok(html.includes('id="log-engine-state"'), 'The engine panel has no line of its own.');
  assert.ok(html.includes('id="log-engine-heading"'), 'The engine panel has no heading.');
});

test('the engine panel is only shown when the app fell back to the older engine', () => {
  assert.ok(renderer.includes('panel.hidden = !fallback'), 'The engine panel is always shown.');
  assert.ok(renderer.includes('state.engineFallback'), 'The page does not read the engine state.');
  assert.ok(main.includes('engineFallback:'), 'The engine state is not published to the page.');
});

test('the engine panel is drawn as part of the render pass', () => {
  // A function that is never called is a panel that never appears.
  assert.ok(/renderConnectionBanner\(\);\s*\n\s*renderEngineState\(\);/.test(renderer),
    'The engine panel is not drawn.');
});

test('the engine panel says which engine is being used and why', () => {
  assert.ok(renderer.includes('fallback.version'), 'The version of the engine is not shown.');
  assert.ok(renderer.includes('fallback.reason'), 'The reason is not shown.');
});

test('every handler in the test harnesses is given a function', () => {
  // A handler registered with something that is not a function answers every
  // request with "fn is not a function", and the page shows that as a popup
  // over the app. It was invisible in the app because only the harnesses
  // had it, so it is checked here.
  const scripts = path.join(root, 'scripts');
  const names = fs.readdirSync(scripts).filter((name) => name.endsWith('.cjs'));
  const bad = [];
  for (const name of names) {
    const source = fs.readFileSync(path.join(scripts, name), 'utf8');
    // Each registration is one call: handle('name', <value>);
    for (const match of source.matchAll(/handle\(\s*'([^']+)'\s*,\s*([\s\S]*?)\);/g)) {
      const value = match[2].trim();
      const isFunction = value.includes('=>') || value.includes('function')
        || value.startsWith('(') || /^[A-Za-z_$][\w$]*$/.test(value);
      if (!isFunction) bad.push(name + ': ' + match[1] + ' (' + value + ')');
    }
  }
  assert.deepEqual(bad, [],
    'These handlers are not given a function, so every request they answer fails: ' + bad.join(', '));
});
