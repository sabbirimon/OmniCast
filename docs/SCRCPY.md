# OmniCast Mirror architecture and credits

OmniCast Mirror uses scrcpy 5.1 and its matching Android server. The [pinned upstream source](../third_party/scrcpy) is commit 3d624f8bab1295f3e8afc104296024128f62189a. Release packaging verifies the upstream archives with SHA-256 and gives the mirror its OmniCast executable name and icon. On macOS, the separate mirror window runs from the branded helper app. The [native source build](../scripts/build-mirror-engine.sh) applies the [OmniCast patch](../scripts/omnicast-mirror.patch) for native group gestures, the process identity, and prompt diagnostics. The launcher also selects physical input on Xiaomi devices that reject standard input and expose UHID.

| Upstream path | What it does | OmniCast integration |
| --- | --- | --- |
| app/src/cli.c | Validates option combinations, maps input modes, and selects hardware decoders | Exposes supported flags through Settings and Advanced capture. Flex and V4L2 combinations are validated before launch. |
| app/src/server.c and app/src/adb/adb_tunnel.c | Uses a per-session socket name, pushes and starts the matching server through ADB, and prefers reverse before falling back to forward | One process per selected transport. OmniCast passes a unique loopback port and uses forward mode for its traffic meter. USB and Wi-Fi for the same device can coexist if Android supports both encoders. |
| server/src/main/java/com/genymobile/scrcpy/Server.java | Checks the client/server version and starts the selected video, audio, and control workers | Omits control for View only and video for audio-only recordings. The Android companion uses a separate client protocol and matching server, so updating the desktop engine does not update the APK protocol. |
| server/src/main/java/com/genymobile/scrcpy/video/SurfaceEncoder.java and NewDisplayCapture.java | Encodes Android surfaces with MediaCodec and manages resize events for virtual displays | Supports H.264, HEVC, AV1, size, frame rate, bitrate, phone camera, and fixed or flex virtual displays. Android decides the available encoder and resolutions. |
| app/src/demuxer.c, decoder.c, and recorder.c | Parses multiplexed frame metadata, negotiates codec changes, and sends packets to decoder or muxer | Uses upstream MP4/M4A recording for each source. The desktop merges separate media and mic recordings with FFmpeg when requested. Hardware decoding affects live playback and can be disabled in Settings. |
| server/src/main/java/com/genymobile/scrcpy/control/Controller.java and app/src/control_msg.c | Serializes display-aware control events, sends clipboard events and UHID reports, and uses Android user activity to prevent idle sleep | Uses scrcpy for input during mirroring. Phone controls and the shell operate on the selected ADB transport independently. Keep awake uses scrcpy's activity signaling for the active screen mirror. |
| app/src/usb/ | Implements Android Open Accessory HID input with libusb | Starts a distinct USB keyboard/mouse/gamepad session for recovery, including when ADB debugging is off. |
| app/src/v4l2_sink.c | Feeds decoded frames into a local V4L2 loopback device | Input in Advanced capture on Linux. The loopback module and device must already exist on the Linux host. |

## The OmniCast native modules

The patch adds eight modules under `app/src/`. They are the native half of the
streaming and of the control relay, and they are the only files the patch adds
to the upstream tree.

| Module | What it does |
| --- | --- |
| `omnicast_stream.c` | The live streamer. It takes a second `AVFormatContext` fed from the same packets the recorder receives, and writes them to the RTMP or WHIP destination. |
| `omnicast_encoder.c` | The re-encode path. It decodes, optionally scales, and encodes with the hardware encoder of the system. It is only used when the destination cannot carry the phone's codec. |
| `omnicast_relay.c` | The control relay. It carries the input events between the desktop and the phone without going through ADB. |
| `omnicast_keyboard.c` | The virtual keyboard. It turns the key table of OmniCast into Android key events, with latched modifiers. |
| `omnicast_keymap.c` | The key table itself: the mapping between the OmniCast key ids and the Android key codes. |
| `omnicast_stream.h`, `omnicast_encoder.h`, `omnicast_relay.h`, `omnicast_keyboard.h`, `omnicast_keymap.h` | The headers of the modules above. |

The packet source that feeds the decoder, the recorder and the streamer was
widened from two sinks to three, so a stream does not take the packets away
from the recording.

`libswscale` is an **optional** dependency of the build. Upstream scrcpy does
not use it, and the bundled static FFmpeg does not ship it, so the scaler is
compiled in only when the library is found. Without it, the re-encoder keeps
the resolution and the pixel format of the device stream, and logs a warning
that says so.

## The patch is the source of truth

`scripts/omnicast-mirror.patch` carries every change to the upstream tree: 48
files, every one of them either a modified upstream file or a new OmniCast
module. It is the only place the native changes live.

- `scripts/format-mirror-patch.sh` regenerates it from a modified tree, and
  checks that the result applies cleanly to the pinned revision before it
  replaces the one in the repository.
