// SPDX-License-Identifier: Apache-2.0

/**
 * The OmniCast controller interception.
 *
 * A mapped button is handled here instead of being passed to Android. The
 * actions are small: a touch, a swipe, a key, or a macro that replays a
 * sequence of those.
 *
 * A macro has waits in it, so it is played by a worker thread. The thread
 * sleeps between the steps, and the button that started the macro is
 * remembered so that a second press does not start it a second time.
 */

#include "omnicast_gamepad_input.h"

#include <stdlib.h>
#include <string.h>

#include "android/input.h"
#include "control_msg.h"
#include "omnicast_keyboard.h"
#include "screen.h"
#include "util/log.h"
#include "util/thread.h"

// The pointer id the injected touches use. It is the one upstream reserves
// for the virtual finger, so the mapped touches cannot collide with a
// finger the user is holding down.
#define SC_OMNICAST_GAMEPAD_POINTER_ID SC_POINTER_ID_VIRTUAL_FINGER

/**
 * Resolve a normalised coordinate to a point on the screen.
 *
 * The coordinate is clamped, so a rule that points slightly outside the
 * screen still lands on its edge instead of being lost.
 */
static struct sc_point
resolve(struct sc_size size, float x, float y) {
    float px = x < 0.f ? 0.f : (x > 1.f ? 1.f : x);
    float py = y < 0.f ? 0.f : (y > 1.f ? 1.f : y);

    struct sc_point point = {
        .x = (int32_t) (px * (float) (size.width - 1)),
        .y = (int32_t) (py * (float) (size.height - 1)),
    };
    return point;
}

/**
 * Push one touch event.
 */
static bool
push_touch(struct sc_omnicast_gamepad_input *input, uint32_t action,
           struct sc_size size, struct sc_point point, float pressure, uint64_t pointer_id) {
    struct sc_control_msg msg = {
        .type = SC_CONTROL_MSG_TYPE_INJECT_TOUCH_EVENT,
        .inject_touch_event = {
            .action = action,
            .position = {
                .screen_size = size,
                .point = point,
            },
            .pointer_id = pointer_id,
            .pressure = pressure,
            .action_button = 0,
            .buttons = 0,
        },
    };

    if (!sc_controller_push_msg(input->controller, &msg)) {
        LOGW("Could not request an OmniCast gamepad touch event");
        return false;
    }
    return true;
}

/**
 * Press and release a point on the screen.
 */
static void
tap(struct sc_omnicast_gamepad_input *input, struct sc_size size, float x, float y) {
    struct sc_point point = resolve(size, x, y);

    push_touch(input, AMOTION_EVENT_ACTION_DOWN, size, point, 1.f, SC_OMNICAST_GAMEPAD_POINTER_ID);
    push_touch(input, AMOTION_EVENT_ACTION_UP, size, point, 0.f, SC_OMNICAST_GAMEPAD_POINTER_ID);
}

// The shutdown signal interrupts both macro waits and timed swipes.
static bool
wait_while_running(struct sc_omnicast_gamepad_input *input, uint32_t ms) {
    sc_tick deadline = sc_tick_now() + SC_TICK_FROM_MS(ms);
    sc_mutex_lock(&input->mutex);
    while (!input->stopping && ms
            && sc_cond_timedwait(&input->cond, &input->mutex, deadline)) {}
    bool running = !input->stopping;
    sc_mutex_unlock(&input->mutex);
    return running;
}

/**
 * Drag from one point to another over a duration.
 *
 * The move is sent in a few steps, because a single jump is not a drag as
 * far as a game is concerned.
 */
static void
swipe(struct sc_omnicast_gamepad_input *input, struct sc_size size, const struct sc_omnicast_gamepad_rule *rule) {
    struct sc_point from = resolve(size, rule->x, rule->y);
    struct sc_point to = resolve(size, rule->to_x, rule->to_y);

    // The number of steps is fixed, so the duration only changes the delay
    // between them, not how many events are sent.
    const int steps = 12;
    // A tap from the event thread may overlap the worker's swipe.
    const uint64_t pointer_id = UINT64_C(-5);

    push_touch(input, AMOTION_EVENT_ACTION_DOWN, size, from, 1.f, pointer_id);

    struct sc_point last = from;
    for (int i = 1; i <= steps; ++i) {
        uint32_t delay = (rule->duration_ms * i / steps)
                       - (rule->duration_ms * (i - 1) / steps);
        if (!wait_while_running(input, delay)) break;
        struct sc_point point = {
            .x = from.x + (to.x - from.x) * i / steps,
            .y = from.y + (to.y - from.y) * i / steps,
        };
        push_touch(input, AMOTION_EVENT_ACTION_MOVE, size, point, 1.f, pointer_id);
        last = point;
    }

    push_touch(input, AMOTION_EVENT_ACTION_UP, size, last, 0.f, pointer_id);
}

/**
 * Send the key of a rule.
 */
static void
press_key(struct sc_omnicast_gamepad_input *input, const char *key_id) {
    const struct sc_omnicast_key *key = sc_omnicast_key_get(key_id);
    if (!key) {
        LOGW("The OmniCast gamepad table names an unknown key: %s", key_id);
        return;
    }

    struct sc_control_msg msg = {
        .type = SC_CONTROL_MSG_TYPE_INJECT_KEYCODE,
        .inject_keycode = {
            .action = AKEY_EVENT_ACTION_DOWN,
            .keycode = key->android,
            .repeat = 0,
            .metastate = 0,
        },
    };

    if (!sc_controller_push_msg(input->controller, &msg)) {
        LOGW("Could not request an OmniCast gamepad key event");
        return;
    }

    msg.inject_keycode.action = AKEY_EVENT_ACTION_UP;
    if (!sc_controller_push_msg(input->controller, &msg)) {
        LOGW("Could not request an OmniCast gamepad key event");
    }
}

