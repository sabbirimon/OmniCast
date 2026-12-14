'use strict';

// The capture page.
//
// The page records what the phone can show and hear: the screen, one of its
// cameras, or the microphone on its own. The tables come from the main
// process, so the pickers offer what the capture module knows.

(() => {
  let routes = [];
  let routeStamp;
  let opening = false;
  let cameraSizes = null;
  const form = $('capture-form');

  // The tables the main process published, with a fallback so the page can
  // be drawn before the state arrives.
  const sources = () => (Array.isArray(state.captureSources) && state.captureSources.length
    ? state.captureSources
    : [
      { id: 'screen', label: 'Phone screen', video: true, audio: false, camera: false },
      { id: 'camera', label: 'Camera', video: true, audio: false, camera: true },
      { id: 'microphone', label: 'Microphone only', video: false, audio: true, camera: false },
      { id: 'cameraAudio', label: 'Camera with microphone', video: true, audio: true, camera: true },
    ]);
  const audioSources = () => (Array.isArray(state.captureAudioSources) && state.captureAudioSources.length
    ? state.captureAudioSources
    : [{ id: 'off', label: 'No sound', help: 'Records the picture without any sound.' }]);
  const cameraRates = () => (Array.isArray(state.captureCameraRates) && state.captureCameraRates.length
    ? state.captureCameraRates
    : [{ value: '', label: 'The rate the phone prefers' }]);

  // The settings of the capture, held by the page between the renders.
  let settings = { source: 'screen', audio: 'off', facing: 'back', cameraSize: '', cameraFps: '', cameraId: '' };

  function target() {
    const choice = JSON.parse($('capture-device').value || 'null');
    return routes.find((route) => route.key === choice?.[0] && route.kind === choice?.[1]);
  }

  // The chosen source.
  function source() {
    return sources().find((item) => item.id === $('capture-source').value) || sources()[0];
  }

  // The reasons the capture cannot start on the chosen phone.
  function blockers() {
    const route = target();
    const sdk = route?.sdk || 0;
    const list = [];
    const chosen = source();
    if (chosen?.camera && sdk > 0 && sdk < 31) list.push('Recording a camera needs Android 12 or later.');
    if ($('capture-audio').value === 'voip' && sdk < 34) list.push('Recording an app call needs Android 14 or later.');
    if ($('capture-audio').value !== 'off' && sdk > 0 && sdk < 30) list.push('Recording sound needs Android 11 or later.');
    return list;
  }

  // The note of the sound source.
  function audioHelp() {
    const chosen = audioSources().find((item) => item.id === $('capture-audio').value);
    $('capture-audio-help').textContent = chosen?.help || '';
    updateControls();
  }

  // The camera options are only shown when a camera is recorded.
  function updateCameraOptions() {
    const chosen = source();
    const shows = Boolean(chosen?.camera);
    $('capture-camera-options').hidden = !shows;
    $('capture-camera-note').textContent = shows
      ? 'The camera size and the frame rate are the ones the phone offers. The size the phone prefers is the safest choice.'
      : '';
  }

  function updateControls() {
    const route = target();
    // Only a capture counts here. An ordinary mirror of the same phone does
    // not stop a capture from being started: a phone can be mirrored and
    // recorded at the same time.
    const active = state.sessions.find((session) => session.capture
      && session.key === route?.key && session.kind === route?.kind);
    const chosen = source();
    // A capture that has no picture needs a sound, or there is nothing to
    // record at all.
    const nothing = !chosen?.video && $('capture-audio').value === 'off';
    const reasons = blockers();
    $('capture-start').disabled = opening || !route || Boolean(active) || nothing || reasons.length > 0;
    $('capture-cameras').disabled = !route;
    $('capture-status').textContent = opening ? 'Starting the capture…'
      : active ? (active.finalizing ? 'Saving the capture…' : active.recordingReady ? 'Capture active · use Stop & save above.' : 'Starting the recorder…')
      : !route ? 'Connect an authorized Android phone to record.'
      : nothing ? 'Choose a sound source, or record a picture.'
      : reasons.length ? reasons[0]
      : 'Ready to record.';
  }

  // The camera sizes of the phone.
  async function loadCameras() {
    const route = target();
    if (!route) return;
    $('capture-cameras').disabled = true;
    const reply = await invoke(omni.captureCameras(route.key, route.kind));
    $('capture-cameras').disabled = false;
    if (!reply?.result) {
      showNotice('The phone did not answer with its camera sizes.', 'caution');
      return;
    }
    cameraSizes = reply.result.sizes || [];
    const picker = $('capture-size');
    const previous = picker.value;
    // The entry that lets the phone choose stays at the top, and the sizes
    // the phone offered follow it.
    const preferred = { value: '', label: 'The size the phone prefers' };
    picker.replaceChildren(...[preferred, ...cameraSizes].map((size) => new Option(size.label, size.value)));
    if (cameraSizes.some((size) => size.value === previous)) picker.value = previous;
    showNotice('The phone answered with ' + cameraSizes.length + ' camera sizes.');
  }

  // Save the settings of the capture.
  function remember() {
    settings = {
      source: $('capture-source').value,
      audio: $('capture-audio').value,
      facing: $('capture-facing').value,
      cameraSize: $('capture-size').value,
      cameraFps: $('capture-fps').value,
      cameraId: settings.cameraId || '',
    };
  }

  $('capture-device').onchange = () => { remember(); updateControls(); };
  $('capture-source').onchange = () => { remember(); updateCameraOptions(); updateControls(); };
  $('capture-audio').onchange = () => { remember(); audioHelp(); };
  $('capture-facing').onchange = remember;
  $('capture-size').onchange = remember;
  $('capture-fps').onchange = remember;
  $('capture-cameras').onclick = loadCameras;

  $('capture-destination').onclick = async () => {
    const reply = await invoke(omni.recordingDestination());
    if (reply?.result) $('capture-folder').textContent = reply.result;
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    const route = target();
    if (!route || opening) return;
    opening = true;
    remember();
    updateControls();
    try {
      // The capture is a view-only session: the phone is recorded, not
      // controlled. A camera capture opens its own window.
      await invoke(omni.start(route.key, route.kind, {
        capture: { ...settings },
        record: source()?.video ? 'video' : 'audio',
        audio: settings.audio,
        viewOnly: true,
        retry: false,
        size: '1080',
        fps: '30',
      }));
      await invoke(omni.settings({ capture: { ...settings } }));
    } finally { opening = false; updateControls(); }
  };

  function render() {
    if (currentPage !== 'captures') return;
    routes = state.phones.flatMap((phone) => phone.connections
      .filter((connection) => connection.state === 'device')
      .map((connection) => ({
        key: phone.key,
        kind: connection.kind,
        sdk: connection.sdk,
        label: nameOf(phone) + ' · ' + (({ usb: 'USB', wifi: 'Wi-Fi', emulator: 'Emulator' })[connection.kind] || connection.kind),
      })));
    const stamp = JSON.stringify(routes);
    if (stamp !== routeStamp) {
      const previous = $('capture-device').value;
      $('capture-device').replaceChildren(...routes.map((route) => new Option(route.label, JSON.stringify([route.key, route.kind]))));
      if (routes.some((route) => JSON.stringify([route.key, route.kind]) === previous)) $('capture-device').value = previous;
      routeStamp = stamp;
    }

    // The pickers are filled once, from the published tables.
    if (!$('capture-source').options.length) {
      $('capture-source').replaceChildren(...sources().map((item) => new Option(item.label, item.id)));
      $('capture-audio').replaceChildren(...audioSources().map((item) => new Option(item.label, item.id)));
      $('capture-fps').replaceChildren(...cameraRates().map((rate) => new Option(rate.label, rate.value)));
      const sizes = cameraSizes || state.captureCameraSizes || [];
      $('capture-size').replaceChildren(...sizes.map((size) => new Option(size.label, size.value)));
      // The camera options and the note of the sound follow the source that
      // is chosen, so they are set once the pickers are there. Without this
      // the camera options would stay visible on a fresh install, where no
      // source has been chosen yet.
      updateCameraOptions();
      audioHelp();
    }

    // The saved settings are the ones the page starts with.
    const saved = state.settings?.capture;
    if (saved && !opening && !$('capture-source').dataset.filled) {
      $('capture-source').value = saved.source || 'screen';
      $('capture-audio').value = saved.audio || 'off';
      $('capture-facing').value = saved.facing || 'back';
      $('capture-size').value = saved.cameraSize || '';
      $('capture-fps').value = saved.cameraFps || '';
      $('capture-source').dataset.filled = 'true';
      settings = { ...settings, ...saved };
      updateCameraOptions();
      audioHelp();
    }

    // The folder the recordings go to.
    const folder = $('capture-folder');
    if (folder && state.settings?.recordingDestination) folder.textContent = state.settings.recordingDestination;

    // The running captures.
    const active = state.sessions.filter((session) => session.capture);
    $('capture-active').replaceChildren(...active.map((session) => {
      const row = document.createElement('div');
      row.className = 'action-row';
      const name = state.phones.find((phone) => phone.key === session.key);
      const text = document.createElement('span');
      text.textContent = (name ? nameOf(name) : session.key)
        + ' · ' + (session.options?.capture?.source || 'capture')
        + (session.captureWarning ? ' · ' + session.captureWarning : '')
        + (session.finalizing ? ' · Saving…' : !session.recordingReady ? ' · Starting recorder…' : '');
      if (session.recordingReady && !session.finalizing) text.insertAdjacentHTML('beforeend', sessionClock(session));
      const button = document.createElement('button');
      button.className = 'button danger';
      button.textContent = 'Stop & save';
      button.disabled = session.finalizing;
      button.onclick = () => invoke(omni.stop(session.key, session.kind));
      row.append(text, button);
      return row;
    }));

    updateControls();
  }

  document.addEventListener('omni-selection', render);
})();
