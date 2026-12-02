# OmniCast validation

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
- The desktop launchers use scrcpy 5.0.1. The APK retains its matched scrcpy 4.1 client and server and installs on Android 8+ ARM devices.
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
