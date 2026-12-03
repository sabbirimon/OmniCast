'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { tmpdir } = require('node:os');
const { endpoint, openRemoteComputer } = require('../src/remote-computer.cjs');

test('restrict remote client launches to literal DNS/IP and a numeric TCP port', () => {
  for (const host of ['-x', 'bad@host', 'test:3389', 'vnc://host', 'host?cmd=x', '1.2.3.999', 'host\nfull address:s:other', '/tmp/file.rdp']) {
    assert.throws(() => endpoint('rdp', host, 3389));
  }
  assert.throws(() => endpoint('ssh', 'pc', 22));
  for (const port of [-1, 0, 65536, '5900?x=1']) assert.throws(() => endpoint('vnc', 'pc', port));
  assert.equal(endpoint('rdp', 'Office-PC.local', 3389), 'Office-PC.local:3389');
  assert.equal(endpoint('vnc', '[2001:db8::2]', '5900'), '[2001:db8::2]:5900');
});

test('Windows and Linux clients receive separate argument strings; VNC handoff checks a handler', async () => {
  const calls = [];
  const start = async (...args) => calls.push(args);
  await openRemoteComputer('rdp', '192.168.1.10', '3390', {platform:'win32',windowsRoot:'C:\\Windows',start});
  await openRemoteComputer('vnc', 'server.local', 5902, {platform:'linux',start});
  assert.deepEqual(calls, [
    ['C:\\Windows\\System32\\mstsc.exe',['/v:192.168.1.10:3390','/prompt']],
    ['remmina',['-c','vnc://server.local:5902']],
  ]);
  assert.equal(await openRemoteComputer('vnc', 'server.local', 5901, {platform:'darwin',openVnc:async uri => {
    assert.equal(uri,'vnc://server.local:5901'); return 'Screen Sharing';
  }}),'Opened Screen Sharing.');
});

test('macOS RDP document contains only the validated host and port; failed launch removes it', async t => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'omni-rdp-test-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  for (const succeeds of [false,true]) {
    const promise = openRemoteComputer('rdp','pc.local',3389,{platform:'darwin',tempDir:dir,openMacRdp:async file=>{
      assert.equal(await fs.readFile(file,'utf8'),'full address:s:pc.local:3389\r\n');
      if (!succeeds) throw Error('no Windows App');
    }});
    if(succeeds) assert.equal(await promise,'Opened Windows App.');
    else { await assert.rejects(promise,/no Windows App/);assert.deepEqual(await fs.readdir(dir),[]); }
  }
});
