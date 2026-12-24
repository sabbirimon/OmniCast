# OmniCast validation

## December 20, 2026 USB recovery review

The local 2.1.5 candidate on Intel macOS 15.8.4 includes changes over `51e9729`. The packaged mirror decoded a video frame from one authorized USB AQUOS R7 in a five-second, muted, view-only run. This check did not involve moving the handset, touching the connector or unplugging it. **The cause of the reported disconnect when moving the phone remains unconfirmed.**

With **Retry unexpected drops** enabled, a USB screen mirror looks for the same phone for about 30 seconds. A missing device leaves all three restart attempts available. Ten seconds of stable video resets the allowance. **Active sessions → Cancel** stops the pending retry for that mirror. **Fall back from USB to Wi-Fi** also permits the same phone’s authorized wireless connection. Camera, call capture, microphone and local recording sessions need a fresh start.

For a recurring drop, open the warning and compare its time and last known cause in **Logs**. **Dismiss** keeps those details available. Check with a known-good data cable connected directly to a different computer port. A missing ADB endpoint alone cannot establish a hardware fault.

| Check | Result |
| --- | --- |
| Desktop tests on Node 24.18.0 | 1,356 passed, zero failed. Five online download checks and one opt-in phone check were skipped. The separate handset run passed both tests. |
| Electron with two simulated phones | Late USB return, authorized Wi-Fi handoff and return without duplicate mirrors, and cancellation while the other mirror stayed active all passed. The checks also verified that the logs omitted serials and ADB stayed running. |
| Desktop and native clients | Phase D UI, game controls, app lock, version, assets and upstream compatibility checks passed. After a build interruption under load, all 15 native tests passed in a serial run. |
| Android companion | 69 unit tests passed and the debug APK built. |
| Intel Mac package | The ZIP passed its archive check. The app’s ad hoc signature verified and all 13 changed desktop runtime files matched local source byte for byte. |

**Backup limits.** The summary counts files and bytes from completed folders. Restore checks totals for newer backups. Matching counts cannot prove content integrity or complete coverage of the phone. Retain the original data and the manifest for partial backups until you have independently verified restored files.

**Remaining release checks.** Reproduce the movement-related drop on hardware, observe the OS and app logs together and repeat USB reconnection with a second live phone. Verify sustained video, real wireless fallback, an independent restore, Apple Silicon, Windows and Linux. Publisher signing, notarization and distribution remain pending.

### Repeating the checks

Run from the repository root with development dependencies, native prerequisites and the Android toolchain available.

```sh
npm test
npm run test:reconnect
node_modules/.bin/electron scripts/smoke-phase-d.cjs
node --test test/game-mapping-roundtrip.cjs
node_modules/.bin/electron scripts/check-app-lock.cjs
MESON_TESTTHREADS=1 bash scripts/test-mirror-native.sh
./android/gradlew -p android testDebugUnitTest assembleDebug
```

For the separate display check, use one authorized, awake USB AQUOS R7 and set the path to the extracted candidate. Its screen will appear on the computer.

```sh
OMNICAST_R7_RESOURCES="/path/to/OmniCast.app/Contents/Resources" node --test test/r7-usb.cjs
```

## December 14, 2026 verification

| Area | Observation |
| --- | --- |
| Desktop regression suite | 1,334 tests passed, 11 skipped, zero failures. The Electron UI check also exercised editing recording details, renaming a file, moving a recording to Trash, selecting an installed chat app and listing other installed apps. |
| App lock | A fresh profile opens unlocked. PIN and pattern enrollment, one-time offline recovery, code rotation, restart and biometric fallback passed automated checks. Touch ID requires a successful OS prompt. A credential store by itself cannot verify user presence. |
| Call recordings | FFprobe recovered the source and serial from a native MP4 and a PCM WAV using synthetic media. The MP4 creation timestamp matched the recording time to the second. An Android emulator received byte-identical computer media and JSON through the optional phone-copy path. A real participant speaking in a SIM call, chat call or group meeting still needs a device-specific listening test. |
| File transfers | A file with an apostrophe, spaces and Unicode in its name traveled from an isolated macOS file clipboard to a physical Android handset and back. Its bytes matched. The drag handler supplied the staged file to Electron. An actual Finder, Explorer or Linux file-manager drop was outside that check. |
| Calling | Windows x64 and ARM64 calling companions compiled, and the Windows SDK validated both MSIX packages. A paired Windows 11 PC and handset are still needed to verify ringing, answering and two-way audio. Computer and Android app selection open the installed service. That service determines available voice, video and live features. |
| Phone clients and tools | Android debug APK and iOS sideload IPA were built. The packaged Ghostty Android shell exchanged data with an authorized handset. HarmonyOS HDC and iOS diagnostic routes had fixture coverage. Physical HarmonyOS and iOS calls were not tested. |

