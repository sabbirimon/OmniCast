// SPDX-License-Identifier: Apache-2.0

#ifndef SC_OMNICAST_RELAY_H
#define SC_OMNICAST_RELAY_H

#include "common.h"

#include <stdbool.h>
#include <stdatomic.h>
#include <stdint.h>

#include "controller.h"
#include "receiver.h"
#include "util/net.h"
#include "util/thread.h"

// Defined in omnicast_keyboard.h.
struct sc_omnicast_keyboard;

/**
 * Bridges the desktop host and the device control socket.
 *
 * The device server accepts exactly one control connection, and the scrcpy
 * client owns it. This relay lets the desktop host send control messages
 * (keyboard, HID, clipboard) through the client, and delivers device
 * messages (clipboard replies, UHID output) back to the host.
 *
 * The relay carries two kinds of frame:
 *
 *  - A scrcpy control message. Its first byte is the scrcpy message type
 *    (0 to 22). It is written to the device control socket verbatim, so every
 *    control message type works without any code here.
 *
 *  - An OmniCast extension. Its first byte is SC_OMNICAST_CTRL_TYPE_* (from
 *    the 0x80 range, which the scrcpy protocol does not use). The extension
 *    is handled by this client, not by the device.
 *
 * Both kinds use the same framing, so there is one socket and one parser.
 */
struct sc_omnicast_relay {
    sc_socket socket;
    sc_thread thread;
    sc_mutex mutex;

    struct sc_controller *controller;
    struct sc_receiver *receiver;

    // The OmniCast virtual keyboard, which handles the key extension.
    struct sc_omnicast_keyboard *keyboard;

    atomic_bool stopped;
};

/**
 * The OmniCast control extension types.
 *
 * The scrcpy control protocol uses the types 0 to 22, so the range from
 * 0x80 is free for OmniCast's own messages.
 */
enum sc_omnicast_ctrl_type {
    // A key event for the OmniCast virtual keyboard.
    //
    //   type(1) action(1) keyIdLen(1) modifiers(1) keyId(keyIdLen)
    //
    // The key id is one of the ids in the OmniCast key table (for example
    // "a", "enter", "f5", "star"). The modifiers are the OmniCast modifier
    // bitmask (see enum sc_omnicast_mod).
    SC_OMNICAST_CTRL_TYPE_KEY = 0x80,
};


/**
 * Connect to the desktop host and start forwarding.
 *
 * @param host the loopback address of the host relay server
 * @param port the TCP port of the host relay server
 * @param keyboard the OmniCast virtual keyboard, or NULL when it is disabled
 */
bool
sc_omnicast_relay_start(struct sc_omnicast_relay *relay,
                         struct sc_controller *controller,
                         struct sc_receiver *receiver,
                         struct sc_omnicast_keyboard *keyboard,
                         const char *host, int port);

/**
 * Stop forwarding and release the socket.
 */
void
sc_omnicast_relay_stop(struct sc_omnicast_relay *relay);

/**
 * Send raw device bytes to the desktop host.
 *
 * Called by the receiver when the device sends a message.
 */
void
sc_omnicast_relay_forward_device_bytes(struct sc_omnicast_relay *relay,
                                        const uint8_t *data, size_t len);

#endif
