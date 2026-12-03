'use strict';

const showExternalDisplay = (() => {
  const dialog = $('external-display');
  const list = $('external-list');
  const status = $('external-status');
  const source = $('external-source');
  let target;
  let displays = [];
  let busy = false;

  function controls() {
    if (!target) return;
    const online = displayRouteMatches(target);
    const active = state.sessions.some(item => item.key === target.key && item.kind === target.kind);
    const wired = source.value === 'wired';
    const virtual = source.value === 'virtual';
    const available = !wired || list.selectedIndex >= 0;
    const canCapture = online && !busy && !active && available;
    source.disabled = busy || !online;
    $('external-choice').hidden = !wired || !displays.length;
    $('external-wired-help').hidden = $('external-wired-actions').hidden = $('external-refresh').hidden = !wired;
    $('external-virtual-options').hidden = !virtual;
    $('external-size').disabled = $('external-app').disabled = busy || !online;
    $('external-sound-label').hidden = !available;
    $('external-sound').disabled = busy || !online;
    $('external-view').textContent = virtual ? 'Create display' : wired ? 'View display' : 'Mirror phone screen';
    $('external-record').textContent = virtual ? 'Create & record' : 'Record display';
    $('external-view').disabled = $('external-record').disabled = !canCapture;
    $('external-refresh').disabled = $('external-present').disabled = $('external-settings').disabled = busy || !online;
    list.disabled = busy || !online;
    if (!online) status.textContent = 'The connection changed. Reopen External display after reconnecting.';
    $('external-session-note').hidden = !active;
  }

  async function perform(action) {
    if (!target || busy || !displayRouteMatches(target)) return;
    const pending = target;
    const wired = source.value === 'wired';
    const virtual = source.value === 'virtual';
    const chosen = wired && displays[list.selectedIndex];
    const capture = action === 'view' || action === 'record';
    if (capture && wired && !chosen) return;
    busy = true;
    controls();
    try {
      if (capture) {
        const reply = await window.omni.start(target.key, target.kind, {
          externalTransport: target.transport, viewOnly: wired,
          ...(wired && { externalDisplay: chosen }),
          ...(virtual && { virtualDisplay: $('external-size').value, startApp: $('external-app').value, size: '0' }),
          audio: $('external-sound').checked ? 'output' : 'off', record: action === 'record' ? 'video' : '',
        });
        if (!reply.ok) throw new Error(reply.error);
        if (target === pending) dialog.close();
        return;
      }
      if (action === 'list') status.textContent = 'Checking Android displays…';
      const reply = await window.omni.externalDisplayTools(target.key, target.kind, target.transport, action, chosen);
      if (target !== pending || !displayRouteMatches(pending)) return;
      if (!reply.ok) throw new Error(reply.error);
      if (action === 'list') {
        displays = reply.result;
        list.replaceChildren(...displays.map(display => new Option(
          [display.name, display.size, 'ID ' + display.id].filter(Boolean).join(' · '), String(display.id))));
        const previous = chosen && displays.find(item => item.id === chosen.id && item.uniqueId === chosen.uniqueId);
        if (previous) list.value = String(previous.id);
        status.textContent = displays.length ? 'Select a wired display to capture.'
          : 'Android reports no separate wired display. If your monitor duplicates the phone, choose Phone screen in Mirror & record.';
      } else {
        status.textContent = action === 'settings' ? 'Display settings opened on the phone.'
          : 'Test screen requested. Check the companion on the phone and the connected display.';
      }
    } catch (error) {
      if (target !== pending) return;
      status.textContent = error.message;
      if (action === 'list') {
        displays = [];
        list.replaceChildren();
      }
    } finally {
      if (target === pending) {
        busy = false;
        controls();
      }
    }
  }

  function changeSource() {
    if (source.value === 'wired') return perform('list');
    status.textContent = source.value === 'virtual'
      ? 'Android creates a second screen for this session and streams it over the current connection. It closes when the mirror stops. Choose Android Settings if your phone has no secondary launcher.'
      : 'Capture the phone screen directly over the current debugging connection. A USB data cable is sufficient.';
    controls();
  }
  source.onchange = changeSource;

  for (const [id, action] of [['refresh', 'list'], ['present', 'presentation'], ['settings', 'settings'], ['view', 'view'], ['record', 'record']]) {
    $('external-' + id).onclick = () => perform(action);
  }
  dialog.addEventListener('close', () => {
    if (!dialog.open) target = undefined;
  });
  document.addEventListener('omni-selection', controls);

  return (phone, route) => {
    target = { key: phone.key, kind: route.kind, transport: route.transport };
    $('external-target').textContent = nameOf(phone) + ' · ' + routes[route.kind];
    busy = false;
    displays = [];
    list.replaceChildren();
    $('external-sound').checked = false;
    source.value = 'phone';
    dialog.showModal();
    changeSource();
  };
})();
