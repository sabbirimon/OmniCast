# The download manager

OmniCast downloads video the way a download manager does: paste a link, pick a
quality, and let it run in the background. When the video and the audio are
separate streams, both are fetched and **merged into one file**.

## How to download a video

1. Open the **Downloads** tab.
2. Paste the link in the field, or press **Paste** to take it from the
   clipboard.
3. Press **Add to queue**. A video page opens the quality picker. A direct media file starts immediately.
4. Choose the video quality and, if the video has no sound of its own, the
   audio track.
5. Leave **Merge the audio track into the video** ticked to get one file with
   picture and sound. Untick it to save only the video.
6. Press **Download**.

For a batch, paste one link per line. OmniCast picks the best available video and adds a separate audio track when the source offers one. HLS and DASH links use the bundled extractor to assemble media fragments.

## The queue

- Choose **1**, **2**, **3**, or **5** parallel downloads. Additional jobs wait in the order they were added. **Pause all** and **Resume paused** apply to the queue.
- The queue survives a restart of the app. A job that was running when the app
  closed comes back as **interrupted** and is resumable from the byte it
  reached.
- **Stop** discards partial data and leaves a history entry. **Pause** keeps completed parts for sources that support resuming. **Show in folder** reveals a finished file.

## Resuming correctly

A resumed download must be byte-identical to a clean one, so the manager
remembers two things next to the parts:

- the `ETag` and the `Last-Modified` the server gave for the first request;
- which byte ranges are already on disk.

When the app resumes, it compares the validator with the one the server
reports now. **If they differ, the file changed on the server, so the resume is
abandoned and the download starts again.** Splicing two different versions
would produce a file that plays halfway and then breaks, which is worse than
downloading it twice.

## When the address expires

The address of a media file is often **signed**: the server hands out an
address that carries a signature and a deadline, and it stops working after a
while. A download that takes longer than the deadline, or one that is resumed
the next day, meets a `403` on a perfectly valid range.

Retrying the same dead address is pointless, so the fetcher does not. When the
server answers `401`, `403` or `410`, the address is asked for again and the
part is fetched from the new one. **The parts that are already on disk are
kept**, because the file did not change — only the way of reaching it did.

This is the one place where the download manager asks the resolver again
during a download, and it is why the resolver is reachable from the manager at
all.

## The merge

The video and the audio are separate files on disk. They are merged with
FFmpeg, in three steps, and each step is checked before the next is tried:

1. **Copy both streams.** No re-encoding, the fastest, and the quality is
   untouched.
2. **Copy the video, re-encode the audio.** For when the audio codec does not
   fit the container.
3. **Re-encode both streams.** The last resort, for when the video codec does
   not fit either.

Each result is checked with `ffprobe`: the file has to hold **one video stream
and one audio stream** before it is accepted. If a step fails, the next one
runs. The merged file is written to a temporary name and moved into place
only after it is verified, so a failed merge never leaves a broken file where
the finished video should be.

## The helpers

Two programs do the heavy lifting, and both are **bundled with the app** so
the user does not have to install anything:

| Helper | Why | Licence |
| --- | --- | --- |
| `yt-dlp` | Finds the available formats of a link | Unlicense |
| `ffmpeg` / `ffprobe` | Merges the two streams, checks the result | LGPL or GPL, depending on the build |

The app falls back to the system `ffmpeg` and `yt-dlp` when they are not
bundled. When neither is available, the resolver says so plainly instead of
failing.

A direct link to a media file (an `.mp4`, an `.m4a`, a `.webm`) bypasses
`yt-dlp` entirely: there is only one thing to download.

## The connection budget

The machine's connections are a shared resource, so the manager divides them
among the running downloads rather than letting one job take them all. Each
download starts with **one** connection and ramps up to its share
(1 → 2 → 4 → the share), so a slow server is not hammered at the start.

Per host, the requests are spaced out, so one slow site cannot starve the
others.

## What was not copied

The design of this manager was informed by three open-source downloaders:
[gopeed](https://github.com/GopeedLab/gopeed),
[libreget](https://github.com/OpenSelena/libreget) and
[videodl](https://github.com/CharlesPikachu/videodl). Their licences are
GPL-3.0, GPL-3.0 and PolyForm Noncommercial, so **none of their code was
copied, vendored or translated**. The patterns above were reimplemented from
scratch in Node, and `yt-dlp` (Unlicense) is the only third-party program that
is bundled.

## The limits

- The links that `yt-dlp` supports are the links that work. A site it does
  not know about fails with its own error message.
- DRM-protected streams are not supported, and will not be.
- The merge handles one video track and one audio track. A file with several
  audio tracks takes the first one.
- Live streams are not downloadable. Point the manager at a finished video.
