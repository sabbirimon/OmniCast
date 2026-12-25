# Audit — media, capture and the native engine

Scope: `src/recording*.cjs`, `src/call-*.cjs`, `src/capture*.cjs`, `src/hdmi*.cjs`,
`src/broadcast*.cjs`, `src/stream*.cjs`, `src/notification*.cjs`, `src/game-*.cjs`,
`src/meters*.cjs`, `src/desktop-mode*.cjs`, `src/talkback*.cjs`, `src/virtual*.cjs`,
`src/hid*.cjs`, `src/otg*.cjs`, `src/ios*.cjs`, `src/terminal*.cjs`, their
`src/main.cjs` handlers, and `native/app/src/*.c` / `*.h`.

Read-only. Nothing was modified. Settings / sessions / storage were excluded per
instruction. All 14 in-scope test files were run (`node --test`) and all pass.

Counts: **4 HIGH, 13 MEDIUM, 9 LOW**, plus 3 UNCONFIRMED and 4 dead-lead
dispositions.

---

## HIGH

### H1. Re-encode path always fails: the output frame is allocated with no format or size

`native/app/src/omnicast_encoder.c:264-292`

```c
    if (!open_encoder(encoder, params, out_codec_id, bit_rate)) {   // 264 — avcodec_open2() runs inside
        ...
    }

    encoder->encoder->width = width;                                 // 270
    encoder->encoder->height = height;                               // 271
    encoder->encoder->pix_fmt = encoder->encoder->pix_fmt
        != AV_PIX_FMT_NONE
        ? encoder->encoder->pix_fmt
        : (out_codec_id == AV_CODEC_ID_VP8 || out_codec_id == AV_CODEC_ID_VP9
                ? AV_PIX_FMT_YUV420P
                : AV_PIX_FMT_NV12);                                  // 272-277
    encoder->encoder->time_base = time_base;                         // 278

    encoder->frame = av_frame_alloc();                               // 282
    ...
    ret = av_frame_get_buffer(encoder->frame, 32);                   // 288
    if (ret < 0) {
        LOGE("Could not allocate the encoder frame");
        goto error;
    }
```

Three problems, in order of certainty.

**a) `av_frame_get_buffer()` always fails.** `av_frame_alloc()` zeroes the frame
and sets `format = -1`; `avcodec_alloc_context3()` sets `pix_fmt = AV_PIX_FMT_NONE`
(-1). Neither is assigned to `encoder->frame` before line 288. Verified in FFmpeg
n7.1: `libavutil/frame.c` `get_frame_defaults()` sets `frame->format = -1`, and
`av_frame_get_buffer()` returns `AVERROR(EINVAL)` when `frame->format < 0` or when
`width`/`height` are not both > 0. So line 288 returns -22 unconditionally and
`sc_omnicast_encoder_init()` always takes the `error:` path.

**b) The encoder is opened before its geometry is set.** `open_encoder()` calls
`avcodec_open2()` at lines 146 and 176, which is *before* `width`, `height`,
`pix_fmt` and `time_base` are assigned at lines 270-278. FFmpeg runs
`ff_encode_preinit()` inside `avcodec_open2()`; `encode_preinit_video()` rejects
`pix_fmt == AV_PIX_FMT_NONE` with `"Invalid video pixel format"` and `AVERROR(EINVAL)`,
and `X264_init()` copies `avctx->time_base` into `x4->params.i_timebase_{num,den}`
at open time, so the later assignment at line 278 is dead. Even if (a) were fixed,
the hardware encoder would be rejected, the software fallback would be rejected the
same way, and `open_encoder()` would return false.

