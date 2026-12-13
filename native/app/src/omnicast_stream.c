// SPDX-License-Identifier: Apache-2.0

/**
 * OmniCast live streamer.
 *
 * The Android device already encodes H.264, so the normal path is a remux:
 * the packets are copied into the live container untouched. There is no
 * decode, no encode and no scale, so the stream costs almost no CPU and adds
 * no latency. The device's own encoder settings are preserved.
 *
 * A re-encode only happens when the destination cannot carry H.264. When it
 * does, a hardware encoder is used in preference to a software one, because
 * a software encode of a full-HD stream would burn every core and add
 * latency. The scale and colour conversion steps use all the cores.
 *
 * The stream runs on its own thread. The packet queues are bounded: when the
 * network cannot keep up, frames are dropped instead of being queued. The
 * stream then lags behind the device instead of adding latency, and the
 * input path is never blocked.
 */

#include "omnicast_stream.h"

#include <assert.h>
#include <libavutil/time.h>
#include <stdlib.h>
#include <string.h>

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/avutil.h>

#include "omnicast_encoder.h"
#include "util/log.h"
#include "util/str.h"
#include "util/thread.h"
#include "util/vecdeque.h"

// The number of packets kept per queue.
//
// At 60 fps a second is 60 packets, so this is a little over one second of
// video. Beyond that the stream is behind and dropping is the right answer.
#define SC_OMNICAST_STREAM_QUEUE_LIMIT 90

// The maximum size of the output buffer.
#define SC_OMNICAST_STREAM_BUFFER_SIZE (1024 * 1024)

// The time base of the stream: timestamps are in microseconds.
//
// The device's packets use the device's own time base, which is not known
// here (the codec parameters do not carry it), so a fixed time base is used
// and the packets are rescaled into it, exactly like the recorder does.
static const AVRational SC_OMNICAST_STREAM_TIME_BASE = {1, 1000000};

/**
 * Whether the destination can carry the codec the device produced.
 *
 * The flv muxer (RTMP) takes H.264 and AAC, which is what the device
 * encodes, so the normal path is a remux. The whip muxer takes the same
 * codecs. Anything else needs a re-encode.
 */
static bool
destination_takes_codec(const char *format, enum AVCodecID codec_id) {
    if (!strcmp(format, "flv")) {
        return codec_id == AV_CODEC_ID_H264 || codec_id == AV_CODEC_ID_AAC;
    }
    if (!strcmp(format, "whip") || !strcmp(format, "mpegts")) {
        return codec_id == AV_CODEC_ID_H264 || codec_id == AV_CODEC_ID_AAC
            || codec_id == AV_CODEC_ID_HEVC;
    }
    // An unknown format is given the benefit of the doubt: a remux always
    // works, and a re-encode is the expensive fallback.
    return true;
}

/**
 * The full destination URL, with the stream key appended.
 *
 * The key comes from the environment, so it never appears in the process
 * list.
 */
static char *
build_url(const char *url, const char *key) {
    if (!key || !*key) {
        return strdup(url);
    }

    // The RTMP key goes after a slash, and the WHIP key after a query
    // string. The key itself may already contain a query string, so the
    // separator depends on the URL.
    size_t len = strlen(url);
    const char *separator = strchr(url, '?') ? "&" : len && url[len - 1] == '/' ? "" : "/";

    size_t total = len + strlen(separator) + strlen(key) + 1;
    char *result = malloc(total);
    if (!result) {
        return NULL;
    }

    snprintf(result, total, "%s%s%s", url, separator, key);
    return result;
}

/**
 * Copy the codec specific data (SPS/PPS for H.264) into the output stream.
 */
static bool
set_extradata(AVStream *ostream, const AVPacket *packet) {
    uint8_t *extradata = av_mallocz((size_t) packet->size + AV_INPUT_BUFFER_PADDING_SIZE);
    if (!extradata) {
        LOG_OOM();
        return false;
    }

    memcpy(extradata, packet->data, (size_t) packet->size);
    av_freep(&ostream->codecpar->extradata);
    ostream->codecpar->extradata = extradata;
    ostream->codecpar->extradata_size = packet->size;

    return true;
}