/**
 * Play one macro step.
 */
static bool
play_step(struct sc_omnicast_gamepad_input *input, struct sc_size size,
           const struct sc_omnicast_gamepad_step *step) {
    if (!wait_while_running(input, 0)) return false;
    switch (step->kind) {
        case SC_OMNICAST_GAMEPAD_STEP_TOUCH:
            tap(input, size, step->x, step->y);
            break;
        case SC_OMNICAST_GAMEPAD_STEP_KEY:
            press_key(input, step->key);
            break;
        case SC_OMNICAST_GAMEPAD_STEP_WAIT:
            return wait_while_running(input, step->wait_ms);
    }
    return true;
}

/**
 * The macro thread.
 *
 * It waits for a rule, plays it, and waits again. A stop request ends the
 * thread.
 */
static int
run_macro(void *userdata) {
    struct sc_omnicast_gamepad_input *input = userdata;

    for (;;) {
        sc_mutex_lock(&input->mutex);

        while (!input->current && !input->stopping) {
            sc_cond_wait(&input->cond, &input->mutex);
        }

        if (input->stopping) {
            sc_mutex_unlock(&input->mutex);
            break;
        }

        const struct sc_omnicast_gamepad_rule *rule = input->current;
        input->current = NULL;
        struct sc_size size = input->action_size;

        sc_mutex_unlock(&input->mutex);

        if (rule->action == SC_OMNICAST_GAMEPAD_ACTION_SWIPE) {
            swipe(input, size, rule);
        } else {
            for (size_t i = 0; i < rule->steps_count; ++i) {
                if (!play_step(input, size, &rule->steps[i])) break;
            }
        }

        sc_mutex_lock(&input->mutex);
        input->playing = -1;
        sc_mutex_unlock(&input->mutex);
    }

    return 0;
}

struct sc_omnicast_gamepad_input *
sc_omnicast_gamepad_input_create(struct sc_controller *controller,
                                  struct sc_screen *screen) {
    struct sc_omnicast_gamepad_input *input = malloc(sizeof(*input));
    if (!input) {
        return NULL;
    }

    memset(input, 0, sizeof(*input));
    input->controller = controller;
    input->screen = screen;
    input->playing = -1;

    if (!sc_mutex_init(&input->mutex)) {
        LOGE("Could not create the OmniCast gamepad mutex");
        free(input);
        return NULL;
    }

    if (!sc_cond_init(&input->cond)) {
        LOGE("Could not create the OmniCast gamepad condition");
        sc_mutex_destroy(&input->mutex);
        free(input);
        return NULL;
    }

    return input;
}

void
sc_omnicast_gamepad_input_load(struct sc_omnicast_gamepad_input *input,
                                const char *path) {
    if (!input || !path) {
        return;
    }

    sc_omnicast_gamepad_load(&input->gamepad, path);
}

bool
sc_omnicast_gamepad_input_button(struct sc_omnicast_gamepad_input *input,
                                  enum sc_omnicast_gamepad_button button) {
    if (!input) {
        return false;
    }

    const struct sc_omnicast_gamepad_rule *rule =
        sc_omnicast_gamepad_find(&input->gamepad, button);
    if (!rule) {
        return false;
    }

    switch (rule->action) {
        case SC_OMNICAST_GAMEPAD_ACTION_TOUCH:
            tap(input, input->screen->frame_size, rule->x, rule->y);
            return true;
        case SC_OMNICAST_GAMEPAD_ACTION_KEY:
            press_key(input, rule->key);
            return true;
        case SC_OMNICAST_GAMEPAD_ACTION_SWIPE:
        case SC_OMNICAST_GAMEPAD_ACTION_MACRO:
            break;
    }

    // A macro is played by the worker thread, so the press returns at once.
    sc_mutex_lock(&input->mutex);

    if (input->playing >= 0) {
        // A macro is already running. The press is ignored, so a held button
        // does not queue a second copy of the sequence.
        sc_mutex_unlock(&input->mutex);
        return true;
    }

    input->playing = (int) rule->button;
    input->current = rule;
    input->action_size = input->screen->frame_size;

    if (!input->has_thread) {
        if (!sc_thread_create(&input->thread, run_macro, "omnicast-gamepad",
                              input)) {
            LOGE("Could not start the OmniCast gamepad macro thread");
            input->playing = -1;
            input->current = NULL;
            sc_mutex_unlock(&input->mutex);
            return true;
        }
        input->has_thread = true;
    }

    sc_cond_signal(&input->cond);
    sc_mutex_unlock(&input->mutex);

    return true;
}

void
sc_omnicast_gamepad_input_destroy(struct sc_omnicast_gamepad_input *input) {
    if (!input) {
        return;
    }

    sc_mutex_lock(&input->mutex);
    input->stopping = true;
    sc_cond_signal(&input->cond);
    sc_mutex_unlock(&input->mutex);

    if (input->has_thread) {
        sc_thread_join(&input->thread, NULL);
    }

    sc_cond_destroy(&input->cond);
    sc_mutex_destroy(&input->mutex);
    free(input);
}