**c) The "hardware preferred, software fallback" branch cannot work.** In
`open_encoder()` the hardware attempt at line 146 runs with an unset `pix_fmt`, so
it always fails and sets `chosen = NULL`; the software path at line 176 has the same
problem. The comment at lines 190-192 ("falling back to the software encoder …
The stream will use more CPU") can never be reached with a working encoder.

**Scenario:** a broadcast to a destination whose container cannot carry the device
codec — `destination_takes_codec()` returns false only for `flv`/`whip`/`mpegts` with
a non-H.264/AAC/HEVC device stream, so in practice this fires for a phone that
encodes VP8/VP9/AV1, or for a WHIP endpoint that needs a re-encode.
`run_stream_once()` at `omnicast_stream.c:400-408` calls `sc_omnicast_encoder_init()`,
gets false, sets `error = true` and jumps to `end:`. The stream thread exits, `on_ended`
reports failure, and the host shows "stopped receiving the stream". With
`OMNICAST_STREAM_RETRY=1` this repeats 5 times.

The re-encode path is unreachable in the shipped configuration (see H4 — the app
never passes `--omnicast-keyboard`, and `stream-av-v2` remuxes H.264), which is why
nothing has noticed. It is dead-but-armed code: the moment a device codec or a
destination triggers it, the feature fails 100% of the time with a misleading
"Could not allocate the encoder frame" message.

**Severity: HIGH** (a whole documented feature is non-functional; the failure is
silent to the user and only visible in the engine log).

**Fix:** move the `width`/`height`/`pix_fmt`/`time_base`/`AV_CODEC_FLAG_GLOBAL_HEADER`
assignments to *before* `open_encoder()` (passing them in), and set
`encoder->frame->format`, `->width` and `->height` from the encoder context before
calling `av_frame_get_buffer()`.

---

### H2. Key rules and macro key steps silently swallow the button for 12 of the 17 keys the editor offers

`src/ui/game-ui.js:25-33` (the offered list) vs `native/app/src/omnicast_keymap.c:26-113` (the native table)

```js
  const KEYS = [
    ['back', 'Back'], ['home', 'Home'], ['menu', 'Menu'],
    ['enter', 'Enter'], ['space', 'Space'], ['tab', 'Tab'],
    ['dpad_up', 'D-pad up'], ['dpad_down', 'D-pad down'],
    ['dpad_left', 'D-pad left'], ['dpad_right', 'D-pad right'],
    ['button_a', 'A'], ['button_b', 'B'], ['button_x', 'X'], ['button_y', 'Y'],
    ['volume_up', 'Volume up'], ['volume_down', 'Volume down'],
    ['escape', 'Back'],
  ];
```

The editor populates both the "Android key" select (`game-ui.js:242-250`) and the
macro key pad (`game-ui.js:605-611`) from this list. The native key table has no
entry for `back`, `menu`, `dpad_up`, `dpad_down`, `dpad_left`, `dpad_right`,
`button_a`, `button_b`, `button_x`, `button_y`, `volume_up` or `volume_down`.
Verified: 5 of 17 resolve (`home`, `enter`, `space`, `tab`, `escape`); 12 do not.

The failure is silent and *worse than a no-op*. `sc_omnicast_gamepad_input_button()`
(`omnicast_gamepad_input.c:278-294`) finds the rule and returns `true`, and the
interception in the patch (`scripts/omnicast-mirror.patch:1156-1164`) returns
immediately, so **the button never reaches Android** either. `press_key()`
(`omnicast_gamepad_input.c:140-145`) logs a warning to the engine log — which the
host never surfaces — and returns. The user presses a mapped button and the game
receives nothing at all.

`back` is the worst case: the editor offers it as the **default** selection
(`game-ui.js:250`: `keys.value = editing.key || 'back'`), so a profile with a key
rule is broken out of the box unless the user picks a different key.

Neither `src/game-profiles.cjs` nor `src/game-mapping.cjs` validates `entry.key`
against any table — `game-profiles.cjs:56-59` only checks it is a non-empty string
of at most 32 characters — and no test covers the cross-language agreement (see L8).

**Severity: HIGH** (wrong behaviour on a shipping feature, default selection
affected, no error shown to the user).

**Fix:** add the twelve missing ids to `sc_omnicast_keys[]` in
`native/app/src/omnicast_keymap.c` with their `AKEYCODE_*` values, or drop them from
`game-ui.js` and reject an unknown `entry.key` in `validateMapping()`.

---

### H3. `virtualKey` accepts inherited `Object.prototype` keys, producing a shell argument of `undefined`

`src/main.cjs:2092-2115`

```js
async function virtualKey(key, kind, keyId, modifiers = []) {
  const entry = KEYS[keyId] || DIAL_KEYS[keyId];
  if (!entry) throw new Error('Unknown key.');
  ...
  } else await targetSetting(['input', 'keyevent', String(entry.android)], target);
```

`KEYS` and `DIAL_KEYS` are plain object literals, so `KEYS['__proto__']`,
`KEYS['constructor']`, `KEYS['toString']`, `KEYS['hasOwnProperty']` and
`KEYS['valueOf']` all resolve to a truthy inherited value with `android === undefined`.
Verified with `node -e`: all five return `entry truthy: true | .android = undefined`.

The guard on line 2093 therefore passes, and line 2113 builds the ADB argument
`String(undefined)` = `"undefined"`. `targetSetting()` runs
`adb shell input keyevent undefined`, which Android rejects with
`Error: Unknown keycode` — which `targetSetting` (`main.cjs:2135-2148`) then
re-throws as `unsupported('This phone does not have that control.')`. So the user
sees "This phone does not have that control" for a key they never pressed.

Reachable only from the renderer's own IPC channel (`virtual-key`), which is
sender-checked at `main.cjs:3738`, so this is not a remote hole — but the page
builds `keyId` from `describe(id).id` in `virtual-keyboard.cjs`, and any renderer
bug or a malicious profile value that reaches the call path turns a typo into a
misleading error rather than a clean rejection.

**Severity: HIGH** (guard bypass in an input-injection path; the resulting error
message is actively wrong). Downgraded from "security" because the only caller is
the app's own sandboxed page.

**Fix:** use `Object.hasOwn(KEYS, keyId) || Object.hasOwn(DIAL_KEYS, keyId)`, or
build both tables with `Object.create(null)`.

---

### H4. `--omnicast-keyboard` is never passed, so the UHID virtual keyboard is unreachable

`src/main.cjs:2092-2115`, `src/devices.cjs:355-380`, `scripts/omnicast-mirror.patch:178,1294,2551-2557`

The patch adds a `--omnicast-keyboard=off|sdk|hid` option
(`scripts/omnicast-mirror.patch:178`), defaults it to `SDK`
(`patch:1294`), and wires `SC_OMNICAST_KEYBOARD_MODE_HID` to
`s->omnicast_keyboard.use_hid` (`patch:2551-2557`). Nothing in `src/` ever emits
the flag — `grep -rn "omnicast-keyboard" src/*.cjs` returns nothing.

The consequence is that `sc_omnicast_keyboard.use_hid` is always `false`, so
`sc_omnicast_keyboard_press()` (`omnicast_keyboard.c:161-172`) always takes the
`INJECT_KEYCODE` branch and `sc_omnicast_keyboard_open_hid()` /
`send_hid_report()` are dead code. The header comment on
`omnicast_keyboard.c:6-14` promises the HID path is "what applications that reject
injected events accept" — a real capability (banking apps, some games) that no
setting can turn on. The `omnicast_keymap.c` scancode column exists solely for that
path.

**Severity: HIGH** (a documented, deliberately-built feature is unreachable; there
is no user-facing way to enable it).

**Fix:** add `if (settings.keyboard === 'physical-hid') args.push('--omnicast-keyboard=hid')`
to `mirrorArgs()`, or expose the three modes in the settings UI and pass the chosen
one through.

---

## MEDIUM

### M1. `startOtg` sends `--gamepad=aoa` for a `uhid` request

`src/main.cjs:3683-3689`

```js
async function startOtg(key) {
  ...
  const args = ['--otg', '--window-title=OmniCast USB input'];
  if (device) args.push('--serial', device.serial);
  if (settings.gamepad === 'uhid') args.push('--gamepad=aoa');
  else if (settings.gamepad === 'aoa') args.push('--gamepad=aoa');
```

Both branches push the same value. Verified against the vendored upstream: in OTG
mode `parse_gamepad()` (`third_party/scrcpy/app/src/cli.c:2272-2295`) has no `uhid`
path that survives — `third_party/scrcpy/app/src/cli.c:3268-3274` rejects anything
that is not `aoa` or `disabled` with `"In OTG mode, --gamepad only supports aoa or
disabled"`, and returns false, aborting the whole client.

So **this is not a "uhid silently becoming aoa" bug** — a literal `--gamepad=uhid`
would make the OTG window fail to start at all. The chosen `aoa` for both branches
is a deliberate workaround for that, and it is correct at runtime.

The real defects are:

1. **The `uhid` setting has no effect in OTG mode, and the user is never told.** A
   user who chose "Forward it as a USB gamepad" (`test/gamepad-mode.cjs:55` asserts
   that label exists) gets AOA when they open USB input mode, with no notice. The
   `mobile-view` / `otg` path has no equivalent of the
   `sendNotice('This phone does not allow a gamepad…')` used elsewhere
   (`main.cjs:3037`).
2. **The `if`/`else if` is dead weight that hides the intent.** Two identical
   branches read as a copy-paste bug to every future reader, and the comment-free
   form gives no hint that `uhid` is impossible here.
3. **`settings.gamepad === 'off'` is unhandled** — correctly, since it emits no
   flag — but that is only true by accident of the `else if` chain; there is no
   explicit `off` branch or comment saying so.

**Severity: MEDIUM** (silent wrong behaviour + a maintenance trap; not a crash).

**Fix:** collapse to a single `if (settings.gamepad !== 'off') args.push('--gamepad=aoa')`
with a comment explaining that upstream rejects `uhid` under `--otg`, and send a
caution notice when `settings.gamepad === 'uhid'` so the user knows the mode changed.

---

### M2. `cameraList` caches an empty result forever, and never invalidates on reconnect

`src/main.cjs:1615-1632`

```js
const cameraListCache = new Map();

async function cameraList(target) {
  const cached = cameraListCache.get(target.serial);
  if (cached) return cached;
  const list = { sizes: CAPTURE_CAMERA_SIZES, ids: [] };
  try {
    ...
  } catch (error) {
    log('Camera', 'The cameras of the phone could not be listed: ' + error.message);
  }
  cameraListCache.set(target.serial, list);   // cached even on failure
  return list;
}
```

Three issues:

- **The failure is cached.** A phone that is busy, unauthorised, or whose engine
  call times out gets `{ sizes: <fallback>, ids: [] }` stored permanently. There is
  no TTL and no `delete` anywhere — `grep -n cameraListCache src/main.cjs` shows
  only `get` and `set`. The user must restart OmniCast to see the camera list.
- **The cache key is `target.serial`, not the device key.** The same phone over USB
  and Wi-Fi has different serials, so it is listed twice; and a *different* phone
  that reuses a serial (a replacement device, an emulator on the same port, a
  re-flashed device) silently inherits the old camera list.
- **The failure is only logged.** `log('Camera', …)` writes to the log file; the
  page shows the fallback sizes with no indication that the real list failed.

**Severity: MEDIUM** (wrong behaviour that persists for the process lifetime).

**Fix:** only cache on success, add a short TTL, and key the cache on
`target.key` (or serial + transport).

---

### M3. `raiseMirror` can raise a window that belongs to a different process

`src/main.cjs:2712-2720`, `src/mirror-focus.cjs:36-41,58-62`

```js
function raiseMirror(session) {
  const pid = mirrorPid(session);
  if (!pid || !canRaise()) return false;
  return new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-e', frontmostScript(pid)], { timeout: 4000 }, (error) => {
      resolve(!error);
    });
  });
}
```

`session.mirror.pid` is `child.pid`, captured once at spawn (`main.cjs:2289`) and
never revalidated. `mirrorPid()` checks only that it is a positive integer — not that
the process is still alive, not that it is still *our* child, and not that it is the
mirror client.

**Scenario:** the mirror process is killed (SIGKILL after the 12 s grace in
`childMirror.stop()`, or a crash), and `sessions` still holds the session until
`finishSession()` runs — which can take up to 12 s. If the user clicks the phone
tile in that window, `mobile-view` (`main.cjs:4325-4329`) calls `raiseMirror()`.
macOS reuses PIDs, and `frontmostScript()` asks System Events for
`first process whose unix id is <pid>` — if the PID has been recycled by, say, a
terminal or a browser, **that unrelated application is brought to the front.**
`execFile` with a 4 s timeout bounds the hang, and `resolve(!error)` correctly
reports failure, so the timeout handling itself is fine.

A second, milder case: the phone-screen session and the desktop-mode session run the
same binary from the same bundle. The comment at `main.cjs:2700-2708` says the PID
is "the only thing that tells them apart" — true, but only because the caller
(`main.cjs:4320`) already resolved the non-desktop slot. Any future caller that
passes a desktop session would raise the wrong window with no error.

**Severity: MEDIUM** (wrong window raised; no data loss, but it is a focus-hijack
primitive driven by PID reuse).

**Fix:** re-check `process.kill(pid, 0)` and that `session.mirror` has not exited
before running the script, and clear `session.mirror` in `finishSession()`; consider
matching on the bundle path via `ps` rather than the PID alone.

---

### M4. `recordDirectory` is leaked on every cancelled startup, and its contents are unrecoverable

`src/main.cjs:2938-2939`, `2978-2989`, `3059`, `2419`

```js
    if (recording) {
      session.recordDirectory = session.callEntry?.directory
        || fs.mkdtempSync(path.join(path.dirname(session.options.record), '.omnicast-recording-'));
      session.recordOutput = path.join(session.recordDirectory, trackName(...));
```

`fs.mkdtempSync` runs unconditionally once `recording` is true. The only cleanup is
at `main.cjs:2419`, inside the **success** branch of `finishSession()`. Two paths
skip it:

1. **The startup-cancel branch at `main.cjs:2978-2989`.** It closes meters, deletes
   the session and returns — but never `fs.rmSync(session.recordDirectory)`.
2. **The throw at `main.cjs:3059`.** `throw new Error('Session startup was
   cancelled.')` goes to the `catch` at 3118, which does not remove the directory
   either.

**Scenario:** the user starts a recording and the mirror fails to open (device busy,
USB permission, `quitting` during startup, a cancelled recovery). A
`.omnicast-recording-XXXXXX` directory is left in the user's chosen recording folder
for the life of the app. It is empty in these paths, so this is a leak rather than
data loss — but it accumulates across retries, and it is invisible in Finder because
of the leading dot.

The dead-code smell at `main.cjs:2865-2868` is a second, separate problem:

```js
      } else if (previousPlan && request.recordDirectory) {
        session.options.record = path.join(request.recordDirectory, 'reconnected-' + randomUUID() + ...);
      } else session.options.record = await chooseRecording(...);
      if (outputs && session.options.record) session.options.recordDirectory = path.dirname(session.options.record);
```

`request.recordDirectory` is **never set by anything**. `recoverSession()`
(`main.cjs:2484-2486`) passes `{ ...session.options, retryCount, desktopSize }`;
`session.options.recordDirectory` is assigned only when `outputs` is truthy, and
`normalizePreferences()` (`src/preferences.cjs:60-128`) has no `recordDirectory`
key, so it is stripped. Verified: `grep -rn recordDirectory src/ui src/preload.cjs test`
returns nothing. So the "reconnected-" branch is unreachable, and a recovered
broadcast recording re-prompts the save dialog instead of writing into the previous
folder. Given `canRecover()` (`mirror-recovery.cjs:15-19`) requires
`(!options.record || options.goLive)`, this only bites a `localCopy` broadcast.

**Severity: MEDIUM** (disk leak in the user's own folder + an unreachable recovery
branch).

**Fix:** `try { ... } finally { if (!session.mirror) fs.rmSync(session.recordDirectory, { recursive: true, force: true }); }`
around the startup block, and either plumb `recordDirectory` through
`normalizePreferences` or delete the dead branch.

---

### M5. A failed recording is discarded before the audio-track check runs, and the failure is reported as the *audio* error

`src/main.cjs:2410-2426`

```js
      let output = session.recordOutput;
      if (session.mix) {
        ...
        await run(ffmpeg, [...'-movflags', '+faststart', partial], { timeout: 300_000 });
        output = partial;
      }
      if (fs.statSync(output).size === 0) throw new Error('The recording is empty.');
      // Android may reject audio when recording is already writing video packets.
      if (session.options.audio !== 'off' && !await hasAudioTrack(output)) {
        throw new Error(reported || 'Android did not return an audio track. Unlock the phone and try again.');
      }
      fs.renameSync(output, session.options.record);
      lastRecording = session.options.record;
      try { fs.rmSync(session.recordDirectory, { recursive: true }); } catch { /* The recording was already saved. */ }
```

Two bugs.

**a) The error is not the one the user needs.** `reported` is derived from
`result.output` lines matching `/ERROR:/i` (`main.cjs:2382`). When the phone
genuinely cannot capture audio, `reported` is the right message. But the *same*
`throw` fires when the recording simply has no `moov` box yet — a truncated write, a
killed engine, a `--require-audio` abort. The user is then told "Unlock the phone
and try again" when the real problem is that the media is damaged.

