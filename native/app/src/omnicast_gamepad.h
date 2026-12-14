// SPDX-License-Identifier: Apache-2.0

#ifndef SC_OMNICAST_GAMEPAD_H
#define SC_OMNICAST_GAMEPAD_H

#include "common.h"

#include <stdbool.h>
#include <stdint.h>

/**
 * The OmniCast controller mapping.
 *
 * Upstream scrcpy forwards a gamepad to the device as a real USB gamepad
 * (app/src/hid/hid_gamepad.c, app/src/usb/gamepad_aoa.c). The button is
 * therefore consumed by Android itself and never reported back to the host.
 *
 * This module adds the other half of the feature: a table that says what a
 * controller button should do *on the phone screen* instead of reaching the
 * game. A button mapped to a touch presses the screen at a fixed place; a
 * button mapped to a swipe drags; a button mapped to a key sends an Android
 * key event; a button mapped to a macro replays a recorded sequence.
 *
 * The table is read from a file the desktop host writes before the mirror
 * starts. The file is a line format, one rule per line, so the native client
 * needs no JSON parser:
 *
 *   touch   BUTTON x y
 *   swipe   BUTTON x y toX toY durationMs
 *   key     BUTTON keyId
 *   macro   BUTTON step,step,step
 *
 * BUTTON is one of the names below. x and y are normalised, from 0 to 1, so
 * the same table works on any screen size. A macro step is a touch, a key or
 * a wait, written as "touch:x y", "key:keyId" or "wait:milliseconds", and the
 * steps are separated by commas. A step holds no comma of its own, so the
 * position of a touch inside a step is written with a space.
 *
 * Lines that begin with a hash are comments. An empty line is ignored.
 */

// The controller buttons a rule can name.
enum sc_omnicast_gamepad_button {
    SC_OMNICAST_GAMEPAD_UNKNOWN = -1,
    SC_OMNICAST_GAMEPAD_SOUTH = 0,
    SC_OMNICAST_GAMEPAD_EAST = 1,
    SC_OMNICAST_GAMEPAD_WEST = 2,
    SC_OMNICAST_GAMEPAD_NORTH = 3,
    SC_OMNICAST_GAMEPAD_BACK = 4,
    SC_OMNICAST_GAMEPAD_GUIDE = 5,
    SC_OMNICAST_GAMEPAD_START = 6,
    SC_OMNICAST_GAMEPAD_LEFT_STICK = 7,
    SC_OMNICAST_GAMEPAD_RIGHT_STICK = 8,
    SC_OMNICAST_GAMEPAD_LEFT_SHOULDER = 9,
    SC_OMNICAST_GAMEPAD_RIGHT_SHOULDER = 10,
    SC_OMNICAST_GAMEPAD_DPAD_UP = 11,
    SC_OMNICAST_GAMEPAD_DPAD_DOWN = 12,
    SC_OMNICAST_GAMEPAD_DPAD_LEFT = 13,
    SC_OMNICAST_GAMEPAD_DPAD_RIGHT = 14,
};

// The number of buttons a rule can name.
#define SC_OMNICAST_GAMEPAD_BUTTON_COUNT 15

// The maximum number of rules in one table.
#define SC_OMNICAST_GAMEPAD_MAX_RULES 512

// The maximum number of steps in one macro.
#define SC_OMNICAST_GAMEPAD_MAX_STEPS 256

// The actions a rule, or a macro step, can carry.
enum sc_omnicast_gamepad_action {
    SC_OMNICAST_GAMEPAD_ACTION_TOUCH = 0,
    SC_OMNICAST_GAMEPAD_ACTION_SWIPE = 1,
    SC_OMNICAST_GAMEPAD_ACTION_KEY = 2,
    SC_OMNICAST_GAMEPAD_ACTION_MACRO = 3,
};

// One step of a macro. A step is a touch, a key or a wait.
enum sc_omnicast_gamepad_step_kind {
    SC_OMNICAST_GAMEPAD_STEP_TOUCH = 0,
    SC_OMNICAST_GAMEPAD_STEP_KEY = 1,
    SC_OMNICAST_GAMEPAD_STEP_WAIT = 2,
};

struct sc_omnicast_gamepad_step {
    enum sc_omnicast_gamepad_step_kind kind;
    // The touch position, normalised, from 0 to 1.
    float x;
    float y;
    // The Android key id, for a key step.
    char key[32];
    // The wait, in milliseconds, for a wait step.
    uint32_t wait_ms;
};

// One rule: a button and what it does.
struct sc_omnicast_gamepad_rule {
    enum sc_omnicast_gamepad_button button;
    enum sc_omnicast_gamepad_action action;
    // The touch position, normalised, from 0 to 1.
    float x;
    float y;
    // The swipe end position, normalised, from 0 to 1.
    float to_x;
    float to_y;
    // The swipe duration, in milliseconds.
    uint32_t duration_ms;
    // The Android key id, for a key rule.
    char key[32];
    // The macro steps, for a macro rule.
    struct sc_omnicast_gamepad_step steps[SC_OMNICAST_GAMEPAD_MAX_STEPS];
    size_t steps_count;
};

/**
 * The mapping table.
 *
 * It is a plain array, so a lookup is a scan of at most
 * SC_OMNICAST_GAMEPAD_MAX_RULES entries, which happens once per button press.
 */
struct sc_omnicast_gamepad {
    struct sc_omnicast_gamepad_rule rules[SC_OMNICAST_GAMEPAD_MAX_RULES];
    size_t rules_count;
};

/**
 * Look up a button by its name ("a", "b", "x", "y", "lb", "rb", "dpad_up").
 *
 * Returns SC_OMNICAST_GAMEPAD_UNKNOWN when the name is not a button.
 */
enum sc_omnicast_gamepad_button
sc_omnicast_gamepad_button_get(const char *name);

/**
 * The canonical name of a button, or NULL when the button is unknown.
 */
const char *
sc_omnicast_gamepad_button_name(enum sc_omnicast_gamepad_button button);

/**
 * Convert a button of the SDL enumeration into an OmniCast button.
 *
 * The two enumerations are listed in the same order, but the conversion is
 * written out so the two lists can be changed independently.
 *
 * Returns SC_OMNICAST_GAMEPAD_UNKNOWN for a button the table cannot name.
 */
enum sc_omnicast_gamepad_button
sc_omnicast_gamepad_button_from_sdl(int sdl_button);

/**
 * Read a mapping table from a file.
 *
 * A line that cannot be understood is reported and skipped, so one bad rule
 * does not cost the whole table. Returns false when the file cannot be read
 * at all.
 */
bool
sc_omnicast_gamepad_load(struct sc_omnicast_gamepad *gamepad,
                          const char *path);

/**
 * Parse a mapping table from a buffer.
 *
 * This is the function the test uses. The buffer is not modified.
 */
bool
sc_omnicast_gamepad_parse(struct sc_omnicast_gamepad *gamepad,
                           const char *text, size_t len);

/**
 * The rule for a button, or NULL when the button is not mapped.
 */
const struct sc_omnicast_gamepad_rule *
sc_omnicast_gamepad_find(const struct sc_omnicast_gamepad *gamepad,
                          enum sc_omnicast_gamepad_button button);

#endif
