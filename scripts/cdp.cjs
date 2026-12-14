'use strict';

// A small client for the debugging protocol of Chromium.
//
// The app benchmark has to look at the running app from the outside, and the
// way to do that without changing the app is the debugging protocol. This
// is the client that speaks it.
//
// The app itself has no runtime dependencies, and this keeps that rule: the
// WebSocket is the one Node has had since the version that Electron 45
// carries.

const http = require('node:http');

/**
 * Ask a URL for the JSON it answers with.
 *
 * @param {string} url the address
 * @return {Promise<object>} the answer
 */
function getJson(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, (response) => {
      let body = '';
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    });
    request.on('error', reject);
    request.setTimeout(3000, () => request.destroy(new Error('The request timed out.')));
  });
}

/**
 * The pages of a running Chromium, with their debugging addresses.
 *
 * @param {number} port the debugging port
 * @return {Promise<object[]>} the targets
 */
async function targets(port) {
  const found = await getJson('http://127.0.0.1:' + port + '/json/list');
  return found.filter((target) => target.type === 'page' && target.webSocketDebuggerUrl);
}

/**
 * Wait for the page of a running Chromium to come up.
 *
 * @param {number} port the debugging port
 * @param {number} timeout how long to wait, in milliseconds
 * @return {Promise<object>} the target
 */
async function waitForPage(port, timeout = 20_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      const pages = await targets(port);
      if (pages.length) return pages[0];
    } catch { /* The port is not open yet. */ }
    if (Date.now() > deadline) throw new Error('The page never came up.');
    await new Promise((done) => setTimeout(done, 60));
  }
}

/**
 * Open a connection to a debugging target.
 *
 * @param {string} address the WebSocket address
 * @return {Promise<object>} the connection
 */
function connect(address) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(address);
    const timer = setTimeout(() => reject(new Error('The debugging socket did not open.')), 10_000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(socket); });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('The debugging socket failed.')); });
  });
}

/**
 * A connection that speaks the debugging protocol.
 *
 * @param {object} socket the WebSocket to the target
 * @return {object} the client
 */
function client(socket) {
  let next = 0;
  const waiting = new Map();
  const listeners = new Set();

  socket.addEventListener('message', (event) => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message.id !== undefined && waiting.has(message.id)) {
      const { resolve, reject } = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }
    for (const listener of [...listeners]) listener(message);
  });

  return {
    /**
     * Ask the target to do something.
     *
     * @param {string} method what to ask for
     * @param {object} params the arguments
     * @return {Promise<object>} the answer
     */
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++next;
        waiting.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
        setTimeout(() => {
          if (!waiting.has(id)) return;
          waiting.delete(id);
          reject(new Error(method + ' timed out.'));
        }, 20_000);
      });
    },

    /**
     * Watch the events of the target.
     *
     * @param {function} listener called with every event
     */
    on(listener) {
      listeners.add(listener);
    },

    /**
     * Ask the page to run some code and bring the answer back.
     *
     * @param {string} expression the code
     * @param {boolean} awaitPromise true when the code returns a promise
     * @return {Promise<object>} the value
     */
    async evaluate(expression, awaitPromise = false) {
      const result = await this.send('Runtime.evaluate', {
        expression, awaitPromise, returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.exception?.description
          || result.exceptionDetails.text || 'The page refused the code.');
      }
      return result.result?.value;
    },
  };
}

module.exports = { client, connect, getJson, targets, waitForPage };
