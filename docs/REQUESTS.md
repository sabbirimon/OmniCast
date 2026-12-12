# The open requests

Everything the owner has asked for that is not finished yet, in the order it
was asked. This is the checklist to work through, so nothing is lost between
sessions.

Each entry says what was asked, what was found, and what is still to do.

---

## 1. The mouse click did not work on the mirror

**Asked:** "why cant mouse click not working?" — with a screenshot of the phone
showing "System UI keeps stopping".

**Found:** The app was sending `cmd statusbar click-tile <spec>` for the new
quick settings tiles. That command takes a *component name*, not a tile spec,
and when it is handed a spec it crashes the phone's SystemUI:

```
java.lang.NullPointerException: ... ComponentName.flattenToShortString()
  on a null object reference
  at com.android.systemui.qs.external.CustomTile.toSpec(...)
  at ...CentralSurfacesCommandQueueCallbacks.clickTile(...)
```

The crash dialog then sits on the phone's screen and swallows every click
meant for the mirror, so the mouse looked broken.

**Fixed:** No tile is switched through the shade any more. Each switchable
tile has its own command, every one tried on a real phone and read back:

| Tile | Read | Switch |
|---|---|---|
| Wi-Fi | `settings get global wifi_on` | `svc wifi enable` / `disable` |
| Bluetooth | `settings get global bluetooth_on` | `svc bluetooth enable` / `disable` |
| Airplane mode | `settings get global airplane_mode_on` | `settings put global airplane_mode_on 1` / `0` |
| Do Not Disturb | `settings get global zen_mode` | `cmd notification set_dnd on` / `off` |
| Auto-rotate | `settings get system accelerometer_rotation` | `settings put system accelerometer_rotation 1` / `0` |
| Battery Saver | `settings get global low_power` | `settings put global low_power 1` / `0` |

**Verified:** all six toggle both ways on a real Sharp AQUOS R7, and the
phone's SystemUI process (pid 1054) is unchanged afterwards — no crash.

**Also:** `cmd netpolicy set restrict-background` is not a valid verb. Running
it dropped the ADB connection. The data saver tile is therefore never switched
by the app.

---

## 2. The quick settings should match the phone

**Asked:** "add more or show more options in quick settings based on device it
conneded, verious device will show extra setting match in those devices".

**Found:** Android shows a different set of quick settings tiles on every
phone, and the set is not guessed from the model. The phone says which tiles
it has, with two commands:

- `cmd statusbar get-status-icons` — the tile specs the phone's SystemUI knows
- `pm list features` — the hardware the phone carries

**Built:** `src/quick-tiles.cjs` reads both and offers only the tiles this
phone really has, grouped as *Connections*, *Device*, *Power and sound* and
*More*. A phone with no NFC radio is not offered an NFC tile; a phone with no
camera is not offered a camera tile. When the phone does not answer at all,
the hardware alone decides, so the panel is never empty on a phone that is
really there.

**Verified live:** 25 device tiles in 4 groups on the AQUOS R7.

**Still to do:** a tile with no safe command (Cast, Data Saver, Hotspot, NFC,
Location, and the rest) is shown as a dimmed note rather than a button. That
is deliberate — the app has no command for them that cannot break the phone —
but it should be explained in the panel itself.

---

## 3. The mirror timer was not visible

**Asked:** "where is timer after mirror?" — with a screenshot of the device
panel.

**Found:** the elapsed time was there, but inside the collapsed
`<details class="session-stats">` panel, so it was never on screen.

**Fixed:** an always-visible "Mirror up for m:ss" line now sits above the
statistics panel, and it ticks every second.

**Verified live:** 0:36 → 0:39 while watching.

**Still to do:** add the test coverage for the elapsed line and mark the task
done.

---

## 4. The performance panel should update live and say what was measured

**Asked:** "shouldnt this section has live update and turn on/off reporting
fear also no benchmark or others dettild mentioned" — with a screenshot of the
*Performance & capabilities* card.

**Found:**

- the meters were only read when the **Refresh** button was pressed, so the
  numbers were a snapshot of when the panel was opened, not live;
- the quick settings tiles had no on/off state at all — the user had to pull
  the shade down on the phone to find out what was on;
- the panel listed what the phone *can* do but nothing about what the app had
  actually *measured*.

**Fixed:**

- the meters and the tile states are now read again every five seconds while
  the device panel is open;
- every switchable tile carries its state, both as a word ("· on" / "· off")
  and as a marked button, and the header says how many are on;
- a **What was measured** section names the quick settings that are on, and
  what the mirror negotiated with the phone — the resolution, the frame rate,
  the encoder and the decoder;
- the capabilities now include the **screen refresh rate** the phone reports,
  which is the ceiling the mirror can ever reach.

**Still to do:** the app has no runtime measurement of its own input latency.
The honest thing is to measure it in the running app and show the real number
rather than quote a figure from a benchmark script. That is task #45.

---

## 5. The storage page cannot browse files

**Asked:** "cant works properly also cant navigate or browse files, no back
forward and other file mgt features!" — with a screenshot of the *Storage*
page.

**Found:** the page is a flat scan. It lists every accessible shared file in
one table with a **Download** action and nothing else. There is:

- no folder tree, so a file cannot be opened in its folder;
- no back / forward / up navigation;
- no rename, delete, move, open-with or share;
- no way to tell which folder a listed file is in.

**To do:**

1. read the folders, not just the files;
2. a folder tree on the left, the contents of the chosen folder on the right;
3. a history of visited folders, with back, forward and up;
4. the file actions — download, open on the phone, rename, move, delete, and
   copy the path;
5. show the folder each file is in when the list is flat.

---

## 6. The tasks that were already on the board

| # | Task | State |
|---|---|---|
| 45 | Video and transfer instrumentation | open |
| 50 | More streaming platforms and custom-site credentials | open |
| 51 | Audio and video capture section (mic and camera recorder) | open |
| 53 | `aria-pressed` on the toggles | partly done — the device tiles now carry it |
| 54 | SEO-friendly build info and a description | open |
| 55 | USB-C direct video capture, with no ADB | open |
| 56 | Update the phone companion app for the new features | open |
| 60 | Redesign the External display dialog | open |
| 61 | Full on-screen keyboard with layers | open |
| 73 | Package and ship to GitHub after the tests pass | open — needs the owner's go-ahead for the push |

---

## The rule that came out of all of this

**Never send a command to a phone that has not been tried on a real phone.**

The tile click crash was found because the app was sent a command whose
result had never been checked. Every command the app sends to a phone is now
either read-only, or has been run on real hardware and read back to confirm
what it did.
