'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createStreamSites } = require('../src/stream-sites.cjs');

test('site keys stay scoped to the destination through edits, removal and restart', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'studio-sites-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const file = path.join(dir,'sites.json');
  // Stand-in for the platform keychain. Only the opaque payload belongs on disk.
  const storage = { isEncryptionAvailable: () => true, encryptString: () => Buffer.from([1]),
    decryptString: () => 'encrypted-test-key' };
  const store = createStreamSites(file,storage);
  const input = {label:'Channel A',url:'rtmp://example.test/live',device:'device-A',selected:true};
  const first = store.save({...input,key:'session-test-key'});
  store.save({...input,label:'Channel B',device:'device-B',key:'encrypted-test-key',remember:true});
  assert.deepEqual(store.selected('device-A').map(s=>s.key),['session-test-key']);
  assert.deepEqual(store.selected('device-B').map(s=>s.key),['encrypted-test-key']);
  for (const key of ['session-test-key','encrypted-test-key']) {
    assert.ok(!JSON.stringify(store.list()).includes(key));
    assert.ok(!fs.readFileSync(file,'utf8').includes(key));
  }
  const reopened = createStreamSites(file,storage);
  assert.equal(reopened.selected('device-A')[0].key,'');
  assert.equal(reopened.selected('device-B')[0].key,'encrypted-test-key');
  store.save({...input,id:first,url:'rtmp://different.test/live'});
  assert.equal(store.selected('device-A')[0].key,'');
  store.remove(first);
  assert.equal(store.list().length,1);
});

test('unavailable encrypted storage leaves the previous key intact', t => {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-sites-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const store=createStreamSites(path.join(dir,'sites.json'),{isEncryptionAvailable:()=>false});
  const input={label:'Live',url:'rtmp://example.test/live',selected:true,device:'A'};
  const id=store.save({...input,key:'original'});
  assert.throws(()=>store.save({...input,id,key:'replacement',remember:true}),/unavailable/);
  assert.equal(store.selected('A')[0].key,'original');
});