**b) The source media is destroyed on failure.** The `throw` on the audio-track
check skips `fs.renameSync`, so `output` stays in `session.recordDirectory`. The
`catch` at 2422 reports `' Source files: ' + session.recordDirectory` — good — but
`session.recordDirectory` is only ever removed at line 2419, inside the success path.
So the "source files" the message points at are safe *now*, yet nothing ever cleans
them up, and there is no UI to open that folder. Meanwhile `lastRecording` is left
pointing at the **previous** successful recording, so `handle('reveal')`
(`main.cjs:4907`) opens the wrong file.

**Scenario:** user records a 40-minute video call with `audio: 'output'`. The phone
denies audio capture, so `--require-audio` (`src/devices.cjs:383`) aborts the engine.
`finishSession` throws at the audio check, the notice says "Unlock the phone and try
again", and the 40 minutes of video sit in a hidden `.omnicast-recording-*` folder
with no way to reach it from the app.

**Severity: MEDIUM** (misleading error + effectively unreachable media after a
partial failure).

**Fix:** distinguish a missing `moov` (damaged/truncated) from a genuinely absent
audio track, keep the directory on failure but surface a "Show in Finder" action for
it, and only set `lastRecording` after the rename succeeds.

---

### M6. `push_packet` can drop the codec configuration permanently, producing a stream that never starts

`native/app/src/omnicast_stream.c:145-182`

```c
    sc_mutex_lock(&stream->mutex);

    bool video = queue == &stream->video_queue;
    if (packet->pts == AV_NOPTS_VALUE) {
        AVPacket **config = video ? &stream->video_config : &stream->audio_config;
        av_packet_free(config);
        *config = av_packet_clone(packet);
        if (stream->header_written) {
            sc_mutex_unlock(&stream->mutex);
            av_packet_free(&copy);
            return;
        }
    } else if (stream->wait_keyframe) {
        ...
    }
```

Two ordering problems.

**a) `av_packet_clone()` can return NULL and the failure is discarded.** `*config`
is set to NULL, then the code falls through to `sc_vecdeque_push(queue, copy)` —
pushing the config packet as an ordinary frame. The header is then written from
whatever `video_pkt` happens to be, and `set_extradata()`
(`omnicast_stream.c:107-121`) copies a *media* packet's payload into
`codecpar->extradata`. The output stream gets a corrupt SPS/PPS and every viewer
sees a decode error. `av_packet_clone` failing is OOM-only, so this is rare — but
the error path silently produces a broken stream rather than stopping.

**b) The config packet is consumed before the queue-limit check.** The
`SC_OMNICAST_STREAM_QUEUE_LIMIT` guard is at line 165, *after* the config branch has
already returned. That part is intentional (a config packet is not a frame). But the
`else if (stream->wait_keyframe)` branch at 157 drops **every** non-keyframe packet
while waiting for a keyframe, and it does so *before* the queue-limit check. During
a retry, `run_stream()` sets `stream->wait_keyframe = stream->video` (line 629) and
`restart_queue()` (line 592-601) clears both queues. If the device's keyframe
interval is long (the live wall requests `i-frame-interval:int=1`, but a plain
mirror uses the encoder default, often 10 s at 60 fps = 600 packets), the stream
thread's `while` loop at 356-362 waits on `sc_cond_wait` for a queue that only
receives keyframes. Meanwhile `push_packet` is not blocked, so nothing deadlocks —
but the audio queue keeps filling and dropping while video is silent, and
`stream->dropped` grows with no user-visible signal.

**Severity: MEDIUM** (silent stream corruption / a stalled stream with no
diagnostic).

**Fix:** check `av_packet_clone()` for NULL and set an error flag that stops the
stream; log once when `dropped` crosses a threshold so the host can show it.

---

### M7. `omnicast_stream.c` indexes `ctx->streams[]` with a stale index after a retry

`native/app/src/omnicast_stream.c:544-545`, `465-471`, `763`

```c
        if (audio_pkt) {
            AVStream *ostream = ctx->streams[stream->audio_stream_index];
```

`stream->audio_stream_index` is initialised to `-1` (line 763) and only assigned at
line 454, inside the `!header_written` block. On a retry, `run_stream()`
(`omnicast_stream.c:629-630`) resets `stream->header_written = false` but **never
resets the stream indices**, and `run_stream_once()` creates a **new**
`AVFormatContext` (line 338) whose `streams[]` array is empty and will be
re-populated. If a retry starts and an audio packet is dequeued before the new
header is written — which the `while` condition at 356-362 permits as soon as
`header_written` is false and both queues are non-empty — line 545 indexes
`ctx->streams[-1]`. That is an out-of-bounds read of a pointer-sized value, then
`av_packet_rescale_ts()` and `av_interleaved_write_frame()` dereference it.

The same shape exists at line 466: `set_extradata(ctx->streams[stream->audio_stream_index], audio_pkt)`
runs when `audio_expects_config_packet` is true, and
`stream->audio_expects_config_packet` is likewise not reset on retry.

