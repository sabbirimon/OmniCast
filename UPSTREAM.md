# Upstream

The engine that draws the phone's screen is **upstream scrcpy with a patch on
it**. This file records what is pinned, where our changes live, and how to move
to a new upstream release.

---

## The pin

| What | Value |
|---|---|
| Upstream | <https://github.com/Genymobile/scrcpy.git> |
| Pinned release | **v5.1** |
| Pinned revision | `3d624f8bab1295f3e8afc104296024128f62189a` |
| Where it lives | `third_party/scrcpy` — a git submodule |
| Server jar | `engine/android/omnicast-server`, built from the pinned tree with the OmniCast device-message patch |

The revision is read from the **git index**, not from `HEAD`:

```bash
git ls-files -s third_party/scrcpy
```

The submodule is checked out at a detached `HEAD`, and `HEAD` moves whenever
somebody checks out a different revision. The index is what the next commit
records, so the index is the honest answer — a build made before a commit
would otherwise build against the revision that is being replaced.

v5.1 was the newest upstream release when this was written. The release gate
below notices when that stops being true.

---

## Where our changes live

The native code is in **two places**, on purpose.

### 1. `native/` — the files we wrote

Eighteen files (18) that upstream has no opinion about:

```
app/src/omnicast_encoder.c        app/src/omnicast_encoder.h
app/src/omnicast_keyboard.c       app/src/omnicast_keyboard.h
app/src/omnicast_usb_panel.c      app/src/omnicast_usb_panel.h
app/src/omnicast_keymap.c         app/src/omnicast_keymap.h
app/src/omnicast_relay.c          app/src/omnicast_relay.h
app/src/omnicast_stream.c         app/src/omnicast_stream.h
app/src/omnicast_gamepad.c        app/src/omnicast_gamepad.h
app/src/omnicast_gamepad_input.c  app/src/omnicast_gamepad_input.h
app/tests/test_hid_gamepad.c
app/tests/test_omnicast_gamepad.c
```

The build **copies** these into the upstream tree. They are not a diff, so a
new upstream release can never conflict with them.

### 2. `scripts/omnicast-mirror.patch` — the edits to upstream's own files

The patch edits 38 upstream files, including `app/src/main.c`,
`app/src/cli.c`, `app/src/options.c`, `app/src/receiver.c`,
`app/src/input_manager.c`, `app/src/screen.c`, `app/src/util/net.c`, the
`meson.build` files, the server's `Controller.java`, `DeviceMessage.java`,
`DeviceMessageWriter.java` and `UhidManager.java`, and the recorder, FFmpeg configuration and upstream tests.

The build **applies** this patch with `patch -p1`.

**Only this patch can ever conflict with a new upstream release.** That is why
the split exists: it makes the conflict surface as small as it can be.

### Why not a fork?

A fork would need its own remote, its own pull requests, and its own merge
strategy for every upstream release. A patch needs one file and one `patch`
command. The trade is that a rebase is manual work — so the gate below makes
sure it is done at the right moment rather than discovered later.

---

## The release gate

The gate answers one question: **does the patch still fit upstream?**

```bash
node scripts/check-upstream.cjs
```

```
PASS  The patch fits upstream v5.1.
PASS  The engine announces the capabilities the app needs.
```

It is run automatically by `scripts/build-mirror-engine.sh` before anything is
built, and by the test suite (`test/upstream-release.cjs`).

**What it does**

1. The patch is applied to the **pinned** revision, in a temporary folder, with
   `--dry-run`. It must fit exactly. This half always runs, online or not.
2. The newest upstream release is read over the network. If it is newer than
   the pin, that revision is fetched and the patch is tried against it too.
   If it does not fit, the gate **fails** and says which version broke it.
3. The built engine is asked about itself (`--omnicast-capabilities`) and must
   announce `relay-v1`, `stream-v1` and `group-gestures-v1`.

**A newer upstream that the patch still fits is not a failure.** The app needs
nothing from upstream that it has not already been given, so an upstream
release that does not break the patch is simply another version the app works
on. The gate is not "please rebase"; it is "please do not break the build".

**Offline.** When upstream cannot be reached the gate says so and fails —
a release must not be built against a pin nobody has compared with upstream.
To build anyway:

