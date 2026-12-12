// SPDX-License-Identifier: Apache-2.0

/**
 * The OmniCast controller mapping.
 *
 * This module owns the table that says what a controller button does on the
 * phone screen, and the parsing of the file the desktop host writes.
 *
 * The interception itself lives in the input manager (see the
 * sc_input_manager_process_gamepad_button() hook), because that is the one
 * place that sees every controller button before Android does.
 */

#include "omnicast_gamepad.h"

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "util/log.h"

// The names of the buttons, in the order of the enum.
static const char *const BUTTON_NAMES[SC_OMNICAST_GAMEPAD_BUTTON_COUNT] = {
    "a", "b", "x", "y", "back", "guide", "start",
    "left_stick", "right_stick", "left_shoulder", "right_shoulder",
    "dpad_up", "dpad_down", "dpad_left", "dpad_right",
};

// The aliases a table may use for a button. The SDL names are accepted
// because a table written by hand often uses them.
static const struct {
    const char *name;
    enum sc_omnicast_gamepad_button button;
} BUTTON_ALIASES[] = {
    { "south", SC_OMNICAST_GAMEPAD_SOUTH },
    { "east", SC_OMNICAST_GAMEPAD_EAST },
    { "west", SC_OMNICAST_GAMEPAD_WEST },
    { "north", SC_OMNICAST_GAMEPAD_NORTH },
    { "select", SC_OMNICAST_GAMEPAD_BACK },
    { "home", SC_OMNICAST_GAMEPAD_GUIDE },
    { "menu", SC_OMNICAST_GAMEPAD_START },
    { "l1", SC_OMNICAST_GAMEPAD_LEFT_SHOULDER },
    { "r1", SC_OMNICAST_GAMEPAD_RIGHT_SHOULDER },
    { "lb", SC_OMNICAST_GAMEPAD_LEFT_SHOULDER },
    { "rb", SC_OMNICAST_GAMEPAD_RIGHT_SHOULDER },
    { "ls", SC_OMNICAST_GAMEPAD_LEFT_STICK },
    { "rs", SC_OMNICAST_GAMEPAD_RIGHT_STICK },
    { "up", SC_OMNICAST_GAMEPAD_DPAD_UP },
    { "down", SC_OMNICAST_GAMEPAD_DPAD_DOWN },
    { "left", SC_OMNICAST_GAMEPAD_DPAD_LEFT },
    { "right", SC_OMNICAST_GAMEPAD_DPAD_RIGHT },
};

enum sc_omnicast_gamepad_button
sc_omnicast_gamepad_button_get(const char *name) {
    if (!name || !*name) {
        return SC_OMNICAST_GAMEPAD_UNKNOWN;
    }

    for (size_t i = 0; i < SC_OMNICAST_GAMEPAD_BUTTON_COUNT; ++i) {
        if (!strcmp(name, BUTTON_NAMES[i])) {
            return (enum sc_omnicast_gamepad_button) i;
        }
    }

    for (size_t i = 0; i < sizeof(BUTTON_ALIASES) / sizeof(BUTTON_ALIASES[0]);
         ++i) {
        if (!strcmp(name, BUTTON_ALIASES[i].name)) {
            return BUTTON_ALIASES[i].button;
        }
    }

    return SC_OMNICAST_GAMEPAD_UNKNOWN;
}

const char *
sc_omnicast_gamepad_button_name(enum sc_omnicast_gamepad_button button) {
    if (button < 0 || button >= SC_OMNICAST_GAMEPAD_BUTTON_COUNT) {
        return NULL;
    }
    return BUTTON_NAMES[button];
}

