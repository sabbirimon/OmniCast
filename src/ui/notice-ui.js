'use strict';

// The popup notifications of OmniCast.
//
// Every time something does not work — a function the phone does not support,
// a command that failed, a file that could not be read — the person using the
// app has to be told. A line of text that fades away after five seconds is
// not enough: by the time they look for it, it is gone, and they think the
// app simply did nothing.
//
// So a failure is a popup. It stays on the screen until it is dismissed, it
// carries the icon of what happened, and it says what failed and what to do
// about it.
//
// The three kinds:
//
//   caution — something did not work. The app could not do what was asked.
//   error   — something broke. The app or the phone failed outright.
//   success — something worked. Shown briefly, and it fades.
//
// The popups stack in the corner of the screen. The newest is on top, and
// every one of them has a close button, so a person can clear them.

(() => {
  const ICONS = {
    caution: 'triangle-alert',
    error: 'circle-x',
    success: 'circle-check',
    info: 'info',
  };
  const TITLES = {
    caution: 'Warning',
    error: 'Something went wrong',
    success: 'Done',
    info: 'Note',
  };
  const container = document.getElementById('notice-stack');
  const limit = 4;

  function icon(name) {
    return '<svg class="control-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'
      + '<use href="control-icons.svg#' + name + '"></use></svg>';
  }

  // Show a popup.
  //
  // The kind says what happened, the message says what failed, the detail is
  // the technical line that goes under it — the error the phone gave, or the
  // reason the app could not do it — and the tag names the phone it was
  // about, so a person with several phones connected knows which one.
  function show(message, kind = 'info', detail = '', tag = '') {
    if (!container) return;
    const popup = document.createElement('div');
    popup.className = 'popup popup-' + kind;
    popup.setAttribute('role', kind === 'error' || kind === 'caution' ? 'alert' : 'status');
    popup.setAttribute('aria-live', kind === 'error' || kind === 'caution' ? 'assertive' : 'polite');

    const badge = document.createElement('span');
    badge.className = 'popup-icon';
    badge.innerHTML = icon(ICONS[kind] || ICONS.info);

    const body = document.createElement('div');
    body.className = 'popup-body';
    const title = document.createElement('strong');
    title.className = 'popup-title';
    title.textContent = TITLES[kind] || TITLES.info;
    // The name of the phone, as a tag above the message.
    if (tag) {
      const named = document.createElement('span');
      named.className = 'popup-tag';
      named.textContent = String(tag);
      body.append(named);
    }
    const text = document.createElement('p');
    text.className = 'popup-text';
    text.textContent = String(message || '');
    body.append(title, text);
    if (detail) {
      const more = document.createElement('p');
      more.className = 'popup-detail';
      more.textContent = String(detail);
      if (String(detail).length > 160 || String(detail).includes('\n')) {
        const disclosure = document.createElement('details');
        const label = document.createElement('summary');
        label.textContent = 'Technical details';
        disclosure.className = 'popup-diagnostics';
        disclosure.append(label, more);
        body.append(disclosure);
      } else {
        body.append(more);
      }
    }

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'popup-close';
    close.setAttribute('aria-label', 'Close this message');
    close.innerHTML = '&times;';
    close.onclick = () => dismiss(popup);

    popup.append(badge, body, close);
    container.append(popup);
    container.hidden = false;

    // Only the oldest popups are removed, so a burst of failures does not
    // push the newest one out of sight.
    //
    // The oldest one is taken off the stack at once. A popup that is on its
    // way out still counts as a child until its fade is over, so a burst of
    // failures would otherwise never shrink.
    while (container.children.length > limit) {
      const oldest = container.firstElementChild;
      if (!oldest) break;
      container.removeChild(oldest);
    }

    container.scrollTop = container.scrollHeight;

    // A success fades on its own, because it does not need reading twice.
    // A failure stays until it is closed.
    if (kind === 'success' || kind === 'info') {
      setTimeout(() => dismiss(popup), kind === 'success' ? 4000 : 7000);
    }
    return popup;
  }

  function dismiss(popup) {
    if (!popup || !popup.parentNode) return;
    popup.classList.add('closing');
    setTimeout(() => {
      popup.remove();
      if (container && !container.children.length) container.hidden = true;
    }, 220);
  }

  // Close every popup. The person asked for them to go.
  function clear() {
    if (!container) return;
    for (const popup of [...container.children]) dismiss(popup);
  }

  window.omniPopup = { show, clear, dismiss };
})();
