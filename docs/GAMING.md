# Gaming controls plan

OmniCast controls a physical Android phone. Android still runs and renders the game.

## Available in the desktop preview

Use **Settings → Use gaming defaults**, then **Save settings** and start **Mirror & Control**. This enables physical keyboard and mouse emulation through UHID, gamepad forwarding, and keep awake. Start with USB, a 60 fps cap, and H.264. Settings also offers 90 or 120 fps and other encoders when the phone supports them. Select software decoding if a driver or graphics device has trouble with hardware decoding. The mirror's pointer-capture shortcut releases the mouse back to the computer.

Games that already accept Android keyboard, mouse, or gamepad input can use these devices directly. Frame rate depends on the game, phone display, encoder, and computer decoder.

**Group control → Keyboard tap shortcuts** supports placing letter and digit bindings on a lead screenshot. One focused keypress sends a tap to each selected phone. This mode is suited to discrete taps. Sustained game input and directional-pad handling are part of the work below.

## Per-game profiles and touch mapping

The **Game control** page holds a profile per Android package. A profile carries
the gamepad mode, the mapping from the controller buttons to the screen, and
the macros. It follows the game rather than the phone, so the same profile
works on two phones.

**The mapping editor** says what each controller button does on the phone
screen instead of reaching the game:

| The button does | What the editor does |
| --- | --- |
| **Tap the screen** | Places the tap on a picture of the screen. The position is a share of the screen, so the same mapping fits any size. |
| **Swipe the screen** | Two taps on the picture: the start and the end. The duration is set in the editor. |
| **Send a key** | Sends one of the Android keys a game reads — back, home, menu, enter, the d-pad, the face buttons. |
| **Play a macro** | Plays a recorded macro. |

**The macro recorder** remembers a series of taps and keys in order, with the
time between them, and a macro is bound to a button as its steps.

**Where the mapping is applied.** The mirror applies it, not the desktop. In
the UHID mode the controller is presented to the phone as a real USB HID
gamepad, so the button is consumed by Android and never comes back to the
desktop — the mapping has to happen in the client, on the way in. The client
reads the table once at startup, so the profile of the game that is running
decides the table.

The export of a profile is versioned and carries no device serials or
authentication data.

## Rumble, more than one pad, and the UHID permission probe

Three things were missing from the gamepad mode. They are in the native
client now.

**The rumble.** The gamepad report descriptor declares a force feedback
output report, so a game that asks for a rumble gets one: the phone sends
the report back, and the client plays it on the physical controller. The
report carries four magnitudes — the strong motor, the weak motor and the
two triggers. The client announces `gamepad-rumble-v1`.

**More than one pad.** Each pad gets its own report descriptor with its own
report ids, and its own product id. Without that, Android merges the pads
into one input device and the rumble of one is played on another.

**The permission probe.** `/dev/uhid` is opened on the phone, so the phone is
the side that can answer. The server opens it once, when the control
connection starts, and reports whether it may: the answer travels as a
device message and the desktop host receives it over the same relay. When the
answer is no, the mirror says so plainly — *"This phone does not allow a USB
gamepad, so the controller is not forwarded to it"* — and the rest of the
mirror keeps working. The client announces `uhid-permission-v1`.

The probe needs Android 6 or newer, because the UHID device was added in
that release.

### Still to come

1. **Hold-to-press and directional pad mappings.** The editor does taps, swipes, keys and macros; a press that stays down and an analogue direction are not there yet.
2. **Pointer-look and controller-to-touch.** They wait until the d-pad and multi-touch support is stable. Keyboard capture stays explicit and the system shortcuts stay reachable.
3. **Hardware checks.** The mapping has to be measured against games that use native HID and games that only accept touch, with the input latency measured separately from the encoder output delay over USB and Wi-Fi. A disconnect, a focus loss and an app switch have to release every pressed key and every touch pointer.

This plan covers input mapping. It does not add an Android emulator or install games.

Mapped letter and digit shortcuts also work when a live wall tile has focus. The tile uses the lead phone’s normalized target positions. **Sync touch to group** selects whether the mapped tap goes to the tile or the group.
