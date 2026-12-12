'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const base = 'https://github.com/sabbirimon/OmniCast/issues/';
function publish(title, body) {
  return new Promise((resolve, reject) => {
    const extra = process.platform === 'win32'
      ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI')] : ['/usr/local/bin', '/opt/homebrew/bin'];
    const dirs = [...(process.env.PATH || '').split(path.delimiter), ...extra].filter(p => path.isAbsolute(p));
    const gh = dirs.map(p => path.join(p, process.platform === 'win32' ? 'gh.exe' : 'gh')).find(p => fs.existsSync(p));
    if (!gh) return reject(new Error('Install and sign in to GitHub CLI, or review the draft on GitHub.'));
    const child = spawn(gh, ['api', '--hostname', 'github.com', '--method', 'POST', 'repos/sabbirimon/OmniCast/issues', '--input', '-', '--jq', '.html_url'],
      { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, timeout: 45000, env: { ...process.env, GH_PROMPT_DISABLED: '1' } });
    let output = '';
    child.stdout.on('data', part => { if (output.length < 2048) output += part; });
    child.stdin.on('error', () => {});
    child.on('error', () => reject(new Error('Could not run GitHub CLI.')));
    child.on('close', code => {
      const link = output.trim();
      if (code === 0 && link.startsWith(base) && /^\d+$/.test(link.slice(base.length))) resolve(link);
      else reject(new Error('Submission was not confirmed. Check GitHub sign-in and the issue list before retrying.'));
    });
    child.stdin.end(JSON.stringify({title, body}));
  });
}

function createReporter({dir, version, openExternal, send = publish}) {
  const enabled = path.join(dir, 'enabled');
  const pending = path.join(dir, 'pending');
  const attempt = path.join(dir, 'attempt');
  const categories = new Set(['Interface failure', 'Renderer crash', 'Main process failure']);
  const consent = () => fs.existsSync(enabled);
  // The reports that were filed in this session, newest first. The Logs page
  // shows them, so a crash is not a silent thing that happened once.
  const filed = [];
  function record(category) {
    if (!categories.has(category)) return;
    const report = { category, time: Date.now(), title: category, message: category + ' recorded by OmniCast.' };
    filed.unshift(report);
    if (filed.length > 50) filed.pop();
    if (consent()) {
      try { fs.writeFileSync(pending, category); } catch { /* crash handling is best effort */ }
    }
  }
  async function handle(action, title = '', body = '') {
    switch (action) {
      case 'status': return String(consent());
      case 'enable':
        fs.mkdirSync(dir, {recursive:true});
        fs.writeFileSync(enabled, '1');
        return 'true';
      case 'disable':
        for (const file of [enabled, pending, attempt]) fs.rmSync(file, {force:true});
        return 'false';
      case 'ui-fault': record('Interface failure'); return '';
      case 'flush': {
        if (!consent() || !fs.existsSync(pending)) return '';
        if (fs.existsSync(attempt) && Date.now() - fs.statSync(attempt).mtimeMs < 86400000) return '';
        const category = fs.readFileSync(pending, 'utf8');
        if (!categories.has(category)) return '';
        fs.writeFileSync(attempt, '1');
        fs.unlinkSync(pending);
        return send('Automatic crash report', ['OmniCast ' + version, 'Platform: ' + process.platform, 'Category: ' + category].join('\n'));
      }
      case 'tracker': await openExternal(base + 'new'); return 'Issue tracker opened.';
      case 'submit':
      case 'browser': {
        if (typeof title !== 'string' || !title.trim() || title.length > 180 ||
            typeof body !== 'string' || !body.trim() || Buffer.byteLength(body) > 50000) throw new Error('Check the report title and description length.');
        if (action === 'submit') return send(title, body);
        const url = new URL(base + 'new');
        url.search = new URLSearchParams({title, body});
        if (url.href.length > 7000) throw new Error('Copy the details and open the issue tracker, or publish with GitHub CLI.');
        await openExternal(url.href);
        return 'Review your draft and submit it on GitHub.';
      }
      default: throw new Error('Unknown reporting action.');
    }
  }
  return {handle, record, reports: () => filed};
}
module.exports = {createReporter};
