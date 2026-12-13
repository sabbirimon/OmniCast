'use strict';

const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { PLATFORMS, guessFormat } = require('./streaming.cjs');

const MAX_OUTPUTS = 3;

function createStreamSites(file, safeStorage, platform = process.platform) {
  let sites = [];
  const keys = new Map();
  let readError;
  try {
    if (fs.existsSync(file)) sites = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(sites)) throw new Error('Invalid streaming site library.');
    for (const site of sites) new URL(site.url);
  } catch {
    sites = [];
    readError = 'The streaming site library could not be read. Restore stream-sites.json before editing.';
  }

  function commit(next) {
    if (readError) throw new Error(readError);
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    sites = next;
  }
  function available() {
    return safeStorage.isEncryptionAvailable() &&
      (platform !== 'linux' || safeStorage.getSelectedStorageBackend?.() !== 'basic_text');
  }
  function list() {
    return sites.map(({ encryptedKey, ...site }) => ({ ...site,
      keyStatus: encryptedKey ? 'Encrypted' : keys.has(site.id) ? 'Session' : 'No key' }));
  }
  function save(input) {
    const existing = input.id && sites.find(site => site.id === input.id);
    if (input.id && !existing) throw new Error('That streaming site was removed.');
    const label = String(input.label || '').trim();
    const url = new URL(input.url);
    if (!label || label.length > 80 || !['rtmp:', 'rtmps:', 'udp:', 'srt:', 'https:', 'http:'].includes(url.protocol))
      throw new Error('Enter a site name and a supported network destination.');
    if (url.username || url.password || url.search || url.hash)
      throw new Error('Use a public server URL. Enter the private stream key in the key field.');
    const sitePlatform = PLATFORMS.find(p => p.id === input.platform)?.id || 'custom';
    const address = url.href;
    if (sites.some(s => s.id !== existing?.id && s.label.toLowerCase() === label.toLowerCase())) throw new Error('Choose a distinct name for this destination.');
    if (!existing && sites.length >= 100) throw new Error('The site library is full.');
    const selected = !!input.selected;
    if (selected && sites.filter(s => s.selected && s.device === (input.device || '') && s.id !== existing?.id).length >= MAX_OUTPUTS) throw new Error('Choose up to three broadcast destinations.');
    const site = { id: existing?.id || randomUUID(), label, platform: sitePlatform, url: address,
      format: input.format || guessFormat(address), device: String(input.device || '').slice(0,240), selected };
    if (!['flv','mpegts','hls','srt','whip'].includes(site.format)) throw new Error('Choose a supported output format.');
    const same = existing?.url === address && existing.platform === sitePlatform;
    const replacement = typeof input.key === 'string' ? input.key.trim() : '';
    if (replacement.length > 4096) throw new Error('The stream key is too long.');
    let secret = same ? keys.get(site.id) : undefined;
    if (same && existing.encryptedKey) site.encryptedKey = existing.encryptedKey;
    if (replacement || input.clearKey || !same) {
      delete site.encryptedKey;
      secret = undefined;
      if (replacement && !input.clearKey) {
        if (input.remember) {
          if (!available()) throw new Error('Encrypted storage is unavailable. Save the key for this session instead.');
          site.encryptedKey = safeStorage.encryptString(replacement).toString('base64');
        } else secret = replacement;
      }
    }
    commit(existing ? sites.map(s => s.id === site.id ? site : s) : [...sites, site]);
    if (secret) keys.set(site.id, secret); else keys.delete(site.id);
    return site.id;
  }
  function resolve(site) {
    const key = site.encryptedKey ? safeStorage.decryptString(Buffer.from(site.encryptedKey, 'base64')) : keys.get(site.id) || '';
    return { ...site, encryptedKey: undefined, key };
  }
  return { list, save, selected: device => sites.filter(s => s.selected && (!s.device || s.device === device)).map(resolve),
    remove(id) { commit(sites.filter(s => s.id !== id)); keys.delete(id); },
  };
}
module.exports = { createStreamSites, MAX_OUTPUTS };
