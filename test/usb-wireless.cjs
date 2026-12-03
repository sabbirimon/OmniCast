'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { createUsbWireless, probe, connectVerified } = require('../src/usb-wireless.cjs');

const target = {key:'serial:ABC123', serial:'ABC123', hardwareSerial:'ABC123', sdk:34, transport:'4', state:'device', kind:'usb'};
const guid = 'adb-ABC123-ab123';
const wifi = '26: wlan0 inet 192.168.4.5/24 scope global dynamic wlan0';
const base = 'supported=true\nenabled=1\n' + wifi;
const service = {kind:'adb-tls-connect', name:guid, address:'192.168.4.5:45678'};

test('resolve only verified Wi-Fi addresses, secure service type and exact USB identity', () => {
  const raw = base + '\nport=\n29: rmnet_data0 inet 172.20.4.9/8 scope global rmnet_data0';
  const bogus = [{...service, kind:'adb-tls-pairing'}, {...service, name:'adb-ABC123-x-y'}, {...service, address:'172.20.4.9:45678'}, {...service, name:'adb-ABC1234-ab123'}];
  const unmatched = probe(raw,target,bogus,[]);
  assert.deepEqual(unmatched.ips,['192.168.4.5']);
  assert.equal(unmatched.address,'');
  const data = probe(raw,target,[...bogus,service],[]);
  assert.equal(data.address,service.address);
  assert.equal(data.guid,guid);
  assert.equal(data.port,45678);
  assert.equal(probe(raw+'\nguid=another-guid',target,[service],[]).address,'');
  assert.equal(probe(raw+'\nport=5555',target,[],[]).address,'');
  assert.equal(probe(raw.replace('enabled=1','enabled=0'),target,[service],[]).address,'');
});

test('serial mismatch cleans up only the newly opened transport', async () => {
  const calls = [];
  const adb = async args => {
    calls.push(args);
    if (args[0] === 'devices') return 'List of devices attached';
    if (args[0] === 'connect') return 'connected to ' + service.address;
    return 'OTHER';
  };
  const data = probe(base,target,[service],[]);
  await assert.rejects(connectVerified(adb,target,data,()=>true),/identity differs/);
  assert.deepEqual(calls.at(-1),['disconnect',service.address]);
  const existing = async args => {
    if (args[0] === 'devices') return 'List of devices attached\n' + service.address + ' device';
    assert.equal(args[0],'-s');
    return 'OTHER';
  };
  await assert.rejects(connectVerified(existing,target,data,()=>true),/identity differs/);
});

test('attempt secure enable once per authorized USB attachment and honor opt out', async () => {
  let routes = [{...target,state:'unauthorized'}], auto = true, calls = [], time = 0;
  let response = base.replace('enabled=1','enabled=0');
  const manager = createUsbWireless({shell:async (link,args) => {calls.push(args);return response},
    adb:async () => '', services:()=>[], getRoutes:()=>routes, auto:()=>auto, publish:()=>{}, now:()=>time });
  const settle = async () => {await new Promise(resolve=>setImmediate(resolve))};
  manager.sync();await settle();assert.equal(calls.length,0);
  routes=[target]; manager.sync();await settle(); time+=16000; manager.sync();await settle();
  assert.equal(calls.filter(args=>args[0]==='settings').length,1);
  routes=[];manager.sync();assert.deepEqual(manager.snapshot(),[]);
  auto=false; routes=[{...target,transport:'10'}];manager.sync();await settle();
  assert.equal(calls.filter(args=>args[0]==='settings').length,1);
  assert.throws(()=>manager.action(target.key,'4','enable'),/unavailable/);
  auto=true; manager.preferenceChanged();await settle();
  assert.equal(calls.filter(args=>args[0]==='settings').length,2);
  response=base;
  await manager.action(target.key,'10','refresh');
  assert.equal(manager.snapshot()[0].status,'waiting');
});

test('IPv6 endpoints use brackets, recognized authorized mDNS transport skips duplicate connections', async () => {
  const raw='enabled=1\nport=44711\n26: wlan0 inet6 2001:db8:0::1/64 scope global\n';
  const peer={...target,kind:'wifi',serial:guid+'._adb-tls-connect._tcp'};
  const data=probe(raw,target,[],[peer]);
  assert.equal(data.address,'[2001:db8::1]:44711');
  assert.equal(data.connected,true);
  await connectVerified(async args=>{
    if(args[0]==='devices') return 'List of devices attached\n'+peer.serial+' device';
    assert.deepEqual(args,['-s',peer.serial,'shell','getprop','ro.serialno']);
    return target.hardwareSerial;
  },target,data,()=>true);
});

