'use strict';

const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const { isIP } = require('node:net');
const path = require('node:path');
const { unsupported } = require('./unsupported.cjs');

function endpoint(protocol, hostname, port) {
  if (protocol !== 'rdp' && protocol !== 'vnc') throw new Error('Choose RDP or VNC.');
  let host = typeof hostname === 'string' ? hostname.trim() : '';
  if (host.startsWith('[') && host.endsWith(']') && isIP(host.slice(1, -1)) === 6) host = host.slice(1, -1);
  const ip = isIP(host);
  const dns = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?$/i;
  if (!host || host.includes('%') || (!ip && (host.length > 253 || /^[\d.]+$/.test(host) || !host.split('.').every(label => dns.test(label))))) {
    throw new Error('Enter a hostname or IP address. Enter the port in the separate field.');
  }
  if (!/^\d{1,5}$/.test(String(port)) || Number(port) < 1 || Number(port) > 65535) {
    throw new Error('Enter a port from 1 to 65535.');
  }
  return (ip === 6 ? '[' + host + ']' : host) + ':' + Number(port);
}

function launchProcess(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', shell: false });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

async function openRemoteComputer(protocol, hostname, port, {
  platform = process.platform, windowsRoot = process.env.SystemRoot || 'C:\\Windows', tempDir,
  start = launchProcess, openVnc, openMacRdp,
}) {
  const server = endpoint(protocol, hostname, port);
  const uri = protocol + '://' + server;
  if (platform === 'linux') {
    try { await start('remmina', ['-c', uri]); }
    catch { throw new Error('Install Remmina and its ' + protocol.toUpperCase() + ' plugin to open this connection.'); }
    return 'Opened Remmina.';
  }
  if (platform !== 'win32' && platform !== 'darwin') throw unsupported('This platform has no supported desktop launcher.');
  if (protocol === 'vnc') {
    const name = await openVnc(uri);
    return 'Opened ' + name + '.';
  }
  if (platform === 'win32') {
    try { await start(path.win32.join(windowsRoot, 'System32', 'mstsc.exe'), ['/v:' + server, '/prompt']); }
    catch { throw new Error('Windows Remote Desktop Connection is unavailable.'); }
    return 'Opened Remote Desktop Connection.';
  }

  // Microsoft Windows App for macOS registers .rdp documents. Dispatch one
  // connection file and allow the client time to read it before cleanup.
  const dir = await fs.mkdtemp(path.join(tempDir, 'omnicast-rdp-'));
  const file = path.join(dir, 'Computer.rdp');
  try {
    await fs.writeFile(file, 'full address:s:' + server + '\r\n', { mode: 0o600 });
    await openMacRdp(file);
  } catch (error) {
    await fs.rm(dir, { recursive: true, force: true });
    throw error;
  }
  setTimeout(() => fs.rm(dir, { recursive: true, force: true }).catch(() => {}), 60000).unref();
  return 'Opened Windows App.';
}

module.exports = { endpoint, openRemoteComputer };