/**
 * Push a packet into a queue, dropping the oldest packet when the queue is
 * full.
 *
 * Dropping the oldest packet keeps the stream close to live: the audio and
 * the timestamps stay coherent, and the viewer sees a frozen frame rather
 * than a growing delay.
 */
static void
push_packet(struct sc_omnicast_stream *stream,
            struct sc_omnicast_stream_queue *queue, const AVPacket *packet) {
    AVPacket *copy = av_packet_alloc();
    if (!copy) {
        LOG_OOM();
        return;
    }

    if (av_packet_ref(copy, packet) < 0) {
        av_packet_free(&copy);
        return;
    }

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
        if (video && (packet->flags & AV_PKT_FLAG_KEY)) stream->wait_keyframe = false;
        else {
            sc_mutex_unlock(&stream->mutex);
            av_packet_free(&copy);
            return;
        }
    }
    if (stream->stopped || (!stream->header_written && sc_vecdeque_size(queue) >= SC_OMNICAST_STREAM_QUEUE_LIMIT)) {
        sc_mutex_unlock(&stream->mutex);
        av_packet_free(&copy);
        return;
    }
    while (sc_vecdeque_size(queue) >= SC_OMNICAST_STREAM_QUEUE_LIMIT) {
        AVPacket *oldest = sc_vecdeque_pop(queue);
        if (oldest) {
            av_packet_free(&oldest);
        }
        ++stream->dropped;
    }

    if (!sc_vecdeque_push(queue, copy)) av_packet_free(&copy);

    sc_cond_signal(&stream->cond);
    sc_mutex_unlock(&stream->mutex);
}

/**
 * Whether the codec expects a config packet (the codec specific data) as
 * its first packet.
 */
static bool
expects_config_packet(enum AVCodecID codec_id) {
    // VP8 and VP9 carry their configuration in the packet headers, so they
    // do not have a separate config packet.
    return codec_id != AV_CODEC_ID_VP8 && codec_id != AV_CODEC_ID_VP9;
}

/**
 * Guess the output format from the URL.
 *
 * The format is what tells the muxer what the stream looks like: "flv" for
 * RTMP, "whip" for WHIP, "mpegts" for everything else.
 */
static const char *
guess_format(const char *url) {
    if (strstr(url, "rtmp://") || strstr(url, "rtmps://")) {
        return "flv";
    }
    if (strstr(url, "/whip")) {
        return "whip";
    }
    if (strstr(url, ".m3u8")) {
        return "hls";
    }
    if (strstr(url, ".srt")) {
        return "srt";
    }
    return "mpegts";
}

/**
 * Open the output.
 */
static int
interrupt_output(void *data) {
    struct sc_omnicast_stream *stream = data;
    sc_mutex_lock(&stream->mutex);
    bool stopped = stream->stopped && av_gettime_relative() >= stream->interrupt_at;
    sc_mutex_unlock(&stream->mutex);
    return stopped;
}

static AVFormatContext *
open_output(struct sc_omnicast_stream *stream, const char *url) {
    const char *format = stream->format ? stream->format
                                         : guess_format(url);

    AVFormatContext *ctx = NULL;
    int ret = avformat_alloc_output_context2(&ctx, NULL, format, url);
    if (ret < 0 || !ctx) {
        LOGE("Could not create the stream output context for %s", format);
        return NULL;
    }

    ctx->flush_packets = 1;
    ctx->interrupt_callback.callback = interrupt_output;
    ctx->interrupt_callback.opaque = stream;
    if (!(ctx->oformat->flags & AVFMT_NOFILE)) {
        AVDictionary *options = NULL;
        av_dict_set(&options, "rw_timeout", "5000000", 0);
        ret = avio_open2(&ctx->pb, url, AVIO_FLAG_WRITE, &ctx->interrupt_callback, &options);
        av_dict_free(&options);
        if (ret < 0) {
            LOGE("Could not connect to the stream destination (%d)", ret);
            avformat_free_context(ctx);
            return NULL;
        }
    }
    return ctx;
}

