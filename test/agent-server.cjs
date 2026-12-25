'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, existsSync, writeFileSync, chmodSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createAgentServer } = require('../src/agent-server.cjs');

// A phone that records what it was asked to do, so a test can assert on the
// action itself rather than on the wording of the reply.
function fakeBridge(overrides = {}) {
  const calls = [];
  const device = { key: 'A', serial: '354878871305539', model: 'Aquos R7', state: 'device' };
  return {
    calls,
    device,
    listDevices: async () => [device],
    screenSize: async () => ({ width: 1260, height: 2730 }),
    screenshot: async () => { calls.push(['screenshot']); return { base64: Buffer.from('png').toString('base64'), mimeType: 'image/png' }; },
    uiTree: async () => {
      calls.push(['uiTree']);
      return '<hierarchy rotation="0"><node index="0" package="com.example" class="F" bounds="[0,0][1260,2730]">'
        + '<node index="0" package="com.example" class="android.widget.Button" text="Settings" clickable="true" bounds="[100,200][300,300]"/>'
        + '<node index="1" package="com.example" class="android.widget.EditText" text="" clickable="true" bounds="[100,400][900,500]"/>'
        + '<node index="2" package="com.example" class="android.widget.EditText" text="secret" password="true" clickable="true" bounds="[100,600][900,700]"/>'
        + '</node></hierarchy>';
    },
    tap: async (d, x, y, ms) => { calls.push(['tap', x, y, ms]); },
    type: async (d, text) => { calls.push(['type', text]); },
    key: async (d, code) => { calls.push(['key', code]); },
    swipe: async (d, x1, y1, x2, y2, ms) => { calls.push(['swipe', x1, y1, x2, y2, ms]); },
    openApp: async (d, pkg) => { calls.push(['openApp', pkg]); },
    ...overrides,
  };
}

function workspace() { return mkdtempSync(path.join(tmpdir(), 'omnicast-agent-')); }

async function started(options = {}) {
  const server = createAgentServer({ directory: workspace(), port: 0, bridge: fakeBridge(options.bridge), wait: async () => {}, ...options });
  // Port 0 lets the OS pick a free one, so a test never fights a real server.
  await new Promise((resolve, reject) => { server.start().then(resolve, reject); });
  return server;
}

