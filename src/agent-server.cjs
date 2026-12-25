'use strict';

// Lets an outside program drive the phone the way a person does: look at the
// screen, decide, act.
//
// It speaks MCP over HTTP on the loopback interface, so any MCP client — Claude
// Code, Cursor, or one you write — can connect and use the tools. The app is a
// windowed application, so it cannot be a child process a client spawns over
// stdio; a local port is the shape that actually works.
//
// Two things are deliberate and should not be "tidied up":
//
//   1. It binds 127.0.0.1 and nothing else, and every call needs a bearer token
//      that lives in a file only this user can read. Without both, any process
//      on the machine, or anything on the network, could drive the phone.
//
//   2. There is no tool that clears the stop latch. A stopped agent stays
//      stopped until a person presses Resume in the window or deletes the stop
//      file by hand. An agent that could resume itself would make the stop
//      button decoration.

const http = require('node:http');
const { createHash, randomBytes, timingSafeEqual } = require('node:crypto');
const { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, rmSync } = require('node:fs');
const path = require('node:path');

const PROTOCOL_VERSIONS = ['2024-11-05', '2025-03-26', '2025-06-18'];
const PREFERRED_PROTOCOL = '2025-06-18';
const SERVER_INFO = { name: 'omnicast', title: 'OmniCast', version: '1' };

// A request carries tool arguments, which are small. A screenshot is large but
// it travels outbound, so this cap is about not letting a caller fill memory.
const MAX_BODY = 256 * 1024;
// A tap that takes longer than this has not landed, and an agent that waits
// forever will sit there believing it succeeded.
const CALL_TIMEOUT = 20_000;
const WAIT_LIMIT = 10_000;
// The log is for the person, so a line has to stay readable.
const LOG_TEXT_PREVIEW = 80;

