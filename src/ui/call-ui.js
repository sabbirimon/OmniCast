'use strict';

(() => {
  let routes = [];
  let routeStamp;
  let libraryStamp;
  let opening = false;
  let captureDefaults;
  const form = $('call-form');
  function target() {
    const choice = JSON.parse($('call-device').value || 'null');
    return routes.find(r => r.key === choice?.[0] && r.kind === choice?.[1]);
  }
  const captureFields = ['call-type', 'call-mode', 'call-audio', 'call-fps', 'call-resolution'];
  function restoreCapture() {
    const key = target()?.key;
    const signature = JSON.stringify([key, state.settings?.callMode, state.settings?.callCopyToPhone]);
    if (signature === captureDefaults) return;
    captureDefaults = signature;
    const saved = phoneChoices('call', key);
    $('call-remember').disabled = !key;
    $('call-remember').checked = Boolean(saved);
    for (const name of captureFields) {
      const field = $(name);
      const fallback = name === 'call-mode' ? state.settings?.callMode : undefined;
      const initial = [...field.options].find(option => option.defaultSelected) || field.options[0];
      field.value = initial.value;
      restoreSelect(field, fallback);
      restoreSelect(field, saved?.[name]);
    }
    $('call-phone-copy').checked = saved?.copy ?? Boolean(state.settings?.callCopyToPhone);
    audioHelp();
  }
  form.addEventListener('change', event => {
    const id = event.target.id;
    if (![...captureFields, 'call-phone-copy', 'call-remember'].includes(id)) return;
    const values = Object.fromEntries(captureFields.map(name => [name, $(name).value]));
    savePhoneChoices('call', target()?.key, $('call-remember').checked ? {...values, copy: $('call-phone-copy').checked} : null);
  });
  function audioHelp() {
    const source = $('call-audio').value;
    $('call-audio-help').textContent = ({
      voip: 'Start capture BEFORE placing or answering the app call so Android can attach its remote voice to the loopback policy. Local microphone and remote voice are preserved separately. FFmpeg combines them with the screen. Android 14+ is required.',
      'voice-call': 'Uses Android’s ADB voice-call source for cellular uplink and downlink. Device support varies. Start a short test during a call and listen to the saved result.',
      'voice-call-uplink': 'Captures the cellular uplink when Android exposes it. Review the result before relying on it.',
      'voice-call-downlink': 'Captures the cellular downlink when Android exposes it. Review the result before relying on it.',
      output: 'Captures phone playback available to the ADB engine. App call audio may be excluded.',
      mic: 'Uses the phone microphone. Android may restrict it while a call is using the mic.',
      both: 'Records phone playback and phone mic separately, then mixes them with FFmpeg. Originals are retained.',
      off: 'Records the phone screen without audio.',
    })[source];
    updateControls();
  }
  function updateControls() {
    const r = target();
    const active = state.sessions.find(s => !s.desktop && s.key === r?.key && s.kind === r?.kind);
    $('call-quality').hidden = $('call-mode').value === 'audio';
    const unsupportedVoip = $('call-audio').value === 'voip' && r?.sdk < 34;
    // The button is not greyed out when the phone is too old for an app call.
    // It stays ready to be pressed, and the press says why the phone cannot
    // do it, in a popup that carries the reason and the way out of it.
    $('call-start').disabled = opening || !r || Boolean(active) || ($('call-mode').value === 'audio' && $('call-audio').value === 'off') ||
      ($('call-audio').value === 'both' && !state.canMix);
    $('call-detect').disabled = !r;
    $('call-status').textContent = opening ? 'Starting capture…' : unsupportedVoip ? 'App-call loopback needs Android 14+. Choose another source for this phone.' : active ? (active.finalizing ? 'Saving capture…' : active.callCapture ? (active.recordingReady ? 'Call capture active · use Stop & save above.' : 'Starting the screen/audio recorder…') : 'This connection has a session open. Stop it before starting call capture.') :
      $('call-audio').value === 'both' && !state.canMix ? 'Install FFmpeg to mix phone playback and microphone.' : !r ? 'Connect an authorized Android phone to record.' : 'Ready for a manual capture.';
  }
  $('call-device').onchange = () => { restoreCapture(); updateControls(); };
  $('call-audio').onchange = audioHelp;
  $('call-mode').onchange = updateControls;
  $('call-type').onchange = () => {
    $('call-audio').value = $('call-type').value === 'cellular' ? 'voice-call' : 'voip';
    $('call-mode').value = $('call-type').value === 'app-video' ? 'video' : $('call-mode').value;
    audioHelp();
  };
  $('call-detect').onclick = async () => {
    const r = target();
    if (!r) return;
    const response = await invoke(omni.callDetect(r.key, r.kind));
    if (response?.result) {
      document.querySelector('.call-details').open = true;
      $('call-package').value = response.result.package;
      if (!$('call-app').value) $('call-app').value = response.result.app;
      if (!response.result.package) showNotice('Android did not report the foreground package.', 'caution');
    }
  };
  form.onsubmit = async event => {
    event.preventDefault();
    const r = target();
    if (!r || opening) return;
    // A phone that is too old for an app call says so in a popup, rather
    // than the button doing nothing when it is pressed.
    if ($('call-audio').value === 'voip' && r.sdk < 34) {
      const feature = state.phones.find(p => p.key === r.key)?.missing?.appCallAudio;
      showNotice(feature?.reason || 'App-call loopback needs Android 14+. Choose another source for this phone.', 'caution', feature?.detail || '');
      return;
    }
    opening = true;
    updateControls();
    const details = { type: $('call-type').value, app: $('call-app').value, package: $('call-package').value,
      contact: $('call-contact').value, number: $('call-number').value, notes: $('call-notes').value,
      direction: $('call-direction').value, copyToPhone: $('call-phone-copy').checked };
    try {
      await invoke(omni.start(r.key, r.kind, { record: $('call-mode').value, audio: $('call-audio').value,
        source: 'screen', callCapture: details, retry: false, viewOnly: true, size: $('call-resolution').value, fps: $('call-fps').value }));
    } finally { opening = false; updateControls(); }
  };
  function editDetails(entry) {
    const dialog = $('call-edit-dialog');
    const keys = ['contact', 'number', 'direction', 'notes'];
    for (const key of keys) $('call-edit-' + key).value = entry[key] || (key === 'direction' ? 'unspecified' : '');
    $('call-edit-form').onsubmit = async event => {
      event.preventDefault();
      const fields = Object.fromEntries(keys.map(key => [key, $('call-edit-' + key).value]));
      if (await invoke(omni.callEdit(entry.id, fields))) dialog.close();
    };
    dialog.showModal();
  }
  function render() {
    if (currentPage !== 'calls') return;
    routes = state.phones.flatMap(phone => phone.connections.filter(c => c.state === 'device').map(c => ({
      key: phone.key, kind: c.kind, sdk:c.sdk, label: nameOf(phone) + ' · ' + (({ usb: 'USB', wifi: 'Wi-Fi', emulator: 'Emulator' })[c.kind] || c.kind),
    })));
    const stamp = JSON.stringify(routes);
    if (stamp !== routeStamp) {
      const previous = $('call-device').value;
      $('call-device').replaceChildren(...routes.map(r => new Option(r.label, JSON.stringify([r.key, r.kind]))));
      if (routes.some(r => JSON.stringify([r.key, r.kind]) === previous)) $('call-device').value = previous;
      routeStamp = stamp;
    }
    if (!opening) restoreCapture();
    updateControls();
    const active = state.sessions.filter(s => s.callCapture);
    $('call-active').replaceChildren(...active.map(s => {
      const row = document.createElement('div');
      row.className = 'action-row';
      const text = document.createElement('span');
      const name = state.phones.find(p => p.key === s.key);
      text.textContent = (name ? nameOf(name) : s.key) + (s.captureWarning ? ' · ' + s.captureWarning : '') + (s.finalizing ? ' · Saving…' : !s.recordingReady ? ' · Starting recorder…' : '');
      if (s.recordingReady && !s.finalizing) text.insertAdjacentHTML('beforeend', sessionClock(s));
      const button = document.createElement('button');
      button.className = 'button danger';
      button.textContent = 'Stop & save';
      button.disabled = s.finalizing;
      button.onclick = () => invoke(omni.stop(s.key, s.kind));
      row.append(text, button);
      return row;
    }));
    const listStamp = JSON.stringify([state.calls, state.callTransfers, routes]);
    if (listStamp === libraryStamp) return;
    libraryStamp = listStamp;
    $('call-library').replaceChildren();
    const entries = state.calls || [];
    if (!entries.length) {
      $('call-library').textContent = 'Your saved calls and capture results appear here.';
      return;
    }
    for (const entry of entries) {
      const card = document.createElement('article');
      card.className = 'card';
      const title = document.createElement('h3');
      title.textContent = entry.contact || entry.number || entry.sourceName || entry.app || 'Call capture';
      const details = document.createElement('p');
      details.textContent = [entry.number, entry.sourceName || entry.app, entry.recordingSerial, entry.type, entry.status, new Date(entry.startedAt).toLocaleString(),
        Number.isFinite(entry.mediaDurationSeconds) ? Math.round(entry.mediaDurationSeconds) + ' sec media' : Number.isFinite(entry.durationSeconds) ? entry.durationSeconds + ' sec capture' : '', entry.device.name].filter(Boolean).join(' · ');
      const status = document.createElement('p');
      status.className = 'capture-note';
      status.textContent = (entry.warnings || []).join(' ') + (entry.phonePath ? ' Phone copy · ' + entry.phonePath : '') +
        (entry.phoneError ? ' Copy failed · ' + entry.phoneError : '');
      if (entry.phoneCopy === 'outdated') status.textContent += ' An earlier version is on the phone. Copy again to send these changes.';
      const notes = document.createElement('p');
      notes.textContent = entry.notes || '';
      notes.hidden = !entry.notes;
      const quality = document.createElement('p');
      quality.className = 'capture-note';
      const probes = [['Local microphone',entry.localAudioProbe],['Remote voice',entry.remoteAudioProbe]].filter(([,probe])=>probe?.peakDb!==undefined);
      const mainFile = entry.files?.[0];
      const format = [mainFile?.width && mainFile.width + ' × ' + mainFile.height, mainFile?.videoCodec, mainFile?.audioCodec, mainFile?.sampleRate && (mainFile.sampleRate / 1000) + ' kHz'].filter(Boolean).join(' · ');
      quality.textContent = [format, probes.map(([label,probe])=>label + ' peak · ' + probe.peakDb + ' dB').join(' / ')].filter(Boolean).join(' · ');
      const buttons = document.createElement('div');
      buttons.className = 'action-row';
      function button(label, run, disabled = false) {
        const b = document.createElement('button');
        b.className = 'button secondary';
        b.textContent = label;
        b.disabled = disabled;
        b.onclick = run;
        buttons.append(b);
        return b;
      }
      const busy = ['starting', 'recording'].includes(entry.status) || state.callTransfers?.includes(entry.id);
      for (const file of entry.files) {
        const label = file.label || file.role || file.name;
        button('Play ' + label, async () => {
          const reply = await invoke(omni.callOpen(entry.id, file.name));
          if (reply?.result) showNotice(reply.result, 'caution');
        }).title = file.name;
        button('Rename ' + label, async () => {
          const value = await requestValue('File label for ' + label, 'Rename file', label);
          if (value) await invoke(omni.callRename(entry.id, file.name, value));
        }, busy).title = file.name;
      }
      button('Edit details', () => editDetails(entry), busy);
      button('Move recording to Trash', () => invoke(omni.callTrash(entry.id)), busy).className = 'button danger';
      button('Show folder & metadata', () => invoke(omni.callReveal(entry.id)));
      button(state.callTransfers?.includes(entry.id) ? 'Copying…' : 'Copy to selected phone', async () => {
        const r = target();
        if (!r) return;
        const reply = await invoke(omni.callExport(entry.id, r.key, r.kind));
        if (reply) showNotice('Copied to ' + reply.result);
      }, !target() || !entry.files.length || !['saved', 'partial'].includes(entry.status) || state.callTransfers?.includes(entry.id));
      if (entry.engineMessage) {
        const diagnostic = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = 'Capture diagnostics';
        const pre = document.createElement('pre');
        pre.textContent = entry.engineMessage;
        diagnostic.append(summary, pre);
        card.append(diagnostic);
      }
      card.prepend(title, details, notes, status, quality, buttons);
      $('call-library').append(card);
    }
  }
  document.addEventListener('omni-selection', render);
  audioHelp();
})();