### Mirror timing and throughput

Seven alternating USB launches per version on the same HONOR handset used H.264, a 720-pixel long edge, 30 FPS limit and 2 Mbit/s without audio. Median time to first texture was **866 ms** for 2.1.4-r4 and **834 ms** for 2.1.5. Median resident memory was **49.0 MiB** and **51.6 MiB** respectively. The current build had a 3.25-second outlier. These measurements describe this handset and host.

| Sustained test, 55 seconds after warm-up | 2.1.4-r4 | 2.1.5 |
| --- | ---: | ---: |
| Two 30 FPS loopback H.264 sources through real desktop decoders and windows | 29.98 + 30.00 FPS | 29.95 + 29.98 FPS |
| Total mirror process CPU in that two-source run, relative to one logical core | 10.7% | 11.2% |
| Two Android 14 software-graphics emulators sharing the Intel Mac | 1.56 + 1.45 FPS | 1.19 + 1.24 FPS |

The emulator showed system UI stalls. Its encoder and software graphics shared host resources with both clients. The fixed-rate replay isolates desktop decoding and display. It sustained approximately 60 aggregate FPS on both builds. Neither test establishes physical two-phone USB or Wi-Fi throughput.

## Earlier validation

| Area | Status |
| --- | --- |
| Desktop discovery and input validation | Checked with fixtures for USB, Wi‑Fi, an emulator, and unauthorized devices. |
| macOS Intel | Saved and reloaded the AQUOS R7 profile, measured live transfer on simultaneous USB and Wi‑Fi mirrors, and confirmed that a dropped USB connection left the Wi‑Fi mirror available. Checked the setup guide and the manufacturer photo. |
| Windows and Linux x64 | Built on macOS. Runtime verification requires the corresponding host OS. |
| Mobile | Debug APK built for arm64-v8a and armeabi-v7a. Live USB OTG and phone-to-phone wireless pairing still need a second controller handset. |
| Recording | Recorded and probed an H.264 MP4 from the R7 over USB. Audio-only, camera and microphone capture still need hardware testing. Media + mic needs desktop FFmpeg. |
| Saved profiles and connection log | Stored locally. IMEI is available through Android's About phone screen when exposed. |
| Catalog | AQUOS R7 (A202SH and SH-52C) maps to Sharp product imagery. Additional device photos can be set locally. |

## 2.1 desktop validation

- The Intel Mac development build opened an interactive ADB shell on the Sharp AQUOS R7, returned a command result, ran diagnostics, discovered local ADB services, and generated and decoded an Android pairing QR. The setup guide and the restored model photo were checked in Electron.
- The bundled Sharp photo remains attached to the original saved profile. The catalog fetches and caches verified manufacturer images for matched model codes and carries logos for additional brands.
- The desktop launchers use scrcpy 5.1. The APK retains its matched scrcpy 4.1 client and server and installs on Android 8+ ARM devices.
- Platform and device validation still needed includes Windows and Linux runtime, a phone-to-phone APK session, Linux webcam output, camera QR pairing to a second device, and sustained gaming performance.

- The Galaxy A20s was recognized from its exact Android model property. A real USB screen mirror returned measured traffic, showed the keep-awake badge, and appeared in Active sessions. The Mac decoder reported VideoToolbox with its Metal renderer.

- Galaxy A20s media mute reached zero, highlighted the control, and restored the prior level on the second click. The notification control correctly alternated its command and button state on the locked phone. Android lock-screen policy governs the actual shade.

## 2.1.3 desktop validation

- The Intel Mac opened the upgraded app and the separate OmniCast Mirror native window. The helper was built from the pinned scrcpy source with OmniCast's patch and verified inside the signed bundle.
- Redmi Note 10 model M2101K7AI matched Xiaomi's product photo and displayed live Android build, CPU, RAM, storage, battery, display and current Wi-Fi MAC data. The Redmi withheld IMEI and factory Wi-Fi MAC through ADB. During USB mirroring, Android registered both physical input devices when UHID mode was selected.
- The device sidebar showed USB above Wireless debugging. A live local mDNS debugging service appeared through the sidebar discovery path. Both selecting USB and opening the backup dialog were checked in Electron.
- File sending and shared-folder backup each copied a fixture byte-for-byte over ADB on the Android QA emulator. Interruption and filename collision behavior are covered by unit tests.
- Windows and Linux x64 archives build with OmniCast branding and the upstream client. Their desktop runtime checks remain pending.

