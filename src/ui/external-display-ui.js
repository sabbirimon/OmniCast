'use strict';

// The external display dialog.
//
// The three sources are three cards, each with its own controls and its own
// explanation. A source that cannot be used says so on its own card, and the
// cards that do not apply are hidden, so nothing on the screen is a trap.
//
// The sound checkbox belongs to the phone source only: a wired display plays
// its own audio on the display, and a second screen carries the phone's
// audio with the picture. Reading the checkbox for those would have applied
// a setting the user could not see.

const showExternalDisplay = (() => {
  const dialog = $('external-display');
  const list = $('external-list');
  const status = $('external-status');
  const cards = [...dialog.querySelectorAll('[data-source-card]')];
  const radios = [...dialog.querySelectorAll('input[name="external-source"]')];
  let target;
  let displays = [];
  let busy = false;

  const source = () => radios.find(radio => radio.checked)?.value || 'phone';
  const card = name => cards.find(item => item.dataset.sourceCard === name);
  const action = (name, kind) => card(name)?.querySelector('[data-source-action="' + kind + '"]');

  function controls() {
    if (!target) return;
    const online = displayRouteMatches(target);
    const active = state.sessions.some(item => item.key === target.key && item.kind === target.kind);
    const wired = source() === 'wired';
    const available = !wired || list.selectedIndex >= 0;
    const canCapture = online && !busy && !active && available;

    // Only the card of the chosen source is shown, so the dialog shows one
    // workflow at a time and every control on it belongs to that workflow.
    for (const item of cards) item.hidden = item.dataset.sourceCard !== source();

    for (const radio of radios) radio.disabled = busy || !online;
    $('external-size').disabled = $('external-app').disabled = busy || !online;
    $('external-sound').disabled = busy || !online;
    list.disabled = busy || !online;
    // The list of wired displays is only worth showing once the phone has
    // said what it has.
    $('external-choice').hidden = !wired || !displays.length;

    const buttons = cards.flatMap(item => [...item.querySelectorAll('[data-source-action]')]);
    // What each button says depends on what it will do, so the wording
    // always matches the action.
    const wording = {
      phone: { view: 'Mirror the phone', record: 'Record' },
      virtual: { view: 'Create the display', record: 'Create & record' },
      wired: { view: 'View the display', record: 'Record' },
    };
    for (const button of buttons) {
      // A wired display has to be chosen before it can be captured.
      const card = button.closest('[data-source-card]');
      const kind = card?.dataset.sourceCard || 'phone';
      const needsDisplay = kind === 'wired' && !available;
      button.disabled = !canCapture || needsDisplay;
      button.textContent = wording[kind]?.[button.dataset.sourceAction] || button.textContent;
    }
    $('external-refresh').disabled = busy || !online;
    $('external-present').disabled = $('external-settings').disabled = busy || !online;

    if (!online) status.textContent = 'The connection changed. Reopen External display after reconnecting.';
    $('external-session-note').hidden = !active;
  }

  async function perform(action) {
    if (!target || busy || !displayRouteMatches(target)) return;
    const pending = target;
    const wired = source() === 'wired';
    const virtual = source() === 'virtual';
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
          // The audio is only the phone screen's own capture. The other two
          // sources carry their own sound, so the box is not asked about.
          ...(wired || virtual ? {} : { audio: $('external-sound').checked ? 'output' : 'off' }),
          record: action === 'record' ? 'video' : '',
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
    if (source() === 'wired') return perform('list');
    status.textContent = source() === 'virtual'
      ? 'Android creates a second screen for this session and streams it over the current connection. It closes when the mirror stops. Choose Android Settings if your phone has no secondary launcher.'
      : 'Capture the phone screen directly over the current debugging connection. A USB data cable is sufficient.';
    controls();
  }
  const remember = $('external-remember');
  function rememberChoices() {
    if (!target) return;
    savePhoneChoices('external',target.key,remember.checked ? {
      source:source(),size:$('external-size').value,app:$('external-app').value,sound:$('external-sound').checked
    } : null);
  }
  for (const radio of radios) radio.onchange = () => { rememberChoices(); changeSource(); };
  for (const field of [remember,$('external-size'),$('external-app'),$('external-sound')]) field.onchange=rememberChoices;

  for (const [id, name] of [['refresh', 'list'], ['present', 'presentation'], ['settings', 'settings']]) {
    $('external-' + id).onclick = () => perform(name);
  }
  // Every capture button carries what it does, so the three cards work the
  // same way and a new card needs no new wiring.
  for (const button of cards.flatMap(item => [...item.querySelectorAll('[data-source-action]')])) {
    button.onclick = () => perform(button.dataset.sourceAction);
  }
  dialog.addEventListener('close', () => {
    if (!dialog.open) target = undefined;
  });
  document.addEventListener('omni-selection', controls);

  // The sizes a virtual display can be made at. The list is published by the
  // main process, so the page offers what the phone accepts. The fallback is
  // only used before the first state arrives.
  const fallbackSizes = [['1280x800', '1280 × 800 (720p)'], ['1600x900', '1600 × 900 (900p)'],
    ['1920x1080', '1920 × 1080 (1080p)'], ['2560x1440', '2560 × 1440 (2K)'],
    ['3840x2160', '3840 × 2160 (4K)'], ['800x1280', '800 × 1280 (portrait)'],
    ['1080x1920', '1080 × 1920 (portrait)'], ['1440x2560', '1440 × 2560 (portrait)'],
    ['2160x3840', '2160 × 3840 (portrait)']];
  const sizeChoices = () => {
    const published = state.desktopSizes;
    if (!published || !published.sizes || !published.sizes.length) return fallbackSizes;
    return published.sizes.map((size) => [size.value, size.label + (size.name ? ' (' + size.name + ')' : '')]);
  };

  function fillSizes() {
    const picker = $('external-size');
    const choices = sizeChoices();
    const chosen = picker.value;
    picker.replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
    if (choices.some(([value]) => value === chosen)) picker.value = chosen;
  }

  return (phone, route) => {
    target = { key: phone.key, kind: route.kind, transport: route.transport };
    $('external-target').textContent = nameOf(phone) + ' · ' + routes[route.kind];
    busy = false;
    displays = [];
    list.replaceChildren();
    // The sound box belongs to the phone source, so it is asked about only
    // there, and it starts off.
    const saved = phoneChoices('external',phone.key);
    remember.checked = Boolean(saved);
    $('external-sound').checked = saved?.sound === true;
    $('external-app').selectedIndex = 0;
    restoreSelect($('external-app'),saved?.app);
    for (const radio of radios) radio.checked = radio.value === 'phone';
    if (radios.some(r=>r.value===saved?.source)) radios.find(r=>r.value===saved.source).checked=true;
    $('external-size').selectedIndex=0;
    fillSizes();
    restoreSelect($('external-size'),saved?.size);
    dialog.showModal();
    changeSource();
  };
})();
