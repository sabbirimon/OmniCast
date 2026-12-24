<img src="docs/images/studio-wordmark.svg" width="100%" alt="">

# OmniCast Studio — Android screen mirroring, recording and streaming

Connect an Android phone to Windows, macOS or Linux over USB or Wi-Fi, open **Mirror &amp; Control**, and use its apps with your keyboard and mouse. Connect another phone to watch both screens, send input to a group, or broadcast each phone to a different destination. An iPhone or iPad can join the wall as a view-only screen through the iOS companion.

[Get Studio](#get-studio) · [Add a phone](#connect-your-first-phone) · [Device wall](#use-the-live-wall) · [Hardware gauges](#hardware-performance) · [Settings](#configure-studio) · [Build and test](#build-from-source)

| I want to… | Open in Studio |
| --- | --- |
| Mirror one phone, open its desktop display, record a session, or inspect its radios and sensors | [Devices](#devices-and-sessions) |
| Watch several phones, synchronize a tap, install APKs, or replay a setup sequence | [Group control](#use-the-live-wall) |
| Browse shared storage, move a file, or back up a folder | [Storage](#browse-storage-with-socketsweep) |
| Use a camera or microphone, record a call, or stream to multiple destinations | [Capture](#recording) · [Call capture](#record-a-call-or-meeting) · [Streaming](#stream-live) |
| Use on-screen HID input or save controller mappings and shortcuts for a game | [Virtual keyboard & mouse](#on-screen-hid-controls) · [Game control](#control-a-game) |
| Queue several videos and combine separate picture and sound tracks | [Downloads](#download-videos) |
| Diagnose a connection, dismiss a warning, or export an archive | [ADB tools](#adb-and-recovery-tools) · [Logs](#logs-and-connection-warnings) |

## Get Studio

**Download OmniCast Studio 2.1.5.** Choose your platform below. For a portable desktop build, extract the entire archive before launching OmniCast. GitHub lists installers and checksums under **Releases → Assets**. [Latest release](https://github.com/sabbirimon/OmniCast/releases/latest) · [Project website](https://imon.com.bd/omnicast/)

| Platform | Download |
| --- | --- |
| Windows 11 | [x64](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Windows-x64.zip) · [ARM64](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Windows-ARM64.zip) |
| macOS | [Apple silicon](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-macOS-Apple-Silicon.zip) · [Intel](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-macOS-Intel.zip) |
| Debian 13 | [amd64 DEB](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-amd64.deb) · [arm64 DEB](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-arm64.deb) |
| Enterprise Linux 10 with EPEL | [amd64 RPM](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-amd64.rpm) · [arm64 RPM](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-arm64.rpm) |
| Alpine edge | [x86_64 APK](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Alpine-x86_64.apk) · [aarch64 APK](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Alpine-aarch64.apk) |
| Windows Bluetooth calling companion | [x64 MSIX](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Calling-x64.msix) · [ARM64 MSIX](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Calling-arm64.msix) |
| Mobile companions | [Android debug APK](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Mobile-debug.apk) · [iOS sideload IPA](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-iOS.ipa) |
| Portable Linux | [x64 archive](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.5/OmniCast-Linux-x64.tar.gz) |

Windows builds use the project’s self-issued signing identity. macOS builds are ad hoc signed, the Android APK is debug signed, and the iOS client requires your own provisioning. See the release assets for Alpine keys and the signed checksum list. [Release and verification notes](docs/RELEASE.md) · [iOS Xcode project](ios/) · [Machine-readable project guide](llms.txt)

## Connect your first phone

Open **Devices → Add phone**. You can add a second phone while a mirror is running. USB scanning shows phones Studio can identify on a data cable, including supported devices with limited access.

<details>
<summary>See the Add phone dialog with example USB devices</summary>

![Add phone dialog showing Android USB scanning, Wi-Fi pairing and Apple screen-sharing setup](docs/images/add-phone.png)

</details>

| Connection | On the Android phone | In Studio |
| --- | --- | --- |
| **USB** | Open **Settings → About phone** and tap **Build number** seven times. On Samsung, look under **Software information**. Enable **USB debugging** in Developer options, connect a data cable, unlock the phone, and approve the debugging prompt. | Choose **Scan USB**, close the setup dialog, select the USB connection, and choose **Mirror & Control**. Choose **View only** to watch. |
| **Wi-Fi** · Android 11+ | Join the same local network as the computer. In **Developer options → Wireless debugging**, choose **Pair device with pairing code**. | Choose **Add phone → Pair over Wi-Fi** and enter the pairing address, port, and six-digit code. If the phone stays offline after pairing, choose **Connect** and use the connection address on the main Wireless debugging screen. QR pairing is also available. |

**Using a phone as the controller?** Install OmniCast Mobile on the controlling Android device and connect the target Android phone over USB OTG or wireless debugging. [Android controller guide](android/README.md)

**Sharing an iPhone or iPad screen?** Install the iOS 16+ companion using the signing instructions. Open **Add phone → Open screen sharing**, create a pairing link, then start the broadcast on the Apple device. Apple tiles are view-only. The receiver was tested with a synthetic frame. Physical iPhone capture remains unverified. [iOS setup](ios/README.md) · [Validation](docs/STATUS.md)

## Use the live wall

![Group control diagram showing which phones receive a tap with touch sync off and on](docs/images/group-control.svg)

1. Connect a second Android phone, open **Group control**, and check the two phones under **Devices**. Or click **Select online**. The **Live device wall** opens automatically, with a named tile for each phone. Studio counts a recognized phone once if both USB and Wi-Fi are connected.
2. Clear **Sync touch to group** and try a tap on one tile. Enable it when you want the same action on all selected Android screens. For setup work, open the same app and page on each phone first.
3. Choose **Columns** and **Stream quality** for your display. Use **Full screen** above the wall for the entire group, or **Full screen** on a tile for just that phone. Each tile reports frame rate, video bitrate, and battery level.
4. To reuse the selection, choose a **Lead phone**, enter a **Group name**, and click **Save group**. To use separate desktop windows, choose **Open tiled windows**. With the patched native client, completed taps, holds, and straight swipes on the lead window reach the followers. The embedded wall also sends movement during a drag.

| Control | What it does |
| --- | --- |
| Click, drag, scroll, or type on a focused live tile | Sends input to the tile or to the group according to **Sync touch to group**. |
| Right-click / middle-click | Sends Android **Back** / **Home**. **Shift + right-click** forwards the secondary mouse button to apps that handle it. |
| Bottom navigation bar or **Phone controls** | Applies the chosen action to every selected Android phone, including when touch sync is off. **Close all apps** clears visible recent tasks. Android decides which tasks it keeps. |
| **Close apps on this phone** beneath a live tile | Clears Recents on that phone alone, including in full screen with touch sync enabled. For the group, use **Close all apps on selected phones** above the wall. For a single device in **Devices**, use **Mirror & record → Close all apps**. |
| **Keyboard tap shortcuts** | Choose a letter or digit, click **Set target**, then click the spot on the lead snapshot. Focus a live tile and press the key to tap that location. |
| **Capture previews** / **Send text** | Capture still images on demand, or send text to the selection. The live wall supports Unicode paste. The ADB preview accepts printable ASCII. |

## On-screen HID controls

Open **Virtual keyboard & mouse** from Devices, Group control, or Game control. Choose **ADB · USB or Wi-Fi** for authorized Android connections. Choose **Direct USB · without debugging** for a supported Android handset on a data cable. Direct USB provides input only. Set the default under **Settings → Input and clipboard → On-screen input connection**.

![On-screen HID keyboard with transport and phone selectors, modifier keys, navigation row, number pad and mouse tabs, using a demonstration USB target](docs/images/virtual-input.png)

Tap a modifier, then a key, to send a shortcut. The **Mouse** tab supports relative movement, scrolling, five buttons, and drag lock. Under **Game shortcuts**, select a game profile and save a key combination or mouse click. Export the profile to reuse those shortcuts. Closing or disconnecting the panel releases the virtual devices.

## Stream live

Open **Settings → Live streaming → Sites & credentials** to assign destinations to phones. Choose **Start assigned broadcasts**, or press **Go live** on one device. Up to three independent outputs share each phone’s encoded media. The panel supports session-only or encrypted keys, individual output status, retries, and simultaneous local recording. [Streaming setup](docs/STREAMING.md)

## Download videos

Open the **Downloads** tab, paste the link of a video, and let it run in the background.

1. Paste a link and press **Add to queue** to choose its quality. For a batch, paste one link per line. Each video uses its best available quality.
2. Choose the video quality. If the video has no sound of its own, the separate audio track is listed on its own.
3. Leave **Merge the audio track into the video** ticked to get one file with picture and sound. Untick it to save only the selected video track.
4. Choose where the file is saved with the **Downloads folder** picker, then press **Download**.

| Feature | What it does |
| --- | --- |
| **Queue** | Choose 1, 2, 3, or 5 parallel downloads. Pause or resume the queue together, or control each job separately. |
| **Pause / Resume / Stop** | Pause keeps the parts on disk so the download continues from the same offset. Stop discards them. |
| **Resuming correctly** | The manager remembers the server's `ETag`/`Last-Modified` and the byte ranges already on disk. If the file changed on the server, the resume is abandoned and restarted rather than splicing two different versions together. |
| **Expired addresses** | When a signed media address dies with `401`, `403` or `410`, the address is asked for again and the missing part is fetched from the new one. The parts already on disk are kept. |
| **The merge** | Video and audio are joined with FFmpeg in three steps — copy both, copy the video and re-encode the audio, then re-encode both. Each result is verified with `ffprobe` and must hold one video and one audio stream before it is accepted. The finished file is moved into place only after it passes. |
| **Connection budget** | The machine's connections are shared among the running downloads, and each one ramps up from a single connection so a slow server is not hammered at the start. |

`yt-dlp` and `ffmpeg` are bundled with the app, so nothing has to be installed; the system copies are used when they are not. A direct link to a media file (`.mp4`, `.m4a`, `.webm`) bypasses the resolver entirely. The design follows the patterns of gopeed, libreget and videodl, but none of their code was copied — those licences do not allow it. [Download manager details](docs/DOWNLOADS.md)

## Control a game

Studio mirrors a real phone; Android still runs and renders the game. The controls are forwarded as real input, so the game sees a real device rather than a remote desktop.

| Setting | What it does |
| --- | --- |
| **Gaming preset** | **Settings → Use gaming defaults** fills the form with physical keyboard and mouse emulation through UHID, gamepad forwarding, and keep-awake. Start with USB, a 60 fps cap and H.264; 90 and 120 fps are offered when the phone supports them. |
| **Gamepad mode** | **Off**, **Forward it as a USB gamepad** (UHID — the mode Android's own gamepads use, and the one that works without OTG), or **Forward it over the accessory protocol** (AOA). |
| **Physical keyboard and mouse** | The phone receives a real USB HID keyboard and mouse, so games that expect a physical controller work without a keyboard mapper. The pointer-capture shortcut releases the mouse back to the computer. |
| **Per-game profiles** | A profile is stored per Android package, with its own controls, frame rate and display preferences. It follows the game rather than the phone, so the same profile works on two phones. The export is versioned and carries no serial number, address or device name, so a profile is safe to share. |
| **Controller mapping** | **Game control** holds a profile per game, and the mapping editor says what each controller button does on the phone screen instead of reaching the game. A button can **tap the screen** (place the tap on a picture of the screen), **swipe** (tap the start and the end), **send a key**, or **play a macro**. The mapping is applied by the mirror itself, so it works even when the controller is passed to Android as a real gamepad. |
| **Macros** | The macro recorder remembers a series of taps and keys in order, with the time between them, and a macro can be bound to a controller button. A macro is a list of steps, so it can be edited, exported with the profile and replayed on every press of the button. |
| **Rumble** | A game that asks the phone for a rumble gets one: the phone sends the force feedback report back and the rumble is played on the physical controller. The strong motor, the weak motor and the two triggers are all carried. |
| **More than one pad** | Each controller gets its own report descriptor and its own product id, so Android keeps the pads apart and the rumble of one pad is not played on another. |
| **When the phone refuses a gamepad** | The phone checks whether it may open the UHID device and reports the answer. If it may not, Studio says so plainly — *"This phone does not allow a USB gamepad, so the controller is not forwarded to it"* — and the rest of the mirror keeps working. |

Mapped letter and digit shortcuts also work when a live wall tile has focus: the tile uses the lead phone's normalized target positions, and **Sync touch to group** decides whether the mapped tap goes to the tile or to the whole group. [Gaming controls plan](docs/GAMING.md)

## Type, paste and watch a session

**Android key input** under **Phone controls** sends text and navigation to an authorized device. Focus a text field on the phone before typing. The separate **Dial pad** lets you enter and review a number before opening the Android dialer.

**The clipboard** travels in both directions. **Send computer clipboard** puts the text you copied on this computer onto the phone, and **Read phone clipboard** brings what you copied on the phone back to this computer. A text box lets you send and paste something else. The clipboard is never written to a log or a file: it only travels between the computer and the paired phone.

**Session statistics** sits under the transfer rate. It shows how long the session has been running, the rate in each direction, the resolution and frame rate the session negotiated, the encoder and decoder in use, and how long the recording has been going. The timer keeps counting while the session runs.

**Where the recordings go** is chosen next to the record button. Set a folder once and every recording lands in it, named after the phone and the time, without a dialog each time. Without a folder, the usual save dialog asks.

**Advanced capture** exposes the scrcpy flags that the engine understands but the form used to hide: always-on-top, the window position and size, a borderless window, the render driver, the codec options, the crop, the audio settings, the camera settings, and the shortcut that lifts the mouse. The choices are remembered with the rest of the settings.

## Choose where the sound is heard

Choose where the mirror plays the phone’s sound. The choice is in **Settings → Sound management**, and also next to the sound source in the **Mirror & record** panel.

| Route | Where the sound is heard |
| --- | --- |
| **On the phone** | Audio stays on the handset. This is the default route. |
| **On this computer** | The sound is played through the computer’s speakers. |
| **On the other phones** | The sound is taken from the phone and played by the other phones that are mirrored, so a room of phones hears the same thing. This computer stays quiet. |
| **On the phone and this computer** | Plays on both with supported Android 13+ media sources. |
| **Nowhere (muted)** | Silences playback. |

The **source** says *what* is heard — muted, the phone's media sound, or the phone's microphone. The **route** says *where* it is heard. The two are separate: muting stays muting on every route, and the route selector is hidden while the sound is muted. The choice is remembered with the rest of the settings and is applied to the group wall as well, where the lead phone takes the sound and the follower phones make it on their own speakers.

## Install apps and restore a setup

Open **Group control → Batch operations** after selecting the destination phones. Results appear per phone so you can identify a failed installation or transfer.

| Task | Steps |
| --- | --- |
| Install apps | Click **Install APKs** and choose one or more standalone `.apk` files. To start an installed app, enter its Android package ID and select **Launch app**. |
| Send files or save screenshots | Choose **Send files** to distribute desktop files, or **Export screenshots** to save a separately named image for each phone. For one phone, you can also drop files onto **Devices → Files & backup**. |
| Copy a setup from a phone | On the source phone, open **Devices → Files & backup → Back up folders**. In **Group control**, select the destination phones, click **Restore setup folder**, and choose the backup on your computer. Review the folder list before confirming. Files at matching paths will be replaced. |

To distribute apps and shared files together, choose a local folder arranged like this. Each subfolder is optional. Shared-folder restores also support `DCIM`, `Pictures`, `Movies`, and `Music`. Use each app’s migration flow for accounts and private data.

```text
Studio setup/
├── APKs/
│   └── inventory.apk
├── Download/
│   └── catalog.csv
└── Documents/
    └── setup-guide.pdf
```

## Record and schedule actions

1. In **Group control → Record and replay actions**, click **Record**, perform the setup steps, and click **Finish recording**. Give the sequence a name and select **Save**. Its actions, timing, and submitted text are stored on this computer.
2. Select the destination phones. Choose **Replay** to run it once. **Export sequence** and **Import sequence** let you move the sequence as JSON between Studio installations.
3. To run it later, choose a local start time and click **Queue sequence**. Leave the time empty to run next, or select **Every 24 hours** to repeat. Studio keeps the actions and phone identities selected when you queued the job.
4. Open **Task queue** for per-phone run history, cancellation, or retry. A phone that fails a step skips subsequent steps. Failed and interrupted runs wait for a manual retry.

Keep Studio running for scheduled work. The desktop executable also accepts `--task-worker` to use the same queue without opening the Studio window. On macOS, use `OmniCast.app/Contents/MacOS/OmniCast`. The Linux worker requires a graphical session. After host downtime, a recurring job runs once and advances to its next future slot.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| USB phone is missing or unauthorized | Unlock it, use a data-capable cable, enable USB debugging, and approve the computer on the phone. Windows may need the OEM USB driver. Linux may need Android udev rules. |
| Two phones selected, one picture visible | Find **Live device wall** beside the device list. **Lead phone snapshot** shows one still image. If streaming was stopped, click **Start live wall**. |
| Snapshot or live tile is black | Use **Check screen** on the tile or under **Devices → Mirror & record** while the affected app is open. Studio checks whether the phone is asleep and whether the focused window on its main display requests capture protection. **Wake this phone** and **Home on this phone** in the result affect only that phone. |
| A Xiaomi, Redmi, or POCO phone streams but ignores navigation | If MIUI reports an input permission error, enable **USB debugging (Security settings)** on the phone, restart it, and reconnect. |
| Group control is missing | Check which build you opened. The v2.1.1 preview predates the Studio wall. Use the current source build and restart Studio after replacing an older copy. |

A protected app window can go black while the mirror stays connected. When Android confirms window protection, Studio marks the affected dark live tile or native session. The same stream shows the next shareable screen automatically. A protected video inside an otherwise visible app may have its own capture rules. [Android secure windows](https://developer.android.com/security/fraud-prevention/activities#flag_secure)

**Listen when the mirror goes dark.** Choose **Devices → Mirror & record → Start TalkBack**, or choose **Listen with TalkBack** under the affected live tile when the dark-screen suggestion appears. The button targets that phone even when group touch sync is enabled. Studio checks the reader and the phone’s accessibility audio output. The Devices dashboard also suggests TalkBack when the selected native screen mirror stays dark. Video resumes when a shareable screen returns.

On first use, choose **Open Android accessibility settings → TalkBack**. Turn on **Use TalkBack** there, or assign **TalkBack shortcut → Hold volume keys** to TalkBack alone. Once assigned, Studio can start the reader with Android’s volume-key shortcut. Confirm Android’s first-use prompt if it appears. If the reader is still off, choose **Start TalkBack** again. Listen on the phone’s speaker or connected audio output. Swipe right or left to hear another item and double-tap to activate it. Each app determines which controls it describes. [Google’s TalkBack guide](https://support.google.com/accessibility/android/answer/6007100)

To navigate from the Mac keyboard, select **Keyboard input → Physical keyboard (UHID)** before opening **Mirror & Control**. Focus the mirror and press the TalkBack modifier with the right or left arrow to hear the next or previous item. Use right Option for an Alt-based keymap or right Command for the enhanced Mac keymap. [TalkBack keyboard shortcuts](https://support.google.com/accessibility/android/answer/6110948?hl=en)

**Using an AQUOS R7 with a broken panel.** Sharp lists the R7 as supporting DisplayPort Alt Mode. While USB mirroring still works, pair Studio over Wi-Fi and verify that connection. Then use a compatible USB-C-to-HDMI adapter from the phone directly to a TV or monitor. Test Home first. A protected app may also restrict external output. [Sharp’s wired display guide](https://k-tai.sharp.co.jp/appli/useful/photo/01tv.html)

## Remote support and connection settings

| Connection | What you can do |
| --- | --- |
| Android phone or tablet over USB or authorized Wi-Fi | Mirror and control it from Studio or another Android device. In OmniCast Mobile use the stream menu for Android navigation, screen rotation and a PNG snapshot. |
| Android screen shared over the LAN | In Studio choose **Group control → Receive a phone screen over Wi-Fi** and create a pairing link. On Android choose **Share screen**, enter the link, and approve Android’s screen-sharing prompt. End sharing from the app or its foreground notification. |
| Windows, Linux or Mac computer | Choose **Remote computer** and enter the partner’s RustDesk ID, or select RDP or VNC and enter the host and port. RustDesk handles passwords and approval in its own window. OmniCast opens a compatible installed remote desktop client. Enable the matching remote desktop service on the computer first. |
| iPhone or iPad | The iOS companion shares video to Studio through ReplayKit. Studio displays the share as a view-only tile. |

**Power and boot modes.** Devices shows the commands available on each Android connection. Select **Return to normal boot** in recovery, sideload, ADB bootloader, fastboot or fastbootd. Fastboot control requires Android SDK Platform-Tools on the computer. Recovery firmware may require selecting **Reboot system now** on the device. Studio identifies Apple DFU and Qualcomm 9008 over USB and shows guidance for exiting those modes.

On the AQUOS R7, **Safe mode…** can open the phone’s power menu. Touch and hold **Power off**, then confirm on the phone. **Restart normally** exits safe mode. The R7 turns on airplane mode when entering safe mode, so use USB if you need to stay connected. [SoftBank AQUOS R7 manual](https://www.softbank.jp/mobile/support/manual/smartphone/aquos-r7/detail/61585/)

**Remote input plugin.** On Android 8–13, enable **OmniCast Remote Input** in Android Accessibility settings and choose **Allow remote input** for a full-screen share. It supports taps, long presses, swipes, Back, Home and Recents. Android 14 and later offer app-specific screen sharing. OmniCast uses the authorized ADB connection for remote control on those versions. Android conceals protected window content from ordinary screen captures.

**Mobile settings.** The settings icon on the home screen opens resolution, frame rate, bitrate, device audio, screen-sharing size and frame rate, wireless setup, and the shortcut to manage the remote input plugin. ADB streaming and LAN screen sharing have separate quality controls.

**USB-assisted Wi-Fi setup.** With the automatic option enabled, OmniCast requests secure wireless debugging on an authorized Android 11+ USB phone. Studio’s Wireless manager shows the Wi-Fi address, current TLS connection port, and wireless debugging ID when available. If Android hides the port from Studio, OmniCast Mobile can look up the phone’s own advertised endpoint over the existing USB connection. You can also enter the connection address shown in Android’s settings. Studio checks the endpoint against the USB phone before using it. Approve any network trust request on the phone. For first-time pairing, use **Pair device with pairing code** in Android Wireless debugging and enter its temporary code and pairing port in the client. Use the connection port for subsequent connections.

**Mobile hotspots.** USB mirroring works while either device uses mobile data. For Wi-Fi handoff or LAN screen sharing, the devices must be able to reach each other. Connect both to the same hotspot with communication between clients enabled, or keep using USB. Separate hotspots and isolated clients can still time out even when Android displays a valid wireless debugging address.

## USB-C displays and video capture

For an AQUOS R7, connect a USB-C video adapter to the phone and an HDMI monitor or capture card to the adapter. Pair OmniCast over Wi-Fi first if the adapter will occupy the phone’s USB-C port. A direct USB data connection to a computer or another phone supports normal ADB mirroring. Physical video output requires a compatible video sink. [Sharp’s supported phones and adapters](https://k-tai.sharp.co.jp/appli/useful/photo/01tv.html)

- **Use a USB data cable without an adapter.** In Studio, open **Devices → External display** and select **Phone screen** to capture what you see on the phone. Choose **Create USB/Wi-Fi display** for an independent app display. Select its resolution and start it with Android Settings or the secondary launcher, then view or record it. Android removes the created display when the session ends. These options also work over an authorized Wi-Fi connection.
- **View or record a wired display in Studio.** In the same picker, refresh the list and select the wired display Android reports. If Android duplicates its main screen without exposing a separate display, use **Phone screen** or capture the signal with a card.
- **Check the output from the phone.** Install OmniCast Mobile on the source phone and open **This phone → Wired display output**. Select a presentation display to show color bars. Studio can also request the test over an authorized ADB connection. Stop the test to resume normal display content.
- **View it from another Android phone.** After connecting via USB or Wi-Fi, choose **Mirror phone screen**, **Create desktop** at 720p or 1080p, or a connected **Wired output**. A new desktop opens an app picker. During a stream, **Choose screen** switches sources and **Open app on desktop** launches another app on the separate display.
- **Capture a phone without ADB.** Open **Video capture** in Studio and choose any video input the computer reports. Two routes reach a phone: plug a USB capture device into the computer and the phone’s USB-C into it for a direct USB-C path, or connect the adapter’s HDMI output to a USB video capture card on the computer. Select the input and start preview, then choose **Record video** to save a video-only WebM. This path works independently of ADB, and it is video only — there is no way to send touches or keys back to the phone on it.

## Record a call or meeting

Open **Call capture**, select the connected Android phone, and choose **SIM / cellular**, **App voice call**, **App video call**, or **Group meeting**. Select **Screen + selected audio** to keep the phone display and sound together, or **Audio only** for a voice recording.

| Source | Capture path |
| --- | --- |
| **Cellular call · both directions** | Uses Android’s ADB voice-call source for uplink and downlink. Individual uplink and downlink sources are also available. |
| **App call · local mic + remote voice** | Android 14+ uses a voice-communication loopback policy for the remote party and the phone microphone for the local party. Start capture **before** placing, answering, or joining the app call so Android can attach its audio stream. This works by audio usage, so calling and meeting apps can use the same path. |
| **Phone playback**, **Phone microphone**, **Phone playback + microphone** | Alternative sources for the phone and app. Playback availability and microphone sharing depend on Android and app policy. |

Expand **Call details** to enter the number or account, contact, app name, direction, and notes. **Use foreground app** fills the reported package. Date, time, time zone, device, duration, selected sources, and save status are added automatically.

Choose **Start call capture**, select a computer folder, then use **Stop & save**. Studio creates a unique folder containing the media and a **call.json** sidecar. The **Call library** offers playback, folder access, and copying to a connected phone. Enable **Also copy finished media and details to this phone** for an automatic copy after saving. Phone copies go under **Movies/OmniCast/Calls** or **Music/OmniCast/Calls**. A failed phone copy keeps the computer recording and offers retry.

New call and meeting media files include their start date and time in UTC, the app or call source, a recording serial shared by the session, and a file number and label. For example, `2026-12-14T05-03-54Z_Meet_8f42a631bd1948ab-04_combined.mp4` is the mixed video. Audio-only mixes use M4A and separate remote voice uses WAV. The adjacent `call.json` maps filenames to their source, start time, time zone, serials, and captured tracks. The Call library can edit contact details and notes, rename a file, or move a computer recording folder to Trash. Copy again to send updated files to a phone.

FFmpeg combines the app-call remote stream with the screen and microphone. Source tracks are kept for review. When FFmpeg is available, Studio checks the beginning of the remote track for a silent signal and reports partial results. A signal or audio track still requires a listening check to confirm the voices. Protected content, capture policies, and OEM audio implementations can limit a recording. Let participants know you are recording.

The app-call policy helper is an edited fork of ShizuCallRecorder through CallVault. Its modified source, original reference, notices and license are bundled. [CallVault](https://github.com/madkongo/CallVault) · [ShizuCallRecorder](https://github.com/kitsumed/ShizuCallRecorder) · [Helper source and build information](src/vendor/callvault/BUILD.md)

## Browse storage with SocketSweep

Open **Storage**, choose an Android 9+ phone and a shared-storage folder, then select **Scan storage**. Studio uses the SocketSweep C++ daemon over an authenticated ADB-forwarded socket. The completed tree stays cached on the desktop, so opening folders and filtering filenames use that cached result.

Click a folder or a breadcrumb to navigate. Open an entry’s action menu to rename it, move a file to another scanned folder, or delete it from the phone. The size blocks show the largest entries in the current view. **Download** saves a file into a new local download folder. Enter a name and choose **New folder** to create it in the currently displayed phone folder. Studio rescans afterward to refresh the result. **Cancel scan** ends a running scan. Access errors and skipped entries remain visible in the scan summary.

SocketSweep’s native source, GPL license and pinned revision are bundled with Studio. [SocketSweep](https://github.com/VishnuSrivatsava/SocketSweep) · [Build information](src/vendor/socketsweep/BUILD.md)

## Pull files from the phone

A file that arrives on the phone can be pulled to the computer on its own, without anyone watching the screen.

Turn on **Pull new files from the phone** in the settings, choose the phone folder to watch — **Download**, **Documents**, **Movies**, **Music** or **Pictures** — and pick how often the phone is checked. Then choose the folder on the computer the files land in.

| Feature | What it does |
| --- | --- |
| **One folder at a time** | Only the folder you chose is watched, so the arrivals stay easy to reason about. The camera folder is not offered: those files are usually wanted as a backup, not one by one. |
| **Nothing is pulled twice** | The phone is asked for a listing of the folder, and only the files it has never seen before are pulled. A file that stays on the phone is not pulled again on the next check. |
| **Files stay together** | The files of one arrival land in their own timestamped folder, so a file that arrives on its own does not mix with the others. Two files of the same name both arrive: the second one gets a number before its extension. |
| **A half-written file waits** | A file that is still being written (`.partial`, `.tmp`) is left alone until it is finished. |
| **A failed file is retried** | A file that could not be pulled is not marked as seen, so the next check tries it again. |
| **The transfers wait their turn** | A phone that is busy with a transfer of its own is left alone until that transfer is done. |
| **On demand** | **Pull new files now** on the phone panel runs a check straight away, and **Show pulled files** opens the folder on the computer. |

## Configure Studio

Use **Find a setting** to find a control, the phone catalogue, or the issue report form. Clear the search to see all sections again. **Balanced**, **Low bandwidth**, **High quality**, and **Gaming** fill the form. Review the values and choose **Save settings** to apply them to new sessions.

| Section | What to choose |
| --- | --- |
| Appearance | Preview the accent, background contrast and row density. |
| Video quality | Set a resolution ceiling, frame rate, codec, bitrate and decoder preference. Choose **Automatic** for a device-dependent frame rate. |
| Input and clipboard | Set the virtual input connection, keyboard, mouse, right-click action, gamepad and clipboard behavior. |
| Connection recovery and Group wall defaults | Choose reconnect behavior, Wi-Fi fallback, tile quality, columns and synchronized touch. |
| Sound management and Call capture defaults | Choose playback routing, capture mode and whether to copy completed calls to the phone. |
| Live streaming | Configure a destination or open **Sites & credentials** to manage saved destinations and their device assignments. |

<details>
<summary>Preview the appearance controls</summary>

![Appearance settings with accent swatches, contrast options and row density](docs/images/appearance.png)

</details>

## Devices and sessions

Choose **Devices → Add phone** to scan a USB cable, pair a second Android phone over Wi-Fi, or open Apple screen sharing. Android mirroring and hardware telemetry require an authorized debugging connection. On Android devices with USB accessory HID support, choose **Direct USB** in the virtual keyboard and mouse panel for input without debugging. Set the default in Settings.

- Save a name and optionally open a muted mirror on USB reconnect. Saved devices remain visible when disconnected. Device names, timestamps, and up to 100 connection events stay in the app's local data folder.
- Open multiple mirrors, including USB and Wi‑Fi sessions for the same phone when it supports concurrent encoders. Each session has its own capture source and transfer rate. The **Active sessions** list lets you switch between and stop individual mirrors while others continue. The rate is the screen, audio, and input traffic through OmniCast, excluding USB or Wi‑Fi protocol overhead.
- With **Retry unexpected drops**, a USB mirror checks for the same phone over about 30 seconds. **Active sessions → Cancel** stops the checks. A missing phone does not count against the three USB restart attempts. Ten seconds of stable video restores the retry allowance.
- **Fall back from USB to Wi‑Fi** lets a mirror use the same phone's authorized wireless connection. If that drops too, the mirror can return to USB. Camera, microphone, and local recording sessions require a fresh start. If moving the phone repeatedly drops USB, check **Logs** and try a known-good data cable directly in another computer port.
- Open Android's Quick Settings, notifications, Cast, Location, Accessibility, Developer options, or About phone directly. Use Android's Quick Settings to change Wi‑Fi, Bluetooth, and mobile data. Switching off Wi‑Fi breaks a Wi‑Fi mirror.
- **USB** lists cable connections first. **Wireless debugging** below shows connected Wi‑Fi devices and nearby Android debugging services, with shortcuts to pairing or connection.
- OmniCast downloads and caches Google's [Play supported-device catalog](https://support.google.com/googleplay/answer/1727131). It uses the exact model code, brand, and codename to identify phones. The app includes four handset photos. For other identified models, it checks Wikimedia Commons for a licensed camera photograph and caches it for offline use. A newly fetched photo can appear on an open mirror. To use a local photo, open **Device information → Choose a device photo**. [Model coverage and logo sources](docs/DEVICE-CATALOG.md)
- **Settings → Phone model catalogue** exports the catalogue of more than fifty thousand phone models as a CSV, so it can be read in a spreadsheet or used in a script. The file names OmniCast, the version and the source of the list in its header, and it holds nothing about your phones and nothing about you: no serial number, no IMEI, no MAC address, no path.
- **Device information** reads Android build, chipset, CPU, RAM, storage, display, battery, IMEI, and current or factory Wi‑Fi MAC where Android exposes them. The current Wi‑Fi MAC can vary by network. The **About phone** shortcut helps you find identifiers Android keeps out of ADB.
- On Xiaomi, Redmi, and POCO devices that block standard input, OmniCast tries a physical USB HID mouse and keyboard through Android's UHID interface when available. Phone toolbar buttons that use standard Android input still need **USB debugging (Security settings)** followed by a restart.
- **Files & backup** accepts dropped desktop files or a file-picker selection and sends them to a new folder under Android Downloads and copies selected shared folders to a local backup. Android debugging must be authorized and shared storage must be readable.
- The backup summary counts files and bytes in completed folders only. Restore checks these totals for newer backups. It cannot verify file contents against the original phone. Keep the originals until you have checked the copies. A partial backup needs its original manifest to identify completed folders.

**Desktop mode** can remember the resolution and startup app for each phone. Mirror & record and Call capture also offer per-phone preferences for their recording and input controls. Choose **No startup app** to open the desktop by itself. External display has its own per-phone choice for source, size, audio and app.

Under **Settings → Advanced mirror options**, lock capture orientation before recording or streaming. For uneven wireless playback, try the 50 ms video buffer first. If sound breaks up, try the 100 ms audio buffer. Larger buffers delay what you see or hear. [Upstream video controls](https://github.com/Genymobile/scrcpy/blob/v5.1/doc/video.md#buffering) · [Audio buffering](https://github.com/Genymobile/scrcpy/blob/v5.1/doc/audio.md#buffering)

For phone-to-Studio sharing, Android Settings offers separate picture detail, frame rate and resolution controls. On iPhone and iPad, select **Data saver**, **Balanced** or **High detail** before starting the system broadcast. These choices persist across sessions. Each broadcast still uses a fresh Studio pairing link.

## Platform builds

The GitHub Actions workflows produce downloadable artifacts. **Package desktop apps** builds Intel and Apple Silicon macOS archives and Windows x64 and ARM64 archives. On Windows ARM64 the Studio runtime, mirror engine and window helper are native. The bundled FFmpeg and yt-dlp download helpers use Windows 11 x64 emulation.

**Linux distribution packages** builds Debian 13 DEB and Enterprise Linux 10 RPM packages for x86-64 and ARM64. They use the distribution's ADB and media tools. Alpine Edge packages use the distribution's musl Electron from the testing repository. Each Alpine build provides its public signing key alongside the APK. The Alpine APK is a Linux desktop package. The Android companion is a separate Android APK.

## Phone terminal and diagnostics

In **ADB tools → Ghostty device terminal**, choose the platform and target. The terminal uses a locally bundled Ghostty VT engine through the ghostty-web WebAssembly integration.

| Platform | Connection and operations |
| --- | --- |
| Android | Select an authorized device in Devices. Open its interactive shell, interrupt a command with Ctrl+C, or use the diagnostics and file shortcuts. |
| HarmonyOS / OpenHarmony | Install HDC from the HarmonyOS SDK and make it available on PATH. Enable developer mode and USB debugging, approve the computer and choose **Add phone → Open HarmonyOS tools**. Refresh the list and open the HDC shell for that target, or choose Read device info for its model and software version. |
| iPhone / iPad | Install libimobiledevice and trust the computer. Choose the paired device to query its name, product, OS version and build. For screen sharing, open the ReplayKit companion. |

[Ghostty](https://github.com/ghostty-org/ghostty) · [Ghostty for the web](https://github.com/coder/ghostty-web) · [HDC](https://github.com/openharmony/developtools_hdc) · [libimobiledevice](https://github.com/libimobiledevice/libimobiledevice)

## Hardware performance

In **Devices**, select an authorized Android phone and scroll to **Hardware performance**. **Live** samples the selected phone roughly every five seconds. Switch to **Manual** to pause polling, or use **Read now** for a single sample. Expand a gauge to see the scale, source and recent values.

![Hardware dashboard from an HONOR WIN showing processor, memory, battery, thermal, storage, LTE, Wi-Fi, acceleration and ambient light gauges](docs/images/hardware-performance.png)

| Component | What Studio can read when Android exposes it |
| --- | --- |
| Processor, memory and storage | CPU utilization, online cores, clock speeds, memory use and free storage. |
| Battery and clock | Charge level, health, temperature, voltage, charging limits, cycle count, learned and design capacity, device uptime and hardware real-time clock. |
| Sensors, cameras and microphones | Fresh motion and environmental readings, sensor inventory, Camera2 information, lens and sensor dimensions, and reported audio input routes. |
| Network and radio | Wi-Fi signal, frequency and link speed, current network route, LTE or 5G NR signal strength, modem firmware and radio hardware identifier. |

The screenshot shows one sample from an HONOR WIN. Android versions, vendors, current radio connections and active sensors determine which readings are available. An unavailable counter or sensor reading has no measured value.

## Logs and connection warnings

Click a connection banner to read the problem and suggested fix. Choose **Dismiss** to clear the sidebar banner. The details stay in **Logs**, and a new occurrence can alert you again.

Open **Logs → Manage logs** to export local history as JSON, open an archive for inspection, or delete records. With the menu expanded, **Delete entry…** acts on one row. The category picker covers connection problems, events, crash reports and all local logs. **Return to local logs** closes the archive view.

**Desktop mode** can remember the resolution and startup app for each phone. Mirror & record and Call capture also offer per-phone preferences for their recording and input controls. Choose **No startup app** to open the desktop by itself. External display has its own per-phone choice for source, size, audio and app.

Under **Settings → Advanced mirror options**, lock capture orientation before recording or streaming. For uneven wireless playback, try the 50 ms video buffer first. If sound breaks up, try the 100 ms audio buffer. Larger buffers delay what you see or hear. [Upstream video controls](https://github.com/Genymobile/scrcpy/blob/v5.1/doc/video.md#buffering) · [Audio buffering](https://github.com/Genymobile/scrcpy/blob/v5.1/doc/audio.md#buffering)

For phone-to-Studio sharing, Android Settings offers separate picture detail, frame rate and resolution controls. On iPhone and iPad, select **Data saver**, **Balanced** or **High detail** before starting the system broadcast. These choices persist across sessions. Each broadcast still uses a fresh Studio pairing link.

## Platform builds

The GitHub Actions workflows produce downloadable artifacts. **Package desktop apps** builds Intel and Apple Silicon macOS archives and Windows x64 and ARM64 archives. On Windows ARM64 the Studio runtime, mirror engine and window helper are native. The bundled FFmpeg and yt-dlp download helpers use Windows 11 x64 emulation.

**Linux distribution packages** builds Debian 13 DEB and Enterprise Linux 10 RPM packages for x86-64 and ARM64. They use the distribution's ADB and media tools. Alpine Edge packages use the distribution's musl Electron from the testing repository. Each Alpine build provides its public signing key alongside the APK. The Alpine APK is a Linux desktop package. The Android companion is a separate Android APK.

## Phone terminal and diagnostics

In **ADB tools → Ghostty device terminal**, choose the platform and target. The terminal uses a locally bundled Ghostty VT engine through the ghostty-web WebAssembly integration.

| Platform | Connection and operations |
| --- | --- |
| Android | Select an authorized device in Devices. Open its interactive shell, interrupt a command with Ctrl+C, or use the diagnostics and file shortcuts. |
| HarmonyOS / OpenHarmony | Install HDC from the HarmonyOS SDK and make it available on PATH. Enable developer mode and USB debugging, approve the computer and choose **Add phone → Open HarmonyOS tools**. Refresh the list and open the HDC shell for that target, or choose Read device info for its model and software version. |
| iPhone / iPad | Install libimobiledevice and trust the computer. Choose the paired device to query its name, product, OS version and build. For screen sharing, open the ReplayKit companion. |

[Ghostty](https://github.com/ghostty-org/ghostty) · [Ghostty for the web](https://github.com/coder/ghostty-web) · [HDC](https://github.com/openharmony/developtools_hdc) · [libimobiledevice](https://github.com/libimobiledevice/libimobiledevice)

## Hardware performance

In **Devices**, select an authorized Android phone and scroll to **Hardware performance**. **Live** samples the selected phone roughly every five seconds. Switch to **Manual** to pause polling, or use **Read now** for a single sample. Expand a gauge to see the scale, source and recent values.

![Hardware dashboard from an HONOR WIN showing processor, memory, battery, thermal, storage, LTE, Wi-Fi, acceleration and ambient light gauges](docs/images/hardware-performance.png)

| Component | What Studio can read when Android exposes it |
| --- | --- |
| Processor, memory and storage | CPU utilization, online cores, clock speeds, memory use and free storage. |
| Battery and clock | Charge level, health, temperature, voltage, charging limits, cycle count, learned and design capacity, device uptime and hardware real-time clock. |
| Sensors, cameras and microphones | Fresh motion and environmental readings, sensor inventory, Camera2 information, lens and sensor dimensions, and reported audio input routes. |
| Network and radio | Wi-Fi signal, frequency and link speed, current network route, LTE or 5G NR signal strength, modem firmware and radio hardware identifier. |

The screenshot shows one sample from an HONOR WIN. Android versions, vendors, current radio connections and active sensors determine which readings are available. An unavailable counter or sensor reading has no measured value.

## Logs and connection warnings

Click a connection banner to read the problem and suggested fix. Choose **Dismiss** to clear the sidebar banner. The details stay in **Logs**, and a new occurrence can alert you again.

Open **Logs → Manage logs** to export local history as JSON, open an archive for inspection, or delete records. With the menu expanded, **Delete entry…** acts on one row. The category picker covers connection problems, events, crash reports and all local logs. **Return to local logs** closes the archive view.

## Device notifications

Click the bell beside a device to see active notifications and the unread badge. OmniCast refreshes using authorized USB or wireless ADB while the app is running. Opening the bell loads app names, titles and available message text while the phone is unlocked. Open a card to read its details and mark it read in Studio. **All notifications** returns to the same place in the list. **Open app on phone** launches the originating app’s main screen. The red badge decreases by one and disappears at zero. **Mark all read** clears the Studio count for that device.

## ADB and recovery tools

Open **ADB tools** for the selected USB or Wi-Fi transport. **Open shell** starts an interactive Android terminal. Recovery actions can wake the screen, go Home, read device diagnostics, inspect common folders, export a screenshot, and show recent logs. Search the command guide, or view the installed ADB version’s full help.

If the display or touch is broken, an already authorized connection can still mirror and run these commands. **USB input without debugging** can simulate a physical keyboard and mouse with supported hardware. Use an external display if you need to see the phone before authorizing debugging.

## Display, gaming, and input

Settings covers keep awake, screen-off mirroring, hardware or software decoding, clipboard, fullscreen, quality, physical keyboard and mouse, and gamepads. **Keep Android display awake** applies to controllable screen mirrors over USB and Wi-Fi. In **Advanced capture**, create a fixed or flex virtual display and optionally launch an Android package on it. On Linux, a configured V4L2 loopback device can receive the captured video.

See [Control a game](#control-a-game) for the gamepad modes, the gaming preset and the per-game profiles.

[Gaming controls plan](docs/GAMING.md) · [Mirror engine architecture and credits](docs/SCRCPY.md) · [Feature comparison](docs/COMPARISON.md)

## Recording

Choose the phone screen or camera, a resolution, and a sound source. **Record video** writes MP4. **Record audio** writes M4A. Audio and microphone forwarding require Android 11 or later, and camera mirroring requires Android 12 or later. Android may reject capture or blank protected content.

The **Media + mic** recording option needs FFmpeg on the desktop's PATH. You can also set the FFMPEG environment variable before starting OmniCast. OmniCast captures two tracks from the target and combines them when recording ends. Device policies may prevent concurrent capture. If the mix fails, the original tracks are retained in the temporary recording folder shown in the error.

The microphone source is the **target phone's microphone**. OmniCast shows its own active mic or camera capture. Android's privacy indicators continue to show access by other apps.

**Where the file goes.** Choose a folder next to the record button and every recording lands there, named after the phone and the time, without asking each time. Without a folder, the usual save dialog asks where to put the file.

## Support OmniCast

Contributions help maintain OmniCast Studio, its native mirror engine, and its Android and iOS companions.

- **Development.** Keep OmniCast’s scrcpy patches compatible with upstream releases, including group gestures, capability detection, and native lead-window broadcasting. Improve mobile screen sharing, gaming controls, and multi-device automation.
- **Signing and distribution.** Help fund macOS and Windows release signing and maintain build and checksum verification for Windows x64, Linux x64, and both Mac architectures.
- **Hardware testing.** Test physical Android and iOS devices, USB-C video adapters, and capture hardware. Reproduce device-specific issues with debugging, screen sharing, and audio capture.
- **Documentation.** Improve setup and troubleshooting guides for wireless debugging, Linux video loopback, accessibility, and source builds.

You can also offer test devices, adapters, GPU time, or AI and cloud credits. Keep voucher codes, account details, and shipping addresses out of the public issue. [Draft a sponsorship offer](https://github.com/sabbirimon/OmniCast/issues/new?title=Sponsorship%20offer)

### Donate BNB

Send **BNB on BNB Smart Chain (BEP-20)** to `0x62d9Ef786555B59c218498B4ea94419951419A71`.

![QR code for the BNB Smart Chain receive address](src/ui/donation-qr.gif)


## Build from source

From the repository root, install the dependencies and start Studio.

```sh
npm ci
npm start
```

To create a desktop archive on macOS, choose one target. The packager writes the archive to `dist/` by default.

```sh
npm run package -- darwin        # Intel Mac
npm run package -- darwin-arm64  # Apple Silicon
```

The other desktop targets are `win32` and `linux`. Run `bash scripts/build-android.sh` to build the separate Android controller APK.

For desktop development, install Node.js 22.12 or newer and local ADB plus a compatible mirror client. The packaging script downloads checksum-verified engines and produces Intel macOS, Apple Silicon macOS, Windows x64, and Linux x64 archives. Use `git submodule update --init` to get the pinned engine source. The packaging host needs curl, unzip, tar, zip, and Go for the Windows helper. macOS packaging uses Apple's codesign and ditto.

On macOS and Linux, `bash scripts/build-mirror-engine.sh` builds the pinned native client with [OmniCast's source patch](scripts/omnicast-mirror.patch). The patch adds group gesture reporting, a capability probe, and OmniCast process identity. The build stages the client and matching Android server for development. Packaging automatically picks up the staged client for the target platform and CPU architecture. Set `OMNICAST_MIRROR_BINARY` for a host build or `OMNICAST_MIRROR_BINARY_DARWIN`, `_WIN32`, or `_LINUX` (with the same prefix) for a target-specific build. Packages made with the stock compatibility client support the group preview, device wall, and batch actions. Native lead-window broadcasting requires the patched client. Each distribution retains its upstream license.

The engine is upstream scrcpy with the patch on it, not a fork. The pinned release, the two places the native code lives, and the steps for rebasing onto a newer upstream are in [UPSTREAM.md](UPSTREAM.md). A release gate checks that the patch still fits the newest upstream before anything is built: `node scripts/check-upstream.cjs`. If the new engine does not work at startup, the app falls back to the engine that worked before, with its matching server, and says so in the Logs page.

The native client has its own tests, and they are part of the change check: `bash scripts/build-mirror-engine.sh --tests` builds the engine and then runs the native test suite, and a failing test fails the build. The test binaries are compiled with the assertions switched on even in a release build, because a release build would otherwise take them out. `bash scripts/test-mirror-native.sh` builds the same suite on its own, in a debug build, for when only the tests need running.

For local checks, run the JavaScript suite and the two Electron UI smoke tests from the repository root. The UI checks need a desktop display.

```sh
node --test --test-concurrency=2 test/*.cjs
node_modules/.bin/electron scripts/smoke-phase-d.cjs
node_modules/.bin/electron scripts/smoke-game-ui.cjs
```

The APK build needs JDK 17 or 21, Android SDK 36, NDK 28.2.13676358, and the SDK's CMake. See [mobile attribution](android/UPSTREAM.md) for the upstream project and native pairing dependency.

See [the project plan](docs/PLAN.md) and [validation status](docs/STATUS.md) for the release scope and checks.

### Calling from the computer

In **Call capture → Make a call**, select **Phone dialer** for an authorized Android phone, **System calling app** for Windows Phone Link or the computer’s telephone handler, or **Built-in Windows Bluetooth**. Settings can remember the preferred route. The built-in route requires Windows 11 24H2 or later, a paired hands-free-capable phone and the matching OmniCast Calling MSIX with a trusted publisher signature. Windows must grant phone-line access. Find paired phones, connect phone audio and select the line. Active calls offer answer, end and switching between PC and phone audio. The Bluetooth cellular route carries voice.

**Chat and meeting apps** lists installed apps on the selected Android phone or computer, including recognized versions of imo, Messenger, Telegram, WhatsApp, Snapchat, BIGO LIVE and Tinder. **Show all installed apps** includes other launchers. Open an app and select a contact or meeting there. Calls use that device’s available camera and microphone. Each service controls its calling and live features.

**Settings → App lock** starts off. After choosing a PIN or pattern, confirm it and select **Generate recovery code**. Save the code offline. **Forgot PIN or pattern?** consumes it once and sets a new PIN. Enroll a new recovery code and any supported biometric again after recovery.

In **Storage**, scan a phone folder and either drop computer files onto its file list or use **Paste files into this folder**. A new transfer subfolder prevents overwriting the originals. For the reverse direction, choose a phone file’s **Manage → Copy file to computer clipboard**, then paste in Finder or your desktop file manager. Choose **Prepare to drag to computer** to make the filename draggable. Staged files are kept locally and old transfer folders are cleared on a later launch.
