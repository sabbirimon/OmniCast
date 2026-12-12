// SPDX-License-Identifier: Apache-2.0

/**
 * The OmniCast re-encoder.
 *
 * See omnicast_encoder.h for the rationale.
 */

#include "omnicast_encoder.h"

#include <assert.h>
#include <stdlib.h>
#include <string.h>

#include <libavutil/imgutils.h>
#include <libavutil/pixdesc.h>
#include <libavutil/pixfmt.h>

#include "util/log.h"

const char *
sc_omnicast_hardware_encoder_names(enum AVCodecID codec_id) {
#ifdef __APPLE__
    // VideoToolbox is the macOS hardware encoder.
    if (codec_id == AV_CODEC_ID_H264) {
        return "h264_videotoolbox";
    }
    if (codec_id == AV_CODEC_ID_HEVC) {
        return "hevc_videotoolbox";
    }
#elif defined(_WIN32)
    // On Windows the order is NVENC, then QSV, then D3D11VA.
    if (codec_id == AV_CODEC_ID_H264) {
        return "h264_nvenc,h264_qsv,h264_d3d11va";
    }
    if (codec_id == AV_CODEC_ID_HEVC) {
        return "hevc_nvenc,hevc_qsv";
    }
#else
    // On Linux the order is VAAPI, then NVENC, then QSV.
    if (codec_id == AV_CODEC_ID_H264) {
        return "h264_vaapi,h264_nvenc,h264_qsv";
    }
    if (codec_id == AV_CODEC_ID_HEVC) {
        return "hevc_vaapi,hevc_nvenc,hevc_qsv";
    }
#endif
    return NULL;
}

const char *
sc_omnicast_software_encoder_name(enum AVCodecID codec_id) {
    switch (codec_id) {
        case AV_CODEC_ID_H264:
            return "libx264";
        case AV_CODEC_ID_HEVC:
            return "libx265";
        case AV_CODEC_ID_VP8:
            return "libvpx";
        case AV_CODEC_ID_VP9:
            return "libvpx-vp9";
        default:
            return NULL;
    }
}

/**
 * Find the first encoder of the comma separated list this FFmpeg build has.
 *
 * The name is copied into the buffer, because the list is a static string
 * and the caller keeps the name.
 */
static const char *
find_encoder(const char *names, char *buffer, size_t buffer_size,
             bool *hardware) {
    if (!names) {
        return NULL;
    }

    char *copy = strdup(names);
    if (!copy) {
        LOG_OOM();
        return NULL;
    }

    const char *found = NULL;
    for (char *token = strtok(copy, ","); token;
            token = strtok(NULL, ",")) {
        const AVCodec *codec = avcodec_find_encoder_by_name(token);
        if (codec) {
            snprintf(buffer, buffer_size, "%s", token);
            found = buffer;
            break;
        }
    }

    free(copy);

    if (found) {
        *hardware = true;
    }

    return found;
}

/**
 * Open the encoder, falling back to the software one if the hardware one
 * cannot be opened (no device, no driver, no permission).
 */