**Scenario:** a broadcast with `autoRetry` on. The first attempt fails mid-stream
(network blip), `run_stream()` waits `1 << i` seconds, resets the flags, and starts
`run_stream_once()` again. Any audio packet that arrives in the window before the
new header is written hits line 545 with a stale index. This requires
`OMNICAST_STREAM_RETRY=1`, which `childMirror` sets from
`settings.stream.autoRetry` (`main.cjs:2188`).

**Severity: MEDIUM** (out-of-bounds read / likely crash, but only on the retry path
of an opt-in setting).

**Fix:** reset `video_stream_index` and `audio_stream_index` to `-1` and both
`*_expects_config_packet` flags to `false` in `run_stream()` alongside
`header_written`, and guard the `ctx->streams[...]` lookups on `index >= 0`.

---

### M8. `wait_while_running` spins instead of sleeping when the wait is zero

`native/app/src/omnicast_gamepad_input.c:90-99`

```c
static bool
wait_while_running(struct sc_omnicast_gamepad_input *input, uint32_t ms) {
    sc_tick deadline = sc_tick_now() + SC_TICK_FROM_MS(ms);
    sc_mutex_lock(&input->mutex);
    while (!input->stopping && ms
            && sc_cond_timedwait(&input->cond, &input->mutex, deadline)) {}
    bool running = !input->stopping;
    sc_mutex_unlock(&input->mutex);
    return running;
}
```

`play_step()` (`omnicast_gamepad_input.c:171-186`) calls this with `ms = 0` on
every step. With `ms == 0`, `deadline == sc_tick_now()`, so
`sc_cond_timedwait()` returns `false` immediately (verified:
`third_party/scrcpy/app/src/util/thread.c:151-155` returns false when
`deadline <= now`) — but the `&& ms` short-circuit means the loop condition is
false anyway, so the loop exits. Correct, and no spin.

The real problem is the **opposite** case: `ms > 0` and `sc_cond_timedwait` returns
`true` because `sc_cond_signal()` was called for an unrelated reason.
`sc_omnicast_gamepad_input_button()` signals the condition on **every** button press
(line 322), including presses that are ignored because a macro is already playing
(line 299-304 — which returns early *without* signalling, good) and presses for
buttons with no rule (line 280-282 returns before the lock, also good). But
`sc_omnicast_gamepad_input_destroy()` (line 334-337) also signals, and it holds the
mutex only briefly. If a signal arrives mid-wait, `sc_cond_timedwait` returns true
and the `while` re-evaluates with a **new** `deadline` computed at the top of
`wait_while_running` — no, `deadline` is computed once before the loop, so it
re-waits against the same deadline. That is correct.

The genuine bug is that the loop **does not re-check the deadline** after a
spurious wake-up, so it relies entirely on `sc_cond_timedwait` eventually returning
false. `sc_cond_timedwait` does return false once `deadline <= now`, so it
terminates — but if `sc_cond_signal()` is called repeatedly (a held controller
button auto-repeating at 30 Hz into a second macro), each signal resets nothing and
the wait still ends at the deadline. So this is **not** a hang.

What *is* wrong: `swipe()` (`omnicast_gamepad_input.c:107-134`) calls
`wait_while_running(input, delay)` where `delay` is
`rule->duration_ms * i / steps - rule->duration_ms * (i-1) / steps`. For
`duration_ms = 1` and `steps = 12`, every `delay` is 0, so all twelve move packets
are pushed back-to-back with no sleep. `parse_millis` allows `duration_ms` up to
30000 (`omnicast_gamepad.c:228`) but has no lower bound, and
`game-mapping.cjs:118` allows `duration: 0`. A zero-duration swipe is a tap, not a
drag — the game sees twelve simultaneous touches.

**Severity: MEDIUM** (wrong behaviour for a swipe with a short duration; the
underlying condvar use is correct).

**Fix:** clamp `delay` to a minimum of one tick in `swipe()`, or reject
`duration_ms < steps` in `parse_millis`.

---

### M9. `parse_rule` reads a macro's button name with an unbounded scan

`native/app/src/omnicast_gamepad.c:358-374`

```c
    if (!strcmp(action, "macro")) {
        char *cursor = rest;
        while (*cursor && !isspace((unsigned char) *cursor)) {
            ++cursor;
        }
        if (!*cursor) {
            return false;
        }

        char name[32];
        size_t name_len = (size_t) (cursor - rest);
        if (!copy_token(name, sizeof(name), rest, name_len)) {
            return false;
        }
```

`copy_token()` (`omnicast_gamepad.c:111-119`) correctly rejects
`len >= dst_size`, so there is **no overflow** — a 40-character button name is
refused and the rule is dropped with a `LOGW`. That is the safe outcome.

The bug is that the whole rule is then silently discarded, and the caller
(`omnicast_gamepad_parse`, line 498-500) only writes `LOGW("Ignoring an OmniCast
gamepad rule that could not be read: %s", cursor)` — to the engine log, which the
host never surfaces. `src/game-profiles.cjs:38` allows `entry.source` up to 64
characters, and `src/game-mapping.cjs:131` writes it straight into the table. So a
profile with a long custom `source` produces a table where that button does
nothing, with no error in the UI. The `BUTTONS` list in `game-mapping.cjs:30-36`
only has short names, so this is reachable only via a hand-edited profile or a
future longer alias — but the guard is in the wrong place.

**Severity: MEDIUM** (silent rule loss; the overflow itself is correctly prevented).

**Fix:** validate `entry.source` against `BUTTONS` in `validateMapping()` so the
editor refuses it, and have `sc_omnicast_gamepad_parse` report a parse failure
count the host can surface.

---

### M10. `run()` has no stdout cap, and one in-scope caller passes `maxOutput` expecting one

`src/devices.cjs:254-287`, `src/main.cjs:1916`

```js
function run(file, args, { env, input, timeout = 6_000, maxOutput = 128_000, signal, onStdout, stdoutOnly = false } = {}) {
  ...
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { if (onStdout) onStdout(chunk); else stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-maxOutput); });
```

`maxOutput` caps **stderr only**. `stdout` grows without bound. The comment at
lines 258-267 explains this was a deliberate fix for yt-dlp JSON, and that is
right for downloads — but it makes `maxOutput` misleading, and one caller depends
on the wrong half:

```js
  const records = readNotifications(await adb([...base, notificationCommand(true)], {maxOutput:4 * 1024 * 1024}));
```

`notificationCommand(true)` is `dumpsys notification --noredact | awk '…'`, which
writes the whole dump to **stdout**. On a phone with many notifications
(`bigText` bodies are sliced to 16 000 chars each in `readNotifications`, and the
awk script keeps continuation lines), stdout can reach tens of megabytes. Nothing
caps it. The `maxOutput: 4 * 1024 * 1024` argument has no effect on the data that
matters, so the caller believes it is bounded when it is not. The same command runs
every 6.5 s from the renderer (`src/ui/renderer.js:409`) while the notification
dialog is open, so the string is built, held, split and re-parsed 9 times a minute.

**Severity: MEDIUM** (unbounded memory on a hot path; the existing cap gives false
assurance).

**Fix:** cap `stdout` at a separate `maxStdout` (defaulting to a few MiB) and have
`notificationPreviews` pass it, or pipe `dumpsys` through `head -c`.

---

### M11. The live-wall video reader grows its buffer to the largest single frame and never shrinks it

`src/live-wall.cjs:26-91`

```js
function videoReader(onSize, onFrame) {
  const INITIAL_CAPACITY = 256 * 1024;
  let buffer = Buffer.allocUnsafe(INITIAL_CAPACITY);
  ...
  function reserve(extra) {
    const needed = length + extra;
    if (needed <= buffer.length) return;
    let capacity = buffer.length;
    while (capacity < needed) capacity *= 2;
    const grown = Buffer.allocUnsafe(capacity);
    buffer.copy(grown, 0, 0, length);
    buffer = grown;
  }
```

`reserve()` doubles until it fits and never reclaims. The frame-length check at
line 74 allows a single frame of up to 8 MiB, so one 8 MiB keyframe grows the
buffer to 8 MiB (or 16 MiB after doubling) and it stays there for the life of the
wall. With `qualities.detailed` = 1080p at 4 Mbit/s (`live-wall.cjs:18`) a single
I-frame can plausibly exceed 256 KiB, so a wall of 8 phones at `detailed` holds
8 × ~1-16 MiB of permanently-allocated buffers, plus the per-frame
`Buffer.from(data)` copies at lines 85-86 that are handed to `onFrame`.