## Studio group control · November 30, 2026

| Check | Result |
| --- | --- |
| Live Android wall on Intel macOS | The packaged app decoded simultaneous H.264 streams from a USB-connected AQUOS R7 and Galaxy A20s. Both rendered side by side, accepted group input, and reported individual video and battery readings. |
| Native tiled windows | Window Server reported two separate, non-overlapping mirror windows. A synthetic SDL primary click delivered to the self-built lead client produced one successful command on the other physical phone. Group navigation continued working with the native windows open. |
| Operator workflows | Named group save/restore, visual tap mapping, sequence record/save/replay, capture of two valid PNGs, and file distribution to both phones passed. Drag-and-drop transfer was checked by reading back the file contents. |
| APK operations | Studio installed the rebuilt companion APK on a disposable Android 14 emulator, launched its activity, and stopped the package. The APK signature verified. |
| Apple receiver | The actual Swift broadcast handler encoded a synthetic Core Media sample on macOS. The packaged Studio authenticated the connection and rendered the 320 × 240 frame. The shared Swift transport and ReplayKit handler type-checked against Apple frameworks. This host has no full Xcode installation or iOS SDK. The iOS app build, signing, system broadcast picker, and on-device capture remain unverified. |
| Distribution | Intel macOS, Windows x64, Linux x64, debug Android APK, and iOS Xcode source archives were produced locally. The macOS package contains the self-built native gesture client. Windows and Linux packages include the compatibility client and the embedded live wall. Their archives were checked on macOS; native runtime and large physical racks remain untested. |

### Group wall, setup restore and scheduling verification

- The installed Intel Mac app opened the two selected USB phones beside the device list. Its UI reported live video, decoded frames and stream traffic on the AQUOS R7 and Redmi Note 10. Both the full wall and an individual phone entered full screen. The Android navigation bar remained available. The AQUOS accepted group Home. The Redmi returned its MIUI input-permission error while video continued.
- The bulk APK picker installed two standalone apps on a disposable Android 14 emulator. The backup restore path applied both apps and a Documents folder. Package Manager recognized both apps, and the restored file contents matched the source.
- A recorded Wake sequence entered the durable queue through Studio, ran on the emulator, and produced a per-phone history entry. A second queued action survived a Studio restart and completed in the packaged windowless worker.
- All 22 Node tests passed. The macOS package signature verified. The Windows and Linux archives passed integrity checks and contained the updated source. Their native runtime was not exercised.

### Mouse shortcuts and recent apps

The packaged Intel Mac build sent Back from both the live tile and the lead snapshot. A test Android activity logged one Back event for an ordinary right-click and the Android secondary-button down, press, and release for Shift–right-click. A mapped key on the live tile generated a tap. With two screens streaming and synchronization off, the result listed only the clicked emulator. The self-built native lead also delivered one Back and emitted one authenticated group event for a secondary click.

Both the device and group **Close all apps** buttons were exercised on a disposable Android 14 emulator. The group test seeded two recent tasks, checked that Android removed both, and verified the test package was still installed. Home tasks remained under Android's control. Clearing recent tasks on a physical phone was not part of this test.

The Apple Silicon archive contains an ARM64 Studio executable and mirror client, and a universal ADB with an ARM64 slice. The macOS signatures and all four desktop archives verified on Intel macOS. Runtime validation on an Apple Silicon host remains pending.

### Call capture, storage and Studio UI

- A SIM-source capture on an Android 14 AQUOS R7 produced an MP4 with screen and audio tracks. With no live call in progress, audio analysis correctly flagged low signal. Media and metadata were copied to the phone and read back.
- The app-call helper armed a voice-communication loopback policy before a synthetic test app created its playback stream. Studio saved remote-voice.wav, screen.mp4 with microphone audio, and a combined MP4. FFprobe recognized audio and video in the combined file. The synthetic remote track measured a peak of -36.3 dB. Actual cellular conversations, WhatsApp, Messenger, and group meetings still require live-call tests.
- SocketSweep scanned a Downloads folder on the Android 14 phone, returning 208 files with no access errors in the measured scan. Cached navigation was measured separately at 2 ms in the UI test. A folder containing spaces and an apostrophe was created, and a downloaded test file matched the phone file. These are one-device observations.
- UI checks exercised settings presets, saved defaults, mutually exclusive display power options, broken product-photo and brand-logo fallbacks, per-tile group navigation controls and the expandable lead snapshot.