```bash
OMNICAST_SKIP_RELEASE_GATE=1 bash scripts/build-mirror-engine.sh
node scripts/check-upstream.cjs --lenient
```

---

## Rebasing onto a new upstream release

When the gate fails, or when you decide to move to a newer release.

### 1. Fetch the new upstream

```bash
git -C third_party/scrcpy fetch --tags origin
git -C third_party/scrcpy log --oneline v5.1..v5.2
```

### 2. Point the submodule at it

```bash
git -C third_party/scrcpy checkout v5.2
git add third_party/scrcpy
```

The submodule commit is now staged. `git ls-files -s third_party/scrcpy` shows
the new revision.

### 3. Try the patch

```bash
git -C third_party/scrcpy archive v5.2 | tar -xf - -C /tmp/scrcpy-5.2
(cd native && find . -type f) | while read -r f; do
  mkdir -p "/tmp/scrcpy-5.2/$(dirname "$f")"
  cp "native/$f" "/tmp/scrcpy-5.2/$f"
done
patch -d /tmp/scrcpy-5.2 -p1 --dry-run < scripts/omnicast-mirror.patch
```

Every hunk must apply. Where one does not, upstream changed the lines the
patch expected. Open the file at the new revision and the patch, and move the
change to the new shape — **do not** re-generate the patch with `git diff` on
a dirty tree, because that would pull our `native/` files back into it and
undo the split.

### 4. Rebuild the patch

With the changes applied to a tree at the new revision:

```bash
git -C third_party/scrcpy archive v5.2 | tar -xf - -C /tmp/scrcpy-5.2
# apply your fixes there
cd /tmp/scrcpy-5.2 && git init -q && git add -A && git commit -qm base
# then diff against the pristine new revision, and write only the upstream edits
```

Then split it again so the `native/` files stay out of it:

```bash
python3 scripts/split-mirror-patch.py
```

### 5. Update the server pin

Build the phone-side server from the same revision and patch as the desktop client. With JDK 21, Android platform 37.0 and build-tools 37.0.0 installed, run `bash scripts/build-device-server.sh` and commit `engine/android/omnicast-server`. Update the SDK selections when the upstream server requires a newer API. The Android companion has its own client protocol and bundled server.

### 6. Build and test

```bash
export OMNICAST_LIBUSB_PREFIX=/usr/local/opt/libusb
bash scripts/build-mirror-engine.sh --tests
node --test "test/*.cjs"
node scripts/check-upstream.cjs
```

`test/mirror-patch.cjs` checks the split: the patch holds only the upstream
edits, every `native/` module is present, the two together carry every module,
and none of our file names exists upstream (a name collision would mean the
copy throws away an upstream file).

---

## The fallback engine

The build keeps the engine it replaces:

```
tools/omnicast-mirror-5.1     the previous engine
tools/scrcpy-server-5.1        the server that matches it
```

At startup the app asks the new engine about itself
(`--omnicast-capabilities`, six second limit). If it does not answer, hangs, or
does not announce the capabilities the app needs, the app falls back to the
engine that worked before — with its **matching** server, because a mismatched
server cannot talk to the client.

The Logs page says when this has happened, so that a fault is not blamed on
the phone.

---

## Facts about the pinned tree

- **The engine announces its own abilities.** `--omnicast-capabilities` prints
  one capability per line, plus `version:<n>`:
  ```
  group-gestures-v1
  relay-v1
  stream-v1
  stream-av-v2
  usb-input-v1
  gamepad-rumble-v1
  uhid-permission-v1
  version:5.1
  ```
  The linked FFmpeg build also lists each available output format as `stream-mux:<format>` and transport as `stream-protocol:<protocol>`.
- **The relay forwards anything that is not a video frame.** A standard scrcpy
  `INJECT_TOUCH_EVENT` packet passes through unchanged.
- **The engine lives in a macOS bundle** at
  `tools/OmniCast Mirror.app/Contents/MacOS/omnicast-mirror`, so its resources
  folder is the one the bundle sits in, not `path.dirname(binary)`.
- **The device server ships with the client.** Packaging replaces the upstream server with the patched DEX archive from this checkout.