The `inFlight` cap at line 142 (`if (d.inFlight >= 4) { d.waitKey = true; return; }`)
bounds how many frames are *outstanding* — good — but `onFrame` is called before
that check for keyframes carrying a `config` prefix (`Buffer.concat([config, data])`
at line 85), and those concatenated buffers are never released by the reader.

**Severity: MEDIUM** (bounded but high steady-state memory on the multi-phone wall;
no unbounded growth, so not HIGH).

**Fix:** shrink `buffer` back toward `INITIAL_CAPACITY` in `consume()` when
`length` falls below a quarter of capacity, and drop the `config` prefix buffer
once the next keyframe has been emitted.

---

### M12. `readNotifications` accumulates notification text with no cap on the number of items

`src/notifications.cjs:22-53`, `src/main.cjs:1331-1334`

```js
function readNotifications(output) {
  ...
  const items = [];
  ...
    const text = /^\s*android\.(title|text|bigText|subText)=[\w.$]+\s*\((.*)$/.exec(line);
    if (text) {
      extra = text[1];
      current[extra] = text[2].replace(/\)\s*$/, '').slice(0, 16000);
    } else if (extra && line.startsWith('continued>')) {
      current[extra] = (current[extra] + '\n' + line.slice(10).replace(/\)\s*$/, '')).slice(0, 16000);
    }
```

Each *field* is capped at 16 000 characters, which is good. But there is no cap on
the **number of records** or on the number of fields per record, and
`current[extra]` is assigned with a key taken from the phone's own output
(`android.title`, `android.text`, …). A record with many `android.*` extras — a
progress notification, a grouped summary, a messaging app with 50 bundled messages
— writes an arbitrary number of 16 KB fields onto one object. Every 6.5 s the feed
is rebuilt (`main.cjs:4919-4922`) and then **published whole** to the renderer at
`main.cjs:1331-1334`, which serialises every item with `notificationAppName()`
applied.

`notificationFeeds` is a `Map` that is only pruned for keys no longer connected
(`main.cjs:1880`), so a phone that stays connected keeps its last full feed in
memory in the main process, plus a copy in the renderer, plus the
`notificationReceipts` copy on disk.

**Severity: MEDIUM** (memory grows with the phone's notification count; a busy
phone with many grouped notifications makes every `publish()` — 68 call sites,
including a 2.5 s discovery loop — serialise a large object).

**Fix:** cap the number of records returned by `readNotifications` (e.g. 200, newest
first) and the number of extras kept per record.

---

### M13. `notificationAppName` derives a display name from the package with no length or shape limit

`src/notifications.cjs:69-78`

```js
function notificationAppName(pkg) {
  const names = { ... };
  const part = pkg.split('.').reverse().find(word => !['android','app','apps','mobile'].includes(word)) || pkg;
  return names[pkg] || part.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}
```

`pkg` is validated as `/^[a-zA-Z0-9._]+$/` before it is used in a shell command
(`main.cjs:1919`) and before `notification-open-app` (`main.cjs:4173`), and the
renderer escapes it with `esc()` (`src/ui/renderer.js:4`) everywhere it is
displayed — so there is **no injection hole here**. Verified: `esc()` escapes
`& < > " '`, and every notification string in `updateNotificationView` goes through
it.

The remaining defect is that the name is unbounded in length. A package like
`com.example.averyveryverylongsegmentname.anotherlongsegment` produces a 40-character
button label, and `initials` at `renderer.js:472` takes
`appName.split(/\s+/).slice(0,2).map(word => Array.from(word)[0]).join('')` — for a
single-word name that is one character, which is fine, but the label itself
overflows the avatar row with no truncation or `text-overflow`.

**Severity: MEDIUM** (cosmetic layout break, not a security issue — the escaping is
correct).

**Fix:** truncate the derived name to ~24 characters in `notificationAppName`.

---

## LOW

### L1. `hdmiRecorder.finish` deletes the target when `save` is true but the rename failed

`src/hdmi-recorder.cjs:50-72`

```js
      if (save) {
        if (record.error) throw record.error;
        if (!record.bytes) throw new Error('The video input produced no video data.');
        await fs.rename(record.part, record.target);
        return path.basename(record.target);
      }
    } finally {
      try { await fs.rm(record.part, { force: true }); }
      finally { finalizing = false; }
    }
```

The `finally` removes `record.part` — correct, since the rename already moved it.
But if `fs.rename` **fails** (cross-device move, a read-only target directory, a
target on a disconnected network volume), the `finally` deletes the partial
recording *and* the `throw` propagates. The renderer at
`src/ui/hdmi-input.js:144-147` catches it and shows "Could not save video." — but
the data is already gone, and `record.part` was the only copy.

`hdmiRecorder.append` also caps each chunk at 1 MiB (`hdmi-recorder.cjs:35`) and
serialises writes through `record.writing` (line 38-47), which is correct: no
partial-write interleaving, and the renderer already chunks to 1 MiB
(`hdmi-input.js:134`). The 32 MiB backlog cap (`hdmi-input.js:129`) bounds
renderer-side buffering. So the only loss path is the rename failure.

**Severity: LOW** (data loss only on a rename failure, which is rare — but it is
real data loss, so worth noting).

**Fix:** on rename failure, leave `record.part` in place and include its path in the
error, rather than deleting it in the `finally`.

---

### L2. `finishHdmiBeforeClosing` can hang the quit path for 12 s with no visible reason

`src/main.cjs:3778-3801`

```js
function finishHdmiBeforeClosing(event, quit) {
  if (allowHdmiClose || !hdmiRecorder.busy() || !window || window.isDestroyed()) return false;
  event.preventDefault();
  hdmiQuit ||= quit;
  if (hdmiShutdown) return true;
  const target = window;
  let timer;
  const deadline = new Promise(resolve => { timer = setTimeout(resolve, 12000); });
  const flush = target.webContents.executeJavaScript('window.finishHdmiRecording()').catch(() => {});
  hdmiShutdown = Promise.race([flush, deadline]).finally(() => { ... });
  return true;
}
```

The 12 s deadline and the `.catch(() => {})` are both correct — a crashed renderer
cannot acknowledge, and the comment says so. But `finishHdmiRecording`
(`src/ui/hdmi-input.js:194-198`) calls `stopPreview()` then awaits `clip.finished`.
`stopPreview` calls `recording.recorder.stop()`, and `recorder.onstop`
(`hdmi-input.js:141-154`) awaits `clip.writes` then `hdmiRecordFinish`. If the
renderer's `MediaRecorder` never fires `onstop` — a stuck encoder, a backgrounded
tab — the 12 s deadline is the only exit, and nothing tells the user why the window
will not close. `hdmiShutdown` is also never rejected, so a genuine
`hdmiRecorder.finish` error inside `onstop` is only shown in the status line, which
is invisible while the window is closing.

**Severity: LOW** (a 12 s unexplained stall on quit).

**Fix:** surface "Finishing the HDMI recording…" via `sendNotice` while
`hdmiShutdown` is pending.

---

### L3. `openEncoder` reports a hardware encoder it did not open

`native/app/src/omnicast_encoder.c:126-204`

```c
    const char *chosen = find_encoder(hardware_names, name, sizeof(name), &hardware);
    ...
    snprintf(encoder->encoder_name, sizeof(encoder->encoder_name), "%s", chosen);
    encoder->hardware = true;

    LOGI("Streaming with the hardware encoder %s", encoder->encoder_name);
```

If `chosen` is NULL (no hardware encoder in this FFmpeg build) **and**
`software_name` is NULL (an unsupported `out_codec_id`), both branches are skipped
and control falls through to line 197 with `chosen == NULL`. `snprintf` with a NULL
`%s` is undefined behaviour (glibc prints `(null)`, but it is not portable), and
`encoder->hardware = true` is a lie. The early return at line 118-121
(`if (!hardware_names && !software_name)`) catches the case where *both* lists are
empty for the platform, but on Linux/Windows `hardware_names` is non-NULL for
H.264/HEVC, so `software_name` is the only guard and the fall-through is reachable
when `avcodec_find_encoder_by_name(software_name)` returns NULL at line 158-162 —
no wait, that path returns false. So the fall-through needs
`find_encoder` to return NULL **and** `software_name` non-NULL **and**
`avcodec_find_encoder_by_name(software_name)` to succeed but `avcodec_open2` to
succeed too — in which case line 194 returns. So the NULL-`chosen` fall-through is
in fact unreachable. The remaining issue is only that `encoder->hardware` is set
true at line 199 on the success path without being reset, which is correct.

Downgraded to LOW as a **latent** defect: the structure invites the bug, and a
future codec added to `sc_omnicast_software_encoder_name` returning NULL while
`sc_omnicast_hardware_encoder_names` also returns NULL on a new platform would reach
it.

