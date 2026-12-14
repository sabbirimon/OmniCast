# OmniCast project plan

## Current milestones · December 14, 2026

- [x] Add model photos and attribution, disconnected-device layouts, connection setup, session timers, input controls and manual or live hardware gauges.
- [x] Add multi-destination streaming, source assignments, saved site credentials, parallel download jobs, and separate audio/video merging.
- [x] Add Android ADB and HarmonyOS HDC terminal routes, paired iOS diagnostics, and per-phone desktop and capture preferences.
- [x] Add source/date/time/serial recording names and metadata, optional phone copies, editing, renaming and local Trash. Verify a phone file round trip with a physical handset.
- [x] Add installed-app discovery and configurable calling routes. Build x64 and ARM64 Windows companions. Keep app lock opt-in and provide offline recovery.
- [x] Compare USB startup and sustained two-source desktop decoding against the previous public preview. See [measured results](STATUS.md).
- [ ] Verify two-way Bluetooth cellular audio, incoming answer and audio switching on a paired Windows PC. Run a consented live call and listen to both recorded participants on each supported target app/device.
- [ ] Exercise the Android companion with two physical handsets, check iOS and HarmonyOS on hardware, and measure multiple physical USB and Wi-Fi mirrors under motion.
- [ ] Confirm clean-machine installer trust and upgrade behavior for each release channel before replacing the public download.

## Release scope

1. Ship a shared desktop UI for macOS, Windows, and Linux with ADB and scrcpy included.
2. Identify a phone by a stable device ID when Android exposes one, and group its transport choices. Allow independent USB and Wi‑Fi sessions. Give each session its own transfer meter, controls, and capture settings.
3. Keep the setup guide accessible before any phone is detected. Explain Android authorization, USB data cables, and the difference between the Wi‑Fi pairing address and the connection address.
4. Save device profiles locally. Track first saved and last used dates. Show device details on demand and retain a bounded diagnostic log.
5. Provide screen and camera capture, device audio and microphone capture, and local video and audio files. Require an explicit recording action and preserve source files if mixing fails.
6. Package an Android companion for USB host and wireless ADB. Retain its upstream source and license and track phone-to-phone verification separately.

## Release gates

- Exercise discovery, a USB mirror, and a second connection on the AQUOS R7. Confirm saved profiles survive a restart.
- Exercise the transfer meter and capture options, and verify archive integrity and expected executables.
- Build and check the APK signature. Test live OTG and wireless pairing with a second Android handset when available.
- Publish tagged source and binaries with clear platform and testing notes.

## Follow-up

- Try Windows and Linux with more manufacturers and USB drivers.
- Check phone encoder limits with more than two simultaneous sessions.
- Expand verified, licensed model-photo coverage and retain source credits.
- Measure audio synchronization across phones before offering continuous mixed recording across reconnects.
