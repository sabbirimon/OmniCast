// SPDX-License-Identifier: Apache-2.0

#include "omnicast_keymap.h"

#include <string.h>

#include "android/keycodes.h"
#include "input_events.h"

// The scancode column below is the USB HID Keyboard/Keypad usage code.
// SDL scancodes use the same numbering for that page, so SC_SCANCODE_A and
// the HID usage for "a" are both 0x04.
//
// The android column is the AKEYCODE_* value used by INJECT_KEYCODE.

// Modifier bit layout, matching app/src/hid/hid_keyboard.c:10-17.
#define SC_OMNICAST_HID_MOD_LEFT_CONTROL (1 << 0)
#define SC_OMNICAST_HID_MOD_LEFT_SHIFT (1 << 1)
#define SC_OMNICAST_HID_MOD_LEFT_ALT (1 << 2)
#define SC_OMNICAST_HID_MOD_LEFT_GUI (1 << 3)
#define SC_OMNICAST_HID_MOD_RIGHT_CONTROL (1 << 4)
#define SC_OMNICAST_HID_MOD_RIGHT_SHIFT (1 << 5)
#define SC_OMNICAST_HID_MOD_RIGHT_ALT (1 << 6)
#define SC_OMNICAST_HID_MOD_RIGHT_GUI (1 << 7)

