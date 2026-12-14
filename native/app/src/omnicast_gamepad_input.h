// SPDX-License-Identifier: Apache-2.0

#ifndef SC_OMNICAST_GAMEPAD_INPUT_H
#define SC_OMNICAST_GAMEPAD_INPUT_H

#include "common.h"

#include "controller.h"
#include "coords.h"
#include "omnicast_gamepad.h"

// The screen is only used through a pointer here, so it is declared rather
// than included. Including screen.h would be circular: the screen holds the
// input manager by value, and the input manager holds this module.
struct sc_screen;

/**
 * The OmniCast controller interception.
 *
 * This is the part that acts on a mapped button. A button that is mapped to
 * a touch, a swipe, a key or a macro is handled here and *not* passed to
 * Android, so the game does not also see it.
 *
 * The interception runs on the SDL thread, because that is where the button
 * press arrives. A macro is a sequence of touches with waits between them, so
 * it cannot be finished inside the event handler: it is played by a worker
 * thread that the handler starts, and the button that started it is
 * remembered so a second press does not start it twice.
 */

/**
 * The interceptor.
 */
struct sc_omnicast_gamepad_input {
    // The table of the rules.
    struct sc_omnicast_gamepad gamepad;

    // The controller the touches are pushed to.
    struct sc_controller *controller;

    // The screen, for the size a normalised coordinate is resolved against.
    struct sc_screen *screen;

    // The button that is playing a macro right now, or -1 when none is.
    int playing;

    // The rule the macro thread is playing. It is set before the thread is
    // woken, and read by the thread.
    const struct sc_omnicast_gamepad_rule *current;

    // Captured on the SDL thread before dispatch to the worker.
    struct sc_size action_size;

    // The thread that plays the macros and swipes.
    sc_thread thread;

    // Whether the thread has been started. The thread handle itself is a
    // struct, so it cannot be used as a flag.
    bool has_thread;

    // Set when the thread should stop.
    bool stopping;

    // The mutex that guards the fields above.
    sc_mutex mutex;

    // The condition the thread waits on.
    sc_cond cond;
};

/**
 * Create the interceptor.
 *
 * Returns NULL when the memory could not be reserved.
 */
struct sc_omnicast_gamepad_input *
sc_omnicast_gamepad_input_create(struct sc_controller *controller,
                                  struct sc_screen *screen);

/**
 * Read the table of the rules from a file.
 *
 * A file that cannot be read leaves the table empty, which means no button
 * is intercepted and the controller behaves exactly as upstream.
 */
void
sc_omnicast_gamepad_input_load(struct sc_omnicast_gamepad_input *input,
                                const char *path);

/**
 * Handle a button press.
 *
 * Returns true when the button was mapped and is therefore not forwarded to
 * Android.
 */
bool
sc_omnicast_gamepad_input_button(struct sc_omnicast_gamepad_input *input,
                                  enum sc_omnicast_gamepad_button button);

/**
 * Release the interceptor and stop the macro thread.
 */
void
sc_omnicast_gamepad_input_destroy(struct sc_omnicast_gamepad_input *input);

#endif