/**
 * Copy the input codec parameters to the output stream.
 */
static AVStream *
add_stream(AVFormatContext *ctx, const AVCodecParameters *params,
            bool *expects_config) {
    AVStream *stream = avformat_new_stream(ctx, NULL);
    if (!stream) {
        LOGE("Could not create the output stream");
        return NULL;
    }

    int ret = avcodec_parameters_copy(stream->codecpar, params);
    if (ret < 0) {
        LOGE("Could not copy the codec parameters");
        return NULL;
    }

    // The packets are copied verbatim, so the output must not try to
    // re-encode them.
    stream->codecpar->codec_tag = 0;
    stream->time_base = SC_OMNICAST_STREAM_TIME_BASE;

    *expects_config = expects_config_packet(params->codec_id);

    return stream;
}

/**
 * Write an encoded packet to the output.
 *
 * This is the callback of the encoder: it is called with the packets the
 * encoder produced, which are ready to be muxed.
 */
static void
write_encoded_packet(AVPacket *packet, void *userdata) {
    AVFormatContext *ctx = userdata;

    packet->stream_index = 0;
    packet->duration = 0;

    int ret = av_interleaved_write_frame(ctx, packet);
    if (ret < 0) {
        LOGW("Could not write an encoded frame to the stream");
    }
}

/**
 * The stream thread.
 *
 * It writes the header once the codec parameters are known, then copies the
 * packets into the output.
 *
 * There are two paths:
 *
 *   - the remux path, used when the destination takes the codec the device
 *     produced: the packets are copied verbatim, so no decoder and no encoder
 *     are involved at all. This is the normal case (the device encodes H.264
 *     and the live container takes H.264), and it costs almost no CPU.
 *
 *   - the re-encode path, used when the destination cannot carry the device
 *     codec: the packets are decoded, scaled and encoded again, with a
 *     hardware encoder when one is available.
 */
