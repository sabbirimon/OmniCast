'use strict';

let wirelessCache = [];
let qrOperation = 0;
let cameraStream;
const qrCanvas = document.createElement('canvas');

function wirelessStatus(message) {
  $('wifi-status').textContent = message;
}

function selectWirelessMethod(method, address = '') {
  $('wifi-method').value = method;
  $('wifi-method').dispatchEvent(new Event('change'));
  $('wifi-address').value = address;
}

$('wifi-method').addEventListener('change', () => {
  const pairing = $('wifi-method').value === 'pair';
  $('wifi-address').value = '';
  $('wifi-code').value = '';
  $('wifi-address-label').textContent = pairing ? 'Pairing address and port' : 'TLS connection address and port';
  $('code-label').hidden = !pairing;
  $('wifi-code').required = pairing;
  $('wifi-submit').textContent = pairing ? 'Pair phone' : 'Connect';
  $('wifi-instructions').textContent = pairing
    ? 'Use the temporary port and six-digit code from Pair device with pairing code on the phone.'
    : 'Enter the address on the main Wireless debugging screen. The phone must already trust this computer.';
});

async function scanWireless() {
  $('wifi-scan').disabled = true;
  const result = await invoke(window.omni.wirelessScan());
  $('wifi-scan').disabled = false;
  if (!result) return;
  wirelessCache = result.result;
  $('wifi-services').innerHTML = wirelessCache.length ? wirelessCache.map((service, index) => {
    const pairing = service.kind === 'adb-tls-pairing';
    const kind = pairing ? 'Pairing service' : service.kind === 'adb' ? 'Legacy ADB' : 'Wireless debugging';
    const action = pairing ? 'Use address' : service.connected ? 'Disconnect' : 'Connect';
    return '<div class="wifi-service"><div><strong>' + esc(service.title || service.name) + '</strong><p>' + esc(service.address) + ' · ' + kind + '</p></div>'
      + '<button type="button" class="link" data-service="' + index + '">' + action + '</button></div>';
  }).join('') : '<p>No services found. Turn on Wireless debugging, or enter an address manually.</p>';
}

$('wifi-scan').addEventListener('click', scanWireless);
$('wifi-services').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-service]');
  if (!button) return;
  const service = wirelessCache[Number(button.dataset.service)];
  if (!service) return;
  if (service.connected) {
    const result = await invoke(window.omni.disconnect(service.address));
    if (result) {
      wirelessStatus('Wi‑Fi transport disconnected.');
      await scanWireless();
    }
    return;
  }
  selectWirelessMethod(service.kind === 'adb-tls-pairing' ? 'pair' : 'connect', service.address);
  $(service.kind === 'adb-tls-pairing' ? 'wifi-code' : 'wifi-submit').focus();
});

function paired(result) {
  wirelessStatus(result.connected ? 'Phone paired and connected.' :
    'Phone paired. Use Connect with the main Wireless debugging address if it does not appear in Devices.');
  $('wifi-code').value = '';
  scanWireless();
}

$('wireless-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const pairing = $('wifi-method').value === 'pair';
  $('wifi-submit').disabled = true;
  wirelessStatus(pairing ? 'Pairing…' : 'Connecting…');
  const result = await invoke(pairing ? window.omni.pair($('wifi-address').value, $('wifi-code').value)
    : window.omni.connect($('wifi-address').value));
  $('wifi-submit').disabled = false;
  if (!result) return wirelessStatus('Connection failed. Check the address, port, and debugging screen.');
  if (pairing) paired(result.result);
  else {
    wirelessStatus('Connected over Wi‑Fi.');
    scanWireless();
  }
});

function stopQR() {
  qrOperation++;
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = undefined;
  $('qr-video').srcObject = null;
  $('qr-video').hidden = true;
  $('qr-display').hidden = true;
  $('qr-display').width = 0;
  $('qr-stop').hidden = true;
  return qrOperation;
}

function drawQR(payload) {
  const code = qrcode(0, 'M');
  code.addData(payload);
  code.make();
  const canvas = $('qr-display');
  const count = code.getModuleCount();
  const cell = 6;
  canvas.width = canvas.height = (count + 8) * cell;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#101820';
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) {
      if (code.isDark(y, x)) context.fillRect((x + 4) * cell, (y + 4) * cell, cell, cell);
    }
  }
  canvas.hidden = false;
}

