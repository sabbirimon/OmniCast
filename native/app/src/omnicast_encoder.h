// SPDX-License-Identifier: Apache-2.0

#ifndef SC_OMNICAST_ENCODER_H
#define SC_OMNICAST_ENCODER_H

#include "common.h"

#include <stdbool.h>
#include <stdint.h>

#include <libavcodec/avcodec.h>
#include <libavutil/frame.h>
#include <libavutil/pixfmt.h>
#ifdef HAVE_SWSCALE
# include <libswscale/swscale.h>
#endif

/**
 * The OmniCast re-encoder.
 *
 * This is only used when the destination cannot carry the codec the Android
 * device produced. The normal case is a remux: the device encodes H.264 and
 * the live container takes H.264, so the packets are copied verbatim and
 * this module is never touched.
 *
 * When a re-encode is unavoidable, the hardware encoder is used in preference
 * to a software one:
 *
 *   macOS   VideoToolbox   (h264_videotoolbox, hevc_videotoolbox)
 *   Windows NVENC, then QSV, then D3D11VA
 *   Linux   VAAPI, then NVENC, then QSV
 *
 * A software encoder (libx264, libx265, libvpx) is the last resort, and the
 * user is told when it happens, because a software encode of a full-HD stream
 * burns every core and adds latency.
 *
 * The decoder and the encoder are both given the same number of threads, so
 * the work is spread over all the cores. The scale step is a single-threaded
 * bilinear conversion, which is cheap compared to the encode.
 */
struct sc_omnicast_encoder {
    // The decoder of the device stream.
    AVCodecContext *decoder;

    // The encoder of the output stream.
    AVCodecContext *encoder;

    // The scaler, only when the output resolution differs from the input
    // one. It is only available when this build has libswscale.
#ifdef HAVE_SWSCALE
    struct SwsContext *sws;
#endif

    // The output frame, allocated once.
    AVFrame *frame;

    // The output packets, reused across calls.
    AVPacket *packet;

    // The number of frames encoded so far, used to derive the output
    // timestamps when the decoder produces none.
    int64_t frame_count;

    // The time base of the output stream.
    AVRational time_base;

    // The number of threads used by the encoder and the scaler.
    int threads;

    // Whether the encoder is a hardware one.
    bool hardware;

    // The name of the encoder in use.
    char encoder_name[32];
};

/**
 * The hardware encoders, in the order they are tried.
 *
 * The list is platform specific. Only the encoders this FFmpeg build
 * actually has are used.
 */
const char *sc_omnicast_hardware_encoder_names(enum AVCodecID codec_id);

/**
 * The software encoders, used only when no hardware encoder is available.
 */
const char *sc_omnicast_software_encoder_name(enum AVCodecID codec_id);

/**
 * Initialise the encoder for a video stream.
 *
 * @param encoder the encoder
 * @param params the codec parameters of the device stream
 * @param time_base the time base of the device stream
 * @param out_codec_id the codec the output must use
 * @param out_width the output width (0 means "same as the input")
 * @param out_height the output height (0 means "same as the input")
 * @param bit_rate the target bit rate
 * @param threads the number of threads (0 means "all the cores")
 *
 * Returns false on failure.
 */
bool
sc_omnicast_encoder_init(struct sc_omnicast_encoder *encoder,
                          const AVCodecParameters *params,
                          AVRational time_base, enum AVCodecID out_codec_id,
                          int out_width, int out_height, uint32_t bit_rate,
                          int threads);

/**
 * Decode and re-encode one packet.
 *
 * The encoded packets are returned through the callback, in order. The
 * callback may be called more than once for a single input packet (when
 * several frames were buffered by the decoder).
 *
 * @return false on a fatal error
 */
bool
sc_omnicast_encoder_push(struct sc_omnicast_encoder *encoder,
                         const AVPacket *packet,
                         void (*on_packet)(AVPacket *packet, void *userdata),
                         void *userdata);

/**
 * Flush the encoder: send the delayed frames and the end-of-stream packet.
 */
bool
sc_omnicast_encoder_flush(struct sc_omnicast_encoder *encoder,
                           void (*on_packet)(AVPacket *packet, void *userdata),
                           void *userdata);

/**
 * Release the encoder.
 */
void
sc_omnicast_encoder_destroy(struct sc_omnicast_encoder *encoder);

#endif