enum sc_omnicast_gamepad_button
sc_omnicast_gamepad_button_from_sdl(int sdl_button) {
    // The SDL enumeration, in the order of SDL_GamepadButton.
    switch (sdl_button) {
        case 0: return SC_OMNICAST_GAMEPAD_SOUTH;
        case 1: return SC_OMNICAST_GAMEPAD_EAST;
        case 2: return SC_OMNICAST_GAMEPAD_WEST;
        case 3: return SC_OMNICAST_GAMEPAD_NORTH;
        case 4: return SC_OMNICAST_GAMEPAD_BACK;
        case 5: return SC_OMNICAST_GAMEPAD_GUIDE;
        case 6: return SC_OMNICAST_GAMEPAD_START;
        case 7: return SC_OMNICAST_GAMEPAD_LEFT_STICK;
        case 8: return SC_OMNICAST_GAMEPAD_RIGHT_STICK;
        case 9: return SC_OMNICAST_GAMEPAD_LEFT_SHOULDER;
        case 10: return SC_OMNICAST_GAMEPAD_RIGHT_SHOULDER;
        case 11: return SC_OMNICAST_GAMEPAD_DPAD_UP;
        case 12: return SC_OMNICAST_GAMEPAD_DPAD_DOWN;
        case 13: return SC_OMNICAST_GAMEPAD_DPAD_LEFT;
        case 14: return SC_OMNICAST_GAMEPAD_DPAD_RIGHT;
        default: return SC_OMNICAST_GAMEPAD_UNKNOWN;
    }
}

/**
 * Copy a token into a fixed buffer, and report whether it fitted.
 */
static bool
copy_token(char *dst, size_t dst_size, const char *src, size_t len) {
    if (!len || len >= dst_size) {
        return false;
    }
    memcpy(dst, src, len);
    dst[len] = '\0';
    return true;
}

/**
 * Split a line into its whitespace-separated tokens.
 *
 * The line is modified in place: every separator becomes a NUL. The tokens
 * point into the line.
 */
static size_t
tokenize(char *line, char *tokens[], size_t max_tokens) {
    size_t count = 0;
    char *cursor = line;

    while (*cursor && count < max_tokens) {
        while (*cursor && isspace((unsigned char) *cursor)) {
            ++cursor;
        }
        if (!*cursor) {
            break;
        }
        tokens[count++] = cursor;
        while (*cursor && !isspace((unsigned char) *cursor)) {
            ++cursor;
        }
        if (*cursor) {
            *cursor++ = '\0';
        }
    }

    return count;
}

/**
 * Split a line into its first token and the rest of the line.
 *
 * The line is modified in place: the separator after the first token becomes
 * a NUL, and the rest is left untouched. The rest is used by the macro
 * rule, whose step list holds spaces of its own.
 */
static bool
split_first(char *line, char **token, char **rest) {
    char *cursor = line;

    while (*cursor && isspace((unsigned char) *cursor)) {
        ++cursor;
    }
    if (!*cursor) {
        return false;
    }

    *token = cursor;

    while (*cursor && !isspace((unsigned char) *cursor)) {
        ++cursor;
    }
    if (!*cursor) {
        return false;
    }

    *cursor++ = '\0';

    while (*cursor && isspace((unsigned char) *cursor)) {
        ++cursor;
    }
    if (!*cursor) {
        return false;
    }

    *rest = cursor;
    return true;
}

/**
 * Read a normalised coordinate.
 *
 * The value must be a number between 0 and 1.
 */
static bool
parse_unit(const char *text, float *out) {
    if (!text || !*text) {
        return false;
    }

    char *end = NULL;
    double value = strtod(text, &end);

    if (end == text || *end) {
        return false;
    }
    if (!(value >= 0.0 && value <= 1.0)) {
        return false;
    }

    *out = (float) value;
    return true;
}

/**
 * Read a non-negative number of milliseconds.
 */
static bool
parse_millis(const char *text, uint32_t *out) {
    if (!text || !*text) {
        return false;
    }

    char *end = NULL;
    long value = strtol(text, &end, 10);

    if (end == text || *end || value < 0 || value > 30000) {
        return false;
    }

    *out = (uint32_t) value;
    return true;
}

/**
 * Parse one macro step.
 *
 * A step is "touch:x y", "key:keyId" or "wait:milliseconds".
 *
 * The steps of a macro are separated by commas, so a step must not hold a
 * comma itself: the position of a touch is written with a space.
 */
