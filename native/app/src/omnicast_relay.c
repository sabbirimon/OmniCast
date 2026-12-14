// SPDX-License-Identifier: Apache-2.0

/**
 * OmniCast control relay.
 *
 * The scrcpy client owns the only control socket the device server accepts
 * (see third_party/scrcpy/server/.../device/DesktopConnection.java:56-90,
 * which accepts video, audio and control exactly once each). That means the
 * desktop application cannot open a second control connection to inject
 * input.
 *
 * This module bridges the gap: the desktop host opens a loopback TCP server
 * and passes its address on the command line. This client connects out to it
 * and forwards scrcpy control messages in both directions.
 *
 *   host  --[ control message ]-->  relay  --[ control message ]-->  device
 *   host  <--[ device message  ]--  relay  <--[ device message  ]--  device
 *
 * The relay is a byte pipe, not a parser. Every control message type works
 * without further changes here.
 *
 * Framing: a 4-byte big-endian length followed by that many bytes.
 */

#include "omnicast_relay.h"

#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

#include "controller.h"
#include "omnicast_keyboard.h"
#include "receiver.h"
#include "util/binary.h"
#include "util/log.h"
#include "util/net.h"
#include "util/thread.h"

// The desktop host and this client never exchange more than one control
// message at a time in practice, but a paste can carry a long string.
#define SC_OMNICAST_RELAY_MAX_FRAME (1 << 18) // 256 KiB, matches SC_CONTROL_MSG_MAX_SIZE

/**
 * Read exactly `len` bytes. Returns false on error or on a closed peer.
 */
static bool
recv_all(sc_socket socket, void *buf, size_t len) {
    return net_recv_all(socket, buf, len) == (ssize_t) len;
}

/**
 * Forward one framed control message to the device.
 *
 * The controller normally takes a parsed struct and serializes it itself. The
 * relay already has the exact bytes the host sent, so they are written
 * verbatim: re-parsing and re-serializing would risk changing a field the
 * host set deliberately.
 */
static bool
push_to_device(struct sc_omnicast_relay *relay, const uint8_t *data, size_t len) {
    return sc_controller_push_raw(relay->controller, data, len);
}

/**
 * Handle a key event for the OmniCast virtual keyboard.
 *
 * The frame is:
 *
 *   type(1) action(1) keyIdLen(1) modifiers(1) keyId(keyIdLen)
 *
 * The key id is a NUL-terminated string from the OmniCast key table. The
 * action is 0 for a key press and 1 for a key release.
 */
static bool
handle_key_event(struct sc_omnicast_relay *relay, const uint8_t *data,
                 size_t len) {
    if (!relay->keyboard) {
        LOGW("Received a key event but the OmniCast keyboard is disabled");
        return false;
    }

    if (len < 4) {
        LOGW("Truncated OmniCast key event");
        return false;
    }

    uint8_t action = data[1];
    uint8_t key_id_len = data[2];
    uint8_t modifiers = data[3];

    if (len < (size_t) 4 + key_id_len) {
        LOGW("Truncated OmniCast key event");
        return false;
    }

    // The key id is not NUL-terminated on the wire, so copy it into a local
    // buffer to look it up.
    char key_id[32];
    if (!key_id_len || key_id_len >= sizeof(key_id)) {
        LOGW("Invalid OmniCast key id length: %u", key_id_len);
        return false;
    }
    memcpy(key_id, data + 4, key_id_len);
    key_id[key_id_len] = '\0';

    bool ok;
    if (action == 0) {
        ok = sc_omnicast_keyboard_press(relay->keyboard, key_id, modifiers);
    } else {
        ok = sc_omnicast_keyboard_release(relay->keyboard, key_id, modifiers);
    }

    if (!ok) {
        LOGW("Could not handle the OmniCast key event '%s'", key_id);
    }

    return ok;
}

/**
 * Dispatch one frame received from the desktop host.
 *
 * A frame whose first byte is an OmniCast extension type is handled here; any
 * other frame is a scrcpy control message and is forwarded to the device
 * verbatim.
 */
static bool
handle_frame(struct sc_omnicast_relay *relay, const uint8_t *data,
             size_t len) {
    if (!len) {
        LOGW("Received an empty relay frame");
        return false;
    }

    if (data[0] == SC_OMNICAST_CTRL_TYPE_KEY) {
        return handle_key_event(relay, data, len);
    }

    return push_to_device(relay, data, len);
}

