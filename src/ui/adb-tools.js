'use strict';

let terminalId;
let terminalPending = false;
let terminalView;
let terminalFit;

const platformPicker = $('terminal-platform');
const bridgeTarget = $('bridge-target');
let scanning = false;
let rendererLoad;
let scanGeneration = 0;

function updateAdbTarget() {
  const { phone, route } = current();
  const platform = platformPicker.value;
  const android = platform === 'android';
  const ios = platform === 'ios';
  const ready = android ? route?.state === 'device' : Boolean(bridgeTarget.value);
  $('adb-target').textContent = android ? (ready ? nameOf(phone) + ' · ' + routes[route.kind] + ' · debugging authorized'
    : 'Select an authorized Android connection on the Devices page.')
    : ios ? 'Unlock the iPhone or iPad and trust this computer to read device information over USB.'
    : 'Enable developer mode and USB debugging on the HarmonyOS device, then approve this computer.';
  $('terminal-open').hidden = $('terminal-close').hidden = $('terminal-clear').hidden = $('terminal').hidden = ios;
  $('bridge-target-label').hidden = $('bridge-refresh').hidden = android;
  $('bridge-details').hidden = android;
  $('bridge-details').disabled = !ready || scanning;
  $('terminal-open').disabled = !ready || scanning || terminalPending || Boolean(terminalId);
  $('terminal-close').disabled = !terminalId;
  $('terminal-clear').disabled = !terminalView;
  bridgeTarget.disabled = platformPicker.disabled = terminalPending || Boolean(terminalId);
  $('bridge-refresh').disabled = scanning || bridgeTarget.disabled;
  document.querySelector('.adb-actions').hidden = $('adb-help').hidden = !android;
  for (const button of document.querySelectorAll('[data-recipe]')) button.disabled = !android || !ready;
}

async function refreshBridge() {
  const generation = ++scanGeneration;
  const platform = platformPicker.value;
  const previous = bridgeTarget.value;
  bridgeTarget.replaceChildren();
  $('bridge-result').hidden = true;
  scanning = platform !== 'android';
  $('terminal-status').textContent = scanning ? 'Looking for connected devices…' : 'Open a shell to type commands on the selected Android device.';
  updateAdbTarget();
  if (!scanning) return;
  try {
    const result = await window.omni.bridgeDevices(platform);
    if (generation !== scanGeneration) return;
    if (!result.ok) throw new Error(result.error);
    bridgeTarget.replaceChildren(...result.result.map(id => new Option(id, id)));
    restoreSelect(bridgeTarget, previous);
    $('terminal-status').textContent = !bridgeTarget.length ? 'No devices found. Check the USB connection and refresh.'
      : platform === 'ios' ? 'Choose Read device info to query the paired device.' : 'Open an interactive HarmonyOS shell on the selected device.';
  } catch (error) {
    if (generation === scanGeneration) $('terminal-status').textContent = error.message;
  } finally {
    if (generation === scanGeneration) { scanning = false; updateAdbTarget(); }
  }
}
platformPicker.onchange = $('bridge-refresh').onclick = refreshBridge;
$('add-harmony').onclick = () => {
  $('add-phone-dialog').close();
  setPage('adb-tools');
  if (!platformPicker.disabled) { platformPicker.value = 'harmony'; void refreshBridge(); }
};
bridgeTarget.onchange = () => { $('bridge-result').hidden = true; updateAdbTarget(); };
$('bridge-details').onclick = async () => {
  const key = bridgeTarget.value;
  const generation = scanGeneration;
  const reply = await invoke(window.omni.bridgeDetails(platformPicker.value, key));
  if (!reply || generation !== scanGeneration || bridgeTarget.value !== key) return;
  $('bridge-result').textContent = reply.result;
  $('bridge-result').hidden = false;
};
$('terminal-clear').onclick = () => { terminalView?.clear(); terminalView?.focus(); };

async function loadTerminalRenderer() {
  if (!window.GhosttyWeb) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'ghostty.js';
      script.onload = resolve;
      script.onerror = () => { script.remove(); reject(new Error('Could not load the bundled Ghostty terminal.')); };
      document.head.append(script);
    });
  }
  return window.GhosttyWeb.Ghostty.load(new URL('ghostty-vt.wasm', document.baseURI).href);
}

