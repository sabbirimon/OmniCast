'use strict';

// The desktop mode of the phone.
//
// The desktop mode is the freeform windowing of Android: the apps stop
// being full screen and become windows. It opens in a window of its own, so
// the phone screen and the desktop can be open at the same time, and each of
// them is closed on its own.
const showDesktopMode = (() => {
  const dialog = $('desktop-mode');
  const status = $('desktop-mode-status');
  const options = $('desktop-mode-options');
  const sizePicker = $('desktop-mode-size');
  const appPicker = $('desktop-mode-app');
  const note = $('desktop-mode-note');
  const shell = $('desktop-mode-shell');
  const openButton = $('desktop-mode-open');
  const toggleButton = $('desktop-mode-toggle');
  const remember = $('desktop-remember');
  const appHelp = $('desktop-app-help');
  let target;
  let feedback = '';
  let busy = false;
  // What the phone says about the desktop mode. It is called "mode" and not
  // "state" because "state" is the whole state of the app, which the sessions
  // are read from.
  let mode;
  // The sizes the desktop mode can be opened at. The list is published by
  // the main process, so the page offers what the phone accepts. The
  // fallback is only used before the first state arrives.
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

  // The picker is filled once, when the dialog is opened, so that the size
  // the user chose is not lost while the state keeps arriving.
  //
  // The sizes are shown as buttons rather than in a dropdown. A dropdown of
  // nine sizes is taller than the dialog, and on the computer it opens over
  // the buttons underneath it, which is what the user sees when the list is
  // long. Buttons stay inside the dialog.
  let chosenSize = '';
  function fillSizes() {
    const choices = sizeChoices();
    if (!choices.some(([value]) => value === chosenSize)) chosenSize = choices[0]?.[0] || '';
    sizePicker.replaceChildren(...choices.map(([value, label]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'size-chip' + (value === chosenSize ? ' chosen' : '');
      button.dataset.size = value;
      button.setAttribute('role', 'radio');
      button.setAttribute('aria-checked', value === chosenSize ? 'true' : 'false');
      button.textContent = label;
      return button;
    }));
  }

  function pickSize(value) {
    chosenSize = value;
    for (const button of sizePicker.querySelectorAll('.size-chip')) {
      const on = button.dataset.size === value;
      button.classList.toggle('chosen', on);
      button.setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }

  // The words for a phone that cannot run the desktop mode.
  //
  // The reason comes from the main process, so the sentence the person reads
  // is the same one the popup shows, and it names the phone.
  function unsupportedText() {
    return missingFeature()?.reason
      || 'This phone is older than Android 10, so it has no desktop mode. The phone screen is still mirrored as usual.';
  }

  // What this phone cannot do.
  function missingFeature() {
    return state.phones?.find((item) => item.key === target?.key)?.missing?.desktopMode || null;
  }

  // Tell the person that this phone cannot open the desktop mode.
  //
  // The button is not greyed out. It says why, so the person is told what is
  // missing instead of finding a button that does nothing.
  function warnUnsupported() {
    const feature = missingFeature();
    if (!feature) return false;
    window.omniPopup?.show(feature.reason, 'caution', feature.detail || '');
    return true;
  }

  function controls() {
    if (!target) return;
    const online = displayRouteMatches(target);
    // The desktop mode is a session of its own, so it is opened while the
    // phone screen mirror runs, and it is closed on its own.
    const sessions = state.sessions || [];
    const open = sessions.find(item => item.key === target.key && item.kind === target.kind && item.desktop);
    const main = sessions.find(item => item.key === target.key && item.kind === target.kind && !item.desktop);
    // A phone that is too old for the desktop mode does not get a grey
    // button. The button stays ready to be pressed, and the press says why
    // the phone cannot do it.
    openButton.disabled = busy || !online || Boolean(open);
    toggleButton.disabled = busy || !online;
    if (!mode) {
      openButton.disabled = toggleButton.disabled = true;
      options.hidden = shell.hidden = true;
      status.textContent = feedback || 'Checking desktop mode…';
      note.textContent = '';
      return;
    }
    toggleButton.textContent = mode.enabled ? 'Turn desktop mode off' : 'Turn desktop mode on';
    options.hidden = !mode.supported;
    if (!mode.supported) {
      status.textContent = unsupportedText();
      note.textContent = '';
      return;
    }
    status.textContent = feedback || (open
      ? 'The desktop mode is open in a window of its own.'
      : mode.enabled
        ? 'The desktop mode is on. The phone shows the apps as windows.'
        : 'The desktop mode is off. Turning it on restarts the phone.');
    note.textContent = open
      ? 'Close the desktop window to stop it. The phone screen keeps running.'
      : mode.enabled ? '' : 'After enabling desktop mode, Android may need a restart.';
    openButton.textContent = open ? 'Desktop mode is open' : 'Open desktop mode';
    if (main && !open) note.textContent += ' The phone screen stays mirrored while the desktop is open.';
    // What the phone has of the desktop. The windowing is Android's own, and
    // the app turns it on. The shell — the taskbar and the launcher — is the
    // maker's, and the person is told plainly whether this phone has one,
    // so the desktop is not opened with the hope of a taskbar that will not
    // come.
    if (mode.note) {
      shell.textContent = mode.note;
      shell.hidden = false;
    } else {
      shell.hidden = true;
    }
  }

  async function perform(action) {
    if (!target || busy || !displayRouteMatches(target)) return;
    // A phone that is too old for the desktop mode says so, rather than
    // refusing in silence.
    if (!mode) return;
    feedback = '';
    if ((action === 'open' || action === 'toggle') && !mode.supported && warnUnsupported()) return;
    const pending = target;
    busy = true;
    controls();
    try {
      if (action === 'toggle') {
        const reply = await window.omni.desktopModeToggle(target.key, target.kind, !mode.enabled);
        if (target !== pending) return;
        if (!reply.ok) throw new Error(reply.error);
        mode.enabled = !mode.enabled;
        controls();
        return;
      }
      if (action === 'open') {
        const app = appPicker.value;
        const reply = await window.omni.start(target.key, target.kind, {
          desktopMode: true,
          desktopSize: chosenSize,
          startApp: app,
          audio: 'off',
          viewOnly: false,
        });
        if (target !== pending) return;
        if (!reply.ok) throw new Error(reply.error);
        dialog.close();
      }
    } catch (error) {
      if (target !== pending) return;
      feedback = error.message;
    } finally {
      if (target === pending) {
        busy = false;
        controls();
      }
    }
  }

  function rememberChoices() {
    if (target && !appPicker.disabled) savePhoneChoices('desktop',target.key,remember.checked ? {size:chosenSize,app:appPicker.value} : null);
  }
  remember.onchange = appPicker.onchange = rememberChoices;
  async function loadOptions(pending, saved) {
    busy = true;
    controls();
    try {
      const reply = await window.omni.desktopModeState(pending.key,pending.kind);
      if (target !== pending) return;
      if (!reply.ok) throw new Error(reply.error);
      mode = reply.result;
      if (!mode.supported) return;
      const apps = await window.omni.desktopModeApps(pending.key,pending.kind);
      if (target !== pending) return;
      const packages = [...new Set((apps.result || []).map(item=>item.package))].sort();
      appPicker.replaceChildren(new Option('No startup app',''), ...packages.map(pkg=>new Option(pkg,pkg)));
      restoreSelect(appPicker,saved?.app);
      appHelp.textContent = !apps.ok ? 'App list unavailable. You can open the desktop without starting an app.'
        : saved?.app && !appPicker.value ? 'The remembered app is unavailable on this phone. Choose another startup app.'
        : 'Choose which Android app opens in the desktop window.';
    } catch (error) {
      if (target === pending) {
        feedback = error.message;
        appHelp.textContent = 'App list unavailable. You can open the desktop without starting an app.';
      }
    } finally {
      if (target === pending) {
        busy = false;
        appPicker.disabled = remember.disabled = false;
        controls();
      }
    }
  }
  dialog.addEventListener('close',()=>{ if (!dialog.open) target=undefined; });
  openButton.onclick = () => perform('open');
  toggleButton.onclick = () => perform('toggle');
  sizePicker.addEventListener('click', (event) => {
    const button = event.target.closest('.size-chip');
    if (button) { pickSize(button.dataset.size); rememberChoices(); }
  });
  document.addEventListener('omni-selection', controls);

  return (phone, route) => {
    target = { key: phone.key, kind: route.kind, transport: route.transport };
    $('desktop-mode-target').textContent = nameOf(phone) + ' · ' + routes[route.kind];
    const saved = phoneChoices('desktop',phone.key);
    chosenSize = saved?.size || '';
    remember.checked = Boolean(saved);
    mode = null;
    feedback = '';
    appPicker.replaceChildren(new Option('No startup app',''));
    appPicker.disabled = remember.disabled = true;
    appHelp.textContent = 'Loading apps from this phone…';
    fillSizes();
    dialog.showModal();
    void loadOptions(target,saved);
  };
})();