async function waitForQR(payload, operation) {
  const expires = Date.now() + 90000;
  while (operation === qrOperation && Date.now() < expires) {
    const result = await invoke(window.omni.pollQR(payload));
    if (operation !== qrOperation) return;
    if (!result) {
      stopQR();
      wirelessStatus('QR pairing failed. Generate a fresh code or pair with six digits.');
      return;
    }
    if (result.result) {
      stopQR();
      paired(result.result);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 800));
  }
  if (operation === qrOperation) {
    stopQR();
    wirelessStatus('Pairing timed out. Check that the devices share a network and try a fresh QR code.');
  }
}

$('qr-create').addEventListener('click', async () => {
  const operation = stopQR();
  const result = await invoke(window.omni.newQR());
  if (!result || operation !== qrOperation) return;
  drawQR(result.result);
  $('qr-stop').hidden = false;
  wirelessStatus('On the phone, select Pair device with QR code, then scan this image.');
  await waitForQR(result.result, operation);
});

function decodeQR(source, width, height) {
  const scale = Math.min(1, 1100 / Math.max(width, height));
  qrCanvas.width = Math.max(1, Math.round(width * scale));
  qrCanvas.height = Math.max(1, Math.round(height * scale));
  const context = qrCanvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source, 0, 0, qrCanvas.width, qrCanvas.height);
  const frame = context.getImageData(0, 0, qrCanvas.width, qrCanvas.height);
  return jsQR(frame.data, frame.width, frame.height)?.data;
}

async function useScannedQR(value) {
  const operation = stopQR();
  if (!/^WIFI:T:ADB;/.test(value.trim())) {
    wirelessStatus('This image does not contain an Android debugging QR code.');
    return;
  }
  $('qr-stop').hidden = false;
  wirelessStatus('Waiting for the phone to scan the same QR in Wireless debugging.');
  await waitForQR(value.trim(), operation);
}

$('qr-camera').addEventListener('click', async () => {
  const operation = stopQR();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (operation !== qrOperation) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    cameraStream = stream;
    const video = $('qr-video');
    video.srcObject = stream;
    video.hidden = false;
    $('qr-stop').hidden = false;
    await video.play();
    wirelessStatus('Hold an Android debugging QR in front of the camera.');
    const scan = () => {
      if (operation !== qrOperation) return;
      const value = video.videoWidth && decodeQR(video, video.videoWidth, video.videoHeight);
      if (value) useScannedQR(value);
      else setTimeout(scan, 250);
    };
    scan();
  } catch (error) {
    if (operation !== qrOperation) return;
    stopQR();
    wirelessStatus('Camera unavailable. You can upload a QR image. ' + error.message);
  }
});

$('qr-upload').addEventListener('click', () => $('qr-file').click());
$('qr-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  const operation = stopQR();
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose an image smaller than 10 MB.');
    const bitmap = await createImageBitmap(file);
    const value = decodeQR(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    if (operation !== qrOperation) return;
    if (!value) throw new Error('No QR code found. Try a clearer image with the full code visible.');
    await useScannedQR(value);
  } catch (error) {
    if (operation === qrOperation) wirelessStatus(error.message);
  }
});

$('qr-stop').addEventListener('click', () => {
  stopQR();
  wirelessStatus('QR session closed.');
});
$('wireless-dialog').addEventListener('close', () => {
  stopQR();
  $('wifi-code').value = '';
  $('wifi-address').value = '';
  usbDialogGeneration++;
  wirelessStatus('');
});

let usbDialogGeneration = 0;
let usbPhonesStamp = '';
let usbDetailsStamp = '';
let usbTarget = '';
const usbRequests = new Set();

function usbTargets() {
  return state.phones.flatMap(phone => phone.connections
    .filter(route => route.kind === 'usb' && route.state === 'device')
    .map(route => ({
      id: JSON.stringify([phone.key, route.transport]),
      key: phone.key, transport: route.transport, name: nameOf(phone),
      details: (state.usbWireless || []).find(item => item.key === phone.key && item.transport === route.transport),
    })));
}

