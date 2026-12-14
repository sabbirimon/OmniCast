'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');

const services = [
  ['imo', /^com\.imo\.android\./, /\bimo(?: HD| Messenger)?\b/i],
  ['Messenger', /^com\.facebook\.(orca|mlite)$/, /\bMessenger\b/i],
  ['Facebook', /^com\.facebook\.(katana|lite)$/, /\bFacebook\b/i],
  ['Telegram', /^(org\.telegram\.|org\.thunderdog\.challegram$)/, /Telegram/i],
  ['WhatsApp', /^com\.whatsapp(?:\.w4b)?$/, /WhatsApp/i],
  ['Signal', /^org\.thoughtcrime\.securesms$/, /\bSignal\b/i],
  ['Snapchat', /^com\.snapchat\.android$/, /Snapchat/i],
  ['BIGO LIVE', /^sg\.bigo\.live(?:\.|$)/, /BIGO/i],
  ['Tinder', /^com\.tinder$/, /Tinder/i],
  ['Discord', /^com\.discord$/, /Discord/i],
  ['Viber', /^com\.viber\.voip$/, /Viber/i],
  ['LINE', /^jp\.naver\.line\.android$/, /^LINE(?:\.app)?$/i],
  ['WeChat', /^com\.tencent\.mm$/, /WeChat/i],
  ['Instagram', /^com\.instagram\.android$/, /Instagram/i],
  ['Google Meet', /^com\.google\.android\.apps\.(tachyon|meetings)$/, /Google Meet/i],
  ['Zoom', /^us\.zoom\.videomeetings$/, /\bZoom/i],
  ['Microsoft Teams', /^com\.microsoft\.teams$/, /Teams/i],
  ['FaceTime', /^$/, /FaceTime/i],
];
function phoneApps(activities) {
  const packages = new Set(activities.map(item => item.package));
  return Array.from(packages, id => {
    const service = services.find(([, pattern]) => pattern.test(id));
    return { id, name: service?.[0] || id, recognized: Boolean(service) };
  }).sort((a,b) => a.name.localeCompare(b.name));
}
async function desktopApps(platform, run) {
  let rows = [];
  if (platform === 'win32') {
    const raw = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      '[Console]::OutputEncoding=[Text.UTF8Encoding]::new(); ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name,AppID)'], { stdoutOnly: true, timeout: 12000 });
    rows = JSON.parse(raw).map(app => ({ name: app.Name, id: app.AppID }));
  } else {
    const mac = platform === 'darwin';
    const roots = mac ? ['/Applications', '/System/Applications', path.join(os.homedir(),'Applications')]
      : [process.env.XDG_DATA_HOME || path.join(os.homedir(),'.local/share'), ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')].map(dir => path.join(dir, 'applications'));
    for (const dir of roots) {
      const entries = await fs.readdir(dir, {withFileTypes:true}).catch(() => []);
      for (const item of entries) {
        if (mac ? !item.name.endsWith('.app') : !item.name.endsWith('.desktop')) continue;
        const id = path.join(dir, item.name);
        let name = item.name.replace(/\.(app|desktop)$/, '');
        if (!mac) {
          const text = await fs.readFile(id, 'utf8').catch(() => '');
          const section = /(?:^|\n)\[Desktop Entry\]([^]*?)(?=\n\[|$)/.exec(text)?.[1] || '';
          if (!/^Type=Application$/m.test(section) || /^(?:Hidden|NoDisplay)=true$/m.test(section)) continue;
          name = /^Name=(.+)$/m.exec(section)?.[1] || name;
        }
        rows.push({ id, name });
      }
    }
  }
  return rows.filter(app => typeof app.id === 'string' && typeof app.name === 'string').map(app => ({
    ...app, recognized: services.some(([, ,pattern]) => pattern.test(app.name)),
  })).sort((a,b) => a.name.localeCompare(b.name));
}
function dialNumber(value) {
  if (typeof value !== 'string' || !/^\+?[\d ()-]{1,32}$/.test(value) || !/\d/.test(value)) throw new Error('Enter a phone number.');
  return value.replace(/[ ()-]/g,'');
}
function registerCallingApps({ handle, run, shell, requireDevice, desktopModeApps, targetSetting, platform = process.platform }) {
  let inventory = [];
  handle('calling-apps', async (where, key, kind) => {
    if (where === 'phone') return phoneApps(await desktopModeApps(requireDevice(key, kind)));
    if (where !== 'computer') throw new Error('Choose a device.');
    inventory = await desktopApps(platform, run);
    return inventory;
  });
  handle('calling-launch', async (where, id, key, kind) => {
    if (where === 'phone') {
      const device = requireDevice(key, kind);
      const activity = (await desktopModeApps(device)).find(item => item.package === id);
      if (!activity) throw new Error('This app is no longer available on the selected phone.');
      await targetSetting(['am','start','-a','android.intent.action.MAIN','-c','android.intent.category.LAUNCHER','-n',
        "'" + activity.package + '/' + activity.activity + "'"], device);
      return;
    }
    const item = inventory.find(app => app.id === id);
    if (where !== 'computer' || !item) throw new Error('Refresh installed apps and choose one.');
    if (platform === 'win32') await run('explorer.exe',['shell:AppsFolder\\' + item.id]).catch(error => { if (error.code !== 1) throw error; });
    else if (platform === 'darwin') { const error = await shell.openPath(item.id); if (error) throw new Error(error); }
    else await run('gio',['launch',item.id]);
  });
  handle('calling-native', async request => {
    if (platform !== 'win32') throw new Error('Built-in Bluetooth cellular calling requires Windows 11. Choose the phone dialer or the system app on this computer.');
    if (!request || !['devices','connect','disconnect','status','dial','answer','end','pc-audio','phone-audio'].includes(request.action))
      throw new Error('Choose a calling action.');
    const helper = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'omnicast-call.exe');
    try { await fs.access(helper); }
    catch { throw new Error('Install the OmniCast Calling companion and enable its Windows app execution alias, or select System calling app.'); }
    const payload = Object.fromEntries(['action','device','line','call'].map(k => [k, String(request[k] || '').slice(0,1024)]));
    if (request.action === 'dial') payload.number = dialNumber(request.number);
    const data = JSON.parse(await run(helper, [], { input: JSON.stringify(payload) + '\n', timeout: 45000, stdoutOnly: true }));
    if (!data.ok) throw new Error(data.error || 'Windows did not complete the calling action.');
    return data.result;
  });
  handle('calling-system', async number => {
    if (platform === 'win32' && !number) {
      const { spawn } = require('node:child_process');
      const child = spawn('explorer.exe', ['shell:AppsFolder\\Microsoft.YourPhone_8wekyb3d8bbwe!App'], { windowsHide: true, stdio: 'ignore' });
      await new Promise((resolve, reject) => { child.once('error', reject); child.once('spawn', resolve); });
      return;
    }
    await shell.openExternal('tel:' + dialNumber(number));
  });
}
module.exports = { phoneApps, desktopApps, dialNumber, registerCallingApps };
