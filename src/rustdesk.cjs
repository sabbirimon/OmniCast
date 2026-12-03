'use strict';
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { run } = require('./devices.cjs');

function partnerId(input) {
  if (typeof input !== 'string' || !/^[\d -]{6,24}$/.test(input)) throw new Error('Enter the numeric ID shown in RustDesk on the other device.');
  const id = input.replace(/[ -]/g, '');
  if (!/^\d{6,16}$/.test(id)) throw new Error('Enter a valid RustDesk ID.');
  return id;
}
function executable() {
  const paths = process.platform === 'darwin' ? ['/Applications',path.join(os.homedir(),'Applications')].map(p => path.join(p,'RustDesk.app/Contents/MacOS/RustDesk'))
    : process.platform === 'win32' ? [process.env.ProgramFiles,process.env['ProgramFiles(x86)']].filter(Boolean).map(p => path.join(p,'RustDesk','rustdesk.exe'))
    : ['/usr/bin/rustdesk','/usr/local/bin/rustdesk','/opt/rustdesk/rustdesk'];
  const file = paths.find(p => fs.existsSync(p));
  if (!file) throw new Error('Install the RustDesk desktop client to use ID-based support on this computer.');
  return file;
}
async function rustDesk(action, value) {
  const file = executable();
  if (action === 'id') {
    const out = await run(file, ['--get-id'], {timeout:5000});
    const id = out.split(/\r?\n/).map(line => line.trim()).find(line => /^\d{6,16}$/.test(line));
    if (!id) throw new Error('Open RustDesk to view your ID and one-time password.');
    return id;
  }
  if (action !== 'host' && action !== 'connect') throw new Error('Unknown remote support action.');
  const args = action === 'host' ? [] : ['--connect',partnerId(value)];
  await new Promise((resolve,reject) => {
    const child = spawn(file,args,{detached:true,stdio:'ignore',shell:false});
    child.once('error',reject);
    child.once('spawn',() => { child.unref(); resolve(); });
  });
  return action === 'host' ? 'RustDesk opened. Use its ID and one-time password or approve the connection there.' : 'Enter the remote password in RustDesk, or ask the host to approve.';
}
module.exports = { rustDesk, partnerId };
