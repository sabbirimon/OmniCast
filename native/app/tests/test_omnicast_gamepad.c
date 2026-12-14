// SPDX-License-Identifier: Apache-2.0

#include "omnicast_gamepad.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

/**
 * The parser of the OmniCast controller table.
 *
 * The table is written by the desktop host, so the parser has to be strict
 * about what it accepts: a rule that cannot be understood is refused rather
 * than half-applied.
 */
int
main(int argc, char *argv[]) {
    struct sc_omnicast_gamepad gamepad;

    // A button is found by its name, and by the alias a person would write.
    assert(sc_omnicast_gamepad_button_get("a")
           == SC_OMNICAST_GAMEPAD_SOUTH);
    assert(sc_omnicast_gamepad_button_get("dpad_up")
           == SC_OMNICAST_GAMEPAD_DPAD_UP);
    assert(sc_omnicast_gamepad_button_get("lb")
           == SC_OMNICAST_GAMEPAD_LEFT_SHOULDER);
    assert(sc_omnicast_gamepad_button_get("nope")
           == SC_OMNICAST_GAMEPAD_UNKNOWN);
    assert(sc_omnicast_gamepad_button_get("")
           == SC_OMNICAST_GAMEPAD_UNKNOWN);
    assert(sc_omnicast_gamepad_button_get(NULL)
           == SC_OMNICAST_GAMEPAD_UNKNOWN);

    // Every button has a name, so the table can be written back.
    for (int i = 0; i < SC_OMNICAST_GAMEPAD_BUTTON_COUNT; ++i) {
        const char *name =
            sc_omnicast_gamepad_button_name((enum sc_omnicast_gamepad_button) i);
        assert(name);
        assert(sc_omnicast_gamepad_button_get(name)
               == (enum sc_omnicast_gamepad_button) i);
    }
    assert(!sc_omnicast_gamepad_button_name(SC_OMNICAST_GAMEPAD_UNKNOWN));

    // The SDL conversion covers the fifteen buttons the table can name.
    assert(sc_omnicast_gamepad_button_from_sdl(0)
           == SC_OMNICAST_GAMEPAD_SOUTH);
    assert(sc_omnicast_gamepad_button_from_sdl(14)
           == SC_OMNICAST_GAMEPAD_DPAD_RIGHT);
    assert(sc_omnicast_gamepad_button_from_sdl(15)
           == SC_OMNICAST_GAMEPAD_UNKNOWN);
    assert(sc_omnicast_gamepad_button_from_sdl(-1)
           == SC_OMNICAST_GAMEPAD_UNKNOWN);

    // A table with one rule of each kind.
    static const char *const TEXT =
        "# a comment\n"
        "\n"
        "touch a 0.25 0.75\n"
        "swipe x 0.1 0.2 0.9 0.8 250\n"
        "key b back\n"
        "macro y touch:0.1 0.1,wait:100,key:enter\n";

    assert(sc_omnicast_gamepad_parse(&gamepad, TEXT, strlen(TEXT)));
    assert(gamepad.rules_count == 4);

    const struct sc_omnicast_gamepad_rule *rule =
        sc_omnicast_gamepad_find(&gamepad, SC_OMNICAST_GAMEPAD_SOUTH);
    assert(rule);
    assert(rule->action == SC_OMNICAST_GAMEPAD_ACTION_TOUCH);
    assert(rule->x > 0.249f && rule->x < 0.251f);
    assert(rule->y > 0.749f && rule->y < 0.751f);

    rule = sc_omnicast_gamepad_find(&gamepad, SC_OMNICAST_GAMEPAD_WEST);
    assert(rule);
    assert(rule->action == SC_OMNICAST_GAMEPAD_ACTION_SWIPE);
    assert(rule->to_x > 0.899f && rule->to_x < 0.901f);
    assert(rule->to_y > 0.799f && rule->to_y < 0.801f);
    assert(rule->duration_ms == 250);

    rule = sc_omnicast_gamepad_find(&gamepad, SC_OMNICAST_GAMEPAD_EAST);
    assert(rule);
    assert(rule->action == SC_OMNICAST_GAMEPAD_ACTION_KEY);
    assert(!strcmp(rule->key, "back"));

    rule = sc_omnicast_gamepad_find(&gamepad, SC_OMNICAST_GAMEPAD_NORTH);
    assert(rule);
    assert(rule->action == SC_OMNICAST_GAMEPAD_ACTION_MACRO);
    assert(rule->steps_count == 3);
    assert(rule->steps[0].kind == SC_OMNICAST_GAMEPAD_STEP_TOUCH);
    assert(rule->steps[0].x > 0.099f && rule->steps[0].x < 0.101f);
    assert(rule->steps[1].kind == SC_OMNICAST_GAMEPAD_STEP_WAIT);
    assert(rule->steps[1].wait_ms == 100);
    assert(rule->steps[2].kind == SC_OMNICAST_GAMEPAD_STEP_KEY);
    assert(!strcmp(rule->steps[2].key, "enter"));

    // A button that is not mapped is not found.
    assert(!sc_omnicast_gamepad_find(&gamepad, SC_OMNICAST_GAMEPAD_START));

    // A rule that cannot be understood is skipped, and the rest of the table
    // still works.
    static const char *const BROKEN =
        "touch a 0.5 0.5\n"
        "touch zzz 0.5 0.5\n"
        "touch b 5 0.5\n"
        "nonsense c\n"
        "key d\n"
        "key b enter\n";
    assert(sc_omnicast_gamepad_parse(&gamepad, BROKEN, strlen(BROKEN)));
    assert(gamepad.rules_count == 2);
    assert(sc_omnicast_gamepad_find(&gamepad, SC_OMNICAST_GAMEPAD_SOUTH));
    assert(sc_omnicast_gamepad_find(&gamepad, SC_OMNICAST_GAMEPAD_EAST));

    // An empty table is not an error.
    assert(sc_omnicast_gamepad_parse(&gamepad, "", 0));
    assert(gamepad.rules_count == 0);

    // A table that is only comments is empty too.
    static const char *const COMMENTS = "# nothing here\n\n# nor here\n";
    assert(sc_omnicast_gamepad_parse(&gamepad, COMMENTS, strlen(COMMENTS)));
    assert(gamepad.rules_count == 0);

    // A carriage return left by another platform does not stop a rule.
    static const char *const CRLF = "touch a 0.5 0.5\r\nkey b back\r\n";
    assert(sc_omnicast_gamepad_parse(&gamepad, CRLF, strlen(CRLF)));
    assert(gamepad.rules_count == 2);

    // A comment at the end of a rule is not part of the rule.
    static const char *const TRAILING = "touch a 0.5 0.5 # the jump button\n";
    assert(sc_omnicast_gamepad_parse(&gamepad, TRAILING, strlen(TRAILING)));
    assert(gamepad.rules_count == 1);

    // A macro with no step is refused.
    static const char *const EMPTY_MACRO = "macro a\n";
    assert(sc_omnicast_gamepad_parse(&gamepad, EMPTY_MACRO,
                                     strlen(EMPTY_MACRO)));
    assert(gamepad.rules_count == 0);

    // A macro step that is not understood is refused.
    static const char *const BAD_STEP = "macro a jump:3\n";
    assert(sc_omnicast_gamepad_parse(&gamepad, BAD_STEP, strlen(BAD_STEP)));
    assert(gamepad.rules_count == 0);

    printf("The OmniCast controller table tests passed.\n");
    return 0;
}
