'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readDevices} = require('../src/devices.cjs');
const {identify, routeName, current, same} = require('../src/connection-context.cjs');
const phone = {key:'serial:NONPUBLIC', title:'AQUOS R7', model:'A202SH'};
const [link] = readDevices('List of devices attached\nNONPUBLIC device usb:337641472X product:SGA202SH model:A202SH transport_id:17');
link.key = phone.key;
function lost(device,route) {
  const entry = {problem:'Connection lost', state:'',solution:''};
  identify(entry,device,route);
  return entry;
}
test('USB path stays with the original phone when another link appears',()=>{
  const row = lost(phone,link);
  assert.equal(row.deviceLabel,'AQUOS R7 (A202SH)');
  assert.equal(row.routeLabel,'USB · path 337641472X');
  assert.equal(current(row,[]).linkStatus,'USB disconnected');
  assert.equal(current(row,[{...link,kind:'wifi'}]).connected,false);
  assert.equal(current(row,[{...link,key:'other'}]).connected,false);
  assert.equal(current(row,[{...link,state:'unauthorized'}]).linkStatus,'USB unauthorized');
  assert.equal(current(row,[link]).linkStatus,'USB connected now');
  assert.match(current(row,[{...link,usbPath:'1-5'}]).linkStatus,/1-5/);
  assert(!JSON.stringify(current(row,[link])).includes('NONPUBLIC'));
});
test('different phones, ports and wireless links do not collapse together',()=>{
  const a=lost(phone,link);
  assert(same(a,lost(phone,link)));
  assert(!same(a,lost({...phone,key:'other'},{...link,key:'other'})));
  assert(!same(a,lost(phone,{...link,usbPath:'1-5'})));
  const wifi=lost(phone,{...link,kind:'wifi'});
  assert(!same(a,wifi));
  assert.match(wifi.solution,/Wi-Fi/);
  assert.equal(wifi.routeLabel,'Wi-Fi · ADB #17');
});
test('absent port falls back to a transport ID without exposing the serial',()=>{
  assert.equal(routeName({kind:'usb',transport:'234567',serial:'234567'}),'USB');
  assert.equal(routeName({kind:'usb',transport:'42',serial:'XX'}),'USB · ADB #42');
  assert.equal(current(lost(null,null),[link]).connected,undefined);
});
