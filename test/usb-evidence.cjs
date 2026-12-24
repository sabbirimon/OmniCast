'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {match, diagnose, location} = require('../src/usb-evidence.cjs');
const link = {usbPath:'337641472X',model:'A202SH'};
const time = new Date('2026-12-17T04:31:06').getTime();
const prefix = '2026-12-17 04:31:04.958 Df kernel[0:1d9] [com.apple.usb:all] ';
const lost = prefix+'HS02@14200000: destroying PRIVATE (A202SH): hardware connection lost';
const error = prefix+'AppleUSBIORequest: device 18 (A202SH@14200000) endpoint 0x83: status 0xe00002ed (transaction error)';
test('matches USB location and model, preferring the recorded loss to a transfer error',()=>{
  assert.equal(location(link.usbPath),'14200000');
  assert.match(match(error,link,time).title,/transfer/);
  const result = match(lost+'\n'+error,link,time);
  assert.match(result.title,/hardware/);
  assert.match(result.detail,/HS02 · 0x14200000/);
  assert(!JSON.stringify(result).includes('PRIVATE'));
});
test('unrelated, future or stale USB faults are ignored',()=>{
  for (const line of [lost.replace('14200000','142000000'),lost.replace('HS02@14','HS02@15'),lost.replace('A202SH','OTHER'),error.replace('A202SH','OTHER')])
    assert.equal(match(line,link,time),null);
  for (const at of [time-3000,time+9000,NaN]) assert.equal(match(lost,link,at),null);
});
test('invalid routes, other systems and log access errors leave the cause unknown',()=>{
  const check = res=>assert.equal(res,null);
  for (const usbPath of ['1-5',undefined,'0','9999999999','abc'])
    diagnose({usbPath},time,check,assert.fail,'darwin');
  diagnose(link,time,check,assert.fail,'win32');
  diagnose(link,time,check,(_cmd,_args,opts,done)=>{
    assert(opts.timeout && opts.maxBuffer);
    done(new Error('timeout'));
  },'darwin');
});
test('USB warnings are searchable with failures after saving and reopening',()=>{
  const {filterEvents}=require('../src/log-view.cjs');
  const stored=JSON.parse(JSON.stringify([{time,type:'USB warning',message:'AQUOS R7 · USB hardware connection lost'}]));
  assert.deepEqual(filterEvents(stored,{failuresOnly:true,search:'AQUOS R7'}),stored);
});
