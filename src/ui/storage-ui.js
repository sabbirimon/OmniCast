'use strict';
(() => {
  let view;
  let phonesStamp;
  let busyKey;
  let mutating = false;
  let browseVersion = 0;
  let limit = 200;
  const cache = new Map();
  function size(bytes) {
    if (bytes < 1024) return bytes + ' B';
    const unit = Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024)));
    return (bytes / 1024 ** unit).toFixed(1) + ' ' + ['B','KB','MB','GB','TB'][unit];
  }
  function rowButton(text, action, style = 'link') {
    const button = document.createElement('button');
    button.className = style;
    button.textContent = text;
    button.onclick = action;
    return button;
  }
  async function browse(id) {
    const key = $('storage-device').value;
    const version = ++browseVersion;
    const reply = await invoke(omni.storageBrowse(key, id));
    if (!reply || version !== browseVersion || $('storage-device').value !== key) return;
    view = reply.result;
    cache.set(key, view);
    limit = 200;
    $('storage-filter').value = '';
    renderFiles();
  }
  function renderFiles() {
    $('storage-breadcrumbs').replaceChildren();
    $('storage-map').replaceChildren();
    $('storage-files').replaceChildren();
    $('storage-more').hidden = true;
    $('storage-mkdir').disabled = !view || Boolean(busyKey) || mutating;
    if (!view) {
      $('storage-count').textContent = 'Scan this phone to browse its storage.';
      return;
    }
    for (const crumb of view.breadcrumbs) $('storage-breadcrumbs').append(rowButton(crumb.name, () => browse(crumb.id)));
    const search = $('storage-filter').value.toLocaleLowerCase();
    const children = view.children.filter(e => e.name.toLocaleLowerCase().includes(search));
    const total = children.reduce((sum,e) => sum + e.size, 0);
    for (const entry of children.slice(0,12)) {
      const item = rowButton(entry.name + ' · ' + size(entry.size), () => {
        if (entry.type === 'directory') void browse(entry.id);
      }, 'storage-block');
      item.style.flexGrow = Math.max(1, Math.round(100 * entry.size / (total || 1)));
      item.title = entry.path;
      item.disabled = entry.type !== 'directory';
      $('storage-map').append(item);
    }
    for (const entry of children.slice(0,limit)) {
      const row = document.createElement('tr');
      const name = document.createElement('td');
      const bytes = document.createElement('td');
      const action = document.createElement('td');
      bytes.textContent = size(entry.size);
      if (entry.type === 'directory') name.append(rowButton(entry.name + '/', () => browse(entry.id)));
      else name.textContent = entry.name;
      if (entry.type === 'file') action.append(rowButton('Download', async () => {
        const button = action.querySelector('button');
        button.disabled = true;
        try {
          const reply = await invoke(omni.storageDownload(view.key, entry.id));
          if (reply?.result) showNotice('Saved ' + reply.result);
        } finally { button.disabled = false; }
      }));
      row.append(name,bytes,action);
      $('storage-files').append(row);
    }
    const stats = view.stats;
    $('storage-count').textContent = Math.min(limit, children.length) + ' / ' + children.length + ' entries · ' +
      size(total) + ' in this view · scan ' + (stats.scanMs / 1000).toFixed(2) + ' sec · ' + stats.errors + ' access errors · ' + stats.skipped + ' skipped';
    $('storage-more').hidden = limit >= children.length;
  }
  $('storage-create').onsubmit = async event => {
    event.preventDefault();
    if (!view || busyKey || mutating) return;
    const key = view.key;
    const parentId = view.entry.id;
    const folderName = $('storage-folder-name').value;
    mutating = true;
    $('storage-mkdir').disabled = true;
    $('storage-device').disabled = true;
    $('storage-root').disabled = true;
    $('storage-scan').disabled = true;
    let reply;
    try {
      reply = await invoke(omni.storageMkdir(key, parentId, folderName));
    } finally {
      mutating = false;
      $('storage-device').disabled = false;
      $('storage-root').disabled = false;
      $('storage-scan').disabled = !$('storage-device').value;
      $('storage-mkdir').disabled = !view;
    }
    if (reply && $('storage-device').value === key) {
      $('storage-folder-name').value = '';
      $('storage-filter').value = folderName;
      showNotice('Created ' + reply.result);
      $('storage-scan').click();
    }
  };
  $('storage-more').onclick = () => { limit += 200; renderFiles(); };
  $('storage-filter').oninput = () => { limit = 200; renderFiles(); };
  $('storage-device').onchange = () => {
    browseVersion++;
    view = cache.get($('storage-device').value);
    renderFiles();
    $('storage-status').textContent = view ? 'Cached scan. Rescan for changes.' : 'Choose a scan folder.';
  };
  $('storage-scan').onclick = async () => {
    const key = $('storage-device').value;
    if (!key || busyKey || mutating) return;
    browseVersion++;
    const resumeId = view?.entry.id;
    busyKey = key;
    $('storage-device').disabled = true;
    $('storage-root').disabled = true;
    $('storage-scan').disabled = true;
    $('storage-cancel').disabled = false;
    $('storage-status').textContent = 'Scanning with SocketSweep…';
    view = undefined;
    cache.delete(key);
    renderFiles();
    try {
      const reply = await invoke(omni.storageScan(key, $('storage-root').value, resumeId));
      if (!reply) { $('storage-status').textContent = 'Scan ended. Review the error and retry.'; return; }
      view = reply.result;
      cache.set(key, view);
      $('storage-status').textContent = view.stats.files + ' files · ' + size(view.stats.bytes) + ' · browse the cached scan below.';
      renderFiles();
    } finally {
      busyKey = undefined;
      $('storage-device').disabled = false;
      $('storage-root').disabled = false;
      $('storage-scan').disabled = !$('storage-device').value;
      $('storage-cancel').disabled = true;
      $('storage-mkdir').disabled = !view;
    }
  };
  $('storage-cancel').onclick = async () => {
    if (busyKey) await invoke(omni.storageCancel(busyKey));
  };
  document.addEventListener('omni-selection', () => {
    if (currentPage !== 'storage') return;
    const phones = state.phones.filter(p => p.connections.some(c => c.state === 'device'));
    const stamp = JSON.stringify(phones.map(p => [p.key,nameOf(p)]));
    if (stamp !== phonesStamp && !busyKey) {
      const previous = $('storage-device').value;
      $('storage-device').replaceChildren(...phones.map(p => new Option(nameOf(p),p.key)));
      if (phones.some(p => p.key === previous)) $('storage-device').value = previous;
      phonesStamp = stamp;
      view = cache.get($('storage-device').value);
      renderFiles();
    }
    if (!busyKey) $('storage-scan').disabled = !phones.length;
  });
})();
