'use strict';

const talkBackDialog = $('talkback-dialog');
let talkBackTarget;
let talkBackTimer;

function talkBackAudio(speaker) {
  const route = { speaker: 'Phone speaker', other: 'Connected audio output', unknown: 'Audio output unknown' }[speaker.route];
  const level = speaker.volume !== null && speaker.max !== null ? ' · volume ' + speaker.volume + '/' + speaker.max : '';
  return route + level + (speaker.muted ? ' · muted' : '') + '.';
}

function renderTalkBack(report, outcome) {
  const on = report.enabled === true;
  const text = {
    on: report.bound ? 'TalkBack is on and connected.' : 'Android has enabled TalkBack. The reader may still be starting.',
    ready: 'TalkBack is off. Its volume-key shortcut is ready.',
    setup: 'TalkBack is off. Set up its volume-key shortcut once on this phone.',
    settings: 'Android accessibility settings opened on this phone.',
    confirmation: 'Shortcut sent. Android has not yet reported that TalkBack is on.',
    approved: 'Android approved the shortcut. Press Start TalkBack again to turn the reader on.',
    missing: 'Google TalkBack is unavailable for the current Android user.',
    unknown: 'Android could not confirm the TalkBack status on this phone.',
  };
  $('talkback-result').textContent = text[outcome];
  $('talkback-speaker').textContent = talkBackAudio(report.speaker);
  $('talkback-help').textContent = on
    ? 'Listen on the phone’s audio output. Swipe right or left on the phone with one finger to hear the next or previous item. Double-tap to activate it. Apps choose which items they describe.'
    : outcome === 'ready' || outcome === 'approved'
      ? 'Listen for TalkBack on the phone’s audio output after starting it.'
      : outcome === 'confirmation'
      ? 'Confirm any Android first-use prompt. If the reader stays off after approval, press Start TalkBack again.'
      : outcome === 'missing'
        ? 'Check Android accessibility settings for an installed screen reader.'
        : 'In Android accessibility settings, open TalkBack. Turn on Use TalkBack now, or assign Hold volume keys to TalkBack alone for future starts from Studio. Confirm any Android prompt.';
  $('talkback-start').hidden = on || !report.shortcutReady || report.enabled !== false;
  $('talkback-settings').hidden = false;
}

function disconnectTalkBack() {
  clearTimeout(talkBackTimer);
  talkBackTarget = undefined;
  $('talkback-result').textContent = 'The phone disconnected. Reopen TalkBack after it reconnects.';
  $('talkback-help').textContent = '';
  $('talkback-speaker').textContent = '';
  $('talkback-refresh').disabled = true;
  $('talkback-start').hidden = true;
  $('talkback-settings').hidden = true;
}

async function talkBackAction(action, auto = false) {
  const target = talkBackTarget;
  if (!target || target.busy || !talkBackDialog.open) return;
  if (!displayRouteMatches(target)) return disconnectTalkBack();
  clearTimeout(talkBackTimer);
  target.busy = true;
  if (!auto) {
    $('talkback-result').textContent = action === 'setup' ? 'Opening Android settings…' : 'Checking TalkBack on this phone…';
    target.watchUntil = Date.now() + 60000;
  }
  const buttons = ['talkback-refresh', 'talkback-settings', 'talkback-start'].map($);
  buttons.forEach(button => { button.disabled = true; });
  try {
    const response = await window.omni.talkBack(target.key, target.kind, target.transport, action);
    if (talkBackTarget !== target || !talkBackDialog.open) return;
    if (!displayRouteMatches(target)) return disconnectTalkBack();
    if (!response.ok) throw new Error(response.error);
    let { report, outcome } = response.result;
    // Keep the first-use instructions while a periodic status check still sees the reader off.
    if (outcome === 'confirmation' && report.shortcutConfirmed === false) target.awaitingApproval = true;
    if (target.awaitingApproval && report.shortcutConfirmed === true && report.enabled === false && outcome === 'ready') outcome = 'approved';
    else if (auto && outcome === 'ready' && target.outcome === 'confirmation') outcome = 'confirmation';
    target.outcome = outcome;
    renderTalkBack(report, outcome);
    if (report.bound !== true && report.available !== false && target.watchUntil > Date.now())
      talkBackTimer = setTimeout(() => {
        if (!document.hidden && target === talkBackTarget) void talkBackAction('status', true);
      }, 3500);
  } catch (error) {
    if (talkBackTarget !== target || !talkBackDialog.open) return;
    $('talkback-result').textContent = error.message;
    $('talkback-help').textContent = 'Check status again or open Android accessibility settings.';
    $('talkback-start').hidden = true;
    $('talkback-settings').hidden = false;
  } finally {
    if (talkBackTarget === target && talkBackDialog.open) {
      target.busy = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }
}

function showTalkBack(key, kind) {
  const phone = state.phones.find(item => item.key === key);
  const route = (kind ? [kind] : ['usb', 'wifi', 'emulator']).map(choice =>
    phone?.connections.find(item => item.kind === choice && item.state === 'device')).find(Boolean);
  if (!route) return showNotice('Reconnect the phone to use TalkBack.', 'caution');
  clearTimeout(talkBackTimer);
  talkBackTarget = { key, kind: route.kind, transport: route.transport };
  $('talkback-target').textContent = nameOf(phone) + ' · ' + routes[route.kind];
  $('talkback-help').textContent = '';
  $('talkback-speaker').textContent = '';
  $('talkback-start').hidden = true;
  $('talkback-settings').hidden = true;
  if (!talkBackDialog.open) talkBackDialog.showModal();
  void talkBackAction('start');
}

$('talkback-start').onclick = () => talkBackAction('start');
$('talkback-settings').onclick = () => talkBackAction('setup');
$('talkback-refresh').onclick = () => talkBackAction('status');
talkBackDialog.addEventListener('close', () => {
  if (talkBackDialog.open) return;
  clearTimeout(talkBackTimer);
  talkBackTarget = undefined;
});
document.addEventListener('omni-selection', () => {
  if (talkBackTarget && !displayRouteMatches(talkBackTarget)) disconnectTalkBack();
});
