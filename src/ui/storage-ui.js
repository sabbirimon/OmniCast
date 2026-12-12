'use strict';
(() => {
  let view;
  let phonesStamp;
  let busyKey;
  let mutating = false;
  let browseVersion = 0;
  let limit = 200;
  // The folders the phone really has, so the tree on the left and the move
  // sheet both offer a real destination.
  let folderTree = [];
  // Where the user has been, so Back and Forward mean something.
  const history = { stack: [], at: -1 };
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
  // The path of a file inside its folder, so a flat list says where a file is.
  function parentPath(entry) {
    const cut = entry.path.lastIndexOf('/');
    return cut > 0 ? entry.path.slice(0, cut) : '/';
  }
  // Where the user is, and where the user has been.
  //
  // The history is a list of folder ids with a pointer into it. Going back
  // moves the pointer, and the folders that were skipped forward are kept, so
  // Forward still works after a Back.
  function remember(id) {
    if (history.stack[history.at] === id) return;
    history.stack = history.stack.slice(0, history.at + 1);
    history.stack.push(id);
    history.at = history.stack.length - 1;
  }
  async function go(id, record = true) {
    const key = $('storage-device').value;
    const version = ++browseVersion;
    const reply = await invoke(omni.storageBrowse(key, id));
    if (!reply || version !== browseVersion || $('storage-device').value !== key) return;
    view = reply.result;
    cache.set(key, view);
    if (record) remember(view.entry.id);
    limit = 200;
    $('storage-filter').value = '';
    renderFiles();
  }
  // Go back, go forward, or go up a folder.
  async function back() {
    if (history.at <= 0) return;
    history.at--;
    await go(history.stack[history.at], false);
  }
  async function forward() {
    if (history.at >= history.stack.length - 1) return;
    history.at++;
    await go(history.stack[history.at], false);
  }
  async function up() {
    if (!view || view.entry.parent === null || view.entry.parent === undefined) return;
    await go(String(view.entry.parent));
  }
  async function loadFolders(key) {
    const reply = await invoke(omni.storageFolders(key));
    folderTree = reply?.result || [];
  }
  // The folder tree on the left.
  function renderFolders() {
    const box = $('storage-folders');
    box.replaceChildren();
    if (!folderTree.length) {
      const note = document.createElement('p');
      note.className = 'storage-tree-empty';
      note.textContent = 'Scan a phone to see its folders.';
      box.append(note);
      return;
    }
    const currentId = view?.entry.id;
    for (const folder of folderTree) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = folder.name;
      button.style.paddingLeft = (6 + folder.depth * 13) + 'px';
      button.title = folder.path;
      if (folder.id === currentId) button.className = 'is-current';
      button.onclick = () => void go(folder.id);
      box.append(button);
    }
  }
  // The sheet of actions a file offers.
  function openActions(entry) {
    const dialog = $('storage-actions');
    const title = $('storage-actions-title');
    const list = $('storage-actions-list');
    title.textContent = entry.name + ' — ' + entry.path;
    list.replaceChildren();
    const add = (text, action, style = 'button secondary') => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = style;
      button.textContent = text;
      button.onclick = () => { dialog.close(); void action(); };
      list.append(button);
    };
    if (entry.type === 'directory') add('Open this folder', () => go(entry.id), 'button primary');
    else {
      add('Download to this computer', () => download(entry));
      add('Open on the phone', () => openOnPhone(entry));
    }
    add('Rename', () => rename(entry));
    if (entry.type !== 'directory') add('Move to another folder', () => move(entry));
    add('Copy the path', async () => {
      const reply = await invoke(omni.storagePath(view.key, entry.id));
      if (!reply) return;
      try {
        await navigator.clipboard.writeText(reply.result);
        showNotice('The path is on the clipboard.');
      } catch {
        showNotice('The path is ' + reply.result);
      }
    });
    add('Delete from the phone', () => remove(entry));
    dialog.showModal();
  }
  // The name of a file or a folder, asked for on the phone's behalf.
  function askName(title, current) {
    const name = window.prompt(title, current || '');
    return name === null ? null : name;
  }
  async function download(entry) {
    const reply = await invoke(omni.storageDownload(view.key, entry.id));
    if (reply?.result) showNotice('Saved ' + reply.result);
  }
  async function openOnPhone(entry) {
    const reply = await invoke(omni.storageOpenOnPhone(view.key, entry.id));
    if (reply) showNotice('Opened on the phone.');
  }
  async function rename(entry) {
    const name = askName('New name for ' + entry.name, entry.name);
    if (name === null) return;
    mutating = true;
    renderFiles();
    try {
      const reply = await invoke(omni.storageRename(view.key, entry.id, name));
      if (!reply) return;
      showNotice('Renamed to ' + reply.result.split('/').pop() + '.');
      await loadFolders(view.key);
      await go(view.entry.id, false);
    } finally { mutating = false; renderFiles(); }
  }
  // Move a file into another folder, chosen from the folders the phone has.
  async function move(entry) {
    const key = view.key;
    const reply = await invoke(omni.storageFolders(key));
    if (!reply) return;
    const folders = (reply.result || []).filter(folder => folder.id !== entry.id
      && !folder.path.startsWith(entry.path + '/') && folder.path !== entry.path);
    if (!folders.length) {
      showNotice('There is no other folder to move it into.', 'caution');
      return;
    }
    const choice = window.prompt('Move ' + entry.name + ' into which folder?\n\n'
      + folders.map(folder => folder.path).join('\n'));
    if (!choice) return;
    const wanted = folders.find(folder => folder.path === choice.trim());
    if (!wanted) {
      showNotice('That folder is not one of the phone\'s folders.', 'caution');
      return;
    }
    mutating = true;
    renderFiles();
    try {
      const moved = await invoke(omni.storageMove(key, entry.id, wanted.id));
      if (!moved) return;
      showNotice('Moved to ' + moved.result.split('/').slice(0, -1).join('/') + '.');
      await loadFolders(key);
      await go(view.entry.id, false);
    } finally { mutating = false; renderFiles(); }
  }
  async function remove(entry) {
    // Deleting a folder takes everything inside it, so the user is asked.
    const question = entry.type === 'directory'
      ? 'Delete the folder ' + entry.name + ' and everything in it from the phone?'
      : 'Delete ' + entry.name + ' from the phone?';
    if (!window.confirm(question)) return;
    mutating = true;
    renderFiles();
    try {
      const reply = await invoke(omni.storageDelete(view.key, entry.id));
      if (!reply) return;
      showNotice('Deleted ' + entry.name + '.');
      await loadFolders(view.key);
      // The folder that was deleted may have been the one on screen.
      if (view && !folderTree.some(folder => folder.id === view.entry.id)) await go('0', false);
      else await go(view.entry.id, false);
    } finally { mutating = false; renderFiles(); }
  }
  function renderFiles() {
    $('storage-breadcrumbs').replaceChildren();
    $('storage-map').replaceChildren();
    $('storage-files').replaceChildren();
    $('storage-more').hidden = true;
    $('storage-mkdir').disabled = !view || Boolean(busyKey) || mutating;
    $('storage-back').disabled = history.at <= 0 || !view;
    $('storage-forward').disabled = history.at >= history.stack.length - 1 || !view;
    $('storage-up').disabled = !view || view.entry.parent === null || view.entry.parent === undefined;
    $('storage-refresh').disabled = !view;
    renderFolders();
    if (!view) {
      $('storage-count').textContent = 'Scan this phone to browse its storage.';
      return;
    }
    for (const crumb of view.breadcrumbs) $('storage-breadcrumbs').append(rowButton(crumb.name, () => go(crumb.id)));
    const search = $('storage-filter').value.toLocaleLowerCase();
    const children = view.children.filter(e => e.name.toLocaleLowerCase().includes(search));
    const total = children.reduce((sum,e) => sum + e.size, 0);
    for (const entry of children.slice(0,12)) {
      const item = rowButton(entry.name + ' · ' + size(entry.size), () => {
        if (entry.type === 'directory') void go(entry.id);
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
      if (entry.type === 'directory') name.append(rowButton(entry.name + '/', () => go(entry.id)));
      else name.textContent = entry.name;
      // The path of the file, so a person knows where it lives.
      const where = document.createElement('span');
      where.className = 'storage-entry-path';
      where.textContent = parentPath(entry);
      name.append(where);
      const buttons = document.createElement('div');
      buttons.className = 'storage-actions';
      buttons.append(rowButton('Manage', () => openActions(entry)));
      action.append(buttons);
      row.append(name,bytes,action);
      $('storage-files').append(row);
    }
    const stats = view.stats;
    $('storage-count').textContent = Math.min(limit, children.length) + ' / ' + children.length + ' entries · ' +
      size(total) + ' in this view · scan ' + (stats.scanMs / 1000).toFixed(2) + ' sec · ' + stats.errors + ' access errors · ' + stats.skipped + ' skipped';
    $('storage-more').hidden = limit >= children.length;
  }
  $('storage-back').onclick = () => void back();
  $('storage-forward').onclick = () => void forward();
  $('storage-up').onclick = () => void up();
  $('storage-refresh').onclick = () => { if (view) void go(view.entry.id, false); };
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
      showNotice('Created ' + reply.result);
      await loadFolders(key);
      await go(parentId, false);
    }
  };
  $('storage-more').onclick = () => { limit += 200; renderFiles(); };
  $('storage-filter').oninput = () => { limit = 200; renderFiles(); };
  $('storage-device').onchange = async () => {
    browseVersion++;
    const key = $('storage-device').value;
    history.stack = [];
    history.at = -1;
    view = cache.get(key);
    folderTree = [];
    renderFiles();
    if (view) {
      $('storage-status').textContent = 'Cached scan. Rescan for changes.';
      await loadFolders(key);
    } else {
      $('storage-status').textContent = 'Choose a scan folder.';
    }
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
    folderTree = [];
    cache.delete(key);
    renderFiles();
    try {
      const reply = await invoke(omni.storageScan(key, $('storage-root').value, resumeId));
      if (!reply) { $('storage-status').textContent = 'Scan ended. Review the error and retry.'; return; }
      view = reply.result;
      cache.set(key, view);
      $('storage-status').textContent = view.stats.files + ' files · ' + size(view.stats.bytes) + ' · browse the cached scan below.';
      history.stack = [];
      history.at = -1;
      remember(view.entry.id);
      await loadFolders(key);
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
