# OmniCast desktop comparison

Compared against the projects’ published features on November 30, 2026. The OmniCast column describes this source build.

| Product | What it offers | OmniCast today |
| --- | --- | --- |
| scrcpy | Native Android video, audio, recording, and input over USB or TCP. [Project](https://github.com/Genymobile/scrcpy) | The self-built OmniCast Mirror client extends the pinned native core with lead-window gesture reporting. Electron handles device selection and group membership. |
| Escrcpy | Embedded mirroring, simultaneous control, batch screenshots and APK installation. Some advanced capabilities are distributed in EscrcpyX. [Project](https://github.com/viarotel-org/escrcpy) | Named groups, a live H.264 wall, synchronized touch and keyboard input, bulk APK installs, and screenshot exports. Each phone returns its own batch status. |
| QtScrcpy | Native Qt interface, group control, and scriptable keyboard and mouse mappings for games. [Project](https://github.com/barry-ran/QtScrcpy) | Per-game profiles with a touch-mapping editor and a macro recorder, a physical gamepad forwarded as a USB HID pad with rumble, more than one pad at a time, and a clear message when the phone refuses a gamepad. Continuous pointer-look and simultaneous held-key mappings remain gaps. |
| Vysor | Android and iOS control, browser access, share links, and drag-and-drop transfer in both directions. [Product](https://www.vysor.io/) | Files & backup accepts desktop drops to Android Downloads and copies shared folders back to the desktop. The clipboard travels in both directions between the computer and the phone. The separate iOS target app uses ReplayKit for view-only mirroring. Interactive remote file browsing and browser sharing remain gaps. |
| AirDroid Cast | Web viewing, cross-platform casting, and remote-network mirroring with a premium account. [Product and FAQ](https://www.airdroid.com/cast/) | Local USB and authorized Wi-Fi connections. A session timer, a statistics panel, a recording destination folder and the advanced scrcpy flags are in the app. Remote network discovery, signaling, and relays remain gaps. |
| RustDesk | Remote desktop clients and the option to self-host connection infrastructure. [Project](https://rustdesk.com/) | Local Android device management and an OTG/wireless controller app. OmniCast has no remote broker or relay service. |

## Phone-farm operator workflows

PF describes Plufina as a multi-device console for live monitoring, groups, and bulk app management. Total Control documents selectable followers, input synchronization, automatic arrangement, and batch file transfers. These public workflows informed Studio’s tiled windows, in-app live grid, independent/group input switch, APK and file distribution, device health display, and manual action recorder. Hardware rack controls and maximum device counts depend on the box and host. The physical test used two Android phones. [PF Phone Farm](https://phonefarm.tech/) · [Total Control feature list](https://www.sigma-rt.com/en/tc/features/)

## Engine provenance

The pinned commit is `3d624f8bab1295f3e8afc104296024128f62189a`. It matches the signed upstream v5.1 tag. Desktop and Android companion each use their own matching client/server pair. [Upstream release](https://github.com/Genymobile/scrcpy/releases/tag/v5.1) · [Engine integration](SCRCPY.md)

## Other gaps

Local packages cover Intel and Apple Silicon macOS, Windows x64, and Linux x64. The Apple Silicon package uses the ARM64 compatibility mirror client. The in-app wall provides synchronized input. Release signing, notarization, and bundling the FFmpeg command-line tool for mixed audio remain open. Relative latency, CPU usage, and supported fleet size need measurements under equivalent workloads.

### Fleet automation

| Project | Published capability | OmniCast implementation |
|---|---|---|
| [PhoneFarm](https://github.com/itaki33-bjk/telefon-ciftligi) | Self-hosted Android scheduling, health monitoring and batch jobs | A local queue runs recorded setup actions against the Android identities selected when scheduled. The live wall reports frame rate, bitrate and battery. |
| [Viral Farm](https://github.com/Viralway/viral-farm) | A separate worker, recurring schedules and execution history for attached iPhones through WebDriverAgent | Studio runs one-off or recurring Android sequences in its main process or in windowless worker mode. Apple targets use the view-only ReplayKit client. |
| [DeekeHub](https://github.com/DeekeScript/deekeHub) | Android device management and task scheduling | Portable JSON setup sequences, bulk installation and shared-folder restoration use the existing authorized Android transports. |

OmniCast implements these workflows with its existing engine and control library. The queue stores its jobs and recent results in the local Studio profile.