The final packaged Intel Mac build passed the synthetic app-call test with a recorder-ready check before starting playback. It produced a combined audio/video MP4, the screen/microphone source MP4 and the remote PCM WAV. The packaged SocketSweep transfer, quoted folder creation, cache browsing and file download also passed. Native helper bytes are streamed from Electron's archive over ADB so external tools do not need to read app.asar paths.

The regression suite now has 30 passing tests. Added checks cover serialized metadata writes, a playable PCM prefix at the WAV size limit, and cancellation during storage helper startup. The UI waits for the native recorder's ready message and saves available media if startup or remote audio fails. App-call audio alignment uses an estimated offset from the recorder-ready event. Separate source tracks remain available for adjustment.

## December 2 physical AQUOS R7 check

The packaged 2.1.4 Intel Mac mirror detected the USB-authorized Sharp A202SH, resolved its AQUOS R7 profile and rendered a decoded video frame during a five-second view-only session. The test disabled audio and saved no recording. All 58 Node tests passed with the R7 test enabled.

To repeat the hardware check, set `OMNICAST_R7_RESOURCES` to the extracted application's resources directory and run `node --test test/r7-usb.cjs` with one USB-authorized A202SH connected.

## December 11: live streaming and the download manager

The native client gained a live streamer and the desktop gained a download
manager. The native patch went from five files to twenty-seven, so it now
carries the whole of the OmniCast native work instead of only its first part.

### Native streaming

- `omnicast_stream.c` takes a second `AVFormatContext` fed from the same
  packets the recorder receives, so the stream and the recording do not
  compete for the video.
- The normal path is a remux. The phone already produces H.264 and the live
  containers carry H.264, so the packets are copied verbatim: no decode, no
  encode, no scale, no GPU work and no added latency.
- `omnicast_encoder.c` is only used when the destination cannot carry the
  phone's codec. It picks the hardware encoder of the system first
  (VideoToolbox, NVENC, QSV, D3D11VA, VAAPI), falls back to software with a
  warning, and gives the decoder and the encoder the same thread count.
- The stream key is read from `OMNICAST_STREAM_KEY` and never from the
  command line, so it cannot be read from the process list.
- `libswscale` was found to be absent from the bundled static FFmpeg, and
  upstream scrcpy does not use it. It is now an optional dependency with a
  `HAVE_SWSCALE` guard. Before the fix, `meson setup` failed with
  "Dependency libswscale not found".
- The client announces `relay-v1` and `stream-v1` through
  `--omnicast-capabilities`, so a stale binary degrades gracefully instead of
  failing.

### The patch is now the source of truth

- `scripts/format-mirror-patch.sh` regenerates `scripts/omnicast-mirror.patch`
  from a modified tree: the pinned revision is committed as the base, the
  modified tree is overlaid, and the difference is checked with a dry-run
  patch before it replaces the file in the repository.
- `test/mirror-patch.cjs` checks that the patch applies to the pinned revision
  `3d624f8b`, that it carries all ten new modules, that they are in the build,
  and that the capabilities are announced.
- The six untracked copies of the native modules under `engine/` were removed.
  One of them had already drifted out of date: the copy of
  `omnicast_relay.c` was missing the keyboard handling. Only
  `engine/android/RecentApps.java`, which is genuinely separate, remains.

### The download manager

- A paste-a-link download manager with a multi-job queue, pause, resume and
  stop, and a format picker that lists the video qualities and the separate
  audio track.
- The fetcher probes with `Range: bytes=0-0`, splits the file into segments,
  ramps the connections up from one, and resumes from the byte it reached. It
  records the `ETag` and the `Last-Modified` of the first request: when the
  server's validator changed, the resume is abandoned and the download starts
  again, because splicing two different versions would make a file that plays
  halfway and then breaks.
- The muxer merges the video and the audio in three steps (copy, then audio
  re-encode, then full re-encode), verifies each result with `ffprobe`, and
  moves the merged file into place only after it is verified.
- The manager follows the existing task-queue idiom: it is persisted to
  `downloads.json`, written atomically, and a job left running when the app
  closed comes back as interrupted and is resumable.
