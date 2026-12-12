// SPDX-License-Identifier: Apache-2.0

#ifndef SC_OMNICAST_KEYBOARD_H
#define SC_OMNICAST_KEYBOARD_H

#include "common.h"

#include <stdbool.h>
#include <stdint.h>

#include "controller.h"
#include "omnicast_keymap.h"

/**
 * The OmniCast virtual keyboard.
 *
 * Holds the latched modifier state and, in HID mode, the virtual HID device.
 */
struct sc_omnicast_keyboard {
    struct sc_controller *controller;

    // The modifiers currently engaged.
    uint8_t modifiers;

    // The key currently held down, for the HID path.
    const struct sc_omnicast_key *pressed_key;

    // Whether a virtual HID keyboard exists on the device.
    bool hid_open;

    // Whether to use the HID path instead of INJECT_KEYCODE.
    bool use_hid;
};

void
sc_omnicast_keyboard_init(struct sc_omnicast_keyboard *kb);

/**
 * Create the virtual HID keyboard on the device.
 */
bool
sc_omnicast_keyboard_open_hid(struct sc_omnicast_keyboard *kb);

/**
 * Destroy the virtual HID keyboard on the device.
 */
void
sc_omnicast_keyboard_close_hid(struct sc_omnicast_keyboard *kb);

/**
 * Press a key with the given modifiers engaged.
 */
bool
sc_omnicast_keyboard_press(struct sc_omnicast_keyboard *kb, const char *key_id,
                            uint8_t modifiers);

/**
 * Release a key with the given modifiers engaged.
 */
bool
sc_omnicast_keyboard_release(struct sc_omnicast_keyboard *kb,
                              const char *key_id, uint8_t modifiers);

/**
 * Press and release a key.
 */
bool
sc_omnicast_keyboard_tap(struct sc_omnicast_keyboard *kb, const char *key_id,
                          uint8_t modifiers);

#endif