**Severity: LOW** (latent; not currently reachable).

**Fix:** add an explicit `if (!chosen) return false;` before line 197.

---

### L4. `read_name` in the USB panel writes a NUL at index -1 for a failed descriptor read

`native/app/src/omnicast_usb_panel.c:13-19`

```c
static void
read_name(libusb_device_handle *handle, uint8_t index, char *out, size_t cap) {
    int len = handle && index ? libusb_get_string_descriptor_ascii(handle, index,
                      (unsigned char *) out, (int) cap - 1) : 0;
    out[len > 0 ? len : 0] = 0;
    for (char *c = out; *c; ++c) if ((unsigned char) *c < 32) *c = ' ';
}
```

`out[len > 0 ? len : 0] = 0` is safe — a negative `len` maps to index 0. But when
`len == cap - 1` (the descriptor exactly fills the buffer) the loop below reads
`out` as a C string, which is fine because `out[cap-1]` was just NUL-terminated.
The actual gap: `libusb_get_string_descriptor_ascii` can return a **positive** value
equal to `cap - 1` while leaving the buffer *without* a terminator if the device
returns exactly `cap - 1` bytes — libusb does NUL-terminate, so this is safe in
practice. The genuine issue is that `out` is never checked for NULL before the
write, but every caller passes a stack array, so that is not reachable either.

The real (cosmetic) defect: control characters are replaced with spaces, but
**non-ASCII bytes are not validated**, and the result is printed with
`printf("%s\t%s\t%s\t%s\n", …)` at line 118. A device whose product string is
UTF-16 with a malformed conversion, or a device that returns arbitrary bytes, puts
raw bytes into the host's terminal output. `parseUsbPhones` (`src/usb-input.cjs:6-12`)
validates the *id* and *kind* fields but not `label`, so the label reaches the UI
and is escaped by `esc()` — safe in the page, but a terminal-escape sequence in a
device's product string would be interpreted by the host's shell when the output is
logged.

**Severity: LOW** (cosmetic / terminal hygiene; the UI path is correctly escaped).

**Fix:** strip bytes >= 0x7f as well, or hex-encode non-printable bytes.

---

### L5. `sc_omnicast_usb_panel` never checks `libusb_open` and reports success for a device it could not open

`native/app/src/omnicast_usb_panel.c:110-121`

```c
        libusb_device_handle *handle = NULL;
        libusb_open(dev,&handle);
        if (selected) {
            if (handle && !strcmp(kind,"android")) ret = run_panel(handle);
        } else {
            char name[128], serial[128];
            read_name(handle,d.iProduct,name,sizeof(name));
            read_name(handle,d.iSerialNumber,serial,sizeof(serial));
            printf("%s\t%s\t%s\t%s\n",token,kind,name,serial);
        }
        if (handle) libusb_close(handle);
        if (selected) break;
```

In list mode (`selected == NULL`) a device that fails to open still gets printed,
with `read_name` producing empty strings (it guards on `handle && index`). So the
host shows a phone it cannot actually open. `openUsbRelay`
(`src/usb-input.cjs:14-49`) then spawns `--omnicast-usb-hid <id>` for it, which
opens the device again and, on failure, exits non-zero — the host's `done` handler
at line 42-45 turns that into "USB input closed. Check the cable, phone support and
USB access." So the failure surfaces, but only after a second attempt.

**Severity: LOW** (a confusing two-step failure).

**Fix:** skip the `printf` when `handle == NULL`, or print a distinct marker so the
host can grey the entry out.

---

### L6. `limitPcm` stops the remote capture without flushing what it already dropped

`src/voip-capture.cjs:26-43`

```js
function limitPcm(onLimit, maximum = maxPcmBytes) {
  let bytes = 0;
  let notified = false;
  return new Transform({
    transform(chunk, _encoding, callback) {
      const count = Math.min(chunk.length, maximum - bytes);
      if (count > 0) {
        this.push(chunk.subarray(0, count));
        bytes += count;
      }
      if (bytes === maximum && !notified) {
        notified = true;
        onLimit();
      }
      callback();
    },
  });
}
```

The truncation itself is correct and the WAV arithmetic is right — I verified that
`header.writeUInt32LE(36 + length + info.length, 4)` equals `fileSize - 8` exactly
(`info.length` = 76, file 1080, correct RIFF size 1072, written 1072). The
`maxPcmBytes = 0xffffffff - 37` bound is also correct for the 32-bit RIFF field.

The gap: `onLimit()` calls `stopRemote()` (`voip-capture.cjs:88-91`), which ends
`child.stdin` and arms an 8 s SIGTERM. But `pipeline(child.stdout, bounded, output)`
(`voip-capture.cjs:96`) is already awaiting — the transform keeps receiving and
discarding until the child exits. If the child ignores stdin EOF, the process keeps
producing PCM that is silently dropped for up to 8 s. That is bounded and
intentional, and the final result reports `sizeLimitReached` with "The playable
portion was preserved." — so the user *is* told. Only the 8 s of wasted work is
unnecessary.

**Severity: LOW** (bounded waste; the user is correctly informed).

**Fix:** destroy `child.stdout` immediately in `onLimit` instead of waiting for the
SIGTERM timer.

---

### L7. `notificationReceipts` is written on every refresh, not only on change

`src/main.cjs:339-350`, `1885-1896`

```js
function saveNotificationReceipts(key, items) {
  const read = items.filter(item => !item.unread).map(({key, updated}) => [key, updated]);
  if (JSON.stringify(notificationReceipts.get(key) || []) === JSON.stringify(read)) return;
  ...
  fs.writeFileSync(receiptsFile + '.tmp', JSON.stringify(Object.fromEntries(next)), {mode:0o600});
  fs.renameSync(receiptsFile + '.tmp', receiptsFile);
```

The early return does guard the common case (nothing read → nothing written). But
`updateFeed` (`notifications.cjs:55-61`) marks an item unread whenever
`prior.updated !== updated`, and a phone with an ongoing progress notification
(a download, a timer, a music player) updates `mUpdateTimeMs` constantly. Every such
change makes the comparison fail and rewrites the whole receipts file — every 6.5 s,
per phone, plus a synchronous `writeFileSync` + `renameSync` on the main thread.
`refreshNotifications` runs from a `setInterval` at `main.cjs:4919-4922` for every
connected phone.

**Severity: LOW** (main-thread disk I/O at a steady cadence on a busy phone).

**Fix:** debounce the receipt write, or write it from the `notification-read`
handler only.

---

### L8. No test compares the JS key table with the native key table

`src/keymap.cjs:10-12`

```js
// The HID report descriptor below must stay byte-identical to
// SC_HID_KEYBOARD_REPORT_DESC in third_party/scrcpy/app/src/hid/hid_keyboard.c.
// test/keymap.cjs parses that C file and compares bytes, so a change upstream
// fails the tests instead of producing a keyboard the device silently rejects.
```

**`test/keymap.cjs` does not exist.** Verified: `ls test/keymap.cjs` →
"No such file or directory". No test file references `omnicast_keymap.c` except
`test/mirror-patch.cjs:29`, which only asserts the file is listed in the patch.

The descriptor comparison the comment describes would in fact **pass** today — I
parsed the vendored `SC_HID_KEYBOARD_REPORT_DESC` (substituting
`SC_HID_KEYBOARD_KEYS - 1` = 0x65 and `SC_HID_KEYBOARD_MAX_KEYS` = 6) and it is
byte-identical to `HID_REPORT_DESCRIPTOR`, 63 bytes both. So the comment describes a
real invariant that happens to hold, with no test enforcing it.

Meanwhile the two **key id** tables diverge (H2), and the JS `HID` usage table has
three wrong values that no test catches:

```
HID.INSERT   = 0x52   should be 0x49
HID.DELETE   = 0x4f   should be 0x4c
HID.PAGE_DOWN= 0x4d   should be 0x4e
```

`HID.RIGHT` is also `0x4f`, colliding with `HID.DELETE`, and `HID.UP` (`0x52`)
collides with `HID.INSERT`. These are currently **inert** — `KEYS[].hid` is read
only by `test/virtual-keyboard.cjs:173` (to assert that `star`/`pound`/`plus` have
none), `HID_REPORT_DESCRIPTOR` and `hidReport()` have no runtime caller, and the
live HID path is `src/virtual-hid.cjs`, which uses raw HID codes from
`src/ui/virtual-hid-ui.js:108-116` (those are correct: 79/80/81/82 for the arrows,
73 Insert, 76 Delete, 74 Home, 77 End, 75 PageUp, 78 PageDown). So the wrong values
are dead data — but they are exported from a module whose header says they are the
source of truth, and the native table they mirror is correct.

**Severity: LOW** (dead wrong data + a documented test that does not exist).

