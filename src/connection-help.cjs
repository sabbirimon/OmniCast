'use strict';

/**
 * The connection problems of OmniCast, and what can be done about them.
 *
 * A phone that does not connect is the most common thing that goes wrong,
 * and almost every one of these has a fix the user can apply. The problem
 * used to arrive as a popup that said only what failed. That told the user
 * they were unlucky, not what to do.
 *
 * So a connection problem is written to the Logs page with two parts:
 *
 *   - the problem, in the words the phone or the app used.
 *   - the solution, in the words of someone who has fixed this before.
 *
 * The solution is chosen from the shape of the problem. The states Android
 * reports are the ones that matter most, because they are what the phone
 * itself says about the connection, and they each have one clear answer.
 */

/**
 * The state of a connection as Android reports it.
 *
 * These are the states in `adb devices`. The ones that mean the phone is
 * there and usable are "device". The rest are the ways a connection can go
 * wrong, and each one has its own answer.
 */
const CONNECTION_STATES = {
  unauthorized: {
    title: 'The phone is waiting for permission',
    solution: 'Unlock the phone and tap "Allow USB debugging" in the dialog it shows. '
      + 'Tick "Always allow from this computer" so it does not ask again.',
  },
  authorizing: {
    title: 'The phone is confirming the connection',
    solution: 'Wait a moment. If nothing happens, unlock the phone and accept the debugging prompt.',
  },
  connecting: {
    title: 'The phone is still connecting',
    solution: 'The phone is slow to answer. If it stays like this, unplug the cable and plug it back in.',
  },
  offline: {
    title: 'The phone is connected but not answering',
    solution: 'Unplug the cable and plug it back in. On a phone that is charging slowly, '
      + 'try a different port, because the phone may be taking the power instead of the data.',
  },
  recovery: {
    title: 'The phone is in recovery mode',
    solution: 'The phone is showing its recovery menu, so it cannot be mirrored. '
      + 'Choose "Reboot system now" on the phone, or hold Power and Volume Down until it restarts.',
  },
  sideload: {
    title: 'The phone is in sideload mode',
    solution: 'The phone is waiting for a package to be installed. Press Back on the phone, '
      + 'or hold Power and Volume Up to leave the sideload screen.',
  },
  bootloader: {
    title: 'The phone is in bootloader mode',
    solution: 'The phone is showing its bootloader, so it cannot be mirrored. '
      + 'Hold Power and Volume Down until it restarts normally.',
  },
  no: {
    title: 'The phone is not there any more',
    solution: 'Reconnect the cable, or turn the phone screen off and on. '
      + 'A phone that is asleep over USB is often seen as missing.',
  },
};

/**
 * The solution for a connection that was refused at the network level.
 *
 * These are the failures of the wireless path, and they all come down to
 * the phone and the computer not being able to reach each other.
 */
const WIRELESS_HINTS = [
  {
    match: /connection refused/i,
    solution: 'The phone refused the connection. The pair on the phone is over: pair the phone '
      + 'again from Wireless manager, and make sure the phone is on the same network as this computer.',
  },
  {
    match: /timed? ?out|timeout/i,
    solution: 'The phone did not answer in time. Move the phone and this computer onto the same '
      + 'network, and check that the router does not keep the two apart.',
  },
  {
    match: /host is unknown|could not resolve|name or service not known/i,
    solution: 'The address of the phone could not be found. The phone may have a new address: '
      + 'open Wireless manager and pair it again.',
  },
  {
    match: /network is unreachable|no route to host/i,
    solution: 'The two devices cannot reach each other. Put them on the same network, and check '
      + 'that the computer is not blocking the local network.',
  },
];

/**
 * The solution for a problem that happened over USB.
 */
const USB_HINTS = [
  {
    match: /no devices\/emulators found|device .* not found|device '[\w:.-]+' not found/i,
    solution: 'The phone was not found. Try another USB port and another cable: a charge-only '
      + 'cable carries no data. On the phone, choose the file mode that is not "Charging only".',
  },
  {
    match: /device offline/i,
    solution: 'The phone is connected but not answering. Unplug the cable and plug it back in. '
      + 'If it stays like that, restart the phone.',
  },
  {
    match: /adb server|adb: .*cannot connect|failed to start daemon|cannot bind|address already in use/i,
    solution: 'The ADB service could not start, usually because another program is using it. '
      + 'Close the other program, or restart this app.',
  },
  {
    match: /protocol fault|closed|broken pipe/i,
    solution: 'The connection to the phone broke. Plug the cable in again, and try another port '
      + 'if it breaks again.',
  },
];

/**
 * The answer to a connection problem.
 *
 * The state is the strongest hint, because Android states the problem
 * itself. When there is no state, the text of the error is used, and when
 * that says nothing either, a general answer is given.
 *
 * The result is the problem in the words of the app, the solution to try,
 * and the kind of the problem: a warning for something the user can fix, an
 * error for something that broke.
 */
function connectionHelp(problem, state = '') {
  const text = String(problem || '').trim();
  const known = CONNECTION_STATES[String(state || '').trim().toLowerCase()];
  if (known) {
    return { title: known.title, solution: known.solution, kind: 'caution', state: String(state) };
  }

  // The text of the error is the next best thing. The wireless hints are
  // looked at first, because they are the ones that talk about the network
  // rather than about the cable.
  const hints = [...WIRELESS_HINTS, ...USB_HINTS];
  for (const hint of hints) {
    if (hint.match.test(text)) {
      return { title: 'The connection to the phone failed', solution: hint.solution, kind: 'caution' };
    }
  }

  if (!text) {
    return {
      title: 'The phone is not connected',
      solution: 'Check that the cable is plugged into the phone and into this computer, that the '
        + 'phone is unlocked, and that USB debugging is turned on in the developer options.',
      kind: 'caution',
    };
  }

  return {
    title: 'The connection to the phone failed',
    solution: 'Reconnect the phone. If it fails again, unplug the cable and plug it back in, '
      + 'and check that USB debugging is turned on in the developer options.',
    kind: 'error',
    detail: text,
  };
}

/**
 * Whether a message is about the connection to the phone.
 *
 * The Logs page holds two kinds of problem: the bugs in the app, and the
 * troubles of the connection. The second kind gets a solution, so the two
 * are told apart here.
 */
function isConnectionProblem(message) {
  const text = String(message || '');
  if (!text) return false;
  return /connect|connection|disconnect|device .*not found|unauthori[sz]ed|offline|adb|usb|wireless|pair|cable/i
    .test(text);
}

module.exports = {
  CONNECTION_STATES,
  connectionHelp,
  isConnectionProblem,
};
