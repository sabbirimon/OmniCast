'use strict';

(() => {
  const el = name => document.getElementById('hid-' + name);
  const dialog = el('dialog');
  const labels = new Map();
  const active = new Map();
  const modifiers = new Map();
  let mods = 0, buttons = 0, drag = false;
  let session, connected = false, profiles = [], selection = [];
  let draft, profileRequest = 0, saving = false;
  let pointer, dx = 0, dy = 0, frame = 0;
  function message(text) { el('status').textContent = text; }
  function currentProfile() { return profiles.find(p => p.package === el('profile').value); }
  const symbols = {30:'!',31:'@',32:'#',33:'$',34:'%',35:'^',36:'&',37:'*',38:'(',39:')',45:'_',46:'+',47:'{',48:'}',49:'|',51:':',52:'"',53:'~',54:'<',55:'>',56:'?'};
  function drawPressed() {
    for (const [mask, node] of modifiers) node.setAttribute('aria-pressed', Boolean((draft?.mods ?? mods) & mask));
    for (const node of dialog.querySelectorAll('[data-hid-code]')) {
      const code = Number(node.dataset.hidCode);
      const shifted = (draft?.mods ?? mods) & 34;
      node.textContent = shifted && symbols[code] || node.dataset.baseLabel;
      node.classList.toggle('held', draft?.keys?.includes(code) || [...active.values()].includes(code));
    }
    el('drag').setAttribute('aria-pressed', drag);
  }
  function report(value) {
    if (!connected) return;
    const id = session;
    window.omni.hidReport(id, value).then(reply => {
      if (id === session && !reply.ok) { disconnect(); message(reply.error); }
    });
  }
  function keyboard() { report({ type: 'keys', keys: [...new Set(active.values())], mods }); }
  function mouse(x = 0, y = 0, wheel = 0) { report({ type: 'mouse', buttons: buttons | Number(drag), dx: x, dy: y, wheel }); }
  function clearHolds() {
    cancelAnimationFrame(frame); frame = 0; dx = dy = 0; pointer = undefined;
    active.clear(); mods = buttons = 0; drag = false;
    keyboard(); mouse(); drawPressed();
  }
  function disconnect() {
    const old = session;
    clearHolds(); connected = false; session = undefined;
    if (old) void window.omni.hidClose(old);
    el('target').disabled = el('target').options.length <= 1;
    el('connect').textContent = 'Connect';
    el('connect').disabled = !el('target').options.length;
  }
  function requireReady() {
    if (connected) return true;
    message('Connect a phone to send input.'); return false;
  }
  function button(label, fn) {
    const node = document.createElement('button');
    node.type = 'button'; node.textContent = label;
    if (fn) node.onclick = fn;
    return node;
  }
  // Pointer capture pairs every press with its release, including off-button drags.
  function bindPress(node, down, up) {
    const pointers = new Set();
    node.onpointerdown = e => {
      if (e.button !== 0) return;
      e.preventDefault();
      node.setPointerCapture(e.pointerId);
      pointers.add(e.pointerId); down(e.pointerId);
    };
    node.onpointerup = node.onpointercancel = node.onlostpointercapture = e => {
      if (pointers.delete(e.pointerId)) up(e.pointerId);
    };
    node.onclick = e => { if (e.detail === 0) { down('accessible'); up('accessible'); } };
  }
  function selectDraft(type, code) {
    if (type === 'keys') {
      if (draft.type !== 'keys') draft = { type: 'keys', keys: [], mods: 0 };
      if (draft.keys.includes(code)) draft.keys = draft.keys.filter(k => k !== code);
      else if (draft.keys.length < 6) draft.keys.push(code);
    } else draft = { type: 'mouse', buttons: code };
    drawDraft();
  }
  function key(code, label) {
    if (!labels.has(code)) labels.set(code, label);
    const node = button(label); node.dataset.hidCode = code; node.dataset.baseLabel = label;
    bindPress(node, id => {
      if (draft) return selectDraft('keys', code);
      if (!requireReady() || active.size >= 6) return;
      active.set(id, code); keyboard(); drawPressed();
    }, id => { if (active.delete(id)) { keyboard(); drawPressed(); } });
    return node;
  }
  function modifier(mask, label) {
    const node = button(label, () => {
      if (draft) {
        if (draft.type !== 'keys') draft = { type: 'keys', keys: [], mods: 0 };
        draft.mods ^= mask; drawDraft();
      } else if (requireReady()) { mods ^= mask; keyboard(); drawPressed(); }
    });
    modifiers.set(mask, node); return node;
  }
  const range = (start, text) => [...text].map((label,i) => [start+i,label]);
  const letters = word => [...word].map(c => [c.charCodeAt(0)-61,c]);
  const functions = Array.from({length:12},(_,i) => [58+i,'F'+(i+1)]);
  function row(host, entries) {
    const line = document.createElement('div'); line.className = 'hid-row';
    for (const entry of entries) line.append(Array.isArray(entry) ? key(...entry) : entry);
    host.append(line);
  }
  const board = el('keyboard');
  row(board, [[41,'Esc'], ...functions]);
  row(board, [[53,'`'],...range(30,'1234567890'),[45,'−'],[46,'='],[42,'Backspace']]);
  row(board, [[43,'Tab'],...letters('QWERTYUIOP'),[47,'['],[48,']'],[49,'\\']]);
  row(board, [[57,'Caps'],...letters('ASDFGHJKL'),[51,';'],[52,"'"],[40,'Enter']]);
  row(board, [modifier(2,'Shift'),...letters('ZXCVBNM'),[54,','],[55,'.'],[56,'/'],modifier(32,'Right Shift')]);
  row(board, [modifier(1,'Ctrl'),modifier(8,'Meta'),modifier(4,'Alt'),[44,'Space'],modifier(64,'AltGr'),modifier(16,'Right Ctrl'),modifier(128,'Right Meta'),[80,'←'],[82,'↑'],[81,'↓'],[79,'→']]);
  row(board, [[70,'Print Screen'],[71,'Scroll Lock'],[72,'Pause'],[73,'Insert'],[76,'Delete'],[74,'Home'],[77,'End'],[75,'Page Up'],[78,'Page Down'],[101,'Menu']]);
  const pad = el('keypad');
  for (const entries of [[[83,'Num Lock'],[84,'/'],[85,'×'],[86,'−']],[[95,'7'],[96,'8'],[97,'9'],[87,'+']],[[92,'4'],[93,'5'],[94,'6']],[[89,'1'],[90,'2'],[91,'3'],[88,'Enter']],[[98,'0'],[99,'.']]]) row(pad,entries);
  const mouseNames = {1:'Left',2:'Right',4:'Middle',8:'Back',16:'Forward'};
  for (const [bit, label] of Object.entries(mouseNames)) {
    const mask = Number(bit), node = button(label);
    bindPress(node, () => {
      if (draft) return selectDraft('mouse',mask);
      if (requireReady()) { buttons |= mask; mouse(); }
    }, () => { if (buttons & mask) { buttons &= ~mask; mouse(); } });
    el('buttons').append(node);
  }
  const lock = button('Hold left to drag', () => { if (!draft && requireReady()) { drag = !drag; mouse(); drawPressed(); } });
  lock.id = 'hid-drag'; el('buttons').append(lock);
  const surface = el('pad');
  function flush() {
    frame = 0;
    const limit = n => Math.max(-127,Math.min(127,Math.trunc(n)));
    const x = limit(dx), y = limit(dy);
    dx -= x; dy -= y;
    if (x || y) mouse(x,y);
    if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) frame = requestAnimationFrame(flush);
  }
  surface.onpointerdown = e => {
    if (draft || pointer || e.button !== 0 || !requireReady()) return;
    e.preventDefault();
    surface.setPointerCapture(e.pointerId);
    pointer = {id:e.pointerId, x:e.clientX, y:e.clientY};
  };
  function trackPointer(e) {
    dx += e.clientX - pointer.x;
    dy += e.clientY - pointer.y;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  }
  window.addEventListener('pointermove', e => {
    if (pointer?.id !== e.pointerId) return;
    if (!(e.buttons & 1)) { pointer = undefined; return; }
    trackPointer(e);
    if (!frame) frame = requestAnimationFrame(flush);
  });
  window.addEventListener('pointerup', e => {
    if (pointer?.id !== e.pointerId) return;
    trackPointer(e);
    cancelAnimationFrame(frame);
    flush();
    pointer = undefined;
  });
  window.addEventListener('pointercancel', e => {
    if (pointer?.id === e.pointerId) { pointer = undefined; dx = dy = 0; cancelAnimationFrame(frame); frame = 0; }
  });
  surface.onwheel = e => { e.preventDefault(); if (!draft && requireReady() && e.deltaY) mouse(0,0,-Math.sign(e.deltaY)); };
  function showTab(tab) {
    for (const node of dialog.querySelectorAll('[data-hid-tab]')) {
      const on = node.dataset.hidTab === tab; node.setAttribute('aria-pressed', on); el(node.dataset.hidTab).hidden = !on;
    }
  }
  for (const node of dialog.querySelectorAll('[data-hid-tab]')) node.onclick = () => { clearHolds(); showTab(node.dataset.hidTab); };
  function description(item) {
    if (item.type === 'mouse') return mouseNames[item.buttons] + ' click';
    return [...modifiers].filter(([mask])=>item.mods & mask).map(([,node])=>node.textContent)
      .concat(item.keys.map(code=>labels.get(code) || String(code))).join(' + ');
  }
  function drawDraft() {
    el('editor').hidden = !draft;
    el('choice').textContent = draft ? description(draft) || 'Select keys above or choose a mouse button.' : '';
    drawPressed();
  }
  async function saveShortcuts(items) {
    const profile = currentProfile();
    if (!profile || saving) return;
    saving = true;
    try {
      await window.omni.gameProfileChange(profile.package,{hidShortcuts:items});
      profile.hidShortcuts=items; draft=undefined; renderShortcuts(); drawDraft();
    } catch(e) { message(e.message); } finally { saving = false; }
  }
  function renderShortcuts() {
    const profile=currentProfile(), list=el('shortcuts');
    list.replaceChildren(); el('add').disabled=!profile;
    for (const [i,item] of (profile?.hidShortcuts || []).entries()) {
      const line=document.createElement('div'); line.className='hid-binding';
      const run=button(item.name, () => {
        if (draft || !requireReady()) return;
        clearHolds();
        if (item.type==='mouse') { report({type:'mouse',buttons:item.buttons,dx:0,dy:0,wheel:0}); mouse(); }
        else { report({type:'keys',mods:item.mods,keys:item.keys}); keyboard(); }
      });
      const note=document.createElement('small'); note.textContent=description(item);
      line.append(run,note,button('Remove',()=>saveShortcuts(profile.hidShortcuts.filter((_,j)=>i!==j)))); list.append(line);
    }
  }
  el('profile').onchange=()=>{ draft=undefined; drawDraft(); renderShortcuts(); };
  el('add').onclick=()=>{ clearHolds(); draft={type:'keys',keys:[],mods:0};el('name').value='';drawDraft();el('name').focus(); };
  el('clear').onclick=()=>{ draft={type:'keys',keys:[],mods:0};drawDraft(); };
  el('cancel').onclick=()=>{ draft=undefined;drawDraft(); };
  el('save').onclick=()=>{
    const name=el('name').value.trim();
    if (!name || !draft || !description(draft)) return message('Name the shortcut and choose its keys or mouse button.');
    void saveShortcuts([...(currentProfile()?.hidShortcuts || []),{...draft,name}]);
  };
  el('connect').onclick=async()=>{
    if (session) { disconnect();message('Disconnected.');return; }
    const keys=el('target').value==='group' ? selection : [el('target').value];
    const id=crypto.randomUUID(); session=id; el('target').disabled=true;
    el('connect').textContent='Cancel';message('Connecting virtual input…');
    const reply=await window.omni.hidOpen(id,keys,el('transport').value);
    if (session!==id) return;
    if (!reply.ok) { disconnect();message(reply.error);return; }
    connected=true;el('connect').textContent='Disconnect';
    message('HID connected · '+el('target').selectedOptions[0].textContent);
  };
  let requestedKeys, targetRequest = 0;
  async function populateTargets(usbId) {
    const request = ++targetRequest;
    disconnect();
    const direct = el('transport').value === 'usb';
    let targets;
    if (direct) {
      el('target').replaceChildren(); el('connect').disabled = true;
      message('Looking for USB phones…');
      const reply = await window.omni.hidUsbList();
      if (request !== targetRequest || !dialog.open) return;
      if (!reply.ok) { message(reply.error); return; }
      targets = reply.result.filter(p=>p.kind==='android').map(p=>[p.label,p.id]);
    } else {
      targets = state.phones.filter(p=>p.connections.some(c=>c.state==='device') && (!requestedKeys || requestedKeys.includes(p.key))).map(p=>[nameOf(p),p.key]);
    }
    selection = targets.map(([,id])=>id);
    el('target').replaceChildren(...targets.map(([label,id])=>new Option(label,id)));
    if (!direct && requestedKeys && selection.length>1) el('target').add(new Option('All '+selection.length+' selected phones','group'),0);
    el('target').selectedIndex=0;
    if (usbId) el('target').value=usbId;
    el('target').disabled=el('target').options.length<=1;
    el('connect').disabled=!el('target').value;
    message(selection.length ? 'Confirm the target phone to send input.' : direct ? 'Connect a supported Android phone with a USB data cable.' : 'Connect and authorize an Android phone.');
    if (direct ? usbId && el('target').value===usbId : requestedKeys && selection.length && selection.length===new Set(requestedKeys).size) el('connect').click();
  }
  el('transport').onchange=()=>populateTargets();
  el('target').onchange=()=>{el('connect').disabled=!el('target').value;};
  window.omniHid = { open(keys, game, usbId) {
    if (dialog.open) return;
    requestedKeys=keys;
    el('transport').value=usbId?'usb':state.settings?.hidTransport || 'adb';
    draft=undefined;el('program').open=Boolean(game); drawDraft(); showTab('keyboard');
    dialog.showModal();
    void populateTargets(usbId);
    el('profile').replaceChildren(new Option('Choose a game profile',''));profiles=[];renderShortcuts();
    const request=++profileRequest;
    window.omni.gameProfiles().then(list=>{
      if (!dialog.open || request!==profileRequest) return;
      profiles=list; for (const p of profiles) el('profile').add(new Option(p.name,p.package));
      el('profile').value=game || '';renderShortcuts();
    }).catch(e=>message(e.message));

  }};
  dialog.addEventListener('close',()=>{++profileRequest;disconnect();draft=undefined;});
  window.addEventListener('blur',()=>{ if (connected) clearHolds(); });
})();