static bool
open_encoder(struct sc_omnicast_encoder *encoder,
             const AVCodecParameters *params, enum AVCodecID out_codec_id,
             uint32_t bit_rate) {
    const char *hardware_names =
        sc_omnicast_hardware_encoder_names(out_codec_id);
    const char *software_name = sc_omnicast_software_encoder_name(out_codec_id);

    if (!hardware_names && !software_name) {
        LOGE("There is no encoder available for this codec");
        return false;
    }

    char name[32];
    bool hardware = false;

    const char *chosen = find_encoder(hardware_names, name, sizeof(name),
                                      &hardware);

    if (chosen) {
        const AVCodec *codec = avcodec_find_encoder_by_name(chosen);
        encoder->encoder = avcodec_alloc_context3(codec);
        if (!encoder->encoder) {
            LOG_OOM();
            return false;
        }

        encoder->encoder->thread_count = encoder->threads;

        // The bit rate and the pixel format depend on the encoder, so they
        // are set after the context is created.
        if (out_codec_id == AV_CODEC_ID_H264
                || out_codec_id == AV_CODEC_ID_HEVC) {
            encoder->encoder->bit_rate = (int64_t) bit_rate;
        }

        int ret = avcodec_open2(encoder->encoder, codec, NULL);
        if (ret < 0) {
            char message[AV_ERROR_MAX_STRING_SIZE];
            av_strerror(ret, message, sizeof(message));
            LOGW("Could not open the hardware encoder %s: %s", chosen, message);
            avcodec_free_context(&encoder->encoder);
            encoder->encoder = NULL;
            chosen = NULL;
        }
    }

    if (!chosen && software_name) {
        const AVCodec *codec = avcodec_find_encoder_by_name(software_name);
        if (!codec) {
            LOGE("This FFmpeg build has no %s encoder", software_name);
            return false;
        }

        encoder->encoder = avcodec_alloc_context3(codec);
        if (!encoder->encoder) {
            LOG_OOM();
            return false;
        }

        encoder->encoder->thread_count = encoder->threads;
        if (out_codec_id == AV_CODEC_ID_H264
                || out_codec_id == AV_CODEC_ID_HEVC) {
            encoder->encoder->bit_rate = (int64_t) bit_rate;
        }

        int ret = avcodec_open2(encoder->encoder, codec, NULL);
        if (ret < 0) {
            char message[AV_ERROR_MAX_STRING_SIZE];
            av_strerror(ret, message, sizeof(message));
            LOGE("Could not open the encoder %s: %s", software_name, message);
            avcodec_free_context(&encoder->encoder);
            encoder->encoder = NULL;
            return false;
        }

        snprintf(encoder->encoder_name, sizeof(encoder->encoder_name), "%s",
                 software_name);
        encoder->hardware = false;

        LOGW("No hardware encoder is available for this stream: falling back "
             "to the software encoder %s. The stream will use more CPU.",
             software_name);

        return true;
    }

    snprintf(encoder->encoder_name, sizeof(encoder->encoder_name), "%s",
             chosen);
    encoder->hardware = true;

    LOGI("Streaming with the hardware encoder %s", encoder->encoder_name);

    return true;
}

