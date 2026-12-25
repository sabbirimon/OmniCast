'use strict';

// The one place the agent's tools turn into phone commands.
//
// Everything here is written around one measured fact about adb:
//
//   `adb shell` does not pass arguments to the phone. It joins them into a
//   single string and hands that to the phone's shell.
//
// So `adb shell input text "a; echo PWN"` runs `echo PWN` on the phone. That is
// not theoretical — it was confirmed on a real device, and it works for
// semicolons, backticks, $( ), pipes and &&. Text typed by an agent, or read
// off a phone screen and fed back in, would be a command.
//
// So no value that can carry arbitrary text is ever placed in adb's arguments.
// Such a value goes into the standard input of a fixed script instead, encoded
// as base64, which is made only of characters the shell cannot act on. The
// script is the same every time; only the payload changes.
//
// Coordinates and key numbers are integers and are safe as arguments, and they
// are checked to be integers before they get here.

const { spawn } = require('node:child_process');
const { touchPacket } = require('./touch-packet.cjs');
const { textPacket } = require('./control-protocol.cjs');

// Android's own key names, for the keys an agent is allowed to press. A name
// that is not in this table is refused rather than turned into a number.
const KEYEVENTS = {
  KEYCODE_HOME: 3, KEYCODE_BACK: 4, KEYCODE_ENTER: 66, KEYCODE_SEARCH: 84,
  KEYCODE_MENU: 82, KEYCODE_POWER: 26, KEYCODE_VOLUME_UP: 24, KEYCODE_VOLUME_DOWN: 25,
  KEYCODE_APP_SWITCH: 187, KEYCODE_DEL: 67, KEYCODE_TAB: 61, KEYCODE_ESCAPE: 111,
  KEYCODE_DPAD_UP: 19, KEYCODE_DPAD_DOWN: 20, KEYCODE_DPAD_LEFT: 21, KEYCODE_DPAD_RIGHT: 22,
  KEYCODE_NOTIFICATION: 83, KEYCODE_CAMERA: 27,
};

// Reading the screen walks the whole tree and takes about two seconds on a real
// phone, so this is generous rather than tight.
const DUMP_TIMEOUT = 15_000;
const SHOT_TIMEOUT = 15_000;
const COMMAND_TIMEOUT = 12_000;
const MAX_OUTPUT = 8 * 1024 * 1024;