static bool
parse_step(const char *text, struct sc_omnicast_gamepad_step *step) {
    const char *colon = strchr(text, ':');
    if (!colon || colon == text) {
        return false;
    }

    size_t name_len = (size_t) (colon - text);
    const char *value = colon + 1;

    if (!strncmp(text, "touch", name_len) && name_len == 5) {
        // The value is "x y".
        char *copy = strdup(value);
        if (!copy) {
            return false;
        }
        char *tokens[2];
        size_t count = tokenize(copy, tokens, 2);
        bool ok = count == 2 && parse_unit(tokens[0], &step->x)
                  && parse_unit(tokens[1], &step->y);
        free(copy);
        if (!ok) {
            return false;
        }
        step->kind = SC_OMNICAST_GAMEPAD_STEP_TOUCH;
        return true;
    }

    if (!strncmp(text, "key", name_len) && name_len == 3) {
        if (!copy_token(step->key, sizeof(step->key), value, strlen(value))) {
            return false;
        }
        step->kind = SC_OMNICAST_GAMEPAD_STEP_KEY;
        return true;
    }

    if (!strncmp(text, "wait", name_len) && name_len == 4) {
        if (!parse_millis(value, &step->wait_ms)) {
            return false;
        }
        step->kind = SC_OMNICAST_GAMEPAD_STEP_WAIT;
        return true;
    }

    return false;
}

/**
 * Parse the step list of a macro rule.
 *
 * The steps are separated by commas.
 */
static bool
parse_macro(const char *text, struct sc_omnicast_gamepad_rule *rule) {
    char *copy = strdup(text);
    if (!copy) {
        return false;
    }

    size_t count = 0;
    char *cursor = copy;

    while (*cursor) {
        char *comma = strchr(cursor, ',');
        if (comma) {
            *comma = '\0';
        }

        if (*cursor) {
            if (count >= SC_OMNICAST_GAMEPAD_MAX_STEPS) {
                free(copy);
                return false;
            }
            if (!parse_step(cursor, &rule->steps[count])) {
                free(copy);
                return false;
            }
            ++count;
        }

        if (!comma) {
            break;
        }
        cursor = comma + 1;
    }

    free(copy);

    if (!count) {
        return false;
    }

    rule->steps_count = count;
    return true;
}

/**
 * Parse one rule line.
 *
 * The line is modified in place.
 *
 * The macro rule is read apart from the others, because its step list holds
 * spaces of its own: the step list is the rest of the line, and it is split
 * on commas.
 */
static bool
parse_rule(char *line, struct sc_omnicast_gamepad_rule *rule) {
    char *action = NULL;
    char *rest = NULL;

    if (!split_first(line, &action, &rest)) {
        return false;
    }

    if (!strcmp(action, "macro")) {
        // The step list is the rest of the line, so it is read apart from
        // the tokeniser: the button name comes first, and everything after
        // it is the step list.
        char *cursor = rest;
        while (*cursor && !isspace((unsigned char) *cursor)) {
            ++cursor;
        }
        if (!*cursor) {
            return false;
        }

        char name[32];
        size_t name_len = (size_t) (cursor - rest);
        if (!copy_token(name, sizeof(name), rest, name_len)) {
            return false;
        }

        enum sc_omnicast_gamepad_button button =
            sc_omnicast_gamepad_button_get(name);
        if (button == SC_OMNICAST_GAMEPAD_UNKNOWN) {
            return false;
        }

        // The step list starts after the space that follows the button.
        ++cursor;
        while (*cursor && isspace((unsigned char) *cursor)) {
            ++cursor;
        }
        if (!*cursor) {
            return false;
        }

        if (!parse_macro(cursor, rule)) {
            return false;
        }

        rule->button = button;
        rule->action = SC_OMNICAST_GAMEPAD_ACTION_MACRO;
        return true;
    }

    char *tokens[8];
    size_t count = tokenize(rest, tokens, 8);

    if (!count) {
        return false;
    }

    enum sc_omnicast_gamepad_button button;

    if (!strcmp(action, "touch")) {
        if (count != 3) {
            return false;
        }
        button = sc_omnicast_gamepad_button_get(tokens[0]);
        if (button == SC_OMNICAST_GAMEPAD_UNKNOWN) {
            return false;
        }
        if (!parse_unit(tokens[1], &rule->x)
            || !parse_unit(tokens[2], &rule->y)) {
            return false;
        }
        rule->action = SC_OMNICAST_GAMEPAD_ACTION_TOUCH;
    } else if (!strcmp(action, "swipe")) {
        if (count != 6) {
            return false;
        }
        button = sc_omnicast_gamepad_button_get(tokens[0]);
        if (button == SC_OMNICAST_GAMEPAD_UNKNOWN) {
            return false;
        }
        if (!parse_unit(tokens[1], &rule->x)
            || !parse_unit(tokens[2], &rule->y)
            || !parse_unit(tokens[3], &rule->to_x)
            || !parse_unit(tokens[4], &rule->to_y)
            || !parse_millis(tokens[5], &rule->duration_ms)) {
            return false;
        }
        rule->action = SC_OMNICAST_GAMEPAD_ACTION_SWIPE;
    } else if (!strcmp(action, "key")) {
        if (count != 2) {
            return false;
        }
        button = sc_omnicast_gamepad_button_get(tokens[0]);
        if (button == SC_OMNICAST_GAMEPAD_UNKNOWN) {
            return false;
        }
        if (!copy_token(rule->key, sizeof(rule->key), tokens[1],
                        strlen(tokens[1]))) {
            return false;
        }
        rule->action = SC_OMNICAST_GAMEPAD_ACTION_KEY;
    } else {
        return false;
    }

    rule->button = button;
    return true;
}

