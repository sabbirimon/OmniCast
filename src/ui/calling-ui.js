'use strict';

(() => {
  const route = $('calling-route'), number = $('calling-number'), where = $('calling-where');
  let apps = [], appRequest = 0, listedKey, preference, connected, pollBusy = false, generation = 0;
  const phone = () => JSON.parse($('call-device').value || 'null') || [];
  const listKey = () => where.value === 'phone' ? JSON.stringify(phone()) : 'computer';
  const status = message => { $('calling-status').textContent = message; };
  function options(select, rows) {
    const old = select.value;
    select.replaceChildren(...rows.map(row => new Option(row.name, row.id)));
    if (rows.some(row => row.id === old)) select.value = old;
  }
  function showApps() {
    const rows = apps.filter(app => $('calling-all').checked || app.recognized);
    options($('calling-app'), rows);
    $('calling-open').disabled = !rows.length;
    $('calling-app-help').textContent = (listedKey === listKey() && !rows.length ? 'No matching apps found. ' : '') +
      (where.value === 'phone' ? 'Use the mirror to choose a contact. Voice and video use the phone’s inputs.' : 'Choose the camera and microphone in the desktop app.') +
      ' Available call and live features depend on the app.';
  }
  function render() {
    if (currentPage !== 'calls') return;
    const windows = state.platform === 'win32';
    route.querySelector('[value="native"]').disabled = !windows;
    const saved = state.settings?.callingRoute || 'phone';
    if (saved !== preference) { preference = saved; route.value = saved === 'native' && !windows ? 'phone' : saved; }
    const native = route.value === 'native', system = route.value === 'system';
    $('calling-bluetooth').hidden = !native;
    $('calling-dial').textContent = native ? 'Place call' : system && windows ? 'Open Phone Link' : 'Open dialer';
    number.disabled = system && windows;
    $('calling-dial').disabled = native ? !connected || !$('calling-line').selectedOptions[0]?.dataset.dialable || !number.value.trim()
      : system && windows ? false : !number.value.trim() || (!system && !phone().length);
    $('calling-help').textContent = native ? 'Pair the phone in Windows Bluetooth settings, then connect it here. This route uses the phone’s cellular line and the Windows communication microphone and speakers.'
      : system ? (windows ? 'Dial or answer in Windows Phone Link using the PC microphone and speakers.' : 'Opens the calling app registered for telephone numbers on this computer.')
      : 'Review the number and place the call on the selected Android phone. Audio uses the phone or its headset.';
    if (listedKey !== listKey()) { apps = []; showApps(); }
  }
  where.onchange = () => { ++appRequest; apps = []; listedKey = undefined; showApps(); };
  $('calling-all').onchange = showApps;
  $('calling-list').onclick = async () => {
    const id = ++appRequest, key = listKey();
    const reply = await invoke(omni.callingApps(where.value, ...phone()));
    if (!reply || id !== appRequest || key !== listKey()) return;
    apps = reply.result; listedKey = key; showApps();
  };
  $('calling-open').onclick = async () => {
    if (listedKey === listKey() && $('calling-app').value) await invoke(omni.callingLaunch(where.value, $('calling-app').value, ...phone()));
  };
  const nativeAction = async (action, extra = {}) => {
    const reply = await omni.callingNative({ action, device: $('calling-device').value, line: $('calling-line').value, ...extra });
    if (!reply.ok) { status(reply.error); return; }
    return reply.result;
  };
  function clearLines() {
    ++generation; connected = undefined; options($('calling-line'), []); $('calling-active').replaceChildren(); render();
  }
  async function updateLines() {
    if (currentPage !== 'calls' || route.value !== 'native' || !connected || document.hidden || pollBusy) return;
    const version = generation;
    pollBusy = true;
    try {
      const lines = await nativeAction('status');
      if (version !== generation) return;
      if (!lines) { clearLines(); return; }
      options($('calling-line'), lines);
      for (const [i, opt] of [...$('calling-line').options].entries()) if (lines[i].canDial) opt.dataset.dialable = '1';
      const calls = lines.flatMap(line => line.calls.map(call => ({ ...call, line: line.id })));
      $('calling-active').replaceChildren(...calls.map(call => {
        const row = document.createElement('div'); row.className = 'action-row';
        const text = document.createElement('span'); text.textContent = call.state + ' · ' + call.audio;
        row.append(text);
        for (const [action,label] of [['answer','Answer'],['end','End call'],['pc-audio','PC audio'],['phone-audio','Phone audio']]) {
          if (action === 'answer' && !/ring|incoming/i.test(call.state)) continue;
          const b = document.createElement('button'); b.className = 'button secondary'; b.textContent = label;
          b.onclick = async () => { b.disabled = true; await nativeAction(action, { line: call.line, call: call.id }); await updateLines(); };
          row.append(b);
        }
        return row;
      }));
      render();
    } finally { pollBusy = false; }
  }
  $('calling-scan').onclick = async () => {
    clearLines();
    const rows = await nativeAction('devices');
    if (rows) { options($('calling-device'), rows); status(rows.length ? 'Choose a paired phone.' : 'Pair a Bluetooth phone in Windows first.'); }
  };
  $('calling-device').onchange = clearLines;
  $('calling-line').onchange = render;
  $('calling-connect').onclick = async () => {
    if (!$('calling-device').value) { status('Find and select a paired phone first.'); return; }
    const id = $('calling-device').value;
    const lines = await nativeAction('connect');
    if (lines && id === $('calling-device').value) { ++generation; connected = id; status('Bluetooth connected.'); await updateLines(); }
  };
  $('calling-disconnect').onclick = async () => { if (await nativeAction('disconnect')) { clearLines(); status('Disconnected.'); } };
  $('calling-dial').onclick = async () => {
    if (route.value === 'native') { await nativeAction('dial', { number: number.value }); await updateLines(); }
    else if (route.value === 'system') await invoke(omni.callingSystem(state.platform === 'win32' ? '' : number.value));
    else await invoke(omni.virtualInput(...phone(), 'dial', number.value));
  };
  route.onchange = () => { status(''); render(); };
  number.oninput = render;
  $('call-device').addEventListener('change', render);
  document.addEventListener('omni-selection', render);
  setInterval(() => { void updateLines().catch(e => status(e.message)); }, 5000);
})();