bool
sc_omnicast_encoder_init(struct sc_omnicast_encoder *encoder,
                          const AVCodecParameters *params,
                          AVRational time_base, enum AVCodecID out_codec_id,
                          int out_width, int out_height, uint32_t bit_rate,
                          int threads) {
    assert(encoder);
    assert(params);

    memset(encoder, 0, sizeof(*encoder));

    encoder->time_base = time_base;

    // Zero means "all the cores", which is what the user asked for.
    encoder->threads = threads > 0 ? threads : 0;

    // The decoder of the device stream.
    const AVCodec *decoder = avcodec_find_decoder(params->codec_id);
    if (!decoder) {
        LOGE("There is no decoder for the codec of the device stream");
        return false;
    }

    encoder->decoder = avcodec_alloc_context3(decoder);
    if (!encoder->decoder) {
        LOG_OOM();
        return false;
    }

    // The decoder uses every core too: it is the most expensive part of the
    // re-encode path.
    encoder->decoder->thread_count = encoder->threads;
    // The device stream has no delay, so the decoder must not reorder.
    encoder->decoder->thread_type = FF_THREAD_FRAME
        | (encoder->threads > 1 ? FF_THREAD_SLICE : 0);

    int ret = avcodec_parameters_to_context(encoder->decoder, params);
    if (ret < 0) {
        LOGE("Could not configure the decoder of the device stream");
        avcodec_free_context(&encoder->decoder);
        encoder->decoder = NULL;
        return false;
    }

    ret = avcodec_open2(encoder->decoder, decoder, NULL);
    if (ret < 0) {
        char message[AV_ERROR_MAX_STRING_SIZE];
        av_strerror(ret, message, sizeof(message));
        LOGE("Could not open the decoder of the device stream: %s", message);
        avcodec_free_context(&encoder->decoder);
        encoder->decoder = NULL;
        return false;
    }

    // The output resolution. Zero means "same as the input".
    int width = out_width > 0 ? out_width : params->width;
    int height = out_height > 0 ? out_height : params->height;

    if (!open_encoder(encoder, params, out_codec_id, bit_rate)) {
        avcodec_free_context(&encoder->decoder);
        encoder->decoder = NULL;
        return false;
    }

    encoder->encoder->width = width;
    encoder->encoder->height = height;
    encoder->encoder->pix_fmt = encoder->encoder->pix_fmt
        != AV_PIX_FMT_NONE
        ? encoder->encoder->pix_fmt
        : (out_codec_id == AV_CODEC_ID_VP8 || out_codec_id == AV_CODEC_ID_VP9
                ? AV_PIX_FMT_YUV420P
                : AV_PIX_FMT_NV12);
    encoder->encoder->time_base = time_base;
    encoder->encoder->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;

    // The output frame.
    encoder->frame = av_frame_alloc();
    if (!encoder->frame) {
        LOG_OOM();
        goto error;
    }

    ret = av_frame_get_buffer(encoder->frame, 32);
    if (ret < 0) {
        LOGE("Could not allocate the encoder frame");
        goto error;
    }

    encoder->packet = av_packet_alloc();
    if (!encoder->packet) {
        LOG_OOM();
        goto error;
    }

    return true;

error:
    sc_omnicast_encoder_destroy(encoder);
    return false;
}

/**
 * Encode one frame.
 */
static bool
encode_frame(struct sc_omnicast_encoder *encoder, AVFrame *frame,
             void (*on_packet)(AVPacket *packet, void *userdata),
             void *userdata) {
    int ret = avcodec_send_frame(encoder->encoder, frame);
    if (ret < 0) {
        char message[AV_ERROR_MAX_STRING_SIZE];
        av_strerror(ret, message, sizeof(message));
        LOGW("Could not send a frame to the encoder: %s", message);
        return false;
    }

    for (;;) {
        ret = avcodec_receive_packet(encoder->encoder, encoder->packet);
        if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) {
            return true;
        }
        if (ret < 0) {
            LOGW("Could not receive an encoded packet");
            return false;
        }

        encoder->packet->pts = encoder->packet->pts;
        on_packet(encoder->packet, userdata);
        av_packet_unref(encoder->packet);
    }
}

/**
 * Convert a decoded frame into the encoder's pixel format, and scale it if
 * the output resolution differs from the input one.
 */
static bool
convert_frame(struct sc_omnicast_encoder *encoder, AVFrame *src,
              AVFrame **dst) {
    AVFrame *out = encoder->frame;

    if (src->format == out->format && src->width == out->width
            && src->height == out->height) {
        *dst = src;
        return true;
    }

#ifndef HAVE_SWSCALE
    // Without libswscale there is no way to change the pixel format or the
    // resolution. This build can only re-encode a stream whose format
    // already matches the encoder's one.
    LOGE("This build has no scaler: the device stream cannot be converted to "
         "the %s pixel format", av_get_pix_fmt_name(out->format));
    return false;
#else
    if (!encoder->sws) {
        encoder->sws = sws_getContext(src->width, src->height,
                                      (enum AVPixelFormat) src->format,
                                      out->width, out->height,
                                      (enum AVPixelFormat) out->format,
                                      SWS_BILINEAR, NULL, NULL, NULL);
        if (!encoder->sws) {
            LOGE("Could not create the scaler");
            return false;
        }
    }

    int ret = sws_scale(encoder->sws, (const uint8_t * const *) src->data,
                        src->linesize, 0, src->height, out->data,
                        out->linesize);
    if (ret < 0) {
        LOGE("Could not scale the frame");
        return false;
    }

    out->pts = src->pts;
    out->pict_type = AV_PICTURE_TYPE_NONE;

    *dst = out;

    return true;
#endif
}