- `yt-dlp` (Unlicense) is bundled as a subprocess for the format discovery, and
  `ffmpeg` and `ffprobe` are bundled for the merge, with a fallback to the
  system binaries. The checksums of the yt-dlp archives were verified against
  the signed upstream `SHA2-256SUMS`; the checksums of the FFmpeg binaries were
  computed from the release assets.
- gopeed (GPL-3.0), libreget (GPL-3.0) and videodl (PolyForm Noncommercial)
  informed the design, but none of their code was copied, vendored or
  translated. Only the patterns were reimplemented, and the only third-party
  program that ships is yt-dlp.

### Verification

The Node suite stands at 239 passing tests and one skip. The added files are
`test/downloads-resolver.cjs` (18), `test/downloads-fetcher.cjs` (17),
`test/downloads-muxer.cjs` (18), `test/downloads-manager.cjs` (15),
`test/streaming-preferences.cjs` (5), `test/mirror-patch.cjs` (5),
`test/ui-streaming-downloads.cjs` (9), `test/game-profiles.cjs` (18) and
`test/gamepad-mode.cjs` (9). The muxer tests run a real merge against the
installed FFmpeg and check the result with ffprobe.

The native build after the `libswscale` fix **completed successfully**. The
FFmpeg configure line confirms the diagnosis: the bundled FFmpeg is built with
`--disable-swscale`, so the scaler genuinely is not there and the optional
dependency was the right fix.

The built binary was checked:

| Check | Result |
| --- | --- |
| `--omnicast-capabilities` | Prints `group-gestures-v1`, `relay-v1` and `stream-v1`. |
| The remux path is present | The binary holds the log line "Streaming to %s by remuxing the %s the device produced: no encoding, no latency". |
| The hardware encoders are present | `h264_videotoolbox` and `hevc_videotoolbox` are in the binary. |
| The scaler is really absent | No `sws_scale` or `sws_getContext` symbol is in the binary, so the `HAVE_SWSCALE` guard took the right branch. |
| The software fallback is a warning | "No hardware encoder is available for this stream: falling back to the software encoder %s. The stream will use more CPU." |
| The stream key stays out of the process list | The binary reads `OMNICAST_STREAM_KEY` from the environment, and the help text says so. |

The packaged binary has **not** yet been checked against a live RTMP endpoint,
and the gamepad items (the rumble, the two pads, the touch mapping) still need
a physical controller.

### The game control work

- The gamepad preference became a real choice instead of a checkbox:
  `off`, `uhid` (the controller is presented to Android as a USB HID gamepad,
  which is how Android's own gamepads appear) and `aoa` (the Android Open
  Accessory protocol, which is the mode that works in OTG). An older
  preferences file holds a boolean, and it is read as `uhid` when it is on.
- The new `src/game-profiles.cjs` holds the settings that belong to a **game**
  rather than to a phone: the gamepad mode, the mapping from the controller to
  the touches of the screen, and the macros. They are keyed by the Android
  package name, so a profile follows the game and not the device.
- The export of a profile is versioned and carries **no serial, no IMEI, no
  MAC address, no path and no session id**. The export is checked before it is
  written, so a profile that would identify the phone cannot leave the
  machine. A first version of that check was too blunt and rejected the
  legitimate field name `macros`; it now looks for the identifier together
  with its usual surroundings.

### December 12: the mapping editor and the macro recorder

The Game control page now edits the mapping and records the macros, instead of
only holding the schema for them.

**Where the mapping is applied, and why.** The native client is the only place
that sees a controller button before Android does: in the UHID mode the
controller is presented to the phone as a real USB HID gamepad, so the button
is consumed by Android and never comes back to the desktop. The mapping is
therefore applied **natively**, in `app/src/input_manager.c`, before the
button is forwarded to the game. A test reads the patched file and asserts
the hook comes before the forward.

**The table.** The profile is written to a line-based table in the user data
directory, and the native client reads it once at startup:

```
touch BUTTON x y
swipe BUTTON x y toX toY durationMs
key   BUTTON keyId
macro BUTTON step,step,step
```

The coordinates are normalised from 0 to 1, so one table fits any screen
size. A macro step is `touch:x y`, `key:keyId` or `wait:milliseconds`. **A
step holds no comma of its own**, so the position of a touch inside a step is
written with a space — that is what keeps the steps of a macro apart.

