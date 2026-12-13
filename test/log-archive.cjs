'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {archive,readArchive}=require('../src/log-archive.cjs');
const {parseUsbPhones}=require('../src/usb-input.cjs');

test('log archives round trip only diagnostic fields and reject unrelated JSON',async t=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'omni-logs-'));
  t.after(()=>fs.rm(dir,{force:true,recursive:true}));
  const file=path.join(dir,'logs.json');
  const original={events:[{time:0,type:'USB',message:'Ready',unrelated:'private'}],failures:[],connectionProblems:[]};
  const cleaned=archive(original);
  assert.equal(cleaned.events[0].unrelated,undefined);
  await fs.writeFile(file,JSON.stringify(cleaned));
  assert.deepEqual(await readArchive(file),cleaned);
  await fs.writeFile(file,'{}');
  await assert.rejects(readArchive(file),/OmniCast/);
  assert.throws(()=>archive({...original,events:[{}]}),/timestamp/);
});
test('limited USB discovery accepts desktop Android and Apple tokens and excludes other lines',()=>{
  const rows=parseUsbPhones('4-2-05ac-12a8\tapple\tiPhone\tA\n5-2-339b-107d\tandroid\tHonor\tB\nERROR: offline\n');
  assert.deepEqual(rows.map(r=>[r.kind,r.label]),[['apple','iPhone'],['android','Honor']]);
});