static const struct sc_omnicast_key sc_omnicast_keys[] = {
    { "a", "A", SC_SCANCODE_A, AKEYCODE_A, 'a' },
    { "b", "B", SC_SCANCODE_B, AKEYCODE_B, 'b' },
    { "c", "C", SC_SCANCODE_C, AKEYCODE_C, 'c' },
    { "d", "D", SC_SCANCODE_D, AKEYCODE_D, 'd' },
    { "e", "E", SC_SCANCODE_E, AKEYCODE_E, 'e' },
    { "f", "F", SC_SCANCODE_F, AKEYCODE_F, 'f' },
    { "g", "G", SC_SCANCODE_G, AKEYCODE_G, 'g' },
    { "h", "H", SC_SCANCODE_H, AKEYCODE_H, 'h' },
    { "i", "I", SC_SCANCODE_I, AKEYCODE_I, 'i' },
    { "j", "J", SC_SCANCODE_J, AKEYCODE_J, 'j' },
    { "k", "K", SC_SCANCODE_K, AKEYCODE_K, 'k' },
    { "l", "L", SC_SCANCODE_L, AKEYCODE_L, 'l' },
    { "m", "M", SC_SCANCODE_M, AKEYCODE_M, 'm' },
    { "n", "N", SC_SCANCODE_N, AKEYCODE_N, 'n' },
    { "o", "O", SC_SCANCODE_O, AKEYCODE_O, 'o' },
    { "p", "P", SC_SCANCODE_P, AKEYCODE_P, 'p' },
    { "q", "Q", SC_SCANCODE_Q, AKEYCODE_Q, 'q' },
    { "r", "R", SC_SCANCODE_R, AKEYCODE_R, 'r' },
    { "s", "S", SC_SCANCODE_S, AKEYCODE_S, 's' },
    { "t", "T", SC_SCANCODE_T, AKEYCODE_T, 't' },
    { "u", "U", SC_SCANCODE_U, AKEYCODE_U, 'u' },
    { "v", "V", SC_SCANCODE_V, AKEYCODE_V, 'v' },
    { "w", "W", SC_SCANCODE_W, AKEYCODE_W, 'w' },
    { "x", "X", SC_SCANCODE_X, AKEYCODE_X, 'x' },
    { "y", "Y", SC_SCANCODE_Y, AKEYCODE_Y, 'y' },
    { "z", "Z", SC_SCANCODE_Z, AKEYCODE_Z, 'z' },

    { "0", "0", SC_SCANCODE_0, AKEYCODE_0, '0' },
    { "1", "1", SC_SCANCODE_1, AKEYCODE_1, '1' },
    { "2", "2", SC_SCANCODE_2, AKEYCODE_2, '2' },
    { "3", "3", SC_SCANCODE_3, AKEYCODE_3, '3' },
    { "4", "4", SC_SCANCODE_4, AKEYCODE_4, '4' },
    { "5", "5", SC_SCANCODE_5, AKEYCODE_5, '5' },
    { "6", "6", SC_SCANCODE_6, AKEYCODE_6, '6' },
    { "7", "7", SC_SCANCODE_7, AKEYCODE_7, '7' },
    { "8", "8", SC_SCANCODE_8, AKEYCODE_8, '8' },
    { "9", "9", SC_SCANCODE_9, AKEYCODE_9, '9' },

    { "enter", "Enter", SC_SCANCODE_RETURN, AKEYCODE_ENTER, '\0' },
    { "tab", "Tab", SC_SCANCODE_TAB, AKEYCODE_TAB, '\0' },
    { "escape", "Esc", SC_SCANCODE_ESCAPE, AKEYCODE_ESCAPE, '\0' },
    { "backspace", "Backspace", SC_SCANCODE_BACKSPACE, AKEYCODE_DEL, '\0' },
    { "delete", "Del", SC_SCANCODE_DELETE, AKEYCODE_FORWARD_DEL, '\0' },
    { "space", "Space", SC_SCANCODE_SPACE, AKEYCODE_SPACE, ' ' },

    { "comma", ",", SC_SCANCODE_COMMA, AKEYCODE_COMMA, ',' },
    { "period", ".", SC_SCANCODE_PERIOD, AKEYCODE_PERIOD, '.' },
    { "slash", "/", SC_SCANCODE_SLASH, AKEYCODE_SLASH, '/' },
    { "minus", "-", SC_SCANCODE_MINUS, AKEYCODE_MINUS, '-' },
    { "equal", "=", SC_SCANCODE_EQUALS, AKEYCODE_EQUALS, '=' },
    { "semicolon", ";", SC_SCANCODE_SEMICOLON, AKEYCODE_SEMICOLON, ';' },
    { "apostrophe", "'", SC_SCANCODE_APOSTROPHE, AKEYCODE_APOSTROPHE, '\'' },
    { "grave", "`", SC_SCANCODE_GRAVE, AKEYCODE_GRAVE, '`' },
    { "leftBracket", "[", SC_SCANCODE_LEFTBRACKET, AKEYCODE_LEFT_BRACKET, '[' },
    { "rightBracket", "]", SC_SCANCODE_RIGHTBRACKET, AKEYCODE_RIGHT_BRACKET, ']' },
    { "backslash", "\\", SC_SCANCODE_BACKSLASH, AKEYCODE_BACKSLASH, '\\' },

    { "left", "Left", SC_SCANCODE_LEFT, AKEYCODE_DPAD_LEFT, '\0' },
    { "up", "Up", SC_SCANCODE_UP, AKEYCODE_DPAD_UP, '\0' },
    { "right", "Right", SC_SCANCODE_RIGHT, AKEYCODE_DPAD_RIGHT, '\0' },
    { "down", "Down", SC_SCANCODE_DOWN, AKEYCODE_DPAD_DOWN, '\0' },

    { "home", "Home", SC_SCANCODE_HOME, AKEYCODE_MOVE_HOME, '\0' },
    { "end", "End", SC_SCANCODE_END, AKEYCODE_MOVE_END, '\0' },
    { "pageUp", "PgUp", SC_SCANCODE_PAGEUP, AKEYCODE_PAGE_UP, '\0' },
    { "pageDown", "PgDn", SC_SCANCODE_PAGEDOWN, AKEYCODE_PAGE_DOWN, '\0' },
    { "insert", "Ins", SC_SCANCODE_INSERT, AKEYCODE_INSERT, '\0' },

    { "f1", "F1", SC_SCANCODE_F1, AKEYCODE_F1, '\0' },
    { "f2", "F2", SC_SCANCODE_F2, AKEYCODE_F2, '\0' },
    { "f3", "F3", SC_SCANCODE_F3, AKEYCODE_F3, '\0' },
    { "f4", "F4", SC_SCANCODE_F4, AKEYCODE_F4, '\0' },
    { "f5", "F5", SC_SCANCODE_F5, AKEYCODE_F5, '\0' },
    { "f6", "F6", SC_SCANCODE_F6, AKEYCODE_F6, '\0' },
    { "f7", "F7", SC_SCANCODE_F7, AKEYCODE_F7, '\0' },
    { "f8", "F8", SC_SCANCODE_F8, AKEYCODE_F8, '\0' },
    { "f9", "F9", SC_SCANCODE_F9, AKEYCODE_F9, '\0' },
    { "f10", "F10", SC_SCANCODE_F10, AKEYCODE_F10, '\0' },
    { "f11", "F11", SC_SCANCODE_F11, AKEYCODE_F11, '\0' },
    { "f12", "F12", SC_SCANCODE_F12, AKEYCODE_F12, '\0' },

    // Dial pad keys. The Android keypad keycodes are used so a number typed
    // into a dialer behaves exactly like the hardware keypad.
    { "star", "*", 0, AKEYCODE_STAR, '*' },
    { "pound", "#", 0, AKEYCODE_POUND, '#' },
    { "plus", "+", 0, AKEYCODE_PLUS, '+' },
};