bool
sc_omnicast_gamepad_parse(struct sc_omnicast_gamepad *gamepad,
                           const char *text, size_t len) {
    if (!gamepad || !text) {
        return false;
    }

    gamepad->rules_count = 0;

    char *copy = malloc(len + 1);
    if (!copy) {
        return false;
    }
    memcpy(copy, text, len);
    copy[len] = '\0';

    char *cursor = copy;
    while (cursor && *cursor) {
        char *newline = strchr(cursor, '\n');
        if (newline) {
            *newline = '\0';
        }

        // A comment runs to the end of the line.
        char *hash = strchr(cursor, '#');
        if (hash) {
            *hash = '\0';
        }

        // A carriage return is left by a file written on another platform.
        size_t line_len = strlen(cursor);
        if (line_len && cursor[line_len - 1] == '\r') {
            cursor[line_len - 1] = '\0';
        }

        if (*cursor) {
            struct sc_omnicast_gamepad_rule rule;
            memset(&rule, 0, sizeof(rule));

            if (!parse_rule(cursor, &rule)) {
                LOGW("Ignoring an OmniCast gamepad rule that could not be "
                     "read: %s", cursor);
            } else if (gamepad->rules_count
                       >= SC_OMNICAST_GAMEPAD_MAX_RULES) {
                LOGW("The OmniCast gamepad table holds more rules than the "
                     "client accepts; the rest are ignored");
                break;
            } else {
                gamepad->rules[gamepad->rules_count++] = rule;
            }
        }

        cursor = newline ? newline + 1 : NULL;
    }

    free(copy);
    return true;
}

bool
sc_omnicast_gamepad_load(struct sc_omnicast_gamepad *gamepad,
                          const char *path) {
    if (!gamepad || !path) {
        return false;
    }

    FILE *file = fopen(path, "rb");
    if (!file) {
        LOGW("Could not open the OmniCast gamepad table: %s", path);
        return false;
    }

    if (fseek(file, 0, SEEK_END) != 0) {
        fclose(file);
        return false;
    }

    long size = ftell(file);
    if (size < 0) {
        fclose(file);
        return false;
    }
    rewind(file);

    char *text = malloc((size_t) size + 1);
    if (!text) {
        fclose(file);
        return false;
    }

    size_t read = fread(text, 1, (size_t) size, file);
    fclose(file);

    bool ok = sc_omnicast_gamepad_parse(gamepad, text, read);
    free(text);

    if (ok) {
        LOGI("OmniCast gamepad table loaded: %zu rule(s)", gamepad->rules_count);
    }
    return ok;
}

const struct sc_omnicast_gamepad_rule *
sc_omnicast_gamepad_find(const struct sc_omnicast_gamepad *gamepad,
                          enum sc_omnicast_gamepad_button button) {
    if (!gamepad) {
        return NULL;
    }

    for (size_t i = 0; i < gamepad->rules_count; ++i) {
        if (gamepad->rules[i].button == button) {
            return &gamepad->rules[i];
        }
    }

    return NULL;
}