/**
 * Decode a packet and encode the frames it contains.
 */
static bool
decode_and_encode(struct sc_omnicast_encoder *encoder, const AVPacket *packet,
                  void (*on_packet)(AVPacket *packet, void *userdata),
                  void *userdata) {
    int ret = avcodec_send_packet(encoder->decoder, packet);
    if (ret < 0) {
        char message[AV_ERROR_MAX_STRING_SIZE];
        av_strerror(ret, message, sizeof(message));
        LOGW("Could not send a packet to the decoder: %s", message);
        return false;
    }

    AVFrame *frame = av_frame_alloc();
    if (!frame) {
        LOG_OOM();
        return false;
    }

    bool ok = true;

    for (;;) {
        ret = avcodec_receive_frame(encoder->decoder, frame);
        if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) {
            break;
        }
        if (ret < 0) {
            LOGW("Could not decode a frame");
            ok = false;
            break;
        }

        AVFrame *converted = NULL;
        if (!convert_frame(encoder, frame, &converted)) {
            ok = false;
            break;
        }

        if (converted->pts == AV_NOPTS_VALUE) {
            // Some streams have no timestamps: the frame counter is used
            // instead, so the output is still monotonic.
            converted->pts = encoder->frame_count
                * av_rescale_q(1, encoder->time_base, AV_TIME_BASE_Q);
            ++encoder->frame_count;
        } else {
            ++encoder->frame_count;
        }

        if (!encode_frame(encoder, converted, on_packet, userdata)) {
            ok = false;
            break;
        }

        av_frame_unref(frame);
    }

    av_frame_free(&frame);

    return ok;
}

bool
sc_omnicast_encoder_push(struct sc_omnicast_encoder *encoder,
                         const AVPacket *packet,
                         void (*on_packet)(AVPacket *packet, void *userdata),
                         void *userdata) {
    assert(encoder);
    assert(packet);

    if (!encoder->decoder || !encoder->encoder) {
        return false;
    }

    return decode_and_encode(encoder, packet, on_packet, userdata);
}

bool
sc_omnicast_encoder_flush(struct sc_omnicast_encoder *encoder,
                           void (*on_packet)(AVPacket *packet, void *userdata),
                           void *userdata) {
    assert(encoder);

    if (!encoder->decoder || !encoder->encoder) {
        return false;
    }

    // Flush the decoder.
    if (!decode_and_encode(encoder, NULL, on_packet, userdata)) {
        return false;
    }

    // Flush the encoder.
    int ret = avcodec_send_frame(encoder->encoder, NULL);
    if (ret < 0) {
        return false;
    }

    for (;;) {
        ret = avcodec_receive_packet(encoder->encoder, encoder->packet);
        if (ret == AVERROR(EAGAIN) || ret == AVERROR_EOF) {
            break;
        }
        if (ret < 0) {
            return false;
        }

        on_packet(encoder->packet, userdata);
        av_packet_unref(encoder->packet);
    }

    return true;
}

void
sc_omnicast_encoder_destroy(struct sc_omnicast_encoder *encoder) {
    assert(encoder);

#ifdef HAVE_SWSCALE
    if (encoder->sws) {
        sws_freeContext(encoder->sws);
        encoder->sws = NULL;
    }
#endif

    if (encoder->frame) {
        av_frame_free(&encoder->frame);
    }

    if (encoder->packet) {
        av_packet_free(&encoder->packet);
    }

    if (encoder->encoder) {
        avcodec_free_context(&encoder->encoder);
    }

    if (encoder->decoder) {
        avcodec_free_context(&encoder->decoder);
    }
}