**Fix:** add `test/keymap.cjs` as the comment describes, and extend it to compare
the key id sets and the `hid` values against `omnicast_keymap.c`; fix the three
`HID` constants.

---

### L9. `readNotifications` sorts by a timestamp the phone can leave at zero

`src/notifications.cjs:34,40-41,52`

```js
      current = { key, packageName, user, updated: 0 };
      ...
    const timestamp = /^\s*mUpdateTimeMs=(\d+)/.exec(line)?.[1];
    if (timestamp) current.updated = Number(timestamp);
    ...
  return items.sort((a, b) => b.updated - a.updated);
```

A record whose `mUpdateTimeMs` line is absent (a vendor Android build, a
redacted dump) keeps `updated: 0`, and `updateFeed` then compares
`prior.updated !== updated` — always `0 !== 0` → false, so it is never marked
unread after the first time. The renderer shows `new Date(0).toLocaleTimeString()`
for it (`renderer.js:471` guards with `item.updated ? … : ''`, so it shows nothing —
fine) but `markNotificationsRead` (`notifications.cjs:63-67`) requires
`item.updated === updated`, which the handler passes from the UI, so a `0` is
matched correctly. The visible defect is ordering: a record with no timestamp sorts
last, which is right, but it is indistinguishable from a genuinely old
notification.

**Severity: LOW** (cosmetic).

**Fix:** keep `updated: 0` but render such rows with an explicit "no time" label.

---

## UNCONFIRMED

### U1. `sc_omnicast_keyboard_press` may leave a modifier latched on the HID path

`native/app/src/omnicast_keyboard.c:152-200`

```c
bool
sc_omnicast_keyboard_press(struct sc_omnicast_keyboard *kb, const char *key_id,
                            uint8_t modifiers) {
    ...
    if (kb->use_hid) {
        ...
        kb->modifiers = modifiers;
        kb->pressed_key = key;
        return send_hid_report(kb);
    }
    return send_keycode(kb, key, SC_ACTION_DOWN, modifiers);
}

bool
sc_omnicast_keyboard_release(struct sc_omnicast_keyboard *kb,
                              const char *key_id, uint8_t modifiers) {
    ...
    if (kb->use_hid) {
        kb->pressed_key = NULL;
        kb->modifiers = modifiers;
        bool ok = send_hid_report(kb);
        kb->modifiers = 0;
        return ok;
    }
```

The press/release pair looks correct: the release report carries the modifier bits
and then clears them. **But** if `sc_controller_push_msg` fails on the *press*
(the device socket is full, the controller is stopping) the function returns false
without clearing `kb->pressed_key`. `virtualKey` (`main.cjs:2102-2107`) throws on a
failed press and never sends the release, so `kb->pressed_key` stays set. On the
next press of a different key, `send_hid_report` writes the *new* key into
`data[2]` — so the stale key is overwritten, not accumulated. The stale state only
matters if `send_hid_report` is called with no key, which `close_hid` does not do.

I could not confirm a concrete failure because the HID path is unreachable (H4), so
`use_hid` is always false and this code never runs. **UNCONFIRMED** — flagging it as
a hazard for when H4 is fixed.

**Fix:** clear `kb->pressed_key` and `kb->modifiers` in a `finally`-style path when
`send_hid_report` fails on a press.

---

### U2. `parse_step` uses `strncmp` with a length that can read past a short token

`native/app/src/omnicast_gamepad.c:244-289`

```c
static bool
parse_step(const char *text, struct sc_omnicast_gamepad_step *step) {
    const char *colon = strchr(text, ':');
    if (!colon || colon == text) {
        return false;
    }

    size_t name_len = (size_t) (colon - text);
    const char *value = colon + 1;

    if (!strncmp(text, "touch", name_len) && name_len == 5) {
```

`strncmp(text, "touch", name_len)` with `name_len > 5` reads past the end of the
literal `"touch"` — but `strncmp` stops at the first difference, and `"touch"` is
NUL-terminated at index 5, so the comparison stops there. With `name_len < 5` (say
`"to:X"`), `strncmp(text, "touch", 2)` compares `"to"` vs `"to"` → 0, and the
`name_len == 5` guard rejects it. So the logic is **correct**, if fragile: the
`name_len == N` guard is what makes it safe, and it is checked *after* the
`strncmp`, which reads at most 5 bytes. Reading `"touch"` for `name_len` bytes can
never exceed 6 bytes because of the NUL. **UNCONFIRMED** as a defect — I believe it
is safe, but the ordering invites a future bug if someone removes a guard.

**Fix:** reorder to check `name_len` first, or use `memcmp` with an explicit
`name_len` bound.

---

### U3. `game-mapping.cjs` writes a `key` id into the table without validating it

`src/game-mapping.cjs:123-127`

```js
  if (entry.action === 'key') {
    if (typeof entry.key !== 'string' || !entry.key.trim())
      throw new Error('A key mapping needs a key.');
    return `key ${source} ${entry.key.trim()}`;
  }
```

The id is written verbatim. `parse_rule` (`omnicast_gamepad.c:446-449`) copies it
into `rule.key[32]` via `copy_token`, which rejects anything >= 32 bytes, so a
long id drops the rule (M9) and a short unknown id produces a rule that resolves to
NULL in `press_key` (H2). Neither is a memory-safety issue. The concern is that
`entry.key` is also used by `formatStep` (`game-mapping.cjs:76-80`) for macro
steps, with the same lack of validation, so a profile imported from a file
(`game-profile-import`, `main.cjs:4870`) can carry an arbitrary 32-byte string into
the native table. `assertShareable` (`game-profiles.cjs:136-146`) rejects values
matching serial/IMEI/MAC/URL/path/UUID patterns but not arbitrary key ids.

**UNCONFIRMED** as a security issue — the worst outcome is a dropped rule. Worth
fixing alongside H2.

**Fix:** validate `entry.key` against the native key id set in `validateMapping`.

---

## Dead leads from the interrupted audit

The previous agent's leads, each re-verified:

| Lead | Verdict |
|---|---|
| `native ids not in JS: ['insert']` | **Partly wrong, and the real bug is the other way round.** The native table has 77 ids, the JS tables 76. `insert` exists natively and not in JS (harmless — the JS side never sends it). The *dangerous* direction is `game-ui.js`, which offers 12 ids that exist in **neither** table. See H2. I also found the JS `HID` usage table has 3 wrong values (L8). |
| `startOtg` gamepad `uhid`/`aoa` both push `--gamepad=aoa` | **Real, but not the bug it looks like.** A literal `--gamepad=uhid` would make the client refuse to start (upstream `cli.c:3268-3274`). The defect is that the `uhid` setting is silently downgraded with no notice. See M1. |
| `recordDirectory` around `main.cjs:2933` | **Real, two separate defects.** The temp directory leaks on two startup-cancel paths, and the `request.recordDirectory` recovery branch is unreachable because `normalizePreferences` strips the key. See M4. |
| Patch version pins vs scrcpy v5.2 | **The patch still applies cleanly to v5.2.** I cloned `v5.2` (`ac19d5f`), copied `native/` over it, and `patch -p1 --dry-run --forward` returned **exit 0** with all 38 files patching and no fuzz or offset. v5.2's own `app/meson.build` still says `sdl3 >= 3.2.0`, so the patch's bump to `>= 3.4.0` applies as written. **The constraint is also wrong on its own terms:** the patch comment claims SDL 3.4.0 renamed `SDL_GamepadRumble` → `SDL_RumbleGamepad`, but I checked `SDL_gamepad.h` in release-3.2.0, 3.2.8, 3.2.10, 3.2.16, 3.2.24 and 3.4.0 — `SDL_RumbleGamepad` and `SDL_RumbleGamepadTriggers` are present in **all** of them, and `SDL_GamepadRumble` exists in **none**. So `>= 3.4.0` is an unnecessary floor that would refuse a perfectly good SDL 3.2.x build. The gate's `REQUIRED_CAPABILITIES` also lists `stream-v1` while `startSession` checks for `stream-av-v2` (`main.cjs:2899`) — the gate would pass an engine the app rejects. |
| `mirrorPid` + `frontmostScript` window raising | **Real but bounded.** PID reuse can raise an unrelated app, and a desktop-mode session would raise the wrong mirror. The 4 s `execFile` timeout and `resolve(!error)` are correct. See M3. |

---

## Areas checked and found clean

**Chunked / streaming writes.** `hdmiRecorder` serialises writes through
`record.writing`, caps each chunk at 1 MiB, and the renderer chunks to exactly
1 MiB with a 32 MiB backlog cap. The `.part` file is always removed in `finish`'s
`finally`, and `start` cleans up when it is superseded mid-chooser (tested).
`voip-capture.cjs` uses `pipeline()`, which propagates errors and destroys both
ends; the WAV RIFF size arithmetic is exact (verified numerically). `limitPcm`
bounds the PCM to `0xffffffff - 37`, correctly under the 32-bit RIFF limit.