**The writer and the parser are one contract.** `src/game-mapping.cjs` writes
the table and `app/src/omnicast_gamepad.c` reads it, so the two can drift
apart. `test/game-mapping-roundtrip.cjs` closes that gap: it extracts the
pinned upstream revision, applies `scripts/omnicast-mirror.patch`, compiles
the **shipped** native parser against the **shipped** writer and asserts the
two agree. The test was checked to be honest by putting the comma drift back
in, and it failed.

**The editor.** The Game control page holds a profile per game: the gamepad
mode, the mapping from the controller to the screen and the macros. The
mapping editor places a touch on a picture of the screen, and a swipe by
tapping the start and the end. The macro recorder remembers the taps and the
keys in order, with the time between them, and binds the recording to a
button as its steps.

**What the smoke test found.** `scripts/smoke-game-ui.cjs` opens the real page
in a real browser, gives it the same channels the app gives it, and drives it
the way a user would. It found a **repeated id** — the wrapper of the macro
panel and its picker both carried `id="game-map-macro"` — so the lookup found
the wrapper, the picker was never reached, and the mapping editor threw
before it could open. The same collision was in the key panel. A unit test
now checks that no id is repeated, and the smoke test is the one that proves
the page works.

### December 11: the download manager against a real link

The download manager had only ever been tested against fixtures and a local
server. A live test against a real video link (`test/downloads-live.cjs`,
gated behind `OMNICAST_LIVE_TEST=1`) exercises the whole path: the real
bundled `yt-dlp`, the real format discovery, the real segmented download and
the real FFmpeg merge.

**It found three defects that 248 unit tests did not.**

| Defect | Why the unit tests missed it | Fix |
| --- | --- | --- |
| The subprocess runner truncated the standard output at 128 kB, so the head of yt-dlp's JSON was lost and every real download failed with "yt-dlp did not return usable information about this URL". | The fixtures were small and synthetic, so the output never reached the cap. | `src/devices.cjs` collects the standard output and the standard error apart, and never truncates the output. Only the error stream is capped, because that is where the noise is. |
| The normalised format did not carry the media address, so every download was handed `undefined`. | The fixtures carried the address by hand. | `normalizeFormat()` in `src/downloads/resolver.cjs` carries the address, and the missing `--get-url` path was added for the formats whose signature has to be renewed. |
| When the server refused a range with a `403`, the fetcher retried the same dead address five times and gave up. | The local server never refuses anything. | The fetcher recognises `401`, `403` and `410`, asks for a fresh address and continues from the parts already on disk. The renewal is also covered by two unit tests. |
| The address of the media was kept on the job record, which meant it was **written to the disk**. A signed address is a bearer token for the media, and it expires. | The fixtures used addresses that never expire, and nothing looked at what was written. | The address is kept in the manager, not on the record, so it never reaches the store or the interface. Covered by a unit test. |
| The manager resolved the link **twice** for one download, once to pick the formats and once to find the address. | The fake resolver was instant, so the cost was invisible. | The formats are kept for as long as the download lasts. Covered by a unit test. |

The third one is the reason the plan called it *"redirect-expiry fallback"*: it
was designed, the constant `EXPIRED_STATUSES` was written and exported, and
**nothing ever read it**. The live test is what turned that into code.

A fourth finding was environmental rather than a defect: the media server
throttles a **single** connection to about 30 kB/s, but the segmented
downloader gets the same file at around 1.4 MB/s. The first version of the
live test used `curl`, which is one connection, and timed out. It now uses the
real fetcher, which is what the app uses.

**Verification**

| Check | Result |
| --- | --- |
| The bundled yt-dlp runs | Passes. |
| A real link is resolved into a format list | Passes — 53 formats, with separate video-only and audio-only tracks. |
| The highest resolution is chosen | Passes. |
| The best audio track is chosen | Passes. |
| A real download and merge produces a file with picture and sound | Passes — the file is checked with ffprobe and holds one video stream and one audio stream. |
| The manager does the whole job by itself | Passes — the queue, the download, the merge and the cleanup, in about eleven seconds. |

The Node suite stands at **250 tests, 244 passing, 0 failing and 6 skipped**
(the skips are the live tests, which stay off unless `OMNICAST_LIVE_TEST=1`
is set). The live test was corrected to use the real fetcher rather than
`curl`, so it now proves the path the app actually takes.

## Phase D: the polish layer

Seven tasks were left on the list. Six of them needed no native rebuild, and
the seventh — the gamepad rumble, more than one pad, and the UHID permission
probe — did.

