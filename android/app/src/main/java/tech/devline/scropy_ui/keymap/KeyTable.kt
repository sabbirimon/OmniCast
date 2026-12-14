package tech.devline.scropy_ui.keymap

/**
 * The keys of the OmniCast virtual keyboard, as they are on the phone.
 *
 * This is the companion's copy of the desktop's keyboard table
 * (`src/keymap.cjs` and `src/virtual-keyboard.cjs`). The two are checked
 * against each other by `scripts/check-android-keymap.cjs`, so a key that
 * changes on the desktop cannot drift away silently here.
 *
 * The Android keycodes come from `third_party/scrcpy/app/src/android/keycodes.h`
 * and are the same ones the desktop sends. The HID usage codes are not
 * repeated: the companion talks to the scrcpy server with key events, so it
 * never builds a HID report.
 *
 * A key that is typed with the shift modifier held is a **chord**: a base key
 * plus the modifier. That is why "!" is not a key of its own — it is the key
 * of the digit 1 with the shift bit of the metaState, which is how Android
 * makes it. The table holds the base key and [SHIFTED] holds the character
 * that the shift produces.
 *
 * The keys are written out one by one, rather than built by a loop, so that
 * the drift check can read this file and compare it with the desktop's
 * without having to understand Kotlin.
 */
internal object KeyTable {

    /**
     * The Android key event metaState bits (`AMETA_*`).
     *
     * The shift bit is `SHIFT_ON or SYM_ON`, which is what the desktop sends
     * for the shift modifier, so a shifted key types the same character here
     * as it does there.
     */
    const val META_SHIFT_ON = 0x1
    const val META_ALT_ON = 0x2
    const val META_SYM_ON = 0x4
    const val META_CTRL_ON = 0x1000
    const val META_META_ON = 0x10000

    /** The metaState that the shift modifier contributes. */
    const val META_SHIFT = META_SHIFT_ON or META_SYM_ON

    /** A key of the table: what it shows, what it sends and what it types. */
    data class Key(
        val id: String,
        val label: String,
        val android: Int,
        val text: String? = null,
    )

    /** A modifier that can be held while a key is pressed. */
    data class Modifier(
        val label: String,
        val android: Int,
        val meta: Int,
    )

    /**
     * The modifiers that can be held while a key is pressed.
     *
     * The name is what the keyboard holds while a modifier is down.
     */
    val MODIFIERS: Map<String, Modifier> = mapOf(
        "ctrl" to Modifier("Ctrl", 113, META_CTRL_ON),
        "alt" to Modifier("Alt", 57, META_ALT_ON),
        "shift" to Modifier("Shift", 59, META_SHIFT),
        "meta" to Modifier("Meta", 117, META_META_ON),
    )

    /**
     * The characters that the shift modifier makes.
     *
     * The name is the key id of the key underneath, and the value is the
     * character that is produced. The ids are the ones of [KEYS], so "minus"
     * is the key that makes "-", and its shifted form is "_".
     */
    val SHIFTED: Map<String, String> = mapOf(
        "1" to "!", "2" to "@", "3" to "#", "4" to "$", "5" to "%",
        "6" to "^", "7" to "&", "8" to "*", "9" to "(", "0" to ")",
        "minus" to "_", "equal" to "+", "leftBracket" to "{", "rightBracket" to "}",
        "semicolon" to ":", "apostrophe" to "\"", "comma" to "<", "period" to ">",
        "slash" to "?", "grave" to "~", "backslash" to "|",
    )

    /**
     * The keys the virtual keyboard can send.
     *
     * `android` is the `AKEYCODE_*` value that the scrcpy server injects, and
     * `text` is the character that the key produces, which is not the label:
     * the label of a letter is its capital, but the key types the small
     * letter unless the shift modifier is held.
     */
    val KEYS: Map<String, Key> = mapOf(
        "a" to Key("a", "A", 29, "a"),
        "b" to Key("b", "B", 30, "b"),
        "c" to Key("c", "C", 31, "c"),
        "d" to Key("d", "D", 32, "d"),
        "e" to Key("e", "E", 33, "e"),
        "f" to Key("f", "F", 34, "f"),
        "g" to Key("g", "G", 35, "g"),
        "h" to Key("h", "H", 36, "h"),
        "i" to Key("i", "I", 37, "i"),
        "j" to Key("j", "J", 38, "j"),
        "k" to Key("k", "K", 39, "k"),
        "l" to Key("l", "L", 40, "l"),
        "m" to Key("m", "M", 41, "m"),
        "n" to Key("n", "N", 42, "n"),
        "o" to Key("o", "O", 43, "o"),
        "p" to Key("p", "P", 44, "p"),
        "q" to Key("q", "Q", 45, "q"),
        "r" to Key("r", "R", 46, "r"),
        "s" to Key("s", "S", 47, "s"),
        "t" to Key("t", "T", 48, "t"),
        "u" to Key("u", "U", 49, "u"),
        "v" to Key("v", "V", 50, "v"),
        "w" to Key("w", "W", 51, "w"),
        "x" to Key("x", "X", 52, "x"),
        "y" to Key("y", "Y", 53, "y"),
        "z" to Key("z", "Z", 54, "z"),
        "0" to Key("0", "0", 7, "0"),
        "1" to Key("1", "1", 8, "1"),
        "2" to Key("2", "2", 9, "2"),
        "3" to Key("3", "3", 10, "3"),
        "4" to Key("4", "4", 11, "4"),
        "5" to Key("5", "5", 12, "5"),
        "6" to Key("6", "6", 13, "6"),
        "7" to Key("7", "7", 14, "7"),
        "8" to Key("8", "8", 15, "8"),
        "9" to Key("9", "9", 16, "9"),
        "enter" to Key("enter", "Enter", 66),
        "tab" to Key("tab", "Tab", 61),
        "escape" to Key("escape", "Esc", 111),
        "backspace" to Key("backspace", "⌫", 67),
        "delete" to Key("delete", "Del", 112),
        "space" to Key("space", "Space", 62, " "),
        "comma" to Key("comma", ",", 55, ","),
        "period" to Key("period", ".", 56, "."),
        "slash" to Key("slash", "/", 76, "/"),
        "minus" to Key("minus", "-", 69, "-"),
        "equal" to Key("equal", "=", 70, "="),
        "semicolon" to Key("semicolon", ";", 74, ";"),
        "apostrophe" to Key("apostrophe", "'", 75, "'"),
        "grave" to Key("grave", "`", 68, "`"),
        "leftBracket" to Key("leftBracket", "[", 71, "["),
        "rightBracket" to Key("rightBracket", "]", 72, "]"),
        "backslash" to Key("backslash", "\\", 73, "\\"),
        "left" to Key("left", "←", 21),
        "up" to Key("up", "↑", 19),
        "right" to Key("right", "→", 22),
        "down" to Key("down", "↓", 20),
        "home" to Key("home", "Home", 122),
        "end" to Key("end", "End", 123),
        "pageUp" to Key("pageUp", "PgUp", 92),
        "pageDown" to Key("pageDown", "PgDn", 93),
        "f1" to Key("f1", "F1", 131),
        "f2" to Key("f2", "F2", 132),
        "f3" to Key("f3", "F3", 133),
        "f4" to Key("f4", "F4", 134),
        "f5" to Key("f5", "F5", 135),
        "f6" to Key("f6", "F6", 136),
        "f7" to Key("f7", "F7", 137),
        "f8" to Key("f8", "F8", 138),
        "f9" to Key("f9", "F9", 139),
        "f10" to Key("f10", "F10", 140),
        "f11" to Key("f11", "F11", 141),
        "f12" to Key("f12", "F12", 142),
    )

