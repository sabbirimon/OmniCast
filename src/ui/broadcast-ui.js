'use strict';
(() => {
  const element = id => document.getElementById('broadcast-' + id);
  const dialog = element('dialog');
  const form = element('form');
  let editing;
  let starting = false;
  function button(label, action) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'link';
    node.textContent = label;
    node.onclick = action;
    return node;
  }
  function message(text) { element('status').textContent = text; }
  async function siteAction(action, value) {
    const reply = await omni.broadcastSite(action, value);
    if (!reply.ok) { message(reply.error); return false; }
    state.broadcastSites = reply.result;
    render();
    return true;
  }
  function closeEditor() { form.reset(); editing = undefined; form.hidden = true; }
  function editor(site = {}) {
    closeEditor();
    editing = site.id;
    const phone = element('device');
    phone.replaceChildren(new Option('Current phone when pressing Go live', ''));
    for (const p of state.phones) phone.add(new Option(nameOf(p), p.key));
    if (site.device && ![...phone.options].some(o => o.value === site.device)) phone.add(new Option('Assigned phone (offline)', site.device));
    phone.value = site.device || '';
    element('platform').replaceChildren(...(state.streamPlatforms || []).map(p => new Option(p.label, p.id)));
    element('platform').value = site.platform || 'custom';
    element('form-title').textContent = site.id ? 'Edit streaming site' : 'Add streaming site';
    element('name').value = site.label || '';
    element('url').value = site.url || '';
    element('format').value = site.format || 'flv';
    element('selected').checked = !!site.selected;
    element('remember').checked = site.keyStatus === 'Encrypted';
    form.hidden = false;
    element('name').focus();
  }
  function render() {
    if (!dialog.open) return;
    const sites = state.broadcastSites || [];
    element('list').replaceChildren(...sites.map(site => {
      const row = document.createElement('div');
      row.className = 'broadcast-row';
      const text = document.createElement('span');
      const source = state.phones.find(p => p.key === site.device);
      text.textContent = [site.label, new URL(site.url).host, source ? nameOf(source) : site.device ? 'Assigned phone offline' : 'Current phone', site.keyStatus, site.selected ? 'Selected' : 'Standby'].join(' · ');
      row.append(text, button('Edit', () => editor(site)));
      if (site.keyStatus !== 'No key') row.append(button('Forget key', async () => {
        if (confirm('Forget the stream key for ' + site.label + '?')) await siteAction('save', { ...site, clearKey: true });
      }));
      row.append(button('Remove', async () => {
        if (confirm('Remove ' + site.label + ' and its key?') && await siteAction('remove', site.id) && editing === site.id) closeEditor();
      }));
      return row;
    }));
    if (!sites.length) element('list').textContent = 'Add a destination and assign its source phone.';
    const active = state.sessions.filter(s => s.broadcastOutputs?.length);
    const rows = active.map(session => {
      const row = document.createElement('div');
      row.className = 'broadcast-row';
      const who = state.phones.find(p => p.key === session.key);
      const text = document.createElement('span');
      text.textContent = (who ? nameOf(who) : 'Phone') + ' · ' + session.broadcastOutputs.map(o => o.label + ' (' + o.status + ')').join(', ');
      row.append(text, button('Stop broadcast', () => invoke(omni.stop(session.key, session.kind))));
      return row;
    });
    for (const id of state.pendingBroadcasts || []) rows.push(button('Cancel phone reconnect · ' + id, () => invoke(omni.broadcastCancelRetry(id))));
    element('live').replaceChildren(...rows);
    element('start').disabled = starting || !sites.some(s => s.selected && s.device);
  }
  document.addEventListener('click', event => {
    if (!event.target.closest('[data-broadcast-manager]')) return;
    dialog.showModal(); closeEditor(); message(''); render();
  });
  element('platform').onchange = () => {
    const p = state.streamPlatforms.find(item => item.id === element('platform').value);
    if (!p) return;
    element('name').value = p.label;
    element('url').value = p.url;
    element('format').value = p.format;
    element('key').value = '';
  };
  element('add').onclick = () => editor();
  element('cancel').onclick = closeEditor;
  dialog.addEventListener('close', closeEditor);
  form.onsubmit = async event => {
    event.preventDefault();
    const submit = form.querySelector('[type=submit]');
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      if (await siteAction('save', { id: editing, platform: element('platform').value, label: element('name').value,
        url: element('url').value, format: element('format').value, device: element('device').value,
        selected: element('selected').checked, key: element('key').value, remember: element('remember').checked })) {
        closeEditor(); message('Site saved.');
      }
    } finally { submit.disabled = false; }
  };
  element('start').onclick = async () => {
    if (starting) return;
    starting = true;
    render();
    try {
      const r = await omni.broadcastStart();
      message(r.ok ? r.result.join('\n') : r.error);
    } finally { starting = false; render(); }
  };
  document.addEventListener('omni-selection', render);
})();
