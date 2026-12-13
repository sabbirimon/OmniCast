'use strict';

// The advanced scrcpy flags.
//
// OmniCast drives the native scrcpy client, and that client understands a
// large set of command-line options. Most of them are of no use to a person
// who only wants to see their phone, but a few are the options that other
// mirroring tools expose and OmniCast did not.
//
// This table holds the flags that are offered in the Advanced section of the
// settings. Each one says how it is written on the command line and what it
// does, so the page can build the form from the table and the settings can
// be tested without a browser.
//
// The flags are the ones of third_party/scrcpy/app/src/cli.c. A flag that
// is not in that file does not belong here, because the client refuses to
// start when it is given an option it does not know.

// A flag that is either on or off.
//
// The flag is written as "--name" when it is on. A flag that is off is not
// written at all.
const TOGGLES = [
  { id: 'freeWindowSize', flag: 'no-window-aspect-ratio-lock', label: 'Resize window freely',
    help: 'Allow the mirror window to use a different aspect ratio from the device.' },
  {
    id: 'alwaysOnTop',
    flag: 'always-on-top',
    label: 'Always on top',
    help: 'Keeps the mirror window above the other windows.',
  },
  {
    id: 'windowBorderless',
    flag: 'window-borderless',
    label: 'Borderless window',
    help: 'Shows the mirror in a window with no frame.',
  },
  {
    id: 'noMipmaps',
    flag: 'no-mipmaps',
    label: 'No mipmaps',
    help: 'Turns off mipmapping, which makes a scaled picture sharper.',
  },
  {
    id: 'printFps',
    flag: 'print-fps',
    label: 'Print the frame rate',
    help: 'Prints the frame rate of the mirror to the log.',
  },
  {
    id: 'powerOffOnClose',
    flag: 'power-off-on-close',
    label: 'Power off on close',
    help: 'Turns the phone screen off when the mirror is closed.',
  },
  {
    id: 'noPowerOn',
    flag: 'no-power-on',
    label: 'Do not wake the phone',
    help: 'Starts the mirror without waking the phone.',
  },
  {
    id: 'disableScreensaver',
    flag: 'disable-screensaver',
    label: 'Disable the screensaver',
    help: 'Keeps the computer screensaver from starting while the mirror runs.',
  },
  {
    id: 'noKeyRepeat',
    flag: 'no-key-repeat',
    label: 'No key repeat',
    help: 'Stops a held key from repeating itself.',
  },
  {
    id: 'legacyPaste',
    flag: 'legacy-paste',
    label: 'Legacy paste',
    help: 'Pastes with a key press instead of setting the clipboard.',
  },
];

// A flag that takes a value.
//
// The choices are the values the client accepts. A value that is not in the
// list is refused, so the page can offer a picker instead of a free field.
const CHOICES = [
  {
    id: 'renderFit', flag: 'render-fit', label: 'Mirror picture fit',
    help: 'Fit keeps the phone proportions. Actual pixels skips scaling. Stretch fills the window.',
    choices: [{ value: '', label: 'Automatic' }, { value: 'letterbox', label: 'Fit with borders' },
      { value: 'unscaled', label: 'Actual pixels' }, { value: 'stretched', label: 'Stretch to fill' }],
  },
  {
    id: 'videoBuffer', flag: 'video-buffer', label: 'Video playback buffer',
    help: 'Add playback delay to smooth uneven frame delivery over Wi-Fi. Choose Default for interactive control.',
    choices: [{ value: '', label: 'Default' }, ...[50, 100, 200].map(ms => ({ value: String(ms), label: ms + ' ms' }))],
  },
  {
    id: 'audioBuffer', flag: 'audio-buffer', label: 'Audio playback buffer',
    help: 'Increase the buffer if sound breaks up. Larger values delay playback.',
    choices: [{ value: '', label: 'Default' }, ...[40, 100, 200].map(ms => ({ value: String(ms), label: ms + ' ms' }))],
  },
  {
    id: 'captureOrientation', flag: 'capture-orientation', label: 'Capture orientation',
    help: 'Follow phone rotation or lock the captured picture for a recording or stream.',
    choices: [
      { value: '', label: 'Follow phone' }, { value: '@', label: 'Lock starting orientation' },
      ...[0, 90, 180, 270].map(angle => ({ value: '@' + angle, label: 'Lock at ' + angle + '°' })),
    ],
  },
  {
    id: 'renderDriver',
    flag: 'render-driver',
    label: 'Render driver',
    // The value is handed to SDL, which knows a fixed set of render drivers:
    // opengl, opengles2, metal, software and vulkan. There is no CUDA render
    // driver, because CUDA is a compute API and cannot put a picture on a
    // screen. On an NVIDIA card the display path is Vulkan or OpenGL, so
    // Vulkan is the one to pick there.
    help: 'The graphics renderer the mirror uses. On an NVIDIA card on Linux '
      + 'or Windows, Vulkan is usually the fastest. Metal is the macOS path, '
      + 'and Software is a last resort for a machine with no usable GPU.',
    choices: [
      { value: '', label: 'Automatic' },
      { value: 'opengl', label: 'OpenGL' },
      { value: 'opengles2', label: 'OpenGL ES 2.0' },
      { value: 'vulkan', label: 'Vulkan' },
      { value: 'metal', label: 'Metal' },
      { value: 'software', label: 'Software' },
    ],
  },
  {
    id: 'shortcutMod',
    flag: 'shortcut-mod',
    label: 'Shortcut modifier',
    help: 'The modifier that lifts the mouse for the mirror shortcuts.',
    choices: [
      { value: '', label: 'Default' },
      { value: 'lalt', label: 'Left Alt' },
      { value: 'ralt', label: 'Right Alt' },
      { value: 'lctrl', label: 'Left Ctrl' },
      { value: 'rctrl', label: 'Right Ctrl' },
      { value: 'lsuper', label: 'Left Super' },
      { value: 'rsuper', label: 'Right Super' },
    ],
  },
  {
    id: 'videoCodecOptions',
    flag: 'video-codec-options',
    label: 'Video codec options',
    help: 'Extra options for the device encoder, such as bitrate-mode=cbr.',
    free: true,
  },
  {
    id: 'crop',
    flag: 'crop',
    label: 'Crop',
    help: 'Crops the video, written as width:height:x:y.',
    free: true,
  },
  {
    id: 'windowX',
    flag: 'window-x',
    label: 'Window position',
    help: 'Where the mirror window opens on the screen.',
    free: true,
  },
  {
    id: 'windowY',
    flag: 'window-y',
    label: 'Window position',
    help: 'Where the mirror window opens on the screen.',
    free: true,
  },
  {
    id: 'windowWidth',
    flag: 'window-width',
    label: 'Window size',
    help: 'How wide the mirror window opens, in the pixels of the screen.',
    free: true,
  },
  {
    id: 'windowHeight',
    flag: 'window-height',
    label: 'Window size',
    help: 'How high the mirror window opens, in the pixels of the screen.',
    free: true,
  },
  {
    id: 'timeLimit',
    flag: 'time-limit',
    label: 'Time limit',
    help: 'Stops the mirror after this many seconds.',
    free: true,
  },
  {
    id: 'audioBitRate',
    flag: 'audio-bit-rate',
    label: 'Audio bit rate',
    help: 'The bit rate of the sound, in bits per second.',
    free: true,
  },
  {
    id: 'audioCodec',
    flag: 'audio-codec',
    label: 'Audio codec',
    help: 'The codec the sound is encoded with.',
    choices: [
      { value: '', label: 'Default' },
      { value: 'opus', label: 'Opus' },
      { value: 'aac', label: 'AAC' },
      { value: 'flac', label: 'FLAC' },
      { value: 'raw', label: 'Raw' },
    ],
  },
  {
    id: 'vdName',
    flag: 'vd-name',
    label: 'Virtual display name',
    help: 'The name of the virtual display the mirror creates, which is what '
      + 'the phone shows in its display settings. It is only used when a new '
      + 'display is created, and the name may not hold a space.',
    free: true,
  },
  {
    id: 'cameraId',
    flag: 'camera-id',
    label: 'Camera id',
    help: 'Which camera of the phone the mirror shows.',
    free: true,
  },
  {
    id: 'cameraSize',
    flag: 'camera-size',
    label: 'Camera size',
    help: 'The capture size of the camera, written as widthxheight.',
    free: true,
  },
  {
    id: 'cameraFacing',
    flag: 'camera-facing',
    label: 'Camera facing',
    help: 'Which way the camera of the phone looks.',
    choices: [
      { value: '', label: 'Default' },
      { value: 'front', label: 'Front' },
      { value: 'back', label: 'Back' },
      { value: 'external', label: 'External' },
    ],
  },
];