const TOOLS = [
  {
    name: 'phone_devices',
    description: 'List the phones connected to this Mac. Call this first if you do not know which device to drive.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'phone_screen',
    description: 'Take a picture of the phone screen. Use this to see something the numbered control list cannot describe, such as an image or a chart.',
    inputSchema: {
      type: 'object',
      properties: { device: { type: 'string', description: 'Serial or key of the phone. Optional when only one is connected.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'phone_ui_tree',
    description: 'List what is on the phone screen as numbered controls: every button, field and toggle, top to bottom, with the exact position of each. This is the reliable way to find something to tap — prefer it over guessing from a picture. Password fields are never listed.',
    inputSchema: {
      type: 'object',
      properties: { device: { type: 'string' }, max: { type: 'integer', minimum: 1, maximum: 250, description: 'How many controls to return. Defaults to 250.' } },
      additionalProperties: false,
    },
  },
  {
    name: 'phone_tap',
    description: 'Tap the phone screen at a position. Prefer tapping by the centre of a control from phone_ui_tree; if you pass element, the number from that list is resolved to its position for you.',
    inputSchema: {
      type: 'object',
      properties: {
        device: { type: 'string' },
        x: { type: 'integer', description: 'Horizontal position in phone pixels.' },
        y: { type: 'integer', description: 'Vertical position in phone pixels.' },
        element: { type: 'integer', minimum: 1, description: 'A control number from the last phone_ui_tree call.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'phone_long_press',
    description: 'Press and hold at a position, as a person does to open a menu.',
    inputSchema: {
      type: 'object',
      properties: { device: { type: 'string' }, x: { type: 'integer' }, y: { type: 'integer' }, element: { type: 'integer', minimum: 1 }, ms: { type: 'integer', minimum: 200, maximum: 5000 } },
      additionalProperties: false,
    },
  },
  {
    name: 'phone_type',
    description: 'Type text into the field that currently has focus. Tap the field first, then type. Text is typed as given, so newlines are not sent.',
    inputSchema: {
      type: 'object',
      properties: { device: { type: 'string' }, text: { type: 'string', minLength: 1, maxLength: 4000 } },
      required: ['text'],
      additionalProperties: false,
    },
  },
  {
    name: 'phone_key',
    description: 'Press a phone key by name: home, back, enter, search, menu, power, volume_up, volume_down, or a keyevent number.',
    inputSchema: {
      type: 'object',
      properties: { device: { type: 'string' }, key: { type: 'string', minLength: 1, maxLength: 40 } },
      required: ['key'],
      additionalProperties: false,
    },
  },
  {
    name: 'phone_swipe',
    description: 'Drag across the screen from one position to another, as a person does to scroll or dismiss. ms is how long the drag takes; a slow drag scrolls less far.',
    inputSchema: {
      type: 'object',
      properties: { device: { type: 'string' }, x1: { type: 'integer' }, y1: { type: 'integer' }, x2: { type: 'integer' }, y2: { type: 'integer' }, ms: { type: 'integer', minimum: 50, maximum: 5000 } },
      required: ['x1', 'y1', 'x2', 'y2'],
      additionalProperties: false,
    },
  },
  {
    name: 'phone_wait',
    description: 'Wait for a short time so the screen can settle after an action. Use this after tapping something that loads a new screen instead of reading the screen immediately.',
    inputSchema: {
      type: 'object',
      properties: { ms: { type: 'integer', minimum: 50, maximum: WAIT_LIMIT } },
      required: ['ms'],
      additionalProperties: false,
    },
  },
  {
    name: 'phone_open_app',
    description: 'Open an app on the phone by its package name, for example com.android.settings. Use phone_ui_tree to confirm it opened.',
    inputSchema: {
      type: 'object',
      properties: { device: { type: 'string' }, package: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+$' } },
      required: ['package'],
      additionalProperties: false,
    },
  },
  {
    name: 'agent_stop',
    description: 'Stop this agent and refuse every further action until a person resumes it. Call this if you are about to do something irreversible, or if something looks wrong. Stopping is always allowed.',
    inputSchema: {
      type: 'object',
      properties: { reason: { type: 'string', maxLength: 300 } },
      additionalProperties: false,
    },
  },
  {
    name: 'agent_status',
    description: 'Report whether this agent is running, whether it is stopped, and how many actions it has taken.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
];

// A key name goes to the phone as a keyevent. Only these names are accepted, so
// a caller cannot smuggle shell text through the key name.
const KEYS = {
  home: 'KEYCODE_HOME', back: 'KEYCODE_BACK', enter: 'KEYCODE_ENTER', search: 'KEYCODE_SEARCH',
  menu: 'KEYCODE_MENU', power: 'KEYCODE_POWER', volume_up: 'KEYCODE_VOLUME_UP', volume_down: 'KEYCODE_VOLUME_DOWN',
  app_switch: 'KEYCODE_APP_SWITCH', delete: 'KEYCODE_DEL', tab: 'KEYCODE_TAB', escape: 'KEYCODE_ESCAPE',
  up: 'KEYCODE_DPAD_UP', down: 'KEYCODE_DPAD_DOWN', left: 'KEYCODE_DPAD_LEFT', right: 'KEYCODE_DPAD_RIGHT',
  notifications: 'KEYCODE_NOTIFICATION', camera: 'KEYCODE_CAMERA',
};

class ToolError extends Error {}

function tokensEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function withTimeout(promise, ms, what) {
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ToolError(`${what} did not finish within ${Math.round(ms / 1000)}s. The phone may be asleep or the screen may be off.`)), ms);
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

function requireInt(value, name, low, high) {
  if (!Number.isInteger(value)) throw new ToolError(`${name} must be a whole number.`);
  if (value < low || value > high) throw new ToolError(`${name} must be between ${low} and ${high}.`);
  return value;
}

function createAgentServer(options) {
  const {
    directory,
    port = 8765,
    host = '127.0.0.1',
    bridge,
    now = () => Date.now(),
    wait = ms => new Promise(resolve => setTimeout(resolve, ms)),
    callTimeout = CALL_TIMEOUT,
  } = options;

  if (!directory) throw new Error('The agent server needs a directory for its token and log.');
  if (!bridge) throw new Error('The agent server needs a bridge to the phone.');

  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const tokenFile = path.join(directory, 'agent-token');
  const stopFile = path.join(directory, 'agent-stop');
  const logFile = path.join(directory, 'agent-actions.log');

  // The token is reused across restarts so a client's configuration keeps
  // working, and is written so only this user can read it.
  let token;
  try {
    token = readFileSync(tokenFile, 'utf8').trim();
    if (token.length < 32) throw new Error('too short');
  } catch {
    token = randomBytes(32).toString('hex');
    writeFileSync(tokenFile, `${token}\n`, { mode: 0o600 });
  }

  const state = { stopped: false, stopReason: '', actions: 0, startedAt: now(), lastTree: new Map() };

  function log(entry) {
    const line = { at: new Date(now()).toISOString(), ...entry };
    try { appendFileSync(logFile, `${JSON.stringify(line)}\n`, { mode: 0o600 }); } catch { /* A full disk must not stop the phone. */ }
    return line;
  }

  // Two ways to be stopped, and both are checked on every call: the latch a
  // person set in the window, and a file on disk that survives a restart and
  // can be created from a shell if the window is hung.
  function stopState() {
    const file = existsSync(stopFile);
    if (file && !state.stopped) { state.stopped = true; state.stopReason = state.stopReason || 'The stop file is present.'; }
    return { stopped: state.stopped || file, reason: state.stopReason || (file ? 'The stop file is present.' : '') };
  }

  function stop(reason, by) {
    state.stopped = true;
    state.stopReason = reason || 'Stopped.';
    try { writeFileSync(stopFile, `${new Date(now()).toISOString()} ${by}\n`, { mode: 0o600 }); } catch { /* The latch in memory still holds. */ }
    log({ event: 'stopped', by, reason: state.stopReason });
    return state.stopReason;
  }

  // Only ever called by a person, from the window.
  function resume() {
    state.stopped = false;
    state.stopReason = '';
    try { rmSync(stopFile, { force: true }); } catch { /* Nothing to clear. */ }
    log({ event: 'resumed', by: 'person' });
  }

  async function deviceFor(args) {
    const devices = await bridge.listDevices();
    if (!devices.length) throw new ToolError('No phone is connected. Connect one and try again.');
    if (!args.device) {
      if (devices.length === 1) return devices[0];
      throw new ToolError(`More than one phone is connected (${devices.map(d => d.key).join(', ')}). Pass device to choose.`);
    }
    const match = devices.find(d => d.key === args.device || d.serial === args.device);
    if (!match) throw new ToolError(`No connected phone is called "${args.device}".`);
    return match;
  }

  async function resolvePoint(args, device) {
    if (args.element !== undefined) {
      const tree = state.lastTree.get(device.key);
      if (!tree) throw new ToolError('There is no control list yet. Call phone_ui_tree first, then use a number from it.');
      const found = tree.elements[args.element - 1];
      if (!found) throw new ToolError(`There is no control number ${args.element}. The list has ${tree.elements.length}. Call phone_ui_tree again — the screen may have changed.`);
      return { x: found.x, y: found.y, from: found.label };
    }
    if (args.x === undefined || args.y === undefined) throw new ToolError('Give either element (a number from phone_ui_tree) or both x and y.');
    const size = await bridge.screenSize(device);
    const x = requireInt(args.x, 'x', 0, Math.max(0, size.width - 1));
    const y = requireInt(args.y, 'y', 0, Math.max(0, size.height - 1));
    return { x, y, from: null };
  }

  function text(value) { return { content: [{ type: 'text', text: value }] }; }

  const handlers = {
    async phone_devices() {
      const devices = await bridge.listDevices();
      if (!devices.length) return text('No phone is connected.');
      return text(devices.map(d => `${d.key}${d.model ? ` (${d.model})` : ''}${d.state && d.state !== 'device' ? ` — ${d.state}` : ''}`).join('\n'));
    },

    async phone_screen(args) {
      const device = await deviceFor(args);
      const shot = await withTimeout(bridge.screenshot(device), callTimeout, 'The screenshot');
      if (!shot || !shot.base64) throw new ToolError('The phone did not return a picture. Its screen may be off.');
      return {
        content: [{ type: 'image', data: shot.base64, mimeType: shot.mimeType || 'image/png' }],
        _log: { device: device.key, bytes: shot.base64.length },
      };
    },

    async phone_ui_tree(args) {
      const device = await deviceFor(args);
      const size = await bridge.screenSize(device);
      const xml = await withTimeout(bridge.uiTree(device), callTimeout, 'Reading the screen');
      const tree = require('./ui-tree.cjs').parseTree(xml, { width: size.width, height: size.height, max: args.max || 250 });
      // Remembered so phone_tap can resolve a number to a position. It is the
      // screen as it was when read, which is exactly what the caller is acting on.
      state.lastTree.set(device.key, tree);
      const body = require('./ui-tree.cjs').describe(tree);
      return { ...text(body), _log: { device: device.key, controls: tree.elements.length, app: tree.package } };
    },

    async phone_tap(args) {
      const device = await deviceFor(args);
      const point = await resolvePoint(args, device);
      await withTimeout(bridge.tap(device, point.x, point.y, 90), callTimeout, 'The tap');
      return text(point.from ? `Tapped "${point.from}" at ${point.x}, ${point.y}.` : `Tapped ${point.x}, ${point.y}.`);
    },

    async phone_long_press(args) {
      const device = await deviceFor(args);
      const point = await resolvePoint(args, device);
      const ms = requireInt(args.ms ?? 800, 'ms', 200, 5000);
      await withTimeout(bridge.tap(device, point.x, point.y, ms), callTimeout, 'The long press');
      return text(`Held ${point.x}, ${point.y} for ${ms}ms.`);
    },

    async phone_type(args) {
      const device = await deviceFor(args);
      if (typeof args.text !== 'string' || !args.text) throw new ToolError('text is required.');
      if (args.text.length > 4000) throw new ToolError('text is too long; 4000 characters at most.');
      await withTimeout(bridge.type(device, args.text), callTimeout, 'Typing');
      // The log is for a person reading it later, so it shows enough to know
      // what happened without becoming a copy of everything typed.
      const preview = args.text.length > LOG_TEXT_PREVIEW ? `${args.text.slice(0, LOG_TEXT_PREVIEW)}…` : args.text;
      return { ...text(`Typed ${args.text.length} character(s).`), _log: { device: device.key, preview, length: args.text.length } };
    },

    async phone_key(args) {
      const device = await deviceFor(args);
      const name = String(args.key || '').trim().toLowerCase();
      const code = /^\d+$/.test(name) ? `KEYCODE_${name}` : KEYS[name];
      if (!code) throw new ToolError(`Unknown key "${args.key}". Use one of: ${Object.keys(KEYS).join(', ')}, or a keyevent number.`);
      await withTimeout(bridge.key(device, code), callTimeout, 'The key press');
      return text(`Pressed ${name}.`);
    },

    async phone_swipe(args) {
      const device = await deviceFor(args);
      const size = await bridge.screenSize(device);
      const limit = [size.width - 1, size.height - 1];
      const x1 = requireInt(args.x1, 'x1', 0, limit[0]);
      const y1 = requireInt(args.y1, 'y1', 0, limit[1]);
      const x2 = requireInt(args.x2, 'x2', 0, limit[0]);
      const y2 = requireInt(args.y2, 'y2', 0, limit[1]);
      const ms = requireInt(args.ms ?? 350, 'ms', 50, 5000);
      await withTimeout(bridge.swipe(device, x1, y1, x2, y2, ms), callTimeout, 'The swipe');
      return text(`Dragged ${x1},${y1} to ${x2},${y2} over ${ms}ms.`);
    },

    async phone_wait(args) {
      const ms = requireInt(args.ms, 'ms', 50, WAIT_LIMIT);
      await wait(ms);
      return text(`Waited ${ms}ms.`);
    },

    async phone_open_app(args) {
      const device = await deviceFor(args);
      // The pattern is enforced here as well as in the schema, because a caller
      // is not obliged to honour the schema.
      if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(String(args.package || ''))) {
        throw new ToolError('package must be a package name such as com.android.settings.');
      }
      await withTimeout(bridge.openApp(device, args.package), callTimeout, 'Opening the app');
      return text(`Asked the phone to open ${args.package}. Call phone_ui_tree to confirm it did.`);
    },

    async agent_stop(args) {
      const reason = stop(String(args.reason || 'The agent stopped itself.').slice(0, 300), 'agent');
      return text(`Stopped. Every action is refused until a person resumes this agent in the OmniCast window. Reason: ${reason}`);
    },

    async agent_status() {
      const { stopped, reason } = stopState();
      const devices = await bridge.listDevices().catch(() => []);
      return text([
        `Running: yes`,
        `Stopped: ${stopped ? `yes — ${reason}` : 'no'}`,
        `Actions taken: ${state.actions}`,
        `Phones connected: ${devices.length}`,
        `Protocol: ${PREFERRED_PROTOCOL}`,
      ].join('\n'));
    },
  };

  // Stopping is the one thing a stopped agent may still do, so it can always
  // say why. Everything else is refused before it reaches the phone.
  const ALWAYS_ALLOWED = new Set(['agent_stop', 'agent_status']);

  async function callTool(name, args) {
    const handler = handlers[name];
    if (!handler) throw new ToolError(`There is no tool called "${name}".`);
    const { stopped, reason } = stopState();
    if (stopped && !ALWAYS_ALLOWED.has(name)) {
      throw new ToolError(`This agent is stopped (${reason}). A person has to resume it in the OmniCast window.`);
    }
    const started = now();
    try {
      const result = await handler(args || {});
      state.actions += 1;
      const { _log, ...payload } = result;
      log({ event: 'action', tool: name, ok: true, ms: now() - started, ...(_log || {}) });
      return payload;
    } catch (error) {
      log({ event: 'action', tool: name, ok: false, ms: now() - started, error: String(error.message || error).slice(0, 300) });
      throw error;
    }
  }

  function rpc(request) {
    const { id, method, params } = request;
    switch (method) {
      case 'initialize': {
        const wanted = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : PREFERRED_PROTOCOL;
        return {
          protocolVersion: PROTOCOL_VERSIONS.includes(wanted) ? wanted : PREFERRED_PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: 'Drive the phone the way a person would: call phone_ui_tree to read the screen as numbered controls, then act on a number. Call phone_wait after anything that loads a new screen. Call agent_stop before anything irreversible.',
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: TOOLS };
      case 'tools/call': {
        const name = params && params.name;
        if (typeof name !== 'string') return { error: { code: -32602, message: 'tools/call needs a tool name.' } };
        return callTool(name, params.arguments)
          .catch(error => {
            // A tool that fails is a normal answer, not a broken connection, so
            // it comes back as a result the model can read and recover from.
            if (error instanceof ToolError) return { result: { content: [{ type: 'text', text: error.message }], isError: true } };
            throw error;
          });
      }
      default:
        return { error: { code: -32601, message: `Unknown method: ${method}` } };
    }
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let size = 0;
      req.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BODY) { reject(new ToolError('Request too large.')); req.destroy(); return; }
        chunks.push(chunk);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }

  function send(res, status, payload) {
    const body = payload === undefined ? '' : JSON.stringify(payload);
    res.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method !== 'POST') return send(res, 405, { error: { code: -32600, message: 'Use POST.' } });
      const header = req.headers.authorization || '';
      const given = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
      // Compared in constant time so a caller cannot learn the token by timing.
      if (!tokensEqual(given, token)) {
        log({ event: 'rejected', reason: 'bad token', from: req.socket.remoteAddress });
        return send(res, 401, { error: { code: -32001, message: 'Bad or missing token.' } });
      }
      const raw = await readBody(req);
      let request;
      try { request = JSON.parse(raw); } catch { return send(res, 400, { error: { code: -32700, message: 'Body is not JSON.' } }); }
      if (!request || typeof request !== 'object' || Array.isArray(request)) {
        return send(res, 400, { error: { code: -32600, message: 'Send one JSON-RPC object.' } });
      }
      // A notification has no id and gets no reply.
      if (request.id === undefined || request.id === null) {
        if (typeof request.method === 'string') await Promise.resolve(rpc(request)).catch(() => {});
        return send(res, 202);
      }
      const outcome = await rpc(request);
      if (outcome.error) return send(res, 200, { jsonrpc: '2.0', id: request.id, error: outcome.error });
      return send(res, 200, { jsonrpc: '2.0', id: request.id, result: outcome.result !== undefined ? outcome.result : outcome });
    } catch (error) {
      log({ event: 'fault', error: String(error && error.message || error).slice(0, 300) });
      return send(res, 500, { error: { code: -32603, message: 'The agent server hit a fault. See the log.' } });
    }
  });

  let listening = false;
  let boundPort = port;
  return {
    token,
    tokenFile,
    stopFile,
    logFile,
    get port() { return boundPort; },
    get host() { return host; },
    url: () => `http://${host}:${boundPort}/mcp`,
    state,
    stop,
    resume,
    stopState,
    callTool,
    tools: () => TOOLS.map(t => t.name),
    get listening() { return listening; },
    start() {
      return new Promise((resolve, reject) => {
        const onError = error => {
          listening = false;
          reject(error.code === 'EADDRINUSE'
            ? new Error(`Port ${port} is already in use. Pick another port in Settings.`)
            : error);
        };
        server.once('error', onError);
        server.listen(port, host, () => {
          server.removeListener('error', onError);
          listening = true;
          // Port 0 asks the OS for a free port, so the real one is only known now.
          const address = server.address();
          boundPort = address && typeof address === 'object' ? address.port : port;
          log({ event: 'started', host, port: boundPort });
          resolve({ host, port: boundPort, token });
        });
      });
    },
    async close() {
      if (!listening) return;
      listening = false;
      log({ event: 'closed' });
      await new Promise(resolve => server.close(resolve));
    },
    // What a person needs to paste into an MCP client's configuration.
    clientConfig() {
      return { mcpServers: { omnicast: { type: 'http', url: `http://${host}:${boundPort}/mcp`, headers: { Authorization: `Bearer ${token}` } } } };
    },
  };
}

module.exports = { createAgentServer, TOOLS, KEYS, PROTOCOL_VERSIONS };