static int
run_stream_once(void *data) {
    struct sc_omnicast_stream *stream = data;

    bool error = false;

    AVFormatContext *ctx = NULL;

    char *url = build_url(stream->url, stream->key);
    if (!url) {
        LOG_OOM();
        error = true;
        goto end;
    }

    ctx = open_output(stream, url);
    if (!ctx) {
        error = true;
        goto end;
    }

    // The codec parameters of the video stream are known only when the
    // first packet arrives, so the output streams are created then.
    bool header_written = false;

    int64_t pts_origin = AV_NOPTS_VALUE;

    for (;;) {
        AVPacket *video_pkt = NULL;
        AVPacket *audio_pkt = NULL;

        sc_mutex_lock(&stream->mutex);

        while (!stream->stopped
                && ((sc_vecdeque_is_empty(&stream->video_queue)
                     && sc_vecdeque_is_empty(&stream->audio_queue))
                    || (!header_written && ((stream->video && sc_vecdeque_is_empty(&stream->video_queue))
                        || (stream->audio && sc_vecdeque_is_empty(&stream->audio_queue)))))) {
            sc_cond_wait(&stream->cond, &stream->mutex);
        }

        if (stream->stopped) {
            sc_mutex_unlock(&stream->mutex);
            break;
        }

        // The video packet is written only once the next one has arrived,
        // so the timestamps can be computed.
        if (!sc_vecdeque_is_empty(&stream->video_queue)) {
            video_pkt = sc_vecdeque_pop(&stream->video_queue);
        }
        if (!sc_vecdeque_is_empty(&stream->audio_queue)) {
            audio_pkt = sc_vecdeque_pop(&stream->audio_queue);
        }

        sc_mutex_unlock(&stream->mutex);

        if (!header_written) {
            // The output streams are created from the input parameters. The
            // codec parameters are the ones the device announced, so the
            // packets can be copied verbatim: this is a remux.
            const char *format = ctx->oformat->name;
            bool remux = !stream->video || destination_takes_codec(format, stream->video_params->codec_id);
            if (remux) {
                LOGI("Streaming with encoded device packets (%s)", format);
            } else {
                // A re-encode is unavoidable. The hardware encoder is
                // preferred, and every core is used.
                enum AVCodecID out_codec_id = AV_CODEC_ID_H264;

                stream->encoder = malloc(sizeof(*stream->encoder));
                if (!stream->encoder) {
                    LOG_OOM();
                    error = true;
                    goto end;
                }

                if (!sc_omnicast_encoder_init(stream->encoder,
                                               stream->video_params,
                                               SC_OMNICAST_STREAM_TIME_BASE,
                                               out_codec_id, 0, 0,
                                               stream->video_bit_rate,
                                               stream->threads)) {
                    error = true;
                    goto end;
                }

                // The output stream is described by the encoder, not by the
                // device parameters.
                const AVCodec *out_codec =
                    avcodec_find_encoder_by_name(stream->encoder->encoder_name);
                AVStream *video_stream =
                    avformat_new_stream(ctx, out_codec);
                if (!video_stream) {
                    LOGE("Could not create the output stream");
                    error = true;
                    goto end;
                }

                int ret = avcodec_parameters_from_context(video_stream->codecpar,
                                                         stream->encoder->encoder);
                if (ret < 0) {
                    LOGE("Could not copy the encoder parameters");
                    error = true;
                    goto end;
                }
                video_stream->time_base = stream->encoder->encoder->time_base;

                stream->video_stream_index = video_stream->index;
                stream->video_expects_config_packet = false;
            }

            AVStream *video_stream = NULL;
            if (stream->video && stream->video_params && !stream->encoder) {
                video_stream = add_stream(ctx, stream->video_params,
                                          &stream->video_expects_config_packet);
                if (!video_stream) {
                    error = true;
                    goto end;
                }
                stream->video_stream_index = video_stream->index;
            }

            AVStream *audio_stream = NULL;
            if (stream->audio && stream->audio_params) {
                audio_stream = add_stream(ctx, stream->audio_params,
                                          &stream->audio_expects_config_packet);
                if (!audio_stream) {
                    error = true;
                    goto end;
                }
                stream->audio_stream_index = audio_stream->index;
            }

            if (!stream->encoder && stream->video_expects_config_packet
                    && video_pkt && video_pkt->pts == AV_NOPTS_VALUE) {
                if (!set_extradata(ctx->streams[stream->video_stream_index],
                                   video_pkt)) {
                    error = true;
                    goto end;
                }
            }
            if (stream->audio_expects_config_packet && audio_pkt && audio_pkt->pts == AV_NOPTS_VALUE) {
                if (!set_extradata(ctx->streams[stream->audio_stream_index],
                                   audio_pkt)) {
                    error = true;
                    goto end;
                }
            }

            int ret = avformat_write_header(ctx, NULL);
            if (ret < 0) {
                char message[AV_ERROR_MAX_STRING_SIZE];
                av_strerror(ret, message, sizeof(message));
                LOGE("Could not write the stream header: %s", message);
                error = true;
                goto end;
            }

            header_written = true;
            sc_mutex_lock(&stream->mutex);
            stream->header_written = true;
            sc_mutex_unlock(&stream->mutex);
            LOGI("OmniCast output %u live", stream->output_number);

            // The config packet is consumed by the header, so it is not
            // written as a frame.
            if (!stream->encoder && video_pkt
                    && stream->video_expects_config_packet && video_pkt->pts == AV_NOPTS_VALUE) {
                av_packet_free(&video_pkt);
                video_pkt = NULL;
            }
            if (audio_pkt && stream->audio_expects_config_packet && audio_pkt->pts == AV_NOPTS_VALUE) {
                av_packet_free(&audio_pkt);
                audio_pkt = NULL;
            }
        }

        if (video_pkt) {
            if (stream->encoder) {
                // The re-encode path: the packet is decoded and encoded
                // again, and the encoded packets are written directly.
                if (!sc_omnicast_encoder_push(stream->encoder, video_pkt,
                                              write_encoded_packet, ctx)) {
                    av_packet_free(&video_pkt);
                    if (audio_pkt) {
                        av_packet_free(&audio_pkt);
                    }
                    error = true;
                    goto end;
                }
                av_packet_free(&video_pkt);
            } else {
                AVStream *ostream = ctx->streams[stream->video_stream_index];

                // The device's time base is not known here, so the
                // timestamps are rescaled into the microsecond base of the
                // output stream, exactly like the recorder does.
                if (pts_origin == AV_NOPTS_VALUE) pts_origin = video_pkt->pts;
                video_pkt->pts = FFMAX(0, video_pkt->pts - pts_origin);
                video_pkt->dts = video_pkt->pts;
                av_packet_rescale_ts(video_pkt, SC_OMNICAST_STREAM_TIME_BASE, ostream->time_base);
                video_pkt->stream_index = stream->video_stream_index;
                video_pkt->duration = 0;

                int ret = av_interleaved_write_frame(ctx, video_pkt);
                if (ret < 0) {
                    // A write failure means the destination is gone. The
                    // stream stops rather than filling the queue.
                    LOGW("Could not write a video frame to the stream");
                    av_packet_free(&video_pkt);
                    if (audio_pkt) {
                        av_packet_free(&audio_pkt);
                    }
                    error = true;
                    goto end;
                }
                av_packet_free(&video_pkt);
            }
        }

        if (audio_pkt) {
            AVStream *ostream = ctx->streams[stream->audio_stream_index];

            if (pts_origin == AV_NOPTS_VALUE) pts_origin = audio_pkt->pts;
            audio_pkt->pts = FFMAX(0, audio_pkt->pts - pts_origin);
            audio_pkt->dts = audio_pkt->pts;
            av_packet_rescale_ts(audio_pkt, SC_OMNICAST_STREAM_TIME_BASE, ostream->time_base);
            audio_pkt->stream_index = stream->audio_stream_index;
            audio_pkt->duration = 0;

            int ret = av_interleaved_write_frame(ctx, audio_pkt);
            if (ret < 0) {
                LOGW("Could not write an audio frame to the stream");
                av_packet_free(&audio_pkt);
                error = true;
                goto end;
            }
            av_packet_free(&audio_pkt);
        }
    }

    if (header_written) {
        // The encoder may hold delayed frames: they are flushed before the
        // trailer, so the last frames of the stream are not lost.
        if (stream->encoder) {
            sc_omnicast_encoder_flush(stream->encoder, write_encoded_packet,
                                      ctx);
        }

        int ret = av_write_trailer(ctx);
        if (ret < 0) {
            LOGW("Could not write the stream trailer");
        }
    }

end:
    if (ctx) {
        if (!(ctx->oformat->flags & AVFMT_NOFILE)) avio_closep(&ctx->pb);
        // The avio context is closed by avformat_free_context() when it was
        // opened by avio_open().
        avformat_free_context(ctx);
    }
    free(url);

    return error ? -1 : 0;
}

