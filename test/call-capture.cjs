'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { callDetails, inspectMedia, trackName } = require('../src/call-recordings.cjs');
const { createCallManager } = require('../src/call-manager.cjs');
const { waveHeader } = require('../src/voip-capture.cjs');
const { mirrorArgs } = require('../src/devices.cjs');

function box(type, ...parts) {
  const content = Buffer.concat(parts);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(content.length + 8);
  header.write(type, 4);
  return Buffer.concat([header, content]);
}
function track(type) {
  return box('trak', box('mdia', box('hdlr', Buffer.alloc(8), Buffer.from(type))));
}
test('call sources survive native argument building and audio rejection can preserve video', () => {
  for (const audio of ['voice-call', 'voice-call-uplink', 'voice-call-downlink']) {
    const args = mirrorArgs('phone', 'Capture', { audio, record: 'screen.mp4', callCapture: true });
    assert.ok(args.includes('--audio-source=' + audio));
    assert.ok(!args.includes('--require-audio'));
    assert.ok(args.includes('--no-audio-playback'));
  }
  assert.equal(callDetails({ type:'meeting', audio:'voip', mode:'video' }).type, 'meeting');
  assert.throws(() => callDetails({ type:'cellular',audio:'off',mode:'audio' }), /source/);
});

test('call library retains screen-only recovery, metadata and a retryable failed phone copy', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicast-call-'));
  t.after(() => fs.rm(root, { recursive:true,force:true }));
  const manager = createCallManager({
    app: { getPath:() => root },
    dialog: { showOpenDialog:async () => ({ canceled:false,filePaths:[root] }) },
    getWindow:() => null, publish:() => {}, adb:async () => { throw new Error('Phone disconnected'); },
    adbTarget:() => ['-t','1'], requireDevice:() => ({}),
  });
  const entry = await manager.prepare(callDetails({ type:'cellular',audio:'voice-call',copyToPhone:true,number:'+123' }),
    { key:'serial:A',model:'QA' }, 'QA');
  const video = path.join(entry.directory,trackName(entry, 'screen.mp4'));
  await fs.writeFile(video,box('moov',track('vide')));
  const saved = await manager.finish({ callEntry:entry,key:'serial:A',kind:'usb',clock:Date.now()-2000,stopping:true },
    { code:0,output:'' });
  assert.equal(saved,video);
  assert.equal(entry.status,'partial');
  assert.equal(entry.audioStatus,'no-audio-track');
  assert.equal(entry.phoneCopy,'failed');
  assert.match(entry.phoneError,/disconnected/);
  const sidecar = JSON.parse(await fs.readFile(path.join(entry.directory,'call.json'),'utf8'));
  assert.equal(sidecar.number,'+123');
  assert.equal(sidecar.files[0].video,true);
  assert.ok(sidecar.durationSeconds>=2);
});

test('app-call WAV is valid only when the declared PCM is present', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(),'omnicast-pcm-'));
  t.after(() => fs.rm(root,{recursive:true,force:true}));
  const file = path.join(root,'remote.wav');
  await fs.writeFile(file,waveHeader(0));
  assert.equal(await inspectMedia(file),undefined);
  await fs.writeFile(file,Buffer.concat([waveHeader(960),Buffer.alloc(960)]));
  assert.equal((await inspectMedia(file)).audio,true);
  await fs.writeFile(file,waveHeader(960));
  assert.equal(await inspectMedia(file),undefined);
});

test('concurrent call metadata saves are serialized and recover after a failed write', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicast-call-save-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const manager = createCallManager({
    app: { getPath: () => root },
    publish: () => {},
  });
  const entry = { id: 'recording', directory: root, status: 'saved', files: [] };

  await Promise.all(Array.from({ length: 20 }, () => manager.save(entry)));
  const metadata = JSON.parse(await fs.readFile(path.join(root, 'call.json'), 'utf8'));
  const index = JSON.parse(await fs.readFile(path.join(root, 'call-recordings.json'), 'utf8'));
  assert.deepEqual(metadata, entry);
  assert.deepEqual(index, [entry]);

  await assert.rejects(manager.save({ ...entry, directory: path.join(root, 'missing') }), { code: 'ENOENT' });
  entry.status = 'partial';
  await manager.save(entry);
  const recovered = JSON.parse(await fs.readFile(path.join(root, 'call-recordings.json'), 'utf8'));
  assert.equal(recovered[0].status, 'partial');
});

