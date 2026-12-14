// SPDX-License-Identifier: Apache-2.0

#ifndef SC_OMNICAST_STREAM_H
#define SC_OMNICAST_STREAM_H

#include "common.h"

#include <stdbool.h>
#include <stdint.h>

#include <libavcodec/avcodec.h>
#include <libavcodec/packet.h>
#include <libavformat/avformat.h>

#include "omnicast_encoder.h"
#include "trait/packet_sink.h"
#include "util/thread.h"
#include "util/vecdeque.h"

/**
 * The OmniCast live streamer.
 *
 * The Android device already encodes H.264, so the normal stream path is a
 * remux: the packets are copied into the live container without being
 * decoded and encoded again. That costs almost no CPU, adds no latency, and
 * keeps the device's own encoder settings (bitrate, keyframe interval).
 *
 * A re-encode is only needed when the destination cannot carry H.264 (some
 * WHIP endpoints want VP8 or AV1), or when the video must be scaled. In that
 * case a hardware encoder is preferred over a software one:
 *
 *   macOS   VideoToolbox   (h264_videotoolbox, hevc_videotoolbox)
 *   Windows NVENC, then QSV, then D3D11VA
 *   Linux   VAAPI, then NVENC, then QSV
 *
 * The stream runs on its own thread with a bounded queue. When the network
 * is slower than the device, frames are dropped rather than queued, so the
 * stream falls behind instead of adding latency, and the input path (the
 * controller thread) is never blocked.
 */
struct sc_omnicast_stream_queue SC_VECDEQUE(AVPacket *);

struct sc_omnicast_track_sink {
    struct sc_packet_sink base;
    struct sc_omnicast_stream *owner;
    bool audio;
};

struct sc_omnicast_stream {
    // The packet sink the demuxer pushes into.
    struct sc_omnicast_track_sink video_sink, audio_sink;

    // The destination URL (rtmp://... or https://.../whip).
    char *url;

    // The stream key, appended to the URL. It comes from the environment, so
    // it never appears in the process list.
    char *key;

    // The number of CPU threads a re-encode may use. Zero means "let
    // FFmpeg decide", which uses all the cores.
    int threads;

    // The target bit rate of the re-encode, in bit/s. Zero means "let the
    // encoder decide". It is only used when a re-encode is unavoidable: the
    // remux path keeps the device's own bit rate.
    uint32_t video_bit_rate;

    // The output container format. NULL means "guess it from the URL".
    const char *format;

    // The video parameters the device announced, kept so the output stream
    // can be created from them.
    uint32_t video_width;
    uint32_t video_height;
    AVRational video_time_base;
    AVRational audio_time_base;

    // The codec parameters of the device streams, owned by the streamer.
    AVCodecParameters *video_params;
    AVCodecParameters *audio_params;

    sc_thread thread;
    sc_mutex mutex;
    sc_cond cond;

    bool stopped;
    int64_t interrupt_at;
    bool header_written;
    bool wait_keyframe;
    AVPacket *video_config;
    AVPacket *audio_config;
    unsigned output_number;

    struct sc_omnicast_stream_queue video_queue;
    struct sc_omnicast_stream_queue audio_queue;

    bool video;
    bool audio;

    // Set once the codec parameters of the video stream are known.
    bool video_init;
    bool audio_init;

    // Whether the video codec expects a config packet first (the codec
    // specific data).
    bool video_expects_config_packet;
    bool audio_expects_config_packet;

    int video_stream_index;
    int audio_stream_index;

    // The number of packets dropped because the queue was full.
    unsigned long dropped;

    const struct sc_omnicast_stream_callbacks *cbs;
    void *cbs_userdata;

    // The re-encode path.
    //
    // It is only used when the destination cannot carry the codec the device
    // produced. In the normal case (the device encodes H.264 and the
    // destination takes H.264) the packets are copied verbatim and none of
    // this is touched.
    struct sc_omnicast_encoder *encoder;
};

struct sc_omnicast_stream_callbacks {
    void (*on_ended)(struct sc_omnicast_stream *stream, bool success,
                     void *userdata);
};

/**
 * Create the streamer.
 *
 * @param url the destination URL
 * @param key the stream key, or NULL
 * @param video whether the video stream is enabled
 * @param audio whether the audio stream is enabled
 * @param threads the number of threads a re-encode may use (0 = all cores)
 * @param bit_rate the target bit rate of a re-encode (0 = the encoder's
 *        choice)
 * @param cbs the callbacks, or NULL
 * @param cbs_userdata the userdata passed to the callbacks
 */
bool
sc_omnicast_stream_init(struct sc_omnicast_stream *stream, const char *url,
                         const char *key, bool video, bool audio, int threads,
                         uint32_t bit_rate,
                         const struct sc_omnicast_stream_callbacks *cbs,
                         void *cbs_userdata);

/**
 * Start the stream thread.
 */
bool
sc_omnicast_stream_start(struct sc_omnicast_stream *stream);

/**
 * Stop the stream and release the queues. The thread must be joined first.
 */
void
sc_omnicast_stream_stop(struct sc_omnicast_stream *stream);

/**
 * Wait for the stream thread to finish.
 */
void
sc_omnicast_stream_join(struct sc_omnicast_stream *stream);

/**
 * Release the streamer.
 */
void
sc_omnicast_stream_destroy(struct sc_omnicast_stream *stream);

#endif