function createAgentBridge({ adb, relayFor, listDevices, screenSize, log = () => {} }) {
  if (!adb) throw new Error('The bridge needs the adb executable.');

  // Runs one adb command. `args` must contain no value that could carry
  // arbitrary text; anything that can goes in `input`.
  function exec(args, { timeout = COMMAND_TIMEOUT, encoding = 'utf8', input = null } = {}) {
    return new Promise((resolve, reject) => {
      const child = spawn(adb, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      const chunks = [];
      let size = 0;
      let stderr = '';
      let settled = false;
      const finish = (fn, value) => { if (!settled) { settled = true; clearTimeout(timer); fn(value); } };
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(reject, new Error('The phone did not answer in time.'));
      }, timeout);
      child.stdout.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_OUTPUT) {
          child.kill('SIGKILL');
          finish(reject, new Error('The phone sent more than this tool can hold.'));
          return;
        }
        chunks.push(chunk);
      });
      child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-2000); });
      child.stdin.on('error', () => {});
      child.once('error', error => finish(reject, error));
      child.once('close', code => {
        if (code !== 0) { finish(reject, new Error(stderr.trim().slice(-300) || `adb exited with code ${code}.`)); return; }
        const out = Buffer.concat(chunks);
        finish(resolve, encoding === 'buffer' ? out : out.toString(encoding));
      });
      if (input === null) child.stdin.end();
      else child.stdin.end(input);
    });
  }

  const forDevice = device => (device.serial ? ['-s', device.serial] : []);

  // The mirror's control socket, when a mirror is running for this phone.
  //
  // The relay is a framed socket to the native client, not a stream: it takes
  // a finished scrcpy control packet through sendControl and says whether the
  // client is there through `connected`. Anything sent before the client
  // arrives is queued, and sendControl answers false when it cannot hold more.
  const relay = device => {
    try {
      const link = relayFor ? relayFor(device) : null;
      return link && link.connected ? link : null;
    } catch { return null; }
  };

  // A whole number, or nothing goes to the phone.
  //
  // Number(null) is 0 and Number('') is 0 and Number(true) is 1, so a caller
  // that forgot a value would otherwise get a real tap at the top corner. Only
  // something that is already a number is accepted.
  function whole(value, name) {
    if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error(`${name} must be a whole number.`);
    return value;
  }

  // The only shape a package name may take, checked again here because the
  // caller is not obliged to honour a schema.
  const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

  return {
    listDevices,
    screenSize,

    // A picture of the screen, taken over exec-out so nothing is written on the
    // phone, and returned as base64 for an MCP image block.
    async screenshot(device) {
      const png = await exec([...forDevice(device), 'exec-out', 'screencap', '-p'], { timeout: SHOT_TIMEOUT, encoding: 'buffer' });
      // screencap reports failure by writing nothing, which is not an exit code.
      if (!png || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
        throw new Error('The phone did not return a picture. Its screen may be off.');
      }
      return { base64: png.toString('base64'), mimeType: 'image/png', bytes: png.length };
    },

    // The accessibility tree, straight off the phone with no temp file.
    //
    // uiautomator writes a progress line before the XML, so the XML is taken
    // from its first tag rather than by trusting the stream it landed on.
    async uiTree(device) {
      const raw = await exec([...forDevice(device), 'exec-out', 'uiautomator', 'dump', '/dev/tty'], { timeout: DUMP_TIMEOUT });
      const start = raw.indexOf('<?xml');
      const from = start >= 0 ? start : raw.indexOf('<hierarchy');
      if (from < 0) throw new Error('The phone did not describe its screen. It may be showing a secure screen, or the screen may be off.');
      const xml = raw.slice(from);
      if (!xml.includes('</hierarchy>')) throw new Error('The phone sent only part of its screen description. Try again.');
      return xml;
    },

    // A touch is a press, a hold, and a release. That is what makes a long
    // press a long press rather than a second tap.
    async tap(device, x, y, holdMs = 90) {
      const px = whole(x, 'x');
      const py = whole(y, 'y');
      const link = relay(device);
      if (link) {
        try {
          const size = await screenSize(device);
          // The protocol wants a share of the screen, not pixels.
          const shareX = px / size.width;
          const shareY = py / size.height;
          // A press that is not accepted would leave the finger down for ever,
          // so a refusal falls through to adb rather than being ignored.
          if (!link.sendControl(touchPacket('down', shareX, shareY, size.width, size.height))) throw new Error('the mirror refused the press');
          await new Promise(resolve => setTimeout(resolve, holdMs));
          link.sendControl(touchPacket('up', shareX, shareY, size.width, size.height));
          log(`tap via relay ${px},${py}`);
          return { via: 'relay' };
        } catch (error) {
          // A mirror that has just died must not lose the tap, so adb takes over.
          log(`relay tap failed, using adb instead: ${error.message}`);
        }
      }
      await exec([...forDevice(device), 'shell', 'input', 'tap', String(px), String(py)]);
      return { via: 'adb' };
    },

    async swipe(device, x1, y1, x2, y2, ms = 350) {
      const values = [whole(x1, 'x1'), whole(y1, 'y1'), whole(x2, 'x2'), whole(y2, 'y2'), whole(ms, 'ms')];
      const link = relay(device);
      if (link) {
        try {
          const size = await screenSize(device);
          const steps = Math.max(2, Math.min(24, Math.round(ms / 16)));
          if (!link.sendControl(touchPacket('down', values[0] / size.width, values[1] / size.height, size.width, size.height))) throw new Error('the mirror refused the press');
          for (let step = 1; step < steps; step += 1) {
            const share = step / steps;
            link.sendControl(touchPacket('move',
              (values[0] + (values[2] - values[0]) * share) / size.width,
              (values[1] + (values[3] - values[1]) * share) / size.height,
              size.width, size.height));
            await new Promise(resolve => setTimeout(resolve, ms / steps));
          }
          link.sendControl(touchPacket('up', values[2] / size.width, values[3] / size.height, size.width, size.height));
          log(`swipe via relay ${values.slice(0, 4).join(',')}`);
          return { via: 'relay' };
        } catch (error) { log(`relay swipe failed, using adb instead: ${error.message}`); }
      }
      await exec([...forDevice(device), 'shell', 'input', 'swipe', ...values.map(String)]);
      return { via: 'adb' };
    },

    // Text is the one thing that is always arbitrary, so it never reaches adb's
    // arguments. It goes in the standard input of a fixed script, base64
    // encoded, and the phone decodes it into a quoted variable.
    //
    // `input text` treats %s as a space, so the space is encoded on this side
    // and the phone is given the exact characters.
    async type(device, text) {
      const value = String(text);
      if (!value) throw new Error('There is nothing to type.');
      const link = relay(device);
      if (link) {
        try {
          if (!link.sendControl(textPacket(value))) throw new Error('the mirror refused the text');
          log('text via relay');
          return { via: 'relay' };
        } catch (error) { log(`relay text failed, using adb instead: ${error.message}`); }
      }
      // adb's input text has no way to send a newline, so a newline is a space.
      const prepared = value.replace(/\r?\n/g, ' ').replace(/ /g, '%s');
      const payload = Buffer.from(prepared, 'utf8').toString('base64');
      // Only the payload varies, and base64 is A-Za-z0-9+/= — nothing the
      // shell can act on. The script itself is constant.
      const script = `t=$(printf %s ${payload} | base64 -d)\ninput text "$t"\n`;
      await exec([...forDevice(device), 'shell', 'sh'], { input: script });
      return { via: 'adb' };
    },

    async key(device, code) {
      const number = KEYEVENTS[code];
      if (number === undefined) throw new Error(`This build does not know the key ${code}.`);
      await exec([...forDevice(device), 'shell', 'input', 'keyevent', String(number)]);
      return { via: 'adb' };
    },

    // Opening an app uses the launcher intent, which is what tapping its icon
    // does. The package is checked against a strict pattern here as well as in
    // the tool, because a caller is not obliged to honour a schema.
    async openApp(device, packageName) {
      const name = String(packageName || '');
      if (!PACKAGE.test(name)) throw new Error('That is not a package name.');
      await exec([...forDevice(device), 'shell', 'monkey', '-p', name, '-c', 'android.intent.category.LAUNCHER', '1']);
      return { via: 'adb' };
    },
  };
}

module.exports = { createAgentBridge, KEYEVENTS };
