'use strict';

const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const {
  renameDestination, moveDestination, directoryFor, folderList, moveInTree, nodeFor, quote, removeFromTree, renameInTree,
} = require('./storage-tree.cjs');
const { unsupported } = require('./unsupported.cjs');

function createStorageBrowser({ adb, adbTarget, targetFor, getTools }) {
  const scans = new Map();
  function command(scan, value) {
    if (scan.cancelled) return Promise.reject(new Error('Scan cancelled.'));
    return new Promise((resolve, reject) => {
      const socket = net.connect(scan.port, '127.0.0.1');
      scan.socket = socket;
      let parts = [], size = 0, complete = false;
      function fail(error) {
        if (complete) return;
        complete = true;
        socket.destroy();
        reject(error);
      }
      socket.setTimeout(120000, () => fail(new Error('Storage scan timed out. Try scanning a smaller folder.')));
      socket.once('error', fail);
      socket.once('connect', () => socket.write('AUTH ' + scan.token + '\n' + value + '\n'));
      socket.on('data', chunk => {
        size += chunk.length;
        if (size > 64 * 1024 * 1024) return fail(new Error('Scan exceeded the desktop memory limit. Scan a smaller folder.'));
        parts.push(chunk);
      });
      socket.once('end', () => {
        if (complete) return;
        complete = true;
        try {
          const reply = JSON.parse(Buffer.concat(parts).toString());
          if (reply.status !== 'ok') throw new Error(reply.message || 'SocketSweep could not scan this folder.');
          resolve(reply);
        } catch (e) { reject(e); }
      });
      socket.once('close', () => {
        if (!complete) fail(new Error('Storage connection closed.'));
      });
    });
  }
  async function dispose(scan) {
    scan.socket?.destroy();
    scan.child?.kill();
    scan.child?.stdin.end();
    if (scan.port) await adb([...scan.route, 'forward', '--remove', 'tcp:' + scan.port]).catch(() => {});
    if (scan.folder) await adb([...scan.route, 'shell', 'rm', '-rf', scan.folder]).catch(() => {});
  }
  async function scan(key, root, resumeId) {
    if (!['/sdcard', '/sdcard/Download', '/sdcard/Documents', '/sdcard/Movies', '/sdcard/DCIM', '/sdcard/Music', '/sdcard/Pictures'].includes(root))
      throw new Error('Choose a shared-storage folder.');
    const previous = scans.get(key);
    if (previous?.mutating) throw new Error('Wait for the file operation to finish.');
    if (previous?.loading) throw new Error('A scan is already running for this phone.');
    const target = targetFor(key);
    if (target.sdk < 28) throw new Error('SocketSweep needs Android 9 or later.');
    const resumePath = previous?.nodes.get(resumeId)?.path;
    const current = { key, route: adbTarget(target), token: randomBytes(32).toString('hex'), loading: true, nodes: new Map() };
    // Reserve the phone before cleanup yields, so a second request cannot start another scan.
    scans.set(key, current);
    function requireCurrent() {
      if (current.cancelled || scans.get(key) !== current) throw new Error('Scan cancelled.');
    }
    try {
      if (previous) await dispose(previous);
      requireCurrent();
      const supported = (await adb([...current.route, 'shell', 'getprop', 'ro.product.cpu.abilist'])).split(',');
      requireCurrent();
      const abi = supported.map(a => a.trim()).find(a => fs.existsSync(path.join(__dirname, 'android-tools', 'socketsweep', a)));
      if (!abi) throw new Error('SocketSweep has no bundled daemon for this Android CPU.');
      current.folder = '/data/local/tmp/omnicast-sweep-' + current.token.slice(0, 12);
      await adb([...current.route, 'shell', 'mkdir', '-m', '700', current.folder]);
      requireCurrent();
      // Electron can read bundled ASAR entries, while the external ADB process cannot.
      const daemon = await fs.promises.readFile(path.join(__dirname, 'android-tools', 'socketsweep', abi));
      requireCurrent();
      await adb([...current.route, 'shell', '-T', 'umask 077; cat > ' + current.folder + '/daemon'],
        { input: daemon, timeout: 30000 });
      requireCurrent();
      await adb([...current.route, 'shell', 'chmod', '700', current.folder + '/daemon']);
      requireCurrent();
      await adb([...current.route, 'shell', '-T', 'umask 077; cat > ' + current.folder + '/token'], { input: current.token });
      requireCurrent();
      const { adb: executable, env } = getTools();
      current.child = spawn(executable, [...current.route, 'shell', '-T', 'exec', current.folder + '/daemon', '0',
        current.folder + '/token', '--read-only', '--threads', '4', '--session-ready', current.folder + '/ready'],
        { env, windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
      current.child.stdin.on('error', () => {});
      let startupError = '';
      current.child.on('error', e => { startupError = e.message; });
      current.child.stderr.on('data', b => { startupError = (startupError + b).slice(-1500); });
      for (let attempt = 0; attempt < 30; attempt++) {
        requireCurrent();
        const ready = await adb([...current.route, 'shell', 'cat', current.folder + '/ready'], { timeout: 1500 }).catch(() => '');
        requireCurrent();
        try {
          const data = JSON.parse(ready);
          if (Number.isInteger(data.port) && data.port > 0 && data.port < 65536 && Number.isInteger(data.pid) && data.pid > 1) {
            current.pid = data.pid;
            current.remotePort = data.port;
            break;
          }
        } catch { /* Wait for the daemon's complete startup announcement. */ }
        if (current.child.exitCode !== null) throw new Error(startupError || 'SocketSweep could not start.');
        await new Promise(r => setTimeout(r, 150));
      }
      if (!current.remotePort) throw new Error('SocketSweep startup timed out. ' + startupError);
      const port = await adb([...current.route, 'forward', 'tcp:0', 'tcp:' + current.remotePort]);
      if (!/^\d+$/.test(port.trim())) throw new Error('ADB did not allocate a storage connection.');
      current.port = Number(port);
      requireCurrent();
      const hello = await command(current, 'PING');
      if (hello.protocol_version !== 3 || hello.read_only !== true) throw new Error('Unexpected SocketSweep protocol.');
      requireCurrent();
      const started = Date.now();
      const reply = await command(current, 'SCAN ' + root);
      requireCurrent();
      current.stats = { files: reply.total_files, directories: reply.total_dirs, bytes: reply.total_size,
        errors: reply.errors, skipped: reply.skipped, scanMs: reply.scan_time_ms, elapsedMs: Date.now() - started };
      let sequence = 0;
      const pending = [{ node: reply.tree, parent: null }];
      while (pending.length) {
        const { node, parent } = pending.pop();
        if (!node || typeof node.path !== 'string' || typeof node.name !== 'string' ||
            !Number.isFinite(node.size) || node.size < 0) throw new Error('Invalid SocketSweep entry.');
        if (sequence >= 300000) throw new Error('Too many entries for the desktop browser. Scan a smaller folder.');
        const id = String(sequence++);
        const entry = { id, parent, name: node.name, path: node.path, size: node.size, type: node.type, children: [] };
        current.nodes.set(id, entry);
        if (parent !== null) current.nodes.get(parent).children.push(id);
        for (const child of node.children || []) pending.push({ node: child, parent: id });
      }
      await dispose(current);
      requireCurrent();
      current.loading = false;
      const resume = [...current.nodes.values()].find(node => node.path === resumePath && node.type === 'directory');
      return browse(key, resume?.id || '0');
    } catch (e) {
      await dispose(current);
      if (scans.get(key) === current) scans.delete(key);
      throw e;
    }
  }
  function browse(key, id) {
    const session = scans.get(key);
    const entry = session?.nodes.get(id);
    if (!entry || session.loading) throw new Error('Scan this phone to browse its files.');
    const breadcrumbs = [];
    let parent = entry;
    while (parent) {
      breadcrumbs.unshift({ id: parent.id, name: parent.name });
      parent = session.nodes.get(parent.parent);
    }
    const children = entry.children.map(child => {
      const node = session.nodes.get(child);
      return { id: node.id, name: node.name, size: node.size, type: node.type, path: node.path };
    }).sort((a,b) => b.size - a.size || a.name.localeCompare(b.name));
    return { key, entry: { id, path: entry.path, parent: entry.parent }, children, breadcrumbs, stats: session.stats };
  }
  // Every folder of a scan, as a tree.
  //
  // The page shows the folders on the left and the contents of the chosen
  // folder on the right, and the move action needs the same list to offer a
  // destination.
  async function folders(key) {
    const session = scans.get(key);
    if (!session || session.loading) throw new Error('Scan this phone to browse its files.');
    return folderList(session.nodes);
  }
  function fileFor(key, id) {
    const node = scans.get(key)?.nodes.get(id);
    if (!node || node.type !== 'file') throw new Error('Choose a scanned file.');
    return node;
  }
  function directoryOf(key, id) {
    return directoryFor(scans.get(key)?.nodes || new Map(), id);
  }
  function nodeOf(key, id) {
    return nodeFor(scans.get(key)?.nodes || new Map(), id);
  }
  // Rename a file or a folder on the phone.
  //
  // The phone is told to move the node, and the cached tree is told the same
  // thing, so the list on the page is true without waiting for a rescan.
  async function rename(key, id, name) {
    const session = scans.get(key);
    if (!session || session.loading) throw new Error('Scan this phone to browse its files.');
    const before = session.nodes.get(String(id));
    if (!before) throw new Error('Choose a scanned file.');
    const destination = renameDestination(session.nodes, id, name);
    return moveOnPhone(key, session, before, destination, () => renameInTree(session.nodes, id, name));
  }

  async function move(key, id, destinationId) {
    const session = scans.get(key);
    if (!session || session.loading) throw new Error('Scan this phone to browse its files.');
    const node = nodeFor(session.nodes, id);
    const destination = moveDestination(session.nodes, id, destinationId);
    return moveOnPhone(key, session, node, destination, () => moveInTree(session.nodes, id, destinationId));
  }

  async function moveOnPhone(key, session, node, destination, apply) {
    if (node.parent == null) throw new Error('Choose an entry inside the scanned folder.');
    if (session.mutating) throw new Error('Wait for the file operation to finish.');
    if (node.path === destination) return destination;
    session.mutating = true;
    try {
      const source = quote(node.path);
      const target = quote(destination);
      await targetShell(key, ['if [ -e ' + target + ' ] || [ -L ' + target
        + ' ]; then echo "Destination already exists" >&2; exit 1; fi; mv -n -- ' + source + ' ' + target
        + ' && [ ! -e ' + source + ' ] && [ ! -L ' + source + ' ]']);
      return apply().path;
    } finally { session.mutating = false; }
  }
  // Delete a file or a folder on the phone.
  //
  // A folder is removed with its contents, so the phone is asked to remove it
  // as a whole. The cached tree loses the same branch.
  async function remove(key, id) {
    const session = scans.get(key);
    if (!session || session.loading) throw new Error('Scan this phone to browse its files.');
    const node = session.nodes.get(String(id));
    if (!node) throw new Error('Choose a scanned file.');
    if (node.parent == null) throw new Error('Choose an entry inside the scanned folder.');
    if (session.mutating) throw new Error('Wait for the file operation to finish.');
    session.mutating = true;
    try {
      await targetShell(key, ['rm', '-rf', '--', quote(node.path)]);
      removeFromTree(session.nodes, id);
      return node.path;
    } finally { session.mutating = false; }
  }
  // Run a command on the phone, with the same checks as every other command.
  async function targetShell(key, args) {
    const target = targetFor(key);
    const answer = await adb([...adbTarget(target), 'shell', ...args], { timeout: 120000 });
    if (/(?:^|\n)\s*(?:Error\b|Exception\b|Unknown command|Permission denied|Security exception)/i.test(answer || ''))
      throw unsupported('The phone refused that change. Check its permissions and try again.',
        String(answer || '').trim().slice(0, 400));
    return answer;
  }
  async function cancel(key) {
    const current = scans.get(key);
    if (current?.loading) {
      current.cancelled = true;
      await dispose(current);
    }
  }
  function close() {
    for (const current of scans.values()) {
      if (!current.loading) continue;
      current.cancelled = true;
      void dispose(current);
    }
    scans.clear();
  }
  return { scan, browse, folders, fileFor, directoryFor: directoryOf, nodeFor: nodeOf,
    rename, move, remove, cancel, close };
}
module.exports = { createStorageBrowser };
