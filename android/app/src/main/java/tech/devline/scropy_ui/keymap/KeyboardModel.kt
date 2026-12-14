package tech.devline.scropy_ui.keymap

/**
 * The model of the OmniCast virtual keyboard.
 *
 * The keyboard has five layers and a dial pad. This is the part that knows
 * which keys are on which layer and what a key press carries; the screen in
 * `VirtualKeyboard.kt` only draws what this says.
 *
 * The model is the phone's copy of the desktop's `src/virtual-keyboard.cjs`,
 * and the two are checked against each other by
 * `scripts/check-android-keymap.cjs`.
 */
internal object KeyboardModel {

    /** The kind of keyboard that is open. */
    enum class Type { TEXT, DIAL }

    /** The layer that is open. */
    enum class Layer(val id: String, val label: String) {
        LETTERS("letters", "ABC"),
        SYMBOLS("symbols", "?123"),
        NUMBERS("numbers", "123"),
        NAVIGATION("navigation", "Move"),
        FUNCTIONS("functions", "F1-12");

        companion object {
            /** The layer of a name, or the letter layer if the name is unknown. */
            fun of(name: String?): Layer = entries.find { it.id == name } ?: LETTERS
        }
    }

    /**
     * A key as it is drawn and as it is sent.
     *
     * The label is what the key shows, the text is the character it types,
     * the keycode is the Android keycode it sends and the modifiers are the
     * ones it is pressed with.
     */
    data class Described(
        val id: String,
        val label: String,
        val text: String?,
        val android: Int,
        val modifiers: List<String>,
        val chord: Boolean,
    )

    /**
     * The label, the text and the modifiers of a key.
     *
     * A key that is typed with the shift modifier held is a **chord**: a base
     * key plus the modifier. That is why "!" is not a key of its own — it is
     * the key of the digit 1 with the shift bit of the metaState, which is
     * how Android makes it.
     *
     * The `plain` option asks for the key itself instead of the chord it
     * makes. A digit is a chord of "1" and the shift modifier, but a
     * keyboard that shows the digits needs the digit, not the "!".
     */
    fun describe(id: String, shifted: Boolean = false, plain: Boolean = false): Described? {
        val entry = KeyTable.key(id) ?: return null
        val isChord = KeyTable.SHIFTED.containsKey(id)
        // A key that is shown plain is not a chord, so it carries no modifier
        // and types the digit rather than the symbol.
        val modifiers = if (isChord && !plain) listOf("shift") else emptyList()
        var label = entry.label
        var text = entry.text
        var chord = isChord && !plain
        when {
            isChord && plain -> {
                label = id
                text = id
                chord = false
            }
            isChord -> {
                label = KeyTable.SHIFTED.getValue(id)
                text = KeyTable.SHIFTED.getValue(id)
            }
            shifted && id.length == 1 && id[0].isLowerCase() -> {
                label = id.uppercase()
                text = id.uppercase()
            }
        }
        return Described(id, label, text, entry.android, modifiers, chord)
    }

    /**
     * The rows of the letter layer.
     *
     * The shift modifier is sticky: the screen arms it, and the keyboard
     * clears it after the letter is sent.
     *
     * The top row holds the digits, and it shows them plain. A digit is a
     * chord of the digit and the shift modifier, so a shifted keyboard shows
     * the symbols there, but an unshifted one shows the digits.
     */
    fun letterRows(shifted: Boolean = false): List<List<Described>> =
        KeyTable.LETTER_ROWS.map { row ->
            row.map { describe(it, shifted = shifted, plain = !shifted) }.filterNotNull()
        }

    /** The rows of the symbol layer. */
    fun symbolRows(): List<List<Described>> =
        KeyTable.SYMBOL_ROWS.map { row -> row.map { describe(it) }.filterNotNull() }

    /** The rows of the number layer. */
    fun numberRows(): List<List<Described>> =
        KeyTable.NUMBER_ROWS.map { row -> row.map { describe(it, plain = true) }.filterNotNull() }

    /**
     * The rows of the navigation layer.
     *
     * These are the keys that move the caret and the focus around, so they
     * are kept together and away from the letters, which are pressed by
     * accident.
     */
    fun navigationRows(): List<List<Described>> = listOf(
        KeyTable.NAVIGATION_ROW.map { describe(it) }.filterNotNull(),
        KeyTable.EDITING_ROW.map { describe(it) }.filterNotNull(),
    )

    /** The rows of the function layer. */
    fun functionRows(): List<List<Described>> =
        KeyTable.FUNCTION_ROWS.map { row -> row.map { describe(it) }.filterNotNull() }

    /** The rows of the dial pad. */
    fun dialRows(): List<List<Described>> =
        KeyTable.DIAL_ROWS.map { row -> row.map { describe(it) }.filterNotNull() }

    /**
     * The whole dial pad, the grid and the keys beside it.
     *
     * The plus sign is not in the grid, because a phone pad has no plus in
     * it, but it is a dial key and the screen draws it next to the pad.
     */
    fun dialKeys(): List<Described> =
        (KeyTable.DIAL_ROWS.flatten() + KeyTable.DIAL_EXTRA).map { describe(it) }.filterNotNull()

    /**
     * The rows of a layer.
     *
     * An unknown layer falls back to the letter layer, so a bad name can
     * never leave the user with no keys at all.
     */
    fun rows(layer: Layer, shifted: Boolean = false): List<List<Described>> = when (layer) {
        Layer.LETTERS -> letterRows(shifted)
        Layer.SYMBOLS -> symbolRows()
        Layer.NUMBERS -> numberRows()
        Layer.NAVIGATION -> navigationRows()
        Layer.FUNCTIONS -> functionRows()
    }

    /**
     * The modifiers a key press carries.
     *
     * The shift modifier of a chord is added to whatever is already held, so
     * a chord can be pressed together with another modifier. A modifier that
     * is held twice is only sent once.
     */
    fun modifiersFor(id: String, held: List<String> = emptyList()): List<String> {
        val modifiers = held.toMutableList()
        for (modifier in describe(id)?.modifiers.orEmpty()) {
            if (!modifiers.contains(modifier)) modifiers.add(modifier)
        }
        return modifiers
    }

    /**
     * The metaState that a set of modifiers makes.
     *
     * The bits are the ones the desktop sends, so a chord reaches the device
     * the same way from the phone as from the desktop.
     */
    fun metaState(modifiers: List<String>): Int {
        var state = 0
        for (name in modifiers) {
            val modifier = KeyTable.MODIFIERS[name] ?: continue
            state = state or modifier.meta
        }
        return state
    }

    /**
     * The modifiers that are pressed down.
     *
     * The modifier key itself is not sent as a key event — the shift of a
     * chord is carried in the metaState of the key that is pressed with it,
     * which is how Android delivers "!" and "Ctrl+C".
     */
    val HELD_MODIFIERS: List<String> = listOf("ctrl", "alt", "shift", "meta")
}
