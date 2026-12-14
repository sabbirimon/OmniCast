'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL, fileURLToPath } = require('node:url');

const macRead = "ObjC.import('AppKit'); function run(){ const items=$.NSPasteboard.generalPasteboard.pasteboardItems; const paths=[]; for(let i=0;i<items.count;i++){ const u=items.objectAtIndex(i).stringForType('public.file-url'); const text=ObjC.unwrap(u); if(text){ const url=$.NSURL.URLWithString(text); if(url.isFileURL)paths.push(ObjC.unwrap(url.path)); } } return JSON.stringify(paths); }";
const macWrite = "ObjC.import('AppKit'); function run(argv){ const b=$.NSPasteboard.generalPasteboard; const item=$.NSPasteboardItem.alloc.init; item.setStringForType($.NSURL.fileURLWithPath(argv[0]).absoluteString,'public.file-url'); b.clearContents; if(!b.writeObjects($.NSArray.arrayWithObject(item))) throw Error('File copy failed'); }";
const ps = ['-NoProfile','-NonInteractive','-STA','-Command'];
async function readFileClipboard(platform, clipboard, run) {
  if (platform === 'darwin') return JSON.parse(await run('osascript',['-l','JavaScript','-e',macRead], { stdoutOnly:true }));
  if (platform === 'win32') return JSON.parse(await run('powershell.exe',[...ps,
    '[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); Add-Type -AssemblyName System.Windows.Forms; ConvertTo-Json -Compress -InputObject @([Windows.Forms.Clipboard]::GetFileDropList() | ForEach-Object { [string]$_ })'], { stdoutOnly:true }));
  const list = clipboard.readBuffer('text/uri-list').toString() || clipboard.readBuffer('x-special/gnome-copied-files').toString();
  return list.split(/\r?\n/).filter(line => line.startsWith('file:///')).map(line => fileURLToPath(line));
}
async function writeFileClipboard(platform, clipboard, run, filename) {
  if (platform === 'darwin') return run('osascript',['-l','JavaScript','-e',macWrite,'--',filename]);
  if (platform === 'win32') return run('powershell.exe',[...ps,
    '[Console]::InputEncoding=[Text.UTF8Encoding]::new(); Add-Type -AssemblyName System.Windows.Forms; $items=New-Object Collections.Specialized.StringCollection; [void]$items.Add([Console]::In.ReadToEnd()); [Windows.Forms.Clipboard]::SetFileDropList($items)'],{input:filename});
  clipboard.writeBuffer('text/uri-list', Buffer.from(pathToFileURL(filename).href + '\r\n'));
}
function registerStorageExchange({ handle, ipcMain, app, clipboard, nativeImage, run, getWindow, isLocked, page, storageBrowser, groupTarget, adbTarget, adb, upload }) {
  const root = path.join(app.getPath('userData'),'file-transfer-cache');
  const ready = new Map();
  const init = fs.mkdir(root,{recursive:true,mode:0o700}).then(async () => {
    const now = Date.now();
    for (const item of await fs.readdir(root,{withFileTypes:true})) {
      if (!item.isDirectory() || !/^[a-f0-9-]{36}$/.test(item.name)) continue;
      const dir = path.join(root,item.name);
      if (now-(await fs.stat(dir)).mtimeMs>86400000) await fs.rm(dir,{recursive:true,force:true});
    }
  }).catch(() => {});
  handle('storage-prepare-export',async (key,id,copy) => {
    const entry = storageBrowser.fileFor(key,id);
    const target = adbTarget(groupTarget(key));
    await init;
    const token = randomUUID(), dir = path.join(root,token);
    await fs.mkdir(dir,{mode:0o700});
    const filename = path.join(dir,entry.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_'));
    if (path.dirname(filename)!==dir) throw new Error('Choose a valid file.');
    try {
      await adb([...target,'pull',entry.path,filename],{timeout:3600000});
      if (!(await fs.stat(filename)).isFile()) throw new Error('The phone did not return a file.');
      if (copy) await writeFileClipboard(process.platform,clipboard,run,filename);
      ready.set(token,filename);
      return token;
    } catch (error) { await fs.rm(dir,{recursive:true,force:true}); throw error; }
  });
  ipcMain.on('storage-native-drag',(event,token) => {
    const filename = ready.get(token);
    if (!filename || event.sender !== getWindow()?.webContents || event.senderFrame?.url !== page || isLocked()) return;
    event.sender.startDrag({file:filename, icon:nativeImage.createFromPath(path.join(__dirname,'ui','omnicast.png')).resize({width:32,height:32})});
  });
  handle('storage-import-files',async (key,id,files) => {
    const target = groupTarget(key);
    const folder = storageBrowser.directoryFor(key,id);
    const paths = files === null ? await readFileClipboard(process.platform,clipboard,run) : files;
    if (!Array.isArray(paths) || !paths.length) throw new Error('Copy files in your desktop file manager first.');
    return upload(key,target.kind,'send',undefined,paths,folder.path);
  });
}
module.exports = { registerStorageExchange, readFileClipboard, writeFileClipboard };