    /**
     * The dial pad keys.
     *
     * They map to the Android keypad keycodes, which are the same as the
     * digit keycodes with the star, the pound and the plus of their own.
     */
    val DIAL_KEYS: Map<String, Key> = mapOf(
        "0" to Key("0", "0", 7, "0"),
        "1" to Key("1", "1", 8, "1"),
        "2" to Key("2", "2", 9, "2"),
        "3" to Key("3", "3", 10, "3"),
        "4" to Key("4", "4", 11, "4"),
        "5" to Key("5", "5", 12, "5"),
        "6" to Key("6", "6", 13, "6"),
        "7" to Key("7", "7", 14, "7"),
        "8" to Key("8", "8", 15, "8"),
        "9" to Key("9", "9", 16, "9"),
        "star" to Key("star", "*", 17, "*"),
        "pound" to Key("pound", "#", 18, "#"),
        "plus" to Key("plus", "+", 81, "+"),
    )

    // ── The layers ──────────────────────────────────────────────────────────

    /** The names of the layers, in the order the switcher shows them. */
    val LAYERS: List<String> = listOf("letters", "symbols", "numbers", "navigation", "functions")

    /** The layer that is open to begin with. */
    const val DEFAULT_LAYER = "letters"

    /** The label of each layer, as the desktop's switcher shows it. */
    val LAYER_LABELS: Map<String, String> = mapOf(
        "letters" to "ABC",
        "symbols" to "?123",
        "numbers" to "123",
        "navigation" to "Move",
        "functions" to "F1-12",
    )

    /** The digits, in the order they sit above the letters. */
    val DIGITS: List<String> = listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "0")

    /** The rows of the letter layer. */
    val LETTER_ROWS: List<List<String>> = listOf(
        DIGITS,
        listOf("q", "w", "e", "r", "t", "y", "u", "i", "o", "p"),
        listOf("a", "s", "d", "f", "g", "h", "j", "k", "l"),
        listOf("z", "x", "c", "v", "b", "n", "m"),
    )

    /** The rows of the symbol layer. */
    val SYMBOL_ROWS: List<List<String>> = listOf(
        listOf("1", "2", "3", "4", "5", "6", "7", "8", "9", "0"),
        listOf("minus", "equal", "leftBracket", "rightBracket"),
        listOf("semicolon", "apostrophe", "grave", "backslash"),
        listOf("comma", "period", "slash"),
    )

    /** The rows of the number layer. */
    val NUMBER_ROWS: List<List<String>> = listOf(
        listOf("1", "2", "3"),
        listOf("4", "5", "6"),
        listOf("7", "8", "9"),
        listOf("0"),
    )

    /** The rows of the dial pad. */
    val DIAL_ROWS: List<List<String>> = listOf(
        listOf("1", "2", "3"),
        listOf("4", "5", "6"),
        listOf("7", "8", "9"),
        listOf("star", "0", "pound"),
    )

    /** The dial keys that sit beside the pad rather than in it. */
    val DIAL_EXTRA: List<String> = listOf("plus")

    /** The row of the keys that move around. */
    val NAVIGATION_ROW: List<String> = listOf("tab", "escape", "left", "down", "up", "right")

    /** The row of the keys that jump about in a long text. */
    val EDITING_ROW: List<String> = listOf("home", "end", "pageUp", "pageDown", "delete")

    /** The rows of the function layer. */
    val FUNCTION_ROWS: List<List<String>> = listOf(
        listOf("f1", "f2", "f3", "f4"),
        listOf("f5", "f6", "f7", "f8"),
        listOf("f9", "f10", "f11", "f12"),
    )

    /** The key of a row of the letter layer, of the symbol layer or of the pad. */
    fun key(id: String): Key? = KEYS[id] ?: DIAL_KEYS[id]
}
