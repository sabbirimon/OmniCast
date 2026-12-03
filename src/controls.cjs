'use strict';

const key = (id, group, icon, label, value, standard = false) => ({
  id, group, icon, label, standard, args: ['input', 'keyevent', 'KEYCODE_' + value],
});
const setting = (id, icon, label, value, standard = false) => ({
  id, group: 'Android settings', icon, label, standard, args: ['am', 'start', '-a', value.startsWith('android.') ? value : 'android.settings.' + value],
});
const shade = (id, icon, label, value) => ({
  id, group: 'Android settings', icon, label, standard: true, args: ['cmd', 'statusbar', value],
});

const library = [
  key('back', 'Navigation', 'arrow-left', 'Back', 'BACK', true),
  key('home', 'Navigation', 'house', 'Home', 'HOME', true),
  key('recents', 'Navigation', 'gallery-horizontal-end', 'Recents', 'APP_SWITCH', true),
  { id: 'clearRecents', group: 'Navigation', icon: 'app-window-x', label: 'Close all apps', standard: true },
  key('menu', 'Navigation', 'menu', 'Menu', 'MENU'),
  key('search', 'Navigation', 'search', 'Search', 'SEARCH'),
  key('up', 'Navigation', 'arrow-up', 'Up', 'DPAD_UP'),
  key('down', 'Navigation', 'arrow-down', 'Down', 'DPAD_DOWN'),
  key('left', 'Navigation', 'chevron-left', 'Left', 'DPAD_LEFT'),
  key('right', 'Navigation', 'chevron-right', 'Right', 'DPAD_RIGHT'),
  key('select', 'Navigation', 'circle-dot', 'Select', 'DPAD_CENTER'),
  key('power', 'Power and volume', 'power', 'Power button', 'POWER', true),
  key('wake', 'Power and volume', 'sun', 'Wake', 'WAKEUP', true),
  key('sleep', 'Power and volume', 'moon', 'Sleep', 'SLEEP'),
  key('volumeDown', 'Power and volume', 'volume-1', 'Vol down', 'VOLUME_DOWN', true),
  key('volumeUp', 'Power and volume', 'volume-2', 'Vol up', 'VOLUME_UP', true),
  key('mute', 'Power and volume', 'volume-x', 'Mute speaker', 'VOLUME_MUTE', true),
  key('brightnessDown', 'Power and volume', 'sun-dim', 'Dim screen', 'BRIGHTNESS_DOWN'),
  key('brightnessUp', 'Power and volume', 'sun-medium', 'Brighten screen', 'BRIGHTNESS_UP'),
  key('playPause', 'Media', 'play', 'Play / pause', 'MEDIA_PLAY_PAUSE'),
  key('mediaStop', 'Media', 'square', 'Stop media', 'MEDIA_STOP'),
  key('previous', 'Media', 'skip-back', 'Previous track', 'MEDIA_PREVIOUS'),
  key('next', 'Media', 'skip-forward', 'Next track', 'MEDIA_NEXT'),
  key('rewind', 'Media', 'rewind', 'Rewind', 'MEDIA_REWIND'),
  key('fastForward', 'Media', 'fast-forward', 'Fast-forward', 'MEDIA_FAST_FORWARD'),
  key('enter', 'Keyboard', 'corner-down-left', 'Enter', 'ENTER'),
  key('tab', 'Keyboard', 'arrow-right-to-line', 'Tab', 'TAB'),
  key('space', 'Keyboard', 'space', 'Space', 'SPACE'),
  key('escape', 'Keyboard', 'log-out', 'Escape', 'ESCAPE'),
  key('delete', 'Keyboard', 'delete', 'Backspace', 'DEL'),
  shade('notifications', 'bell', 'Notifications', 'expand-notifications'),
  shade('quickSettings', 'sliders-horizontal', 'Quick settings', 'expand-settings'),
  setting('settings', 'settings', 'Settings', 'SETTINGS'),
  setting('wifi', 'wifi', 'Wi‑Fi settings', 'WIFI_SETTINGS'),
  setting('bluetooth', 'bluetooth', 'Bluetooth settings', 'BLUETOOTH_SETTINGS'),
  setting('network', 'network', 'Network & data', 'WIRELESS_SETTINGS'),
  setting('airplane', 'plane', 'Airplane mode settings', 'AIRPLANE_MODE_SETTINGS'),
  setting('cast', 'cast', 'Android Cast', 'CAST_SETTINGS', true),
  setting('location', 'map-pin', 'Location', 'LOCATION_SOURCE_SETTINGS', true),
  setting('accessibility', 'accessibility', 'Accessibility', 'ACCESSIBILITY_SETTINGS', true),
  setting('display', 'monitor', 'Display settings', 'DISPLAY_SETTINGS'),
  setting('sound', 'music-2', 'Sound settings', 'SOUND_SETTINGS'),
  setting('battery', 'battery-charging', 'Battery Saver', 'BATTERY_SAVER_SETTINGS'),
  setting('nfc', 'nfc', 'NFC settings', 'NFC_SETTINGS'),
  setting('keyboard', 'keyboard', 'Keyboard settings', 'INPUT_METHOD_SETTINGS'),
  setting('developer', 'code-xml', 'Developer options', 'APPLICATION_DEVELOPMENT_SETTINGS', true),
  setting('internet', 'globe', 'Internet panel', 'panel.action.INTERNET_CONNECTIVITY'),
  setting('mobileData', 'arrow-up-down', 'Mobile data and usage', 'DATA_USAGE_SETTINGS'),
  setting('hotspot', 'radio-tower', 'Hotspot and tethering', 'TETHER_SETTINGS'),
  setting('vpn', 'shield', 'VPN', 'VPN_SETTINGS'),
  setting('privacy', 'lock-keyhole', 'Privacy and permissions', 'PRIVACY_SETTINGS'),
  setting('nightLight', 'moon-star', 'Night Light', 'NIGHT_DISPLAY_SETTINGS'),
  setting('doNotDisturb', 'circle-minus', 'Do Not Disturb', 'ZEN_MODE_SETTINGS'),
  setting('storage', 'hard-drive', 'Storage', 'INTERNAL_STORAGE_SETTINGS'),
  setting('notificationsMenu', 'bell-ring', 'Notification settings', 'NOTIFICATION_SETTINGS'),
  setting('darkTheme', 'contrast', 'Dark theme and display', 'DISPLAY_SETTINGS'),
  setting('about', 'info', 'About phone', 'DEVICE_INFO_SETTINGS', true),
];

const controls = new Map(library.map(({ id, args }) => [id, args]));
const controlLibrary = library.map(({ args, ...control }) => control);

module.exports = { controls, controlLibrary };