### The relay was built and never used

The finding that shaped this phase was not a missing feature but a **dead
wire**. `RelayServer.sendKey()` and `sendControl()` in `src/relay.cjs` had no
callers, and `relay.onDeviceBytes` was never assigned: the device's replies
were received and dropped on the floor. The native client already forwarded
every control message verbatim and every device byte verbatim, so the whole
fast input path and the whole clipboard read-back path existed and were
unreachable.

Wiring it up turned two features from "not built" into "built".

### A real bug: the device message type was off by one

`src/control-protocol.cjs` said the clipboard reply was device type `1`. The
upstream `app/src/device_msg.h` says it is `0`:

```c
enum sc_device_msg_type {
    DEVICE_MSG_TYPE_CLIPBOARD,       // 0
    DEVICE_MSG_TYPE_ACK_CLIPBOARD,   // 1
    DEVICE_MSG_TYPE_UHID_OUTPUT,     // 2
};
```

**The clipboard parser would never have matched a real reply.** It looked for
a type byte of `1` where the device sends `0`, and for the length at offset
`+1` where the device puts it. The control message enum was verified correct
against `app/src/control_msg.h`; only the device enum was wrong.

It was never caught because `test/control-protocol.cjs` — which the file's own
header comment says "asserts every offset below" — **did not exist**. It
exists now, and it reads the upstream enums from the *patched* tree, because
the engine builds the patched tree.

### The keyboard stopped going through ADB

The old keyboard buffered a string and handed the whole blob to
`adb shell input text`: one process per send, ASCII only
(`/^[ -~]{1,256}$/`). The new keyboard sends **individual key events** over
the relay, so the text appears in the Android field as each key is pressed.

The key tables already existed — `src/keymap.cjs` holds 73 keys with an
Android keycode, a HID usage and a text value — so the layout is derived from
the table rather than retyped. Four characters (`!`, `?`, `@`, `_`) had no
entry, because they only ever worked as part of a pasted string; they are
modifier chords now, and `MODIFIERS` and `metaState()` carry them.

The relay is optional, so the keyboard **falls back to the ADB path** when
there is no relay.

### What else landed

| Feature | Where |
| --- | --- |
| The virtual keyboard and the dial pad | `src/ui/virtual-keyboard.js`, `src/keymap.cjs` |
| The clipboard in both directions | `src/clipboard.cjs`, the relay, `src/main.cjs` |
| The session timer and the statistics panel | `src/session-stats.cjs`, the session snapshot |
| The recording destination folder | `src/preferences.cjs`, `src/main.cjs` |
| The advanced scrcpy flags | `src/preferences.cjs`, `src/devices.cjs` `mirrorArgs()` |

The clipboard content is **never written to a log or a file**. It only
travels between the desktop and the paired device.

### The native half: rumble, more than one pad, the permission probe

Three things were missing from the gamepad mode. All three are in the native
client now, in `scripts/omnicast-mirror.patch`.

**The rumble.** The gamepad report descriptor declared no force feedback
output report, so Android never asked for a rumble; and
`sc_uhid_devices_process_hid_output` dropped every id that was not the
keyboard. Both links are closed: the descriptor now declares a PID
(`Set_Report`) output report, and the gamepad ids reach
`sc_gamepad_uhid_process_hid_output`, which plays the rumble on the physical
pad with `SDL_RumbleGamepad`.

Adding a report id changed the size of the input report, and a HID report may
not exceed `SC_HID_MAX_SIZE` (15 bytes). The triggers were therefore moved
from 16 bits to 8, which brings the report to 14 bytes.

**More than one pad.** Upstream already hands out a distinct UHID id per
slot, but every pad shared the *same* report descriptor and the same product
id, which lets Android merge them and lets the rumble of one pad be played on
another. Each pad now gets its own descriptor with its own report ids, and
its own product id.

**The permission probe.** `/dev/uhid` is opened on the *phone*, so the phone
is the only side that can answer whether the gamepad mode may work. The
server opens it once, when the control connection starts, and reports the
answer as a new device message (`DEVICE_MSG_TYPE_UHID_PERMISSION`, type 3,
two bytes). The desktop host receives it for free, because the relay forwards
device bytes verbatim.

The host parser had to learn to step over the new message: `parseClipboardResponse`
now walks the frame and skips the messages it knows the length of.

### Verification

