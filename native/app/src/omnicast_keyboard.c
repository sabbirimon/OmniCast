// SPDX-License-Identifier: Apache-2.0

/**
 * OmniCast virtual keyboard.
 *
 * Two injection paths are supported:
 *
 *  - INJECT_KEYCODE, with an Android metaState bitmask. This delivers chords
 *    such as Ctrl+C or Ctrl+Shift+T. It needs no special permission on the
 *    device and is the default.
 *
 *  - A true HID keyboard over UHID. The device sees a real USB keyboard and
 *    the kernel translates the HID usage codes into Android key events. This
 *    is what applications that reject injected events accept.
 *
 * The keyboard keeps its modifier state latched: a modifier stays engaged
 * until the next key is pressed, which is how an on-screen keyboard behaves
 * and what makes a chord possible with one finger.
 */

#include "omnicast_keyboard.h"

#include <assert.h>
#include <string.h>

#include "control_msg.h"
#include "controller.h"
#include "hid/hid_keyboard.h"
#include "util/log.h"

// The HID report descriptor is upstream's, so it cannot drift from the
// descriptor the device already accepts. app/src/hid/hid_keyboard.c exposes it
// through sc_hid_keyboard_generate_open().
#define SC_OMNICAST_HID_REPORT_SIZE 8

void
sc_omnicast_keyboard_init(struct sc_omnicast_keyboard *kb) {
    memset(kb, 0, sizeof(*kb));
    kb->hid_open = false;
    kb->modifiers = 0;
}

/**
 * Send the current modifier + key state as a HID report.
 */
static bool
send_hid_report(struct sc_omnicast_keyboard *kb) {
    if (!kb->hid_open) {
        return false;
    }

    struct sc_control_msg msg;
    memset(&msg, 0, sizeof(msg));
    msg.type = SC_CONTROL_MSG_TYPE_UHID_INPUT;
    msg.uhid_input.id = SC_OMNICAST_UHID_KEYBOARD_ID;
    msg.uhid_input.size = SC_OMNICAST_HID_REPORT_SIZE;

    // byte 0: modifier bits, byte 1: reserved, bytes 2..7: key usages.
    msg.uhid_input.data[0] = sc_omnicast_mod_hid(kb->modifiers);
    msg.uhid_input.data[1] = 0;
    if (kb->pressed_key) {
        msg.uhid_input.data[2] = kb->pressed_key->scancode;
    }

    if (!sc_controller_push_msg(kb->controller, &msg)) {
        LOGE("Could not push UHID_INPUT message (OmniCast keyboard)");
        return false;
    }
    return true;
}

/**
 * Create the virtual HID keyboard on the device.
 */
bool
sc_omnicast_keyboard_open_hid(struct sc_omnicast_keyboard *kb) {
    if (kb->hid_open) {
        return true;
    }

    // Reuse upstream's descriptor so the device accepts it unchanged.
    struct sc_hid_open hid_open;
    sc_hid_keyboard_generate_open(&hid_open);

    struct sc_control_msg msg;
    memset(&msg, 0, sizeof(msg));
    msg.type = SC_CONTROL_MSG_TYPE_UHID_CREATE;
    msg.uhid_create.id = SC_OMNICAST_UHID_KEYBOARD_ID;
    msg.uhid_create.vendor_id = SC_OMNICAST_UHID_VENDOR_ID;
    msg.uhid_create.product_id = SC_OMNICAST_UHID_PRODUCT_ID;
    msg.uhid_create.name = "OmniCast Keyboard";
    msg.uhid_create.report_desc = hid_open.report_desc;
    msg.uhid_create.report_desc_size = hid_open.report_desc_size;

    if (!sc_controller_push_msg(kb->controller, &msg)) {
        LOGE("Could not push UHID_CREATE message (OmniCast keyboard)");
        return false;
    }

    kb->hid_open = true;
    LOGI("OmniCast HID keyboard created");
    return true;
}

/**
 * Destroy the virtual HID keyboard on the device.
 */
void
sc_omnicast_keyboard_close_hid(struct sc_omnicast_keyboard *kb) {
    if (!kb->hid_open) {
        return;
    }

    struct sc_control_msg msg;
    memset(&msg, 0, sizeof(msg));
    msg.type = SC_CONTROL_MSG_TYPE_UHID_DESTROY;
    msg.uhid_destroy.id = SC_OMNICAST_UHID_KEYBOARD_ID;

    sc_controller_push_msg(kb->controller, &msg);

    kb->hid_open = false;
    kb->pressed_key = NULL;
    kb->modifiers = 0;
}

/**
 * Inject a key event with INJECT_KEYCODE.
 */
static bool
send_keycode(struct sc_omnicast_keyboard *kb, const struct sc_omnicast_key *key,
             int action, uint8_t modifiers) {
    struct sc_control_msg msg;
    memset(&msg, 0, sizeof(msg));
    msg.type = SC_CONTROL_MSG_TYPE_INJECT_KEYCODE;
    msg.inject_keycode.action = action;
    msg.inject_keycode.keycode = key->android;
    msg.inject_keycode.repeat = 0;
    msg.inject_keycode.metastate = sc_omnicast_mod_meta(modifiers);

    if (!sc_controller_push_msg(kb->controller, &msg)) {
        LOGE("Could not push INJECT_KEYCODE message (OmniCast keyboard)");
        return false;
    }
    return true;
}

/**
 * Press a key.
 *
 * @param modifiers the modifier bitmask active for this key
 */
bool
sc_omnicast_keyboard_press(struct sc_omnicast_keyboard *kb, const char *key_id,
                            uint8_t modifiers) {
    const struct sc_omnicast_key *key = sc_omnicast_key_get(key_id);
    if (!key) {
        LOGW("Unknown OmniCast key: %s", key_id ? key_id : "(null)");
        return false;
    }

    if (kb->use_hid) {
        if (!kb->hid_open && !sc_omnicast_keyboard_open_hid(kb)) {
            return false;
        }
        // A HID keyboard reports the whole state, so the modifiers travel in
        // the same report as the key.
        kb->modifiers = modifiers;
        kb->pressed_key = key;
        return send_hid_report(kb);
    }

    return send_keycode(kb, key, SC_ACTION_DOWN, modifiers);
}

/**
 * Release a key.
 *
 * A latched modifier is consumed by the key press, so it is cleared here
 * unless it was explicitly held down.
 */
bool
sc_omnicast_keyboard_release(struct sc_omnicast_keyboard *kb,
                              const char *key_id, uint8_t modifiers) {
    const struct sc_omnicast_key *key = sc_omnicast_key_get(key_id);
    if (!key) {
        return false;
    }

    if (kb->use_hid) {
        kb->pressed_key = NULL;
        // Keep the modifier bits in the release report so the modifier is
        // seen as held while the key goes up.
        kb->modifiers = modifiers;
        bool ok = send_hid_report(kb);
        kb->modifiers = 0;
        return ok;
    }

    return send_keycode(kb, key, SC_ACTION_UP, modifiers);
}

/**
 * Send a whole key press and release as one gesture.
 *
 * This is what a single click on a key does.
 */
bool
sc_omnicast_keyboard_tap(struct sc_omnicast_keyboard *kb, const char *key_id,
                          uint8_t modifiers) {
    const struct sc_omnicast_key *key = sc_omnicast_key_get(key_id);
    if (!key) {
        return false;
    }

    if (!sc_omnicast_keyboard_press(kb, key_id, modifiers)) {
        return false;
    }
    return sc_omnicast_keyboard_release(kb, key_id, modifiers);
}