static const size_t sc_omnicast_keys_count =
    sizeof(sc_omnicast_keys) / sizeof(sc_omnicast_keys[0]);

const struct sc_omnicast_key *
sc_omnicast_key_get(const char *id) {
    if (!id) {
        return NULL;
    }
    for (size_t i = 0; i < sc_omnicast_keys_count; ++i) {
        if (!strcmp(sc_omnicast_keys[i].id, id)) {
            return &sc_omnicast_keys[i];
        }
    }
    return NULL;
}

uint8_t
sc_omnicast_mod_get(const char *id) {
    if (!id) {
        return 0;
    }
    if (!strcmp(id, "ctrl")) {
        return SC_OMNICAST_MOD_CTRL;
    }
    if (!strcmp(id, "shift")) {
        return SC_OMNICAST_MOD_SHIFT;
    }
    if (!strcmp(id, "alt")) {
        return SC_OMNICAST_MOD_ALT;
    }
    if (!strcmp(id, "meta")) {
        return SC_OMNICAST_MOD_META;
    }
    return 0;
}

int32_t
sc_omnicast_mod_meta(uint8_t modifiers) {
    int32_t meta = 0;
    if (modifiers & SC_OMNICAST_MOD_SHIFT) {
        meta |= SC_OMNICAST_META_SHIFT_ON | SC_OMNICAST_META_SYM_ON;
    }
    if (modifiers & SC_OMNICAST_MOD_ALT) {
        meta |= SC_OMNICAST_META_ALT_ON;
    }
    if (modifiers & SC_OMNICAST_MOD_CTRL) {
        meta |= SC_OMNICAST_META_CTRL_ON;
    }
    if (modifiers & SC_OMNICAST_MOD_META) {
        meta |= SC_OMNICAST_META_META_ON;
    }
    return meta;
}

uint8_t
sc_omnicast_mod_hid(uint8_t modifiers) {
    uint8_t bits = 0;
    if (modifiers & SC_OMNICAST_MOD_CTRL) {
        bits |= SC_OMNICAST_HID_MOD_LEFT_CONTROL;
    }
    if (modifiers & SC_OMNICAST_MOD_SHIFT) {
        bits |= SC_OMNICAST_HID_MOD_LEFT_SHIFT;
    }
    if (modifiers & SC_OMNICAST_MOD_ALT) {
        bits |= SC_OMNICAST_HID_MOD_LEFT_ALT;
    }
    if (modifiers & SC_OMNICAST_MOD_META) {
        bits |= SC_OMNICAST_HID_MOD_LEFT_GUI;
    }
    return bits;
}