async function prepareTerminal() {
  if (!terminalView) {
    rendererLoad ||= loadTerminalRenderer().catch(error => { rendererLoad = undefined; throw error; });
    const ghostty = await rendererLoad;
    terminalView = new window.GhosttyWeb.Terminal({
      ghostty, cursorBlink: true, fontFamily: 'SFMono-Regular, Consolas, monospace', fontSize: 14, scrollback: 1500,
      theme: { background: '#0c151c', foreground: '#dce9ed', cursor: '#94edca' },
    });
    terminalFit = new window.GhosttyWeb.FitAddon();
    terminalView.loadAddon(terminalFit);
    terminalView.open($('terminal'));
    terminalView.onData(data => { if (terminalId) window.omni.terminalInput(terminalId, data); });
    new ResizeObserver(() => {
      if ($('terminal').clientWidth && $('terminal').clientHeight) terminalFit.fit();
    }).observe($('terminal'));
  }
  terminalFit.fit();
  terminalView.reset();
}

$('terminal-open').addEventListener('click', async () => {
  const { phone, route } = current();
  const harmony = platformPicker.value === 'harmony';
  const key = harmony ? bridgeTarget.value : phone?.key;
  if (!key || (!harmony && route?.state !== 'device')) return;
  terminalPending = true;
  updateAdbTarget();
  try {
    await prepareTerminal();
    const result = await invoke(window.omni.terminalStart(key, harmony ? 'harmony' : route.kind,
      {cols: terminalView.cols, rows: terminalView.rows}));
    if (!result) return;
    terminalId = result.result.id;
    terminalView.focus();
    $('terminal-status').textContent = 'Shell on ' + (harmony ? key + ' · HDC' : nameOf(phone) + ' · ' + routes[route.kind])
      + ' · Ctrl+C interrupts the running command.';
  } catch (error) { $('terminal-status').textContent = error.message; showNotice(error.message, 'error'); }
  finally {
    terminalPending = false;
    updateAdbTarget();
  }
});

$('terminal-close').addEventListener('click', async () => {
  if (!terminalId) return;
  const id = terminalId;
  terminalId = undefined;
  await invoke(window.omni.terminalStop(id));
  terminalView.write('\r\n[Shell closed]\r\n');
  $('terminal-status').textContent = 'Shell closed.';
  updateAdbTarget();
});

window.omni.terminalData(({ id, output, ended, code }) => {
  if (id !== terminalId) return;
  if (output) terminalView.write(output);
  if (ended) {
    terminalId = undefined;
    terminalView.write('\r\n[Shell ended' + (code ? ' with exit code ' + code : '') + ']\r\n');
    $('terminal-status').textContent = 'Shell ended. Open it again to reconnect.';
    updateAdbTarget();
  }
});

document.addEventListener('omni-selection', updateAdbTarget);
updateAdbTarget();

document.querySelector('.adb-actions').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-recipe]');
  const { phone, route } = current();
  if (!button || route?.state !== 'device') return;
  const recipe = button.dataset.recipe;
  const output = $('recipe-result');
  const result = await invoke(recipe === 'screenshot' ? window.omni.adbScreenshot(phone.key, route.kind)
    : window.omni.adbRecipe(phone.key, route.kind, recipe));
  if (!result) return;
  output.hidden = false;
  output.textContent = nameOf(phone) + ' · ' + routes[route.kind] + '\n\n'
    + (recipe === 'screenshot' ? result.result ? 'Screenshot saved.' : 'Save canceled.' : result.result || 'Command completed.');
});

function renderCommandHelp() {
  const query = $('adb-search').value.trim().toLowerCase();
  const matches = adbCommands.filter((row) => row.some((field) => field.toLowerCase().includes(query)));
  $('adb-commands').innerHTML = matches.map(([group, command, purpose]) =>
    '<article><span class="command-group">' + esc(group) + '</span><code>' + esc(command)
    + '</code><p>' + esc(purpose) + '</p></article>').join('') || '<p>No matching commands.</p>';
}

$('adb-search').addEventListener('input', renderCommandHelp);
$('adb-help').querySelector('details').addEventListener('toggle', async (event) => {
  if (!event.target.open || $('adb-raw-help').textContent) return;
  const result = await invoke(window.omni.adbHelp());
  if (result) $('adb-raw-help').textContent = result.result;
});
renderCommandHelp();