- `scripts/build-mirror-engine.sh` unpacks the pinned revision and applies the
  patch, so the engine build and the packaged binary always agree.
- `test/mirror-patch.cjs` checks that the patch still applies, that it carries
  every OmniCast module, that the modules are in the build, and that the
  client announces `relay-v1` and `stream-v1`.

## The gamepad mode

The native client presents the physical controller to Android as a USB HID
gamepad. Three things were added to it.

**The rumble.** The gamepad report descriptor declares a force feedback
output report on the Physical Interface Device usage page, so a game that
asks for a rumble gets one: the phone sends the report back as a device
message and the client plays it on the physical pad with `SDL_RumbleGamepad`.
The report carries four magnitudes — the strong motor, the weak motor and the
two triggers. Because the descriptor now declares a report id, the input
report carries one too, and the triggers moved from 16 bits to 8 so that the
report still fits in the 15 bytes a HID report may hold.

**More than one pad.** Each pad gets its own report descriptor, with its own
report ids, and its own product id. Android merges the input devices that
share a report descriptor, so without that the pads become one and the
rumble of one is played on another.

**The permission probe.** `/dev/uhid` is opened on the phone, so the phone is
the only side that can answer whether the gamepad mode may work.
`UhidManager.isUhidAvailable()` opens the device once, when the control
connection starts, and the answer travels as a device message of type 3
(`DEVICE_MSG_TYPE_UHID_PERMISSION`, two bytes). The desktop host receives the
same bytes over the relay, because the relay forwards device messages
verbatim.

The client announces `gamepad-rumble-v1` and `uhid-permission-v1` through
`--omnicast-capabilities`, so a host with a stale client degrades instead of
failing.

## Group input

The OmniCast native client advertises `group-gestures-v1` through `--omnicast-capabilities`. When the desktop starts a group session it supplies a unique token to the lead process. The SDK mouse processor reports accepted primary press/release pairs in video coordinates, including the frame size and duration. Rotation during a gesture invalidates the pair. The desktop ignores untagged output and sends only to the selected followers. Standard single-device sessions do not report gestures.

The desktop resolves one authorized transport per phone, scales coordinates against Android’s current default logical display, and dispatches to four phones at a time. Native gestures are ordered, with a bounded backlog. Closing the lead window or stopping the group discards outstanding work that has not reached Android. Per-device results describe command completion. The snapshot preview reads screenshots on demand. The live grid launches a separate pinned Android server per device with its own temporary JAR and ADB reverse mapping. The video socket carries H.264 frames into WebCodecs. A second persistent socket handles normalized multi-device pointer events, scrolling, keyboard input and explicit paste. Stopping the wall closes those connections and removes its temporary files. The live grid is independent of the native client’s optional gesture extension.

## The files that arrive on the phone

The auto pull is a **desktop-side poll**, not a native feature, and that is a
deliberate choice.

Upstream scrcpy has a message that looks like an arrival signal but is not:
`SC_CONTROL_MSG_TYPE_SCAN_FILE` tells the *phone* to re-scan its media store
after a push. It carries no file from the phone to the desktop, so it cannot
report that a file appeared on the phone. There is no arrival message on the
wire, in either direction.

So the watched folder is listed over ADB (`adb shell ls -1 /sdcard/<folder>`),
and the remote paths that were never seen before are the new arrivals. Each
phone keeps a set of the paths it has already taken, so a file that stays on
the phone is not pulled again. A path joins that set only after the pull
succeeded, so a file that failed is retried on the next check.

This needed **no APK change, no new wire protocol and no native change**. The
pure rules live in `src/auto-pull.cjs` and the ADB half in
`src/auto-pull-service.cjs`, which is what makes the feature testable without
a phone.

## The native tests run as part of the build

Upstream gates its test binaries on `buildtype == 'debug'`, and the engine
build uses `--buildtype=release`, so `meson test` had nothing to run. The
patch adds a `tests` option, so `bash scripts/build-mirror-engine.sh --tests`
builds the engine and then runs the native suite, and a failing test fails
the build.

The test binaries are compiled with `-UNDEBUG` whatever the build type is: a
release build defines `NDEBUG`, which takes the assertions out, and the
assertions are what the tests are made of. `bash scripts/test-mirror-native.sh`
builds the same suite on its own, in a debug build.

## Release and maintenance

- Upgrade the desktop package archives, checksums, and submodule pin together. Test USB and Wi-Fi mirroring, recordings, and a deliberate disconnect before updating the release.
- Compare server arguments and handshake framing before attempting an Android companion upgrade. Desktop and APK currently use different, internally matched scrcpy versions.
- Use the project's separate ADB shell for diagnostics. Keep live game input out of repeated ADB shell process launches and send it through a persistent control channel.
- scrcpy 5.1 is licensed under Apache 2.0. The upstream license and dependency notices ship with the original tool archives. [Upstream release](https://github.com/Genymobile/scrcpy/releases/tag/v5.1)
