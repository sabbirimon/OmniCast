// SPDX-License-Identifier: Apache-2.0

#ifndef SC_OMNICAST_KEYMAP_H
#define SC_OMNICAST_KEYMAP_H

#include "common.h"

#include <stdbool.h>
#include <stdint.h>

/**
 * The keys the OmniCast virtual keyboard can send.
 *
 * scancode  - SDL scancode, which equals the USB HID Keyboard usage code.
 *             The device kernel translates a HID usage into an Android key
 *             event, so this is what the true HID path sends.
 * android   - AKEYCODE_* value, used by the INJECT_KEYCODE path.
 *             See third_party/scrcpy/app/src/android/keycodes.h.
 * text      - the character produced, for compose mode. Zero when the key
 *             does not produce text.
 */
struct sc_omnicast_key {
    const char *id;
    const char *label;
    uint8_t scancode;
    int32_t android;
    char text;
};

// The modifier keys, as a bitmask.
enum sc_omnicast_mod {
    SC_OMNICAST_MOD_CTRL = 1 << 0,
    SC_OMNICAST_MOD_SHIFT = 1 << 1,
    SC_OMNICAST_MOD_ALT = 1 << 2,
    SC_OMNICAST_MOD_META = 1 << 3,
};

// Android KeyEvent metaState bits (AMETA_*).
enum sc_omnicast_meta {
    SC_OMNICAST_META_SHIFT_ON = 0x00000001,
    SC_OMNICAST_META_ALT_ON = 0x00000002,
    SC_OMNICAST_META_SYM_ON = 0x00000004,
    SC_OMNICAST_META_CTRL_ON = 0x00001000,
    SC_OMNICAST_META_META_ON = 0x00010000,
};

// The UHID id used by the OmniCast keyboard.
//
// Upstream uses id 1 for its own keyboard (app/src/hid/hid_keyboard.h
// SC_HID_ID_KEYBOARD) and the server closes an existing device with the same
// id, so OmniCast uses a distinct one.
#define SC_OMNICAST_UHID_KEYBOARD_ID 0x1000

// The USB HID vendor and product ids for the virtual keyboard.
#define SC_OMNICAST_UHID_VENDOR_ID 0x18d1
#define SC_OMNICAST_UHID_PRODUCT_ID 0x4f57

/**
 * Look up a key by its id (for example "a", "enter", "f5").
 *
 * Returns NULL when the id is unknown.
 */
const struct sc_omnicast_key *
sc_omnicast_key_get(const char *id);

/**
 * Look up a modifier by its id ("ctrl", "shift", "alt", "meta").
 *
 * Returns 0 when the id is unknown.
 */
uint8_t
sc_omnicast_mod_get(const char *id);

/**
 * The Android metaState bitmask for a set of modifiers.
 */
int32_t
sc_omnicast_mod_meta(uint8_t modifiers);

/**
 * The HID modifier bits for a set of modifiers.
 *
 * Uses the same bit layout as upstream, app/src/hid/hid_keyboard.c:10-17.
 */
uint8_t
sc_omnicast_mod_hid(uint8_t modifiers);

#endif