function paintUsbWireless() {
  if (!$('wireless-dialog').open) return;
  const phones = usbTargets();
  const select = $('usb-wifi-device');
  const stamp = JSON.stringify(phones.map(phone => [phone.id, phone.name]));
  if (stamp !== usbPhonesStamp) {
    usbPhonesStamp = stamp;
    select.replaceChildren(new Option(phones.length ? 'Choose USB phone' : 'No authorized USB phones', ''),
      ...phones.map(phone => new Option(phone.name, phone.id)));
  }
  const phone = phones.find(item => item.id === usbTarget);
  if (!phone && usbTarget) {
    usbTarget = '';
    $('wifi-address').value = '';
    $('wifi-code').value = '';
  }
  select.value = usbTarget;
  select.disabled = phones.length === 0;
  const info = phone?.details;
  const pending = Boolean(info?.busy || usbRequests.has(usbTarget));
  const eligible = Boolean(phone && info?.eligible !== false && info?.status !== 'unsupported');
  $('usb-wifi-refresh').disabled = !phone || pending;
  const addresses = Array.isArray(info?.ips) ? info.ips.join(', ') : '';
  const facts = [
    ['Wireless debugging ID', info?.guid],
    ['Phone network address', addresses],
    ['TLS connection port', info?.port],
    ['Connect address', info?.address],
    ['Port source', ({ 'phone-settings': 'From phone settings', companion: 'OmniCast Mobile on this phone' })[info?.addressSource]],
  ].filter(([, value]) => value);
  const factsStamp = JSON.stringify(facts);
  if (factsStamp !== usbDetailsStamp) {
    usbDetailsStamp = factsStamp;
    const list = $('usb-wifi-facts');
    list.replaceChildren();
    for (const [label, value] of facts) {
      const term = document.createElement('dt'), definition = document.createElement('dd');
      term.textContent = label;
      definition.textContent = value;
      list.append(term, definition);
    }
    list.hidden = !facts.length;
  }
  const line = pending ? 'Checking the USB phone…' : info?.message || (phone
    ? 'Refresh to read the current wireless debugging status over USB.'
    : phones.length ? 'Choose a phone to manage its Wi-Fi connection.' : 'Connect a phone by USB, unlock it, and approve USB debugging.');
  if ($('usb-wifi-state').textContent !== line) $('usb-wifi-state').textContent = line;
  $('usb-wifi-enable').hidden = !eligible || !info || info.enabled || info.status === 'checking';
  $('usb-wifi-enable').disabled = pending;
  $('usb-wifi-connect').hidden = !eligible || !info?.address || info.connected;
  $('usb-wifi-connect').disabled = pending;
  $('usb-wifi-settings').hidden = !eligible || !info;
  $('usb-wifi-settings').disabled = pending;
  const manualAddress = $('usb-wifi-manual-address');
  if (manualAddress.dataset.phone !== (phone?.id || '')) {
    manualAddress.value = '';
    manualAddress.dataset.phone = phone?.id || '';
  }
  $('usb-wifi-manual').hidden = !eligible || !info?.enabled || Boolean(info.address && info.addressSource !== 'phone-settings');
  $('usb-wifi-displayed').disabled = manualAddress.disabled = pending;
  $('usb-wifi-pair-help').hidden = !eligible || !info?.enabled || info.connected;
}

async function usbWirelessAction(action) {
  const phone = usbTargets().find(item => item.id === usbTarget);
  if (!phone || usbRequests.has(phone.id)) return;
  const generation = usbDialogGeneration;
  usbRequests.add(phone.id);
  paintUsbWireless();
  try {
    const result = await window.omni.usbWireless(phone.key, phone.transport, action,
      action === 'displayed' ? $('usb-wifi-manual-address').value : undefined);
    if (generation !== usbDialogGeneration || usbTarget !== phone.id || !$('wireless-dialog').open) return;
    if (!result.ok) return wirelessStatus(result.error || 'Could not reach the selected USB phone.');
    if (action === 'settings') {
      selectWirelessMethod('pair');
      wirelessStatus('On ' + phone.name + ', open Wireless debugging → Pair device with pairing code. Copy its pairing address and code into the form.');
      void scanWireless();
    } else if (action === 'connect' || action === 'displayed') {
      wirelessStatus(result.result?.message || 'Connection requested. Check the USB phone status above.');
    }
  } catch (error) {
    if (generation === usbDialogGeneration && phone.id === usbTarget) wirelessStatus(error.message);
  } finally {
    usbRequests.delete(phone.id);
    paintUsbWireless();
  }
}

function openUsbWireless(preferredKey) {
  const phones = usbTargets();
  usbTarget = (phones.find(phone => phone.key === preferredKey) || (phones.length === 1 ? phones[0] : null))?.id || '';
  $('wireless-dialog').showModal();
  paintUsbWireless();
  if (usbTarget) void usbWirelessAction('refresh');
  void scanWireless();
}

$('usb-wifi-device').onchange = () => {
  usbTarget = $('usb-wifi-device').value;
  $('wifi-address').value = '';
  $('wifi-code').value = '';
  wirelessStatus('');
  paintUsbWireless();
  if (usbTarget) void usbWirelessAction('refresh');
};
for (const action of ['refresh', 'enable', 'connect', 'displayed', 'settings']) {
  $('usb-wifi-' + action).onclick = () => usbWirelessAction(action);
}
document.addEventListener('omni-selection', paintUsbWireless);