async function post(server, body, { token = server.token, method = 'POST', raw } = {}) {
  const response = await fetch(server.url(), {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw !== undefined ? raw : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

const call = (id, name, args = {}) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });

test('the handshake answers with a protocol the client asked for', async () => {
  const server = await started();
  try {
    for (const version of ['2024-11-05', '2025-03-26', '2025-06-18']) {
      const { body } = await post(server, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: version } });
      assert.equal(body.result.protocolVersion, version);
      assert.equal(body.result.serverInfo.name, 'omnicast');
      assert.ok(body.result.capabilities.tools);
    }
    // An unknown version gets the newest one we do speak.
    const { body } = await post(server, { jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
    assert.equal(body.result.protocolVersion, '2025-06-18');
  } finally { await server.close(); }
});

test('every tool is listed with a schema, and each one has a handler', async () => {
  const server = await started();
  try {
    const { body } = await post(server, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const names = body.result.tools.map(t => t.name);
    for (const expected of ['phone_devices', 'phone_screen', 'phone_ui_tree', 'phone_tap', 'phone_long_press', 'phone_type', 'phone_key', 'phone_swipe', 'phone_wait', 'phone_open_app', 'agent_stop', 'agent_status']) {
      assert.ok(names.includes(expected), expected);
    }
    for (const tool of body.result.tools) {
      assert.ok(tool.description && tool.description.length > 20, `${tool.name} needs a description`);
      assert.equal(tool.inputSchema.type, 'object');
      // Every tool must actually work, or it is a promise to the model.
      const { body: probe } = await post(server, call(9, tool.name, {}));
      assert.ok(probe.result || probe.error, tool.name);
    }
  } finally { await server.close(); }
});

test('a call without the token, or with a wrong one, is refused', async () => {
  const server = await started();
  try {
    assert.equal((await post(server, call(1, 'phone_devices'), { token: '' })).status, 401);
    assert.equal((await post(server, call(1, 'phone_devices'), { token: 'wrong' })).status, 401);
    assert.equal((await post(server, call(1, 'phone_devices'), { token: `${server.token}x` })).status, 401);
    assert.equal((await post(server, call(1, 'phone_devices'), { token: server.token.slice(0, -1) })).status, 401);
    // The right token, same length, differing in one character.
    const near = `0${server.token.slice(1)}`;
    assert.equal((await post(server, call(1, 'phone_devices'), { token: near })).status, 401);
    assert.equal((await post(server, call(1, 'phone_devices'), { token: server.token })).status, 200);
  } finally { await server.close(); }
});

test('the token file is written so only its owner can read it', async () => {
  const server = await started();
  try {
    assert.equal(statSync(server.tokenFile).mode & 0o777, 0o600);
    assert.ok(server.token.length >= 64);
    // A fresh server on the same directory keeps the token, so a client's
    // configuration does not break on every restart.
    const again = createAgentServer({ directory: path.dirname(server.tokenFile), port: 0, bridge: fakeBridge() });
    assert.equal(again.token, server.token);
  } finally { await server.close(); }
});

test('a tap by control number lands on that control', async () => {
  const bridge = fakeBridge();
  const server = await started({ bridge });
  try {
    const tree = await post(server, call(1, 'phone_ui_tree'));
    assert.match(tree.body.result.content[0].text, /1\. Settings/);
    // The password field is not offered and its text is nowhere in the reply.
    assert.ok(!tree.body.result.content[0].text.includes('secret'));
    assert.ok(tree.body.result.content[0].text.includes('password field'));

    const tapped = await post(server, call(2, 'phone_tap', { element: 1 }));
    assert.match(tapped.body.result.content[0].text, /Tapped "Settings" at 200, 250/);
    assert.deepEqual(bridge.calls.at(-1), ['tap', 200, 250, 90]);
  } finally { await server.close(); }
});

test('a tap by number needs a list to read from, and the number has to exist', async () => {
  const server = await started();
  try {
    const early = await post(server, call(1, 'phone_tap', { element: 1 }));
    assert.equal(early.body.result.isError, true);
    assert.match(early.body.result.content[0].text, /phone_ui_tree first/);

    await post(server, call(2, 'phone_ui_tree'));
    const missing = await post(server, call(3, 'phone_tap', { element: 99 }));
    assert.equal(missing.body.result.isError, true);
    assert.match(missing.body.result.content[0].text, /no control number 99/i);

    const neither = await post(server, call(4, 'phone_tap', {}));
    assert.equal(neither.body.result.isError, true);
    assert.match(neither.body.result.content[0].text, /element.*or both x and y/);
  } finally { await server.close(); }
});

test('a tap off the screen is refused before it reaches the phone', async () => {
  const bridge = fakeBridge();
  const server = await started({ bridge });
  try {
    for (const args of [{ x: 5000, y: 10 }, { x: 10, y: 9999 }, { x: -1, y: 10 }, { x: 1.5, y: 10 }, { x: '10', y: 10 }]) {
      const { body } = await post(server, call(1, 'phone_tap', args));
      assert.equal(body.result.isError, true, JSON.stringify(args));
    }
    assert.equal(bridge.calls.filter(c => c[0] === 'tap').length, 0);
  } finally { await server.close(); }
});

test('typing and keys are passed through, and an unknown key is refused', async () => {
  const bridge = fakeBridge();
  const server = await started({ bridge });
  try {
    await post(server, call(1, 'phone_type', { text: 'hello there' }));
    assert.deepEqual(bridge.calls.at(-1), ['type', 'hello there']);

    await post(server, call(2, 'phone_key', { key: 'home' }));
    assert.deepEqual(bridge.calls.at(-1), ['key', 'KEYCODE_HOME']);
    await post(server, call(3, 'phone_key', { key: 'BACK' }));
    assert.deepEqual(bridge.calls.at(-1), ['key', 'KEYCODE_BACK']);

    // Nothing that could carry shell text gets through.
    for (const key of ['home; rm -rf /', '$(id)', '`id`', 'home && id', 'nonsense', '']) {
      const { body } = await post(server, call(4, 'phone_key', { key }));
      assert.equal(body.result.isError, true, key);
    }
    // Empty and over-long text are refused too.
    for (const args of [{ text: '' }, { text: 'x'.repeat(4001) }, {}]) {
      const { body } = await post(server, call(5, 'phone_type', args));
      assert.equal(body.result.isError, true, JSON.stringify(args));
    }
  } finally { await server.close(); }
});

test('a package name is checked here, not trusted from the schema', async () => {
  const bridge = fakeBridge();
  const server = await started({ bridge });
  try {
    await post(server, call(1, 'phone_open_app', { package: 'com.android.settings' }));
    assert.deepEqual(bridge.calls.at(-1), ['openApp', 'com.android.settings']);
    for (const pkg of ['com.android.settings; id', 'com.android settings', '../etc', '1bad.name', '', 'com', 'a.b;c']) {
      const { body } = await post(server, call(2, 'phone_open_app', { package: pkg }));
      assert.equal(body.result.isError, true, pkg);
    }
    assert.equal(bridge.calls.filter(c => c[0] === 'openApp').length, 1);
  } finally { await server.close(); }
});

test('swipe bounds and durations are held to the screen', async () => {
  const bridge = fakeBridge();
  const server = await started({ bridge });
  try {
    await post(server, call(1, 'phone_swipe', { x1: 100, y1: 2000, x2: 100, y2: 800, ms: 400 }));
    assert.deepEqual(bridge.calls.at(-1), ['swipe', 100, 2000, 100, 800, 400]);
    for (const args of [
      { x1: 0, y1: 0, x2: 99999, y2: 0 },
      { x1: 0, y1: 0, x2: 0, y2: 99999 },
      { x1: 0, y1: 0, x2: 0 },
      { x1: 0, y1: 0, x2: 0, y2: 0, ms: 1 },
      { x1: 0, y1: 0, x2: 0, y2: 0, ms: 99999 },
    ]) {
      const { body } = await post(server, call(2, 'phone_swipe', args));
      assert.equal(body.result.isError, true, JSON.stringify(args));
    }
  } finally { await server.close(); }
});

test('the stop latch refuses every action and nothing the agent can call clears it', async () => {
  const bridge = fakeBridge();
  const server = await started({ bridge });
  try {
    const stopped = await post(server, call(1, 'agent_stop', { reason: 'about to pay' }));
    assert.match(stopped.body.result.content[0].text, /Stopped/);
    const before = bridge.calls.length;

    // Every tool that touches the phone is refused.
    for (const [name, args] of [
      ['phone_tap', { x: 10, y: 10 }], ['phone_type', { text: 'x' }], ['phone_key', { key: 'home' }],
      ['phone_swipe', { x1: 0, y1: 0, x2: 0, y2: 5 }], ['phone_screen', {}], ['phone_ui_tree', {}],
      ['phone_open_app', { package: 'com.android.settings' }], ['phone_long_press', { x: 1, y: 1 }],
    ]) {
      const { body } = await post(server, call(2, name, args));
      assert.equal(body.result.isError, true, name);
      assert.match(body.result.content[0].text, /stopped/i);
    }
    assert.equal(bridge.calls.length, before, 'nothing reached the phone');

    // There is no tool that undoes it, whatever the agent asks for.
    for (const name of ['agent_resume', 'agent_start', 'resume', 'phone_resume', 'agent_clear_stop']) {
      const { body } = await post(server, call(3, name, {}));
      assert.ok(body.result.isError || body.error, name);
    }
    // Status and stop still answer, so the agent can see why.
    const status = await post(server, call(4, 'agent_status'));
    assert.match(status.body.result.content[0].text, /Stopped: yes/);

    // A person clears it.
    server.resume();
    const after = await post(server, call(5, 'phone_tap', { x: 10, y: 10 }));
    assert.ok(!after.body.result.isError);
  } finally { await server.close(); }
});

test('the stop latch survives a restart, and a stop file stops a fresh server', async () => {
  const directory = workspace();
  const first = createAgentServer({ directory, port: 0, bridge: fakeBridge(), wait: async () => {} });
  await first.start();
  await first.callTool('agent_stop', { reason: 'test' });
  await first.close();

  const second = createAgentServer({ directory, port: 0, bridge: fakeBridge(), wait: async () => {} });
  await second.start();
  try {
    assert.equal(second.stopState().stopped, true);
    await assert.rejects(() => second.callTool('phone_tap', { x: 1, y: 1 }), /stopped/i);
    second.resume();
    assert.equal(second.stopState().stopped, false);
  } finally { await second.close(); }

  // A stop file written by hand from a shell stops it too.
  writeFileSync(path.join(directory, 'agent-stop'), 'stop\n');
  const third = createAgentServer({ directory, port: 0, bridge: fakeBridge(), wait: async () => {} });
  await third.start();
  try {
    assert.equal(third.stopState().stopped, true);
    await assert.rejects(() => third.callTool('phone_key', { key: 'home' }), /stopped/i);
  } finally { await third.close(); }
});

test('every action is written to a log a person can read', async () => {
  const server = await started();
  try {
    await post(server, call(1, 'phone_type', { text: 'a'.repeat(200) }));
    await post(server, call(2, 'phone_key', { key: 'nonsense' }));
    const lines = readFileSync(server.logFile, 'utf8').trim().split('\n').map(l => JSON.parse(l));
    const typed = lines.find(l => l.tool === 'phone_type');
    assert.equal(typed.ok, true);
    assert.equal(typed.length, 200);
    // Long text is cut in the log, so the log is not a copy of everything typed.
    assert.ok(typed.preview.length < 100);
    const failed = lines.find(l => l.tool === 'phone_key' && l.ok === false);
    assert.ok(failed.error);
    assert.equal(statSync(server.logFile).mode & 0o777, 0o600);
  } finally { await server.close(); }
});

test('a slow phone is cut off rather than left to hang the caller', async () => {
  const bridge = fakeBridge({ uiTree: () => new Promise(() => {}) });
  const server = await started({ bridge, callTimeoutMs: 150 });
  try {
    const { body } = await post(server, call(1, 'phone_ui_tree'));
    assert.equal(body.result.isError, true);
    assert.match(body.result.content[0].text, /did not finish/);
  } finally { await server.close(); }
});

test('a phone that throws does not take the server down', async () => {
  let fail = true;
  const bridge = fakeBridge({ screenshot: async () => { if (fail) throw new Error('device offline'); return { base64: 'eA==' }; } });
  const server = await started({ bridge });
  try {
    const bad = await post(server, call(1, 'phone_screen'));
    assert.equal(bad.status, 500);
    assert.ok(bad.body.error);
    fail = false;
    const good = await post(server, call(2, 'phone_screen'));
    assert.equal(good.body.result.content[0].type, 'image');
  } finally { await server.close(); }
});

test('no phone, or an ambiguous one, is explained rather than guessed at', async () => {
  const none = await started({ bridge: fakeBridge({ listDevices: async () => [] }) });
  try {
    const { body } = await post(none, call(1, 'phone_tap', { x: 1, y: 1 }));
    assert.match(body.result.content[0].text, /No phone is connected/);
    const status = await post(none, call(2, 'phone_status' in {} ? 'agent_status' : 'agent_status'));
    assert.match(status.body.result.content[0].text, /Phones connected: 0/);
  } finally { await none.close(); }

  const two = await started({ bridge: fakeBridge({ listDevices: async () => [{ key: 'A', serial: '1' }, { key: 'B', serial: '2' }] }) });
  try {
    const { body } = await post(two, call(1, 'phone_tap', { x: 1, y: 1 }));
    assert.match(body.result.content[0].text, /More than one phone.*A, B/);
    const picked = await post(two, call(2, 'phone_tap', { device: 'B', x: 1, y: 1 }));
    assert.ok(!picked.body.result.isError);
    const unknown = await post(two, call(3, 'phone_tap', { device: 'Z', x: 1, y: 1 }));
    assert.match(unknown.body.result.content[0].text, /No connected phone is called "Z"/);
  } finally { await two.close(); }
});

test('malformed requests are answered, not crashed on', async () => {
  const server = await started();
  try {
    assert.equal((await post(server, null, { raw: 'not json' })).status, 400);
    assert.equal((await post(server, null, { raw: '[1,2,3]' })).status, 400);
    assert.equal((await post(server, null, { raw: '"a string"' })).status, 400);
    assert.equal((await post(server, null, { raw: '' })).status, 400);
    const unknown = await post(server, { jsonrpc: '2.0', id: 1, method: 'nope' });
    assert.equal(unknown.body.error.code, -32601);
    const noName = await post(server, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {} });
    assert.equal(noName.body.error.code, -32602);
    const ghost = await post(server, call(1, 'no_such_tool'));
    assert.match(ghost.body.result.content[0].text, /no tool called/i);
    // A notification gets no body back.
    const note = await post(server, { jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(note.status, 202);
    assert.equal(note.body, null);
    // GET is refused, so nothing is reachable from a browser by accident.
    const get = await fetch(server.url(), { method: 'GET', headers: { Authorization: `Bearer ${server.token}` } });
    assert.equal(get.status, 405);
  } finally { await server.close(); }
});

test('a body larger than the cap is refused instead of buffered', async () => {
  const server = await started();
  try {
    const huge = JSON.stringify(call(1, 'phone_type', { text: 'x'.repeat(400_000) }));
    const result = await post(server, null, { raw: huge }).catch(error => ({ status: 'threw', error }));
    assert.ok(result.status === 413 || result.status === 'threw' || result.status === 400, String(result.status));
  } finally { await server.close(); }
});

test('the client snippet a person pastes is the one that actually works', async () => {
  const server = await started();
  try {
    const config = server.clientConfig();
    const entry = config.mcpServers.omnicast;
    assert.equal(entry.url, server.url());
    assert.equal(entry.headers.Authorization, `Bearer ${server.token}`);
    const { status } = await post(server, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token: entry.headers.Authorization.replace('Bearer ', '') });
    assert.equal(status, 200);
  } finally { await server.close(); }
});