/**
 * Send one frame to the desktop host.
 */
static bool
send_frame(struct sc_omnicast_relay *relay, const void *data, size_t len) {
    if (len > SC_OMNICAST_RELAY_MAX_FRAME) {
        LOGW("Relay frame too large: %zu bytes", len);
        return false;
    }

    uint8_t header[4];
    sc_write32be(header, (uint32_t) len);

    sc_mutex_lock(&relay->mutex);
    bool ok = net_send_all(relay->socket, header, sizeof(header)) == (ssize_t) sizeof(header)
              && net_send_all(relay->socket, data, len) == (ssize_t) len;
    sc_mutex_unlock(&relay->mutex);

    return ok;
}

/**
 * Copy device messages back to the desktop host.
 *
 * The receiver owns the device socket and parses the messages; this hook is
 * called with the raw bytes so nothing is lost in translation.
 */
void
sc_omnicast_relay_forward_device_bytes(struct sc_omnicast_relay *relay,
                                        const uint8_t *data, size_t len) {
    if (!relay) {
        return;
    }
    send_frame(relay, data, len);
}

/**
 * Relay thread: read framed messages from the host and forward them.
 */
static int
run_relay(void *userdata) {
    struct sc_omnicast_relay *relay = userdata;

    uint8_t *buffer = malloc(SC_OMNICAST_RELAY_MAX_FRAME);
    if (!buffer) {
        LOGE("Could not allocate the relay buffer");
        return 1;
    }

    while (!relay->stopped) {
        uint8_t header[4];
        if (!recv_all(relay->socket, header, sizeof(header))) {
            break;
        }

        size_t len = sc_read32be(header);
        if (!len || len > SC_OMNICAST_RELAY_MAX_FRAME) {
            LOGW("Invalid relay frame length: %zu", len);
            break;
        }

        if (!recv_all(relay->socket, buffer, len)) {
            break;
        }

        if (!handle_frame(relay, buffer, len)) {
            LOGW("Could not handle a relay frame");
        }
    }

    free(buffer);
    return 0;
}

bool
sc_omnicast_relay_start(struct sc_omnicast_relay *relay,
                         struct sc_controller *controller,
                         struct sc_receiver *receiver,
                         struct sc_omnicast_keyboard *keyboard,
                         const char *host, int port) {
    assert(relay);
    assert(controller);
    assert(receiver);
    assert(host);
    assert(port > 0 && port <= 65535);

    memset(relay, 0, sizeof(*relay));
    relay->socket = SC_SOCKET_NONE;
    atomic_init(&relay->stopped, false);

    sc_socket socket = net_socket();
    if (socket == SC_SOCKET_NONE) {
        LOGE("Could not create the relay socket");
        return false;
    }

    uint32_t addr;
    if (!net_parse_ipv4(host, &addr)) {
        LOGE("Could not parse the relay address: %s", host);
        net_close(socket);
        return false;
    }

    if (!net_connect(socket, addr, (uint16_t) port)) {
        LOGE("Could not connect to the OmniCast relay at %s:%d", host, port);
        net_close(socket);
        return false;
    }

    // Control messages are small and latency sensitive.
    net_set_tcp_nodelay(socket, true);

    relay->socket = socket;
    relay->controller = controller;
    relay->receiver = receiver;
    relay->keyboard = keyboard;

    if (!sc_mutex_init(&relay->mutex)) {
        net_close(socket);
        return false;
    }

    if (!sc_thread_create(&relay->thread, run_relay, "omnicast-relay", relay)) {
        LOGE("Could not start the OmniCast relay thread");
        sc_mutex_destroy(&relay->mutex);
        net_close(socket);
        return false;
    }

    LOGI("OmniCast control relay connected to %s:%d", host, port);
    return true;
}

void
sc_omnicast_relay_stop(struct sc_omnicast_relay *relay) {
    if (!relay) {
        return;
    }

    relay->stopped = true;

    if (relay->socket != SC_SOCKET_NONE) {
        // Unblock the reader thread, then wait for it to finish.
        net_interrupt(relay->socket);
    }

    if (relay->thread.thread) {
        int status;
        sc_thread_join(&relay->thread, &status);
    }

    if (relay->socket != SC_SOCKET_NONE) {
        net_close(relay->socket);
        relay->socket = SC_SOCKET_NONE;
    }

    sc_mutex_destroy(&relay->mutex);
}