static void
restart_queue(struct sc_omnicast_stream_queue *queue, const AVPacket *config) {
    while (!sc_vecdeque_is_empty(queue)) {
        AVPacket *packet = sc_vecdeque_pop(queue);
        av_packet_free(&packet);
    }
    if (config) {
        AVPacket *copy = av_packet_clone(config);
        if (copy && !sc_vecdeque_push(queue, copy)) av_packet_free(&copy);
    }
}

static int
run_stream(void *data) {
    struct sc_omnicast_stream *stream = data;
    const char *retry = getenv("OMNICAST_STREAM_RETRY");
    int attempts = retry && !strcmp(retry, "1") ? 5 : 0;
    bool success;
    for (int i = 0; ; ++i) {
        success = run_stream_once(stream) == 0;
        sc_mutex_lock(&stream->mutex);
        if (success || stream->stopped || i >= attempts) {
            if (stream->stopped) success = true;
            stream->stopped = true;
            sc_mutex_unlock(&stream->mutex);
            break;
        }
        LOGW("OmniCast output %u retrying (attempt %d of %d)", stream->output_number, i + 1, attempts);
        sc_tick deadline = sc_tick_now() + SC_TICK_FROM_SEC(1 << i);
        while (!stream->stopped && sc_tick_now() < deadline)
            sc_cond_timedwait(&stream->cond, &stream->mutex, deadline);
        if (stream->stopped) {
            sc_mutex_unlock(&stream->mutex);
            success = true;
            break;
        }
        restart_queue(&stream->video_queue, stream->video_config);
        restart_queue(&stream->audio_queue, stream->audio_config);
        stream->wait_keyframe = stream->video;
        stream->header_written = false;
        sc_mutex_unlock(&stream->mutex);
        if (stream->encoder) {
            sc_omnicast_encoder_destroy(stream->encoder);
            free(stream->encoder);
            stream->encoder = NULL;
        }
    }
    if (stream->cbs && stream->cbs->on_ended)
        stream->cbs->on_ended(stream, success, stream->cbs_userdata);
    return 0;
}