| Check | Result |
| --- | --- |
| The Node suite | 502 tests, 492 passing, 0 failing, 10 skipped (the live tests). |
| `test/control-protocol.cjs` | 22 tests, including the device enum, the permission answer and the frame skipping. |
| `test/auto-pull.cjs` | 21 tests: the defaults, the watched folders, the listing rules and the names. |
| `test/auto-pull-service.cjs` | 12 tests: the listing, the pull and the failure handling, against a fake ADB. |
| `test/auto-pull-preferences.cjs` | 9 tests: the setting survives the round trip and reaches the page and the main process. |
| `test/mirror-patch.cjs` | 11 tests. The patch applies cleanly to `3d624f8b…`, carries every module, and carries the rumble, the probe and the two new capabilities. |
| The native client | Builds. `gamepad-rumble-v1` and `uhid-permission-v1` are announced. |
| The native tests | `test_hid_gamepad` and `test_device_msg_deserialize` cover the rumble report and the permission answer. 14 tests, and they now run as part of the engine build. |

**Still to check on real hardware:** the rumble on a physical pad, two pads at
once, and a phone that refuses `/dev/uhid`.

## December 12: the files that arrive on the phone

The phone was a one-way street for files: the app could push a file to it and
pull a file out of it, but nothing watched the phone for a file that appeared
on its own. A file that arrived on the phone — a screenshot saved by a game, a
message attachment, a photo downloaded by an app — stayed on the phone until
somebody went and fetched it.

### The arrival cannot be pushed, so it is polled

Upstream scrcpy has a message for the other direction: `SC_CONTROL_MSG_TYPE_SCAN_FILE`
tells the *phone* to re-scan its media store after a push. It carries no file
from the phone to the desktop, so it is not an arrival signal. There is no
"a file arrived" message on the wire.

So the arrival is found by **asking the phone**. The watched folder is listed
over ADB, and the paths that were never seen before are the new arrivals. The
listing is cheap — `adb shell ls -1 /sdcard/<folder>` — and it runs on a timer
the user chooses, not on every frame.

This needed no APK change, no new wire protocol and no native change at all.
That was the point: the feature is a **phone-side poll**, not a new channel.

### The seen set is what makes it a feature and not a copy loop

A listing alone is not enough. Without a memory of what was already pulled, the
second check would pull the same files again, forever. Each phone therefore
keeps a set of the remote paths it has already taken, and only the paths that
are not in that set are pulled.

Three details make it behave:

- **A failed file is not remembered.** The path joins the set only after the
  pull succeeded, so a file that could not be fetched is tried again on the
  next check instead of being lost.
- **A half-written file is left alone.** A file ending in `.partial` or `.tmp`
  is still being written, so it is not a file yet.
- **The folder that is watched is part of the memory.** Changing the watched
  folder clears the set, because the paths of one folder mean nothing in
  another.

### The files land together, and the names never collide

The files of one arrival go into their own timestamped folder
(`OmniCast-pulled-<timestamp>`), so a file that arrives on its own does not
mix with the others and a batch can be moved or deleted as a unit. Two files
of the phone can carry the same name, so the second one gets a number before
its extension: `report.pdf` and `report-2.pdf`.

The destination is a folder the user picks, like the download destination and
the recording destination. Without one, the files go to the system folder.

### The pull waits its turn

A phone that is busy with a transfer of its own is left alone. The poller
skips a phone whose transfer is running, so an auto pull never competes with
the transfer the user asked for.

### The pure part is separate from the ADB part

`src/auto-pull.cjs` holds the logic — the defaults, the listing rules, the
arrival filter, the unique names, the batch folder — with no ADB in it at all.
`src/auto-pull-service.cjs` holds the part that talks to the phone. The split
is the same one the rest of the app uses (`src/game-profiles.cjs`,
`src/session-stats.cjs`), and it is what makes the feature testable without a
phone: 33 unit tests cover the logic and the service against a fake ADB.

### A mistake worth recording

`src/auto-pull.cjs` exported its defaults as a plain object, while
`src/streaming.cjs` and `src/advanced-flags.cjs` export them as a **function**
that makes a fresh object every time. The two habits look the same at the call
site and behave differently: the function keeps a caller from changing the
defaults of everybody else by accident.

The mismatch was caught by a test that could not even load
(`TypeError: autoPullDefaults is not a function`), and the fix was to follow
the convention of the other two modules rather than to invent a third shape.
`test/auto-pull.cjs` now also asserts that the defaults are made fresh every
time.
