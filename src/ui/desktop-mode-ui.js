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
  const openButton = $('desktop-mode-open');
  const toggleButton = $('desktop-mode-toggle');
  let target;
  let busy = false;
  // What the phone says about the desktop mode. It is called "mode" and not
  // "state" because "state" is the whole state of the app, which the sessions
  // are read from.
  let mode = { supported: false, enabled: false };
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
  function unsupportedText() {
    return 'This phone is older than Android 10, so it has no desktop mode. The phone screen is still mirrored as usual.';
  }

  function controls() {
    if (!target) return;
    const online = displayRouteMatches(target);
    // The desktop mode is a session of its own, so it is opened while the
    // phone screen mirror runs, and it is closed on its own.
    const sessions = state.sessions || [];
    const open = sessions.find(item => item.key === target.key && item.kind === target.kind && item.desktop);
    const main = sessions.find(item => item.key === target.key && item.kind === target.kind && !item.desktop);
    openButton.disabled = busy || !online || !mode.supported || Boolean(open);
    toggleButton.disabled = busy || !online || !mode.supported;
    toggleButton.textContent = mode.enabled ? 'Turn desktop mode off' : 'Turn desktop mode on';
    options.hidden = !mode.supported;
    if (!mode.supported) {
      status.textContent = unsupportedText();
      note.textContent = '';
      return;
    }
    status.textContent = open
      ? 'The desktop mode is open in a window of its own.'
      : mode.enabled
        ? 'The desktop mode is on. The phone shows the apps as windows.'
        : 'The desktop mode is off. Turning it on restarts the phone.';
    note.textContent = open
      ? 'Close the desktop window to stop it. The phone screen keeps running.'
      : 'Opening the desktop mode turns it on if it is off, and restarts the phone so the change takes effect.';
    openButton.textContent = open ? 'Desktop mode is open' : 'Open desktop mode';
    if (main && !open) note.textContent += ' The phone screen stays mirrored while the desktop is open.';
  }

  async function perform(action) {
    if (!target || busy || !displayRouteMatches(target)) return;
    const pending = target;
    busy = true;
    controls();
    try {
      if (action === 'state') {
        const reply = await window.omni.desktopModeState(target.key, target.kind);
        if (target !== pending) return;
        if (!reply.ok) throw new Error(reply.error);
        mode = reply.result;
        controls();
        return;
      }
      if (action === 'apps') {
        const reply = await window.omni.desktopModeApps(target.key, target.kind);
        if (target !== pending) return;
        if (!reply.ok) throw new Error(reply.error);
        appPicker.replaceChildren(...reply.result.map(app =>
          new Option(app.package, app.package + '/' + app.activity)));
        if (!appPicker.options.length) appPicker.replaceChildren(new Option('Android secondary launcher (if available)', ''));
        return;
      }
      if (action === 'toggle') {
        const reply = await window.omni.desktopModeToggle(target.key, target.kind, !mode.enabled);
        if (target !== pending) return;
        if (!reply.ok) throw new Error(reply.error);
        mode.enabled = !mode.enabled;
        controls();
        return;
      }
      if (action === 'open') {
        const app = appPicker.value ? appPicker.value.split('/')[0] : '';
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
      status.textContent = error.message;
    } finally {
      if (target === pending) {
        busy = false;
        controls();
      }
    }
  }

  openButton.onclick = () => perform('open');
  toggleButton.onclick = () => perform('toggle');
  sizePicker.addEventListener('click', (event) => {
    const button = event.target.closest('.size-chip');
    if (button) pickSize(button.dataset.size);
  });
  document.addEventListener('omni-selection', controls);

  return (phone, route) => {
    target = { key: phone.key, kind: route.kind, transport: route.transport };
    $('desktop-mode-target').textContent = nameOf(phone) + ' · ' + routes[route.kind];
    busy = false;
    mode = { supported: false, enabled: false };
    appPicker.replaceChildren();
    fillSizes();
    status.textContent = 'Checking whether this phone has the desktop mode…';
    note.textContent = '';
    controls();
    dialog.showModal();
    perform('state');
    perform('apps');
  };
})();