/**
 * The packet sink: the device announces the codec parameters here.
 */
static bool
sc_omnicast_stream_packet_sink_open(struct sc_packet_sink *sink,
                                     const AVCodecParameters *params,
                                     const struct sc_stream_session *session) {
    struct sc_omnicast_stream *stream =
        container_of(sink, struct sc_omnicast_track_sink, base)->owner;

    AVCodecParameters **target;
    if (params->codec_type == AVMEDIA_TYPE_VIDEO) {
        target = &stream->video_params;
        stream->video_width = params->width;
        stream->video_height = params->height;
        stream->video_time_base = SC_OMNICAST_STREAM_TIME_BASE;
    } else if (params->codec_type == AVMEDIA_TYPE_AUDIO) {
        target = &stream->audio_params;
        stream->audio_time_base = SC_OMNICAST_STREAM_TIME_BASE;
    } else {
        return true;
    }

    // The parameters are copied because the caller owns the original.
    if (*target) return true;

    *target = avcodec_parameters_alloc();
    if (!*target) {
        LOG_OOM();
        return false;
    }

    int ret = avcodec_parameters_copy(*target, params);
    if (ret < 0) {
        avcodec_parameters_free(target);
        *target = NULL;
        LOGE("Could not copy the codec parameters of the stream");
        return false;
    }

    if (params->codec_type == AVMEDIA_TYPE_VIDEO) {
        stream->video_init = true;
    } else {
        stream->audio_init = true;
    }

    return true;
}

static void
sc_omnicast_stream_packet_sink_close(struct sc_packet_sink *sink) {
    (void) sink;
}

static enum sc_sink_result
sc_omnicast_stream_packet_sink_push(struct sc_packet_sink *sink,
                                     const AVPacket *packet) {
    struct sc_omnicast_stream *stream =
        container_of(sink, struct sc_omnicast_track_sink, base)->owner;

    if (!container_of(sink, struct sc_omnicast_track_sink, base)->audio) {
        push_packet(stream, &stream->video_queue, packet);
    } else {
        push_packet(stream, &stream->audio_queue, packet);
    }

    return SC_SINK_OK;
}

static enum sc_sink_result
sc_omnicast_stream_packet_sink_push_session(
        struct sc_packet_sink *sink,
        const struct sc_stream_session *session) {
    (void) sink;
    (void) session;
    return SC_SINK_OK;
}

static void
sc_omnicast_stream_packet_sink_disable(struct sc_packet_sink *sink) {
    struct sc_omnicast_stream *stream = container_of(sink, struct sc_omnicast_track_sink, base)->owner;
    // A requested track was refused. Report the failure instead of publishing a different mix.
    sc_omnicast_stream_stop(stream);
    LOGW("OmniCast output %u failed (device track unavailable)", stream->output_number);
}