// Every flag of the table, the toggles and the choices.
const FLAGS = [...TOGGLES, ...CHOICES];

// The values a free field may hold.
//
// A value is a number, or a short piece of text with no spaces. The longer
// values are the ones the client reads as a list, and they are checked
// against a pattern so a broken value never reaches the command line.
const NUMBER = /^\d{1,6}$/;
const TEXT = /^[A-Za-z0-9_:.,=+@\-]{1,120}$/;

// What a free field of a flag accepts.
const PATTERNS = {
  videoCodecOptions: TEXT,
  crop: TEXT,
  windowX: NUMBER,
  windowY: NUMBER,
  windowWidth: NUMBER,
  windowHeight: NUMBER,
  timeLimit: NUMBER,
  audioBitRate: TEXT,
  vdName: TEXT,
  cameraId: NUMBER,
  cameraSize: /^\d{1,5}x\d{1,5}$/,
};

// The default flags: nothing is on and nothing has a value.
function defaults() {
  const table = {};
  for (const flag of FLAGS) table[flag.id] = flag.free ? '' : false;
  return table;
}

// Read the flags the user has chosen.
//
// An unknown flag is dropped, so a preferences file that was written by a
// later version of the app does not put an option the client does not know
// on the command line.
function normalizeAdvancedFlags(options = {}) {
  const source = options && typeof options === 'object' ? options : {};
  const table = {};
  for (const flag of FLAGS) {
    const given = source[flag.id];
    if (flag.free) {
      // A free field holds a string, and only a value the pattern accepts.
      const value = typeof given === 'string' ? given.trim() : '';
      table[flag.id] = PATTERNS[flag.id] && value && !PATTERNS[flag.id].test(value) ? '' : value;
      continue;
    }
    if (flag.choices) {
      const value = typeof given === 'string' ? given.trim() : '';
      table[flag.id] = flag.choices.some(choice => choice.value === value) ? value : '';
      continue;
    }
    table[flag.id] = given === true;
  }
  return table;
}

// The command-line options the chosen flags become.
//
// A flag that is off is left out, and a flag with no value is left out, so
// the client keeps its own default.
function advancedFlagArgs(options = {}) {
  const chosen = normalizeAdvancedFlags(options);
  const args = [];
  for (const flag of FLAGS) {
    const value = chosen[flag.id];
    if (flag.choices || flag.free) {
      if (!value) continue;
      args.push('--' + flag.flag + '=' + value);
      continue;
    }
    if (value) args.push('--' + flag.flag);
  }
  return args;
}

module.exports = {
  CHOICES,
  FLAGS,
  TOGGLES,
  advancedFlagArgs,
  defaults,
  normalizeAdvancedFlags,
};