test('remote PCM is bounded before the WAV limit and preserves a whole-sample prefix', async () => {
  const { Readable } = require('node:stream');
  const { limitPcm } = require('../src/voip-capture.cjs');
  let limited = 0;
  const bounded = Readable.from([Buffer.from([1,2,3,4]),Buffer.from([5,6,7,8]),Buffer.from([9,10])])
    .pipe(limitPcm(() => { limited++; }, 6));
  const parts = [];
  for await (const bytes of bounded) parts.push(bytes);
  assert.deepEqual(Buffer.concat(parts),Buffer.from([1,2,3,4,5,6]));
  assert.equal(limited,1);
});

test('named recording retains identity across copy, edit, rename, reload and Trash', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicast-library-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const pushes = [];
  let confirmed = false;
  const options = {
    app: { getPath: () => root }, getWindow: () => null, publish() {},
    dialog: {
      showOpenDialog: async () => ({ filePaths: [root] }),
      showMessageBox: async () => ({ response: confirmed ? 1 : 0 }),
    },
    adbTarget: () => [], requireDevice: () => ({}),
    adb: async args => { if (args[0] === 'push') pushes.push(args.slice(1)); },
    trashItem: directory => fs.rename(directory, path.join(root, 'Trash')),
  };
  const manager = createCallManager(options);
  const entry = await manager.prepare(callDetails({ app: 'Meet / QA', type: 'meeting', audio: 'mic', copyToPhone: true }), { key: 'qa' }, 'Test');
  const filename = trackName(entry, 'screen.mp4');
  assert.match(filename, /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z_Meet-QA_[a-f0-9]{16}-01_screen\.mp4$/);
  const content = box('moov', track('vide'), track('soun'));
  await fs.writeFile(path.join(entry.directory, filename), content);
  const session = { callEntry: entry, clock: Date.now(), stopping: true };
  await manager.finish(session, { code: 0, output: '' });
  assert.equal(entry.phoneCopy, 'copied');
  assert.ok(pushes[0].includes(path.join(entry.directory, filename)));
  assert.ok(pushes[0].includes(path.join(entry.directory, 'call.json')));
  assert.match(pushes[0].at(-1), /Movies\/OmniCast\/Calls\//);
  await manager.editDetails(entry.id, { contact: 'Host', notes: 'Review', direction: 'incoming' });
  await manager.renameFile(entry.id, filename, 'Team review');
  const read = () => fs.readFile(path.join(entry.directory, 'call.json'), 'utf8').then(JSON.parse);
  const result = await read();
  assert.equal(result.contact, 'Host');
  assert.equal(result.phoneCopy, 'outdated');
  assert.equal(result.revision, 3);
  assert.match(await manager.exportToPhone(entry.id, 'qa', 'usb'), /-r3$/);
  assert.equal(result.sourceName, 'Meet / QA');
  assert.equal(result.startedAt, entry.startedAt);
  assert.equal(result.files[0].fileSerial, entry.recordingSerial + '-01');
  assert.equal(result.files[0].name, filename.replace('_screen.', '_Team-review.'));
  assert.deepEqual(await fs.readFile(path.join(entry.directory, result.files[0].name)), content);
  await assert.rejects(fs.access(path.join(entry.directory, filename)), { code: 'ENOENT' });
  const restored = createCallManager(options);
  assert.equal(restored.entryFor(entry.id).files[0].name, result.files[0].name);
  assert.equal(await restored.trash(entry.id), false);
  confirmed = true;
  assert.equal(await restored.trash(entry.id), true);
  assert.equal(createCallManager(options).snapshot().calls.length, 0);
  assert.deepEqual(await fs.readFile(path.join(root, 'Trash', result.files[0].name)), content);
});

test('audio-only captures support a phone copy on demand and keep the PC original', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicast-audio-copy-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const commands = [];
  const manager = createCallManager({ app: { getPath: () => root }, getWindow: () => null, publish() {},
    dialog: { showOpenDialog: async () => ({ filePaths: [root] }) },
    adbTarget: () => [], requireDevice: () => ({}), adb: async args => { commands.push(args); } });
  const entry = await manager.prepare(callDetails({ type: 'app-audio', package: 'app.chat', audio: 'mic', mode: 'audio' }), { key: 'qa' }, 'Test');
  const filename = path.join(entry.directory, trackName(entry, 'media.m4a'));
  await fs.writeFile(filename, box('moov', track('soun')));
  await manager.finish({ callEntry: entry, clock: Date.now(), stopping: true }, { code: 0, output: '' });
  assert.equal(commands.length, 0);
  await manager.exportToPhone(entry.id, 'qa', 'usb');
  assert.match(entry.phonePath, /Music\/OmniCast\/Calls\//);
  assert.ok(commands.some(args => args.includes(filename)));
  await fs.access(filename);
});