test('user-entered port requires the exact fresh Wi-Fi IP, native secure mode and a valid TLS-style address', () => {
  const { displayedEndpoint } = require('../src/usb-wireless.cjs');
  const data = probe(base,target,[],[]);
  assert.deepEqual(displayedEndpoint('192.168.4.5:37001',data),{host:'192.168.4.5',port:37001,address:'192.168.4.5:37001'});
  for(const input of ['192.168.4.6:37001','example.test:37001','192.168.4.5:5555','192.168.4.5:65536']) {
    assert.throws(()=>displayedEndpoint(input,data));
  }
  assert.throws(()=>displayedEndpoint('192.168.4.5:37001',{...data,port:45678}),/different/);
  assert.throws(()=>displayedEndpoint('192.168.4.5:37001',{...data,enabled:false}),/Enable/);
});

test('manual connection accepts only an ADB STLS header; AUTH and other listeners are rejected', async t => {
  const { createServer } = require('node:net');
  const { once } = require('node:events');
  const { requireTlsListener } = require('../src/usb-wireless.cjs');
  let tag = 'STLS';
  const server = createServer(socket => socket.once('data',data=>{
    assert.equal(data.toString('ascii',0,4),'CNXN');
    const packet=Buffer.alloc(24);packet.write(tag);packet.writeUInt32LE((~packet.readUInt32LE(0))>>>0,20);
    socket.write(packet.subarray(0,10)); socket.end(packet.subarray(10));
  }));
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const dest={host:'127.0.0.1',port:server.address().port};
  await requireTlsListener(dest);
  tag='AUTH';await assert.rejects(requireTlsListener(dest),/verify/);
});

test('verified manual endpoint source survives refresh on the same transport and expires on detach',async()=>{
  let routes=[target], peer=false;
  const api=createUsbWireless({shell:async()=>base,getRoutes:()=>routes,services:()=>[],auto:()=>false,publish:()=>{},
    checkTls:async({address})=>assert.equal(address,service.address),
    adb:async args=>{
      if(args[0]==='devices')return 'List of devices attached';
      if(args[0]==='connect'){peer=true;return 'connected to '+args[1]}
      if(args[0]==='-s' && peer)return target.hardwareSerial;
      throw Error('Unexpected command');
    }});
  api.sync(); await api.action(target.key,target.transport,'displayed',service.address);
  assert.equal(api.snapshot()[0].addressSource,'phone-settings');
  routes.push({...target,kind:'wifi',serial:service.address});
  assert.equal((await api.action(target.key,target.transport,'refresh')).connected,true);
  routes=[];api.sync();assert.deepEqual(api.snapshot(),[]);
});

test('a companion reply must match the USB phone identity, address and dynamic TLS metadata',()=>{
  const {companionEndpoint}=require('../src/usb-wireless.cjs');
  const data=probe(base,target,[],[]);
  const raw='Broadcasting: Intent {}\nBroadcast completed: result=1, data="adb-ABC123-ab123 192.168.4.5 45678"';
  assert.equal(companionEndpoint(raw,data,target.hardwareSerial).address,service.address);
  for (const reply of [raw.replace('result=1','result=0'),raw.replace('ABC123','ABC1234'),raw.replace('.4.5','.4.6'),raw.replace('45678','5555')]) {
    assert.equal(companionEndpoint(reply,data,target.hardwareSerial),null);
  }
  assert.equal(companionEndpoint(raw,{...data,guid:'adb-ABC123-other'},target.hardwareSerial),null);
});

test('changing or losing the advertised endpoint permits one fresh automatic connection on the same USB attachment', async () => {
  let time = 0, advertised = service, response = 'failed to connect: No route to host';
  const attempts = [];
  const manager = createUsbWireless({
    shell: async () => base, services: () => advertised ? [advertised] : [], getRoutes: () => [target],
    auto: () => true, publish: () => {}, now: () => time,
    adb: async args => {
      if (args[0] === 'devices') return 'List of devices attached';
      assert.equal(args[0], 'connect');
      attempts.push(args[1]);
      return response;
    },
  });
  async function poll() {
    time += 16000;
    manager.sync();
    await new Promise(resolve => setImmediate(resolve));
    return manager.snapshot()[0];
  }
  assert.match((await poll()).message, /could not reach/);
  await poll();
  assert.deepEqual(attempts, [service.address]);
  advertised = { ...service, address: '192.168.4.5:39005' };
  response = 'failed to authenticate to ' + advertised.address;
  assert.match((await poll()).message, /pairing code/);
  assert.equal(attempts.length, 2);
  advertised = null;
  assert.equal((await poll()).status, 'waiting');
  advertised = service;
  await poll();
  assert.deepEqual(attempts, [service.address, '192.168.4.5:39005', service.address]);
});
