'use strict';

const defaults = {
  size: '1440', fps: '0', bitRate: '8', codec: 'h264', keyboard: 'default',
  mouse: 'default', rightClick: 'auto', wallZoomGesture: false, gamepad: false, clipboard: true, fullscreen: false,
  decoder: 'auto', keepActive: false, screenOff: false, showTouches: false,
  retry: true, fallback: true, autoWirelessOnUsb: true, wallQuality: 'balanced', wallColumns: '0', wallSync: true,
  remoteProtocol: 'rustdesk',
  callMode: 'video', callCopyToPhone: false,
};

function normalizePreferences(options = {}) {
  const value = (key, choices) => choices.includes(String(options[key])) ? String(options[key]) : defaults[key];
  const toggle = (key) => typeof options[key] === 'boolean' ? options[key] : defaults[key];
  return {
    size: value('size', ['0', '720', '1080', '1440', '1920', '2560']),
    fps: value('fps', ['0', '30', '60', '90', '120']),
    bitRate: value('bitRate', ['2', '4', '8', '12', '16', '24']),
    decoder: options.softwareDecoder === true ? 'software' : value('decoder', ['auto', 'hardware', 'software']),
    codec: value('codec', ['h264', 'h265', 'av1']),
    keyboard: value('keyboard', ['default', 'text', 'raw', 'physical']),
    mouse: value('mouse', ['default', 'touch', 'physical']),
    rightClick: value('rightClick', ['auto', 'forward', 'back', 'home', 'panels']),
    ...Object.fromEntries(Object.keys(defaults).filter((key) => typeof defaults[key] === 'boolean')
      .map((key) => [key, toggle(key)])),
    wallQuality: value('wallQuality', ['compact','balanced','detailed']),
    wallColumns: value('wallColumns', ['0','2','3','4','6','8']),
    remoteProtocol: value('remoteProtocol', ['rustdesk','rdp','vnc']),
    callMode: value('callMode', ['audio','video']),
    screenOff: !toggle('keepActive') && toggle('screenOff'),
  };
}

module.exports = { defaults, normalizePreferences };