bool
sc_omnicast_stream_init(struct sc_omnicast_stream *stream, const char *url,
                         const char *key, bool video, bool audio, int threads,
                         uint32_t bit_rate,
                         const struct sc_omnicast_stream_callbacks *cbs,
                         void *cbs_userdata) {
    assert(stream);
    assert(url);

    memset(stream, 0, sizeof(*stream));

    stream->url = strdup(url);
    if (!stream->url) {
        LOG_OOM();
        return false;
    }

    if (key) {
        stream->key = strdup(key);
        if (!stream->key) {
            free(stream->url);
            stream->url = NULL;
            LOG_OOM();
            return false;
        }
    }

    stream->video = video;
    stream->audio = audio;
    stream->threads = threads;
    stream->video_bit_rate = bit_rate;
    stream->cbs = cbs;
    stream->cbs_userdata = cbs_userdata;
    stream->video_stream_index = -1;
    stream->audio_stream_index = -1;

    static const struct sc_packet_sink_ops ops = {
        .open = sc_omnicast_stream_packet_sink_open,
        .close = sc_omnicast_stream_packet_sink_close,
        .push = sc_omnicast_stream_packet_sink_push,
        .push_session = sc_omnicast_stream_packet_sink_push_session,
        .disable = sc_omnicast_stream_packet_sink_disable,
    };

    stream->video_sink = (struct sc_omnicast_track_sink) { .base.ops = &ops, .owner = stream };
    stream->audio_sink = (struct sc_omnicast_track_sink) { .base.ops = &ops, .owner = stream, .audio = true };

    return true;
}

bool
sc_omnicast_stream_start(struct sc_omnicast_stream *stream) {
    assert(stream);

    if (!sc_mutex_init(&stream->mutex)) {
        LOGE("Could not initialise the stream mutex");
        return false;
    }

    if (!sc_cond_init(&stream->cond)) {
        LOGE("Could not initialise the stream condition variable");
        sc_mutex_destroy(&stream->mutex);
        return false;
    }

    if (!sc_thread_create(&stream->thread, run_stream, "omnicast-stream",
                           stream)) {
        LOGE("Could not start the stream thread");
        sc_cond_destroy(&stream->cond);
        sc_mutex_destroy(&stream->mutex);
        return false;
    }

    return true;
}

void
sc_omnicast_stream_stop(struct sc_omnicast_stream *stream) {
    assert(stream);

    sc_mutex_lock(&stream->mutex);
    stream->interrupt_at = av_gettime_relative() + 700000;
    stream->stopped = true;
    sc_cond_signal(&stream->cond);
    sc_mutex_unlock(&stream->mutex);
}

void
sc_omnicast_stream_join(struct sc_omnicast_stream *stream) {
    assert(stream);

    if (stream->thread.thread) {
        int status;
        sc_thread_join(&stream->thread, &status);
    }
}

void
sc_omnicast_stream_destroy(struct sc_omnicast_stream *stream) {
    assert(stream);

    if (stream->thread.thread) {
        sc_cond_destroy(&stream->cond);
        sc_mutex_destroy(&stream->mutex);
    }

    while (!sc_vecdeque_is_empty(&stream->video_queue)) {
        AVPacket *packet = sc_vecdeque_pop(&stream->video_queue);
        av_packet_free(&packet);
    }
    while (!sc_vecdeque_is_empty(&stream->audio_queue)) {
        AVPacket *packet = sc_vecdeque_pop(&stream->audio_queue);
        av_packet_free(&packet);
    }
    sc_vecdeque_destroy(&stream->video_queue);
    sc_vecdeque_destroy(&stream->audio_queue);
    if (stream->encoder) {
        sc_omnicast_encoder_destroy(stream->encoder);
        free(stream->encoder);
        stream->encoder = NULL;
    }

    if (stream->video_params) {
        avcodec_parameters_free(&stream->video_params);
    }

    if (stream->audio_params) {
        avcodec_parameters_free(&stream->audio_params);
    }

    av_packet_free(&stream->video_config);
    av_packet_free(&stream->audio_config);
    free(stream->url);
    free(stream->key);
}
