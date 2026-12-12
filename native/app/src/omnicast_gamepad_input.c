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
resolve(const struct sc_omnicast_gamepad_input *input, float x, float y) {
    struct sc_size size = input->screen->frame_size;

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
           struct sc_point point, float pressure) {
    struct sc_control_msg msg = {
        .type = SC_CONTROL_MSG_TYPE_INJECT_TOUCH_EVENT,
        .inject_touch_event = {
            .action = action,
            .position = {
                .screen_size = input->screen->frame_size,
                .point = point,
            },
            .pointer_id = SC_OMNICAST_GAMEPAD_POINTER_ID,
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
tap(struct sc_omnicast_gamepad_input *input, float x, float y) {
    struct sc_point point = resolve(input, x, y);

    push_touch(input, AMOTION_EVENT_ACTION_DOWN, point, 1.f);
    push_touch(input, AMOTION_EVENT_ACTION_UP, point, 0.f);
}

/**
 * Drag from one point to another over a duration.
 *
 * The move is sent in a few steps, because a single jump is not a drag as
 * far as a game is concerned.
 */
static void
swipe(struct sc_omnicast_gamepad_input *input, const struct sc_omnicast_gamepad_rule *rule) {
    struct sc_point from = resolve(input, rule->x, rule->y);
    struct sc_point to = resolve(input, rule->to_x, rule->to_y);

    // The number of steps is fixed, so the duration only changes the delay
    // between them, not how many events are sent.
    const int steps = 12;
    uint32_t delay = rule->duration_ms / (uint32_t) steps;

    push_touch(input, AMOTION_EVENT_ACTION_DOWN, from, 1.f);

    for (int i = 1; i <= steps; ++i) {
        struct sc_point point = {
            .x = from.x + (to.x - from.x) * i / steps,
            .y = from.y + (to.y - from.y) * i / steps,
        };
        push_touch(input, AMOTION_EVENT_ACTION_MOVE, point, 1.f);

        if (delay) {
            SDL_Delay(delay);
        }
    }

    push_touch(input, AMOTION_EVENT_ACTION_UP, to, 0.f);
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
static void
play_step(struct sc_omnicast_gamepad_input *input,
           const struct sc_omnicast_gamepad_step *step) {
    switch (step->kind) {
        case SC_OMNICAST_GAMEPAD_STEP_TOUCH:
            tap(input, step->x, step->y);
            break;
        case SC_OMNICAST_GAMEPAD_STEP_KEY:
            press_key(input, step->key);
            break;
        case SC_OMNICAST_GAMEPAD_STEP_WAIT:
            SDL_Delay(step->wait_ms);
            break;
    }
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

        sc_mutex_unlock(&input->mutex);

        for (size_t i = 0; i < rule->steps_count; ++i) {
            play_step(input, &rule->steps[i]);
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
            tap(input, rule->x, rule->y);
            return true;
        case SC_OMNICAST_GAMEPAD_ACTION_SWIPE:
            swipe(input, rule);
            return true;
        case SC_OMNICAST_GAMEPAD_ACTION_KEY:
            press_key(input, rule->key);
            return true;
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
