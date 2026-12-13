<img src="src/ui/omnicast.png" width="72" alt="OmniCast logo">

# OmniCast Studio

Watch Android phones side by side on your desktop. Click a screen to control one phone, synchronize input across a group, or install the same apps and files on every selected device. Studio connects over authorized USB or local Wi-Fi.

![With two Android phones selected, turning sync off sends a tap to Phone A alone. Turning it on sends the tap to both phones. The group toolbar always acts on the selection.](docs/images/group-control.svg)

[Get Studio](#get-studio) · [Connect a phone](#connect-your-first-phone) · [Use the live wall](#use-the-live-wall) · [Stream live](#stream-live) · [Download videos](#download-videos) · [Control a game](#control-a-game) · [Sound](#choose-where-the-sound-is-heard) · [Install apps and restore a setup](#install-apps-and-restore-a-setup) · [Troubleshooting](#troubleshooting)

## Get Studio

The remote support preview includes Studio, the Android companion, and the iOS ReplayKit sender project. Extract the full desktop archive and launch OmniCast. [Preview release](https://github.com/sabbirimon/OmniCast/releases/tag/v2.1.4-r4)

| Platform | Download |
| --- | --- |
| Windows x64 | [OmniCast for Windows](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/OmniCast-Windows-x64.zip) |
| Apple Silicon macOS | [OmniCast for Apple Silicon](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/OmniCast-macOS-Apple-Silicon.zip) |
| Intel macOS | [OmniCast for Intel](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/OmniCast-macOS-Intel.zip) |
| Linux x64 | [OmniCast for Linux](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/OmniCast-Linux-x64.tar.gz) |
| Android 8+ ARM | [OmniCast Mobile APK](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/OmniCast-Mobile-debug.apk) |
| iPhone and iPad | [Sideload IPA](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/OmniCast-iOS.ipa) · [Xcode project for the screen-sharing companion](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/OmniCast-iOS-source.zip) |

The macOS apps are locally signed and the Android APK is debug signed. [Download checksums](https://github.com/sabbirimon/OmniCast/releases/download/v2.1.4-r4/SHA256SUMS.txt) · [Build from source](#build-from-source)

## Connect your first phone

| Connection | On the Android phone | In Studio |
| --- | --- | --- |
| **USB** | Open **Settings → About phone** and tap **Build number** seven times. On Samsung, look under **Software information**. Enable **USB debugging** in Developer options, connect a data cable, unlock the phone, and approve the debugging prompt. | Open **Devices**, select the USB connection, and choose **Mirror & Control**. Choose **View only** to watch. |
| **Wi-Fi** · Android 11+ | Join the same local network as the computer. In **Developer options → Wireless debugging**, choose **Pair device with pairing code**. | Open **Wireless manager** and enter the pairing address, port, and six-digit code. If the phone stays offline after pairing, choose **Connect** and use the connection address on the main Wireless debugging screen. QR pairing is also available. |

**Using a phone as the controller?** Install OmniCast Mobile on the controlling Android device and connect the target Android phone over USB OTG or wireless debugging. [Android controller guide](android/README.md)

**Sharing an iPhone or iPad screen?** The separate iOS 16+ broadcast client requires an Xcode build. Open **Group control → Pair iPhone or iPad**, create a pairing link, then start the broadcast on the device. Apple tiles are view-only. The receiver was tested with a synthetic frame. Physical iPhone capture remains unverified. [iOS setup](ios/README.md) · [Validation](docs/STATUS.md)

## Use the live wall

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

## Stream live

Studio can push a mirrored phone to a live platform the way OBS does. Pick the platform, paste the stream key, and start the mirror — the stream starts with it.

| Platform | Ingest | Format |
| --- | --- | --- |
| YouTube | `rtmp://a.rtmp.youtube.com/live2` | FLV |
| Twitch | `rtmp://live.twitch.tv/app` | FLV |
| Facebook | `rtmp://live-fb.rtmd.facebook.com/rtmp` | FLV |
| Kick | `rtmp://live.kick.com/app` | FLV |
| Cloudflare Stream | your WHIP endpoint URL | WHIP |
| Custom | any RTMP or WHIP URL | FLV |

1. Open **Settings → Live streaming** and choose the platform.
2. Paste the stream key into the password field. The key is **never written to disk** — it lives in memory and is handed to the mirror through the environment, so it does not appear in the process list either.
3. Start the mirror as usual and confirm the live preview in the platform's own dashboard.

The streaming is native: the client that already receives the phone's video and audio is the one that sends it out. The phone already encodes H.264 and the live containers carry H.264, so the normal path is a **remux** — the packets are copied into the container verbatim. No decode, no encode, no scale, no GPU work, and no added latency. A re-encode only happens when the destination cannot carry the phone's codec, and then the **hardware** encoder is chosen first (VideoToolbox on macOS, NVENC/QSV/D3D11VA on Windows, VAAPI on Linux). Software encoding is the last resort and logs a warning that names it. The decoder and the encoder get the same thread count, so a re-encode spreads over every core.

Two log lines tell you which path was taken: `remuxing the h264 the device produced: no encoding, no latency` means the fast path, and `using the hardware encoder …` means a re-encode was unavoidable. If the CPU climbs while streaming, a re-encode was taken when it should not have been.

[Live streaming details](docs/STREAMING.md)

## Download videos

Open the **Downloads** tab, paste the link of a video, and let it run in the background.

1. Paste the link, or press **Paste** to take it from the clipboard, then press **Add download**. The link is resolved and the quality picker opens.
2. Choose the video quality. If the video has no sound of its own, the separate audio track is listed on its own.
3. Leave **Merge the audio track into the video** ticked to get one file with picture and sound. Untick it to keep the two files apart.
4. Choose where the file is saved with the **Downloads folder** picker, then press **Download**.

| Feature | What it does |
| --- | --- |
| **Queue** | Up to five downloads run at once and the rest wait for a free slot, in the order they were added. |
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

Three things sit next to the mirror panel of a phone.

**The virtual keyboard** opens from **Phone controls → Virtual keyboard**. It is a full QWERTY layout with a sticky shift and a symbol layer, and every key is sent as a real key event, so the text appears in the Android field as each key is pressed. The **Dial pad** button opens the number pad instead, which dials the number.

**The clipboard** travels in both directions. **Send computer clipboard** puts the text you copied on this computer onto the phone, and **Read phone clipboard** brings what you copied on the phone back to this computer. A text box lets you send and paste something else. The clipboard is never written to a log or a file: it only travels between the computer and the paired phone.

**Session statistics** sits under the transfer rate. It shows how long the session has been running, the rate in each direction, the resolution and frame rate the session negotiated, the encoder and decoder in use, and how long the recording has been going. The timer keeps counting while the session runs.

**Where the recordings go** is chosen next to the record button. Set a folder once and every recording lands in it, named after the phone and the time, without a dialog each time. Without a folder, the usual save dialog asks.

**Advanced capture** exposes the scrcpy flags that the engine understands but the form used to hide: always-on-top, the window position and size, a borderless window, the render driver, the codec options, the crop, the audio settings, the camera settings, and the shortcut that lifts the mouse. The choices are remembered with the rest of the settings.

## Choose where the sound is heard

The mirror can send the phone's sound to three places. The choice is in **Settings → Sound management**, and also next to the sound source in the **Mirror & record** panel.

| Route | Where the sound is heard |
| --- | --- |
| **On the phone** | The phone keeps its own speaker and nothing is taken from it. This computer stays quiet. |
| **On this computer** | The sound is played through the computer's speakers. This is the default. |
| **On the other phones** | The sound is taken from the phone and played by the other phones that are mirrored, so a room of phones hears the same thing. This computer stays quiet. |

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

FFmpeg combines the app-call remote stream with the screen and microphone. Source tracks are kept for review. When FFmpeg is available, Studio checks the beginning of the remote track for a silent signal and reports partial results. A signal or audio track still requires a listening check to confirm the voices. Protected content, capture policies, and OEM audio implementations can limit a recording. Let participants know you are recording.

The app-call policy helper is an edited fork of ShizuCallRecorder through CallVault. Its modified source, original reference, notices and license are bundled. [CallVault](https://github.com/madkongo/CallVault) · [ShizuCallRecorder](https://github.com/kitsumed/ShizuCallRecorder) · [Helper source and build information](src/vendor/callvault/BUILD.md)

## Browse storage with SocketSweep

Open **Storage**, choose an Android 12+ phone and a shared-storage folder, then select **Scan storage**. Studio uses the SocketSweep C++ daemon over an authenticated ADB-forwarded socket. The completed tree stays cached on the desktop, so opening folders and filtering filenames use that cached result.

Click a folder or a breadcrumb to navigate. The size blocks show the largest entries in the current view. **Download** saves a file into a new local download folder. Enter a name and choose **New folder** to create it in the currently displayed phone folder. Studio rescans afterward to refresh the result. **Cancel scan** ends a running scan. Access errors and skipped entries remain visible in the scan summary.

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

**Settings** offers Balanced, Low bandwidth, High quality, and Gaming presets. A preset fills the form. Choose **Save settings** to apply it to new sessions. An unsaved-change indicator and a persistent save bar keep the status visible.

Video quality, input, clipboard, screen power and reconnect controls sit beside defaults for group wall quality, columns and touch sync, plus call-capture mode and phone copying. The power options resolve the conflict between keeping the display awake and starting with it off. Existing device photos and brand images have fallback icons for failed loads and unfamiliar models.

## Devices and sessions

- Save a name and optionally open a muted mirror on USB reconnect. Saved devices remain visible when disconnected. Device names, timestamps, and up to 100 connection events stay in the app's local data folder.
- Open multiple mirrors, including USB and Wi‑Fi sessions for the same phone when it supports concurrent encoders. Each session has its own capture source and transfer rate. The **Active sessions** list lets you switch between and stop individual mirrors while others continue. The rate is the screen, audio, and input traffic through OmniCast, excluding USB or Wi‑Fi protocol overhead.
- Screen mirrors can retry up to three times after an unexpected drop. If enabled, USB can fall back to an already authorized Wi‑Fi connection. Camera, microphone, and recording sessions require a fresh start after a drop.
- Open Android's Quick Settings, notifications, Cast, Location, Accessibility, Developer options, or About phone directly. Use Android's Quick Settings to change Wi‑Fi, Bluetooth, and mobile data. Switching off Wi‑Fi breaks a Wi‑Fi mirror.
- **USB** lists cable connections first. **Wireless debugging** below shows connected Wi‑Fi devices and nearby Android debugging services, with shortcuts to pairing or connection.
- OmniCast downloads and caches Google's [Play supported-device catalog](https://support.google.com/googleplay/answer/1727131). It uses the exact model code, brand, and codename to identify phones. An exact match can load manufacturer product photos or licensed photos from Wikimedia Commons. Device photos stay available offline after the first download. To use a local photo, open **Device information → Choose a device photo**. [Model coverage and logo sources](docs/DEVICE-CATALOG.md)
- **Settings → Phone model catalogue** exports the catalogue of more than fifty thousand phone models as a CSV, so it can be read in a spreadsheet or used in a script. The file names OmniCast, the version and the source of the list in its header, and it holds nothing about your phones and nothing about you: no serial number, no IMEI, no MAC address, no path.
- **Device information** reads Android build, chipset, CPU, RAM, storage, display, battery, IMEI, and current or factory Wi‑Fi MAC where Android exposes them. The current Wi‑Fi MAC can vary by network. The **About phone** shortcut helps you find identifiers Android keeps out of ADB.
- On Xiaomi, Redmi, and POCO devices that block standard input, OmniCast tries a physical USB HID mouse and keyboard through Android's UHID interface when available. Phone toolbar buttons that use standard Android input still need **USB debugging (Security settings)** followed by a restart.
- **Files & backup** accepts dropped desktop files or a file-picker selection and sends them to a new folder under Android Downloads and copies selected shared folders to a local backup. Android debugging must be authorized and shared storage must be readable.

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

The APK build needs JDK 17 or 21, Android SDK 36, NDK 28.2.13676358, and the SDK's CMake. See [mobile attribution](android/UPSTREAM.md) for the upstream project and native pairing dependency.

See [the project plan](docs/PLAN.md) and [validation status](docs/STATUS.md) for the release scope and checks.