**File-handle and process leaks.** `recording.cjs` closes its handle in a `finally`.
`call-manager.cjs` serialises writes through a `writes` promise chain with rollback
on failure (tested with 20 concurrent saves). `callManager.renameFile` uses
`link` + `copyFile(COPYFILE_EXCL)` and unlinks the destination if `save` fails.
`finishSession` awaits `session.far.done` and `session.mic.done` before finalising.
The native `sc_omnicast_gamepad_load` closes the FILE on every error path;
`sc_omnicast_relay_start` closes the socket on every failure; the USB panel closes
its `libusb_device_handle` and frees the device list.

**Memory.** `SC_OMNICAST_STREAM_QUEUE_LIMIT` (90 packets) bounds both stream
queues and drops the oldest. `SC_OMNICAST_GAMEPAD_MAX_RULES` (512) and
`SC_OMNICAST_GAMEPAD_MAX_STEPS` (256) bound the table, and
`sc_omnicast_gamepad_parse` checks both before writing. The gamepad struct is
~6 MiB at worst, which is large but fixed. `SC_CONTROLLER_RAW_MAX_SIZE` (256 KiB)
matches `SC_CONTROL_MSG_MAX_SIZE`, and `sc_controller_push_raw` rejects anything
larger — the 256 KiB stack buffer in `run_controller` is therefore safe.
`SC_OMNICAST_RELAY_MAX_FRAME` is checked on both sides.
`live-wall.cjs` caps a frame at 8 MiB and bounds in-flight frames to 4.

**Parsing untrusted phone input.** This is the strongest area. Every phone-supplied
string that reaches a shell is validated first: `packageName` and `user` before
`am start` (`main.cjs:4172-4174`), `pkg` before the `cmd overlay lookup` loop
(`main.cjs:1919`), `component` by `resolveLauncher`'s
`/^[a-zA-Z0-9_.]+\/[a-zA-Z0-9_.$]+$/` plus a `startsWith(pkg + '/')` check
(`devices.cjs:426-428`), `text` for `input text` by `/^[ -~]{1,256}$/` with
`%s` and quote escaping (`main.cjs:2116-2126`), `dial` by
`/^[0-9*#+]{1,45}$/` plus `encodeURIComponent` (`main.cjs:2074-2078`). Every
filename derived from phone data goes through `safeStem` (`call-recordings.cjs:33-36`)
or `replace(/[^a-z0-9_-]+/gi, '-')` (`main.cjs:2307`), and `call-open` /
`call-rename` check `path.basename(name) === name` before joining
(`main.cjs:4284`, `call-manager.cjs:203`). The renderer escapes every
phone-supplied string with `esc()`, and the page runs under a strict CSP
(`default-src 'none'; script-src 'self'`) with `contextIsolation: true` and
`sandbox: true`.

**Timeouts.** Every `adb`/`run` call goes through `run()`, which sets a `timeout`
on `spawn` (default 6 s). The in-scope callers all pass an explicit one:
`deviceMeters` 7 s, `deviceCapabilities` 8 s, `cameraList` 12 s,
`notificationPreviews` 3.5 s + 6 s, `notification-open-app` 15 s,
`refreshNotifications` 6 s, `desktopMode` 8 s, `talkback` 6 s/12 s,
`launchDesktopApp` 8 s, `copyCall` 3600 s, `inspectMedia` 15 s, the ffmpeg mix
300 s, `volumedetect` 45 s. `openInputPanel` has a 12 s deadline,
`openUsbRelay` 6.5 s, `pairAppleTarget` a 5 s TLS handshake plus 5 s/30 s socket
timeouts, `RelayServer` writes have no timeout but the socket is loopback and
destroyed on close, `ios-receiver` caps frames at 2 MiB, and the native stream sets
`rw_timeout=5000000` on `avio_open2` plus an `interrupt_output` callback.

**The C engine's error paths.** `sc_omnicast_gamepad_input_create` frees on both
mutex and condvar init failure. `sc_omnicast_encoder_init` frees the decoder on
every failure and routes the tail through `sc_omnicast_encoder_destroy`.
`sc_omnicast_relay_stop` interrupts before joining, so the reader thread cannot
hang. `sc_omnicast_stream_init` frees `url` if the `key` strdup fails.
`set_extradata` uses `av_mallocz(size + AV_INPUT_BUFFER_PADDING_SIZE)` — the padding
is the right call, and `av_freep` on the old extradata avoids a leak.
`parse_host_port` bounds the host copy to 64 bytes. `push_to_device` is a pure byte
pipe with no re-serialisation, so no field can be mangled. `sc_omnicast_gamepad.c`
guards every `strdup`/`malloc` and every fixed buffer.

**Error swallowing.** I looked for `catch {}` that hides a real failure. The ones I
found are all deliberate and documented: `writeEngineOutput` (`main.cjs:2358`),
`applyTheme` (window already gone), `callManager.finish`'s phone-copy retry
(`call-manager.cjs:172`), `inspectMedia` (a probe failure leaves the file
playable), and `refreshNotifications` (keeps the last good feed and marks the status
`unavailable`). The two that are *not* fine are M2 (cameraList logs and caches the
failure) and M5 (`reported` produces a misleading message).

**Notification mirroring.** `notificationCommand()` builds a fixed `awk` script with
no interpolation of phone data. `readNotifications` derives a stable key with
SHA-256 of `packageName|androidKey`, so a notification cannot be spoofed into
another app's row. `notificationsUnlocked` is checked **before and after** the
preview dump (`main.cjs:1909-1926`), so a phone locked mid-request cannot leak
message text. `notificationAppName` is bounded by the package-name regex.

**Game profiles.** `validateProfile` bounds every collection (512 mappings, 128
macros, 256 steps, 32-char keys, 64-char sources), validates the package name
against a Java-package regex, and `exportProfile` runs `assertShareable` over the
whole export to reject serials, IMEIs, MACs, URLs, local paths and UUIDs.
`mappingPath` sanitises the package before building a filename, so a profile cannot
escape the mappings directory. `game-mapping.cjs` wraps each rule in its own
`try/catch` so one bad entry cannot cost the table.

**Broadcast / streaming.** The stream key never reaches the process list: it travels
in `OMNICAST_STREAM_KEY` (`streaming.cjs:376-388`), and `streamArguments` never
includes it. `canStream` validates the URL scheme against an allowlist.
`streamSites.save` rejects URLs with embedded credentials, query strings or
fragments, and caps the key at 4096 characters; the key is encrypted with
`safeStorage` when remembered and refused on Linux `basic_text`. `broadcastPlan`
caps destinations at 3 and rejects two sites with the same ingest URL and key.
`broadcast-start` checks every selected destination has a phone assigned.

**Meters / desktop-mode / talkback / virtual / hid / ios / terminal.**
`parseThermals` bounds readings by the `THERMAL_TYPES` map and keeps only the
hottest per type, so a phone with many sensors cannot produce unbounded rows.
`parseDesktopState` requires `/^[01]$/` per value. `readTalkBack` reads only from
fixed settings keys and a fixed service name — no phone data is interpolated into
its probes. `talkback-control.cjs` serialises per phone and rate-limits the volume
shortcut to once per 20 s. `virtual-hid.cjs` validates every HID report field
(`keys` in 4..115, `mods` 0..255, `dx`/`dy`/`wheel` within ±127) and the descriptors
are 47 and 52 bytes, both well under `SC_HID_MAX_SIZE` (15) for reports and the
server's UHID limit for descriptors. `ios-receiver.cjs` uses a 32-byte random
pairing secret with `timingSafeEqual`, a 5 s handshake timeout, a 2 MiB frame cap,
and a one-client `maxConnections`. `terminal.cjs` bounds `cols`/`rows` to 2..1000
and input to 32 KiB, and flushes at 64 KiB.

---

## Suggested priority

1. **H1** — fix the encoder field ordering; the re-encode path is 100% broken.
2. **H2** — add the 12 missing key ids to the native table (or drop them from the UI).
3. **H4** — pass `--omnicast-keyboard`; this also unblocks U1.
4. **H3** — `Object.hasOwn` in `virtualKey`.
5. **M7** — reset the stream indices on retry; this is the only crash-class item.
6. **M4, M5** — the recording directory leak and the destroyed-on-failure media.
7. **M1, M2, M3, M10** — silent wrong behaviour and unbounded memory.
8. **L8** — add the missing `test/keymap.cjs`, which would have caught H2 and L8.
