# Live streaming

OmniCast can push the mirrored phone to a live platform the way OBS does:
pick the platform, paste the stream key, and the mirror becomes the source.

The streaming is native. The client that already receives the device's video
and audio is the one that sends them out, so nothing is re-encoded on the way
to the platform unless the platform cannot carry the codec the phone produced.

## The platforms

| Platform | Ingest | Format |
| --- | --- | --- |
| YouTube | `rtmp://a.rtmp.youtube.com/live2` | FLV |
| Twitch | `rtmp://live.twitch.tv/app` | FLV |
| Facebook | `rtmp://live-fb.rtmd.facebook.com/rtmp` | FLV |
| Kick | `rtmp://live.kick.com/app` | FLV |
| Cloudflare Stream | the WHIP endpoint URL | WHIP |
| Custom | any RTMP or WHIP URL | FLV |

Create the live stream in the platform's own dashboard first, then paste the
key OmniCast asks for. YouTube calls it a stream key, Twitch calls it a stream
key, Facebook gives you a persistent RTMP URL and a key, Cloudflare gives you
a WHIP endpoint and a bearer token.

## How to stream

1. Open **Settings** and choose the platform in **Live streaming**.
2. Paste the stream key. It is a password field and it is **never written to
   disk**.
3. Start the mirror as usual. The stream starts with it.
4. Open the platform's dashboard to confirm the live preview shows the phone.

The stream settings are stored in `settings.json` **except the key**. The key
lives in memory only, and it is handed to the mirror through the environment.
It never appears in the process list, so it cannot be read from `ps` by
another program on the machine.

## Why it is fast

The phone already encodes H.264. The live containers (FLV for RTMP, WHIP for
the WebRTC path) carry H.264. So the normal path is a **remux**: the packets
the phone produced are copied into the container verbatim.

That means:

- no decode, no encode, no scale;
- no GPU work at all;
- the phone's own bit rate, keyframe interval and encoder settings are kept;
- no latency is added.

A GPU encoder would be *slower* here, not faster: it would re-encode frames
that are already correct, and would add latency and a generation of quality
loss. The encoder is only used when the destination cannot carry the phone's
codec. When that happens, the hardware encoder is picked first:

| System | Hardware encoders, in order |
| --- | --- |
| macOS | `h264_videotoolbox`, `hevc_videotoolbox` |
| Windows | NVENC, QSV, D3D11VA |
| Linux | VAAPI, NVENC, QSV |

Software encoding (`libx264`, `libx265`, `libvpx`) is the last resort, and it
logs a warning that names the fallback so you know it happened.

The decoder and the encoder are given the **same** thread count, so a
re-encode spreads over every core instead of serialising. The count comes
from `--stream-threads`; `0` means every core.

## The log lines to look for

| Line | What it means |
| --- | --- |
| `remuxing the h264 the device produced: no encoding, no latency` | The fast path was taken. This is the good one. |
| `using the hardware encoder h264_videotoolbox` | A re-encode was unavoidable and the GPU did it. |
| `no hardware encoder opened, falling back to software` | A re-encode was unavoidable and no GPU encoder was available. |
| `This build has no scaler` | The build has no libswscale, so the frame format cannot be changed. |

If the CPU rises while streaming, a re-encode was taken when it should not
have been. Check the first line above.

## The native switches

The client takes the stream settings on the command line, except the key:

```
--stream=<url>            the destination
--stream-threads=<n>      0 means every core
--stream-format=<format>  flv, whip, mpegts, hls or srt
--no-video                send the audio only
--no-audio                send the video only
```

`--omnicast-capabilities` prints `relay-v1` and `stream-v1` when the binary
carries the streaming support. A build without it still mirrors; it just does
not stream.

## When the stream lags

- The platform's own ingest limit applies. YouTube and Twitch cap the bit
  rate and will drop the stream rather than slow it down.
- A phone that cannot hold the target bit rate produces a stream the platform
  has to re-time. Lower the mirror's bit rate in the mirror settings.
- The stream is not recorded by OmniCast. Use the platform's own recording,
  or the separate recording feature of the mirror.

## What is not here

- **OBS integration** was deliberately left out. The native path covers every
  major platform and needs no extra software on the user's machine. Embedding
  libobs would also pull in GPL code, so it was not done.
- **Scenes, transitions and audio mixing.** The stream is the mirrored screen.
  It is not a production switcher.
