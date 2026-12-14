package tech.devline.scropy_ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import tech.devline.scropy_ui.keymap.KeyTable
import tech.devline.scropy_ui.keymap.KeyboardModel
import tech.devline.scropy_ui.keymap.KeyboardModel.Described
import tech.devline.scropy_ui.keymap.KeyboardModel.Layer

class KeyTableTest {

    // ── The table ───────────────────────────────────────────────────────────

    @Test fun everyKeyOfEveryLayerExistsInTheTable() {
        val rows = listOf(
            KeyTable.LETTER_ROWS, KeyTable.SYMBOL_ROWS, KeyTable.NUMBER_ROWS,
            KeyTable.NAVIGATION_ROW.let { listOf(it) }, KeyTable.EDITING_ROW.let { listOf(it) },
            KeyTable.FUNCTION_ROWS, KeyTable.DIAL_ROWS, KeyTable.DIAL_EXTRA.let { listOf(it) },
        )
        for (layer in rows) {
            for (row in layer) {
                for (id in row) {
                    assertNotNull("the key \"" + id + "\" is not in the table", KeyTable.key(id))
                }
            }
        }
    }

    @Test fun noLayerHoldsTheSameKeyTwice() {
        val layers = mapOf(
            "letters" to KeyTable.LETTER_ROWS,
            "symbols" to KeyTable.SYMBOL_ROWS,
            "numbers" to KeyTable.NUMBER_ROWS,
            "navigation" to listOf(KeyTable.NAVIGATION_ROW, KeyTable.EDITING_ROW),
            "functions" to KeyTable.FUNCTION_ROWS,
            "dial" to KeyTable.DIAL_ROWS,
        )
        for ((name, rows) in layers) {
            val all = rows.flatten()
            assertEquals("the " + name + " layer holds a key twice",
                all.size, all.distinct().size)
        }
    }

    @Test fun theShiftModifierIsTheShiftAndTheSymbolBit() {
        // The desktop sends AMETA_SHIFT_ON or AMETA_SYM_ON for the shift.
        assertEquals(0x1, KeyTable.META_SHIFT_ON)
        assertEquals(0x4, KeyTable.META_SYM_ON)
        assertEquals(0x5, KeyTable.META_SHIFT)
        assertEquals(KeyTable.META_SHIFT, KeyTable.MODIFIERS["shift"]?.meta)
    }

    // ── The chord ───────────────────────────────────────────────────────────

    @Test fun theShiftedKeyIsTheBaseKeyWithTheShift() {
        // "!" is not a key of its own. It is the key of the digit 1 with the
        // shift modifier, which is how Android makes it.
        val bang = KeyboardModel.describe("1")
        assertNotNull(bang)
        assertEquals("!", bang!!.label)
        assertEquals("!", bang.text)
        assertEquals(listOf("shift"), bang.modifiers)
        assertTrue(bang.chord)
        // The keycode is the one of the digit, not one of its own.
        assertEquals(KeyTable.KEYS["1"]?.android, bang.android)
    }

    @Test fun aPlainDigitIsNotAChord() {
        // A keyboard that shows the digits needs the digit, not the "!".
        val digit = KeyboardModel.describe("1", plain = true)
        assertNotNull(digit)
        assertEquals("1", digit!!.label)
        assertEquals("1", digit.text)
        assertEquals(emptyList<String>(), digit.modifiers)
        assertFalse(digit.chord)
    }

    @Test fun theLetterTakesTheShift() {
        val lower = KeyboardModel.describe("a")
        assertNotNull(lower)
        assertEquals("A", lower!!.label)
        assertEquals("a", lower.text)
        assertEquals(emptyList<String>(), lower.modifiers)

        val upper = KeyboardModel.describe("a", shifted = true)
        assertNotNull(upper)
        assertEquals("A", upper!!.label)
        assertEquals("A", upper.text)
        assertEquals(emptyList<String>(), upper.modifiers)
    }

    @Test fun everyShiftedFormIsOfAKeyThatExists() {
        for ((id, character) in KeyTable.SHIFTED) {
            val key = KeyTable.key(id)
            assertNotNull("the shifted form of \"" + id + "\" has no key", key)
            assertEquals("the shifted form of \"" + id + "\" is not one character", 1, character.length)
            assertNotNull(KeyboardModel.describe(id))
        }
    }

    @Test fun theShiftedFormsAreTheOnesTheDesktopMakes() {
        assertEquals("!", KeyTable.SHIFTED["1"])
        assertEquals("@", KeyTable.SHIFTED["2"])
        assertEquals("_", KeyTable.SHIFTED["minus"])
        assertEquals("+", KeyTable.SHIFTED["equal"])
        assertEquals("|", KeyTable.SHIFTED["backslash"])
        assertEquals("~", KeyTable.SHIFTED["grave"])
        assertEquals(21, KeyTable.SHIFTED.size)
    }

    // ── The modifiers ───────────────────────────────────────────────────────

    @Test fun aChordIsPressedWithTheModifiersThatAreHeld() {
        // The shift of the chord is added to what is already held, so a chord
        // can be pressed together with another modifier.
        assertEquals(listOf("ctrl", "shift"), KeyboardModel.modifiersFor("1", listOf("ctrl")))
        assertEquals(listOf("shift"), KeyboardModel.modifiersFor("1"))
        // A modifier that is held twice is sent once.
        assertEquals(listOf("shift"), KeyboardModel.modifiersFor("1", listOf("shift")))
        // A key that is not a chord carries only what is held.
        assertEquals(listOf("alt"), KeyboardModel.modifiersFor("a", listOf("alt")))
    }

    @Test fun theMetaStateCarriesTheModifiers() {
        assertEquals(KeyTable.META_SHIFT, KeyboardModel.metaState(listOf("shift")))
        assertEquals(KeyTable.META_CTRL_ON, KeyboardModel.metaState(listOf("ctrl")))
        // Two modifiers are combined.
        assertEquals(KeyTable.META_CTRL_ON or KeyTable.META_SHIFT,
            KeyboardModel.metaState(listOf("ctrl", "shift")))
        // An unknown modifier is ignored rather than crashing the keyboard.
        assertEquals(0, KeyboardModel.metaState(listOf("nothing")))
    }

    // ── The dial pad ────────────────────────────────────────────────────────

    @Test fun theDialPadHoldsTheStarTheZeroThePoundAndThePlus() {
        val ids = KeyTable.DIAL_ROWS.flatten() + KeyTable.DIAL_EXTRA
        assertTrue(ids.contains("star"))
        assertTrue(ids.contains("0"))
        assertTrue(ids.contains("pound"))
        assertTrue(ids.contains("plus"))
        // The plus is not in the grid: a phone pad has no plus in it.
        assertFalse(KeyTable.DIAL_ROWS.flatten().contains("plus"))
        // The star, the pound and the plus have the Android keypad codes.
        assertEquals(17, KeyTable.DIAL_KEYS["star"]?.android)
        assertEquals(18, KeyTable.DIAL_KEYS["pound"]?.android)
        assertEquals(81, KeyTable.DIAL_KEYS["plus"]?.android)
    }

    @Test fun theDialPadHoldsThirteenKeys() {
        assertEquals(13, KeyTable.DIAL_KEYS.size)
    }

    // ── The navigation layer ────────────────────────────────────────────────

    @Test fun theNavigationLayerHoldsTheMovementAndTheEditingKeys() {
        val movement = listOf("tab", "escape", "left", "down", "up", "right")
        val editing = listOf("home", "end", "pageUp", "pageDown", "delete")
        assertEquals(movement, KeyTable.NAVIGATION_ROW)
        assertEquals(editing, KeyTable.EDITING_ROW)
        // The two rows are kept apart, so the movement keys are away from the
        // letters, which are pressed by accident.
        val rows = KeyboardModel.navigationRows()
        assertEquals(2, rows.size)
        assertEquals(movement.map { it }, rows[0].map { it.id })
        assertEquals(editing.map { it }, rows[1].map { it.id })
    }

    // ── The layers ──────────────────────────────────────────────────────────

    @Test fun thereAreFiveLayersAndTheyAreNamedAsTheDesktopNamesThem() {
        assertEquals(listOf("letters", "symbols", "numbers", "navigation", "functions"), KeyTable.LAYERS)
        assertEquals("letters", KeyTable.DEFAULT_LAYER)
        assertEquals(5, Layer.entries.size)
    }

    @Test fun theLayerLabelsAreTheOnesTheDesktopShows() {
        assertEquals("ABC", KeyTable.LAYER_LABELS["letters"])
        assertEquals("?123", KeyTable.LAYER_LABELS["symbols"])
        assertEquals("123", KeyTable.LAYER_LABELS["numbers"])
        assertEquals("Move", KeyTable.LAYER_LABELS["navigation"])
        assertEquals("F1-12", KeyTable.LAYER_LABELS["functions"])
    }

    @Test fun anUnknownLayerFallsBackToTheLetters() {
        // A bad name can never leave the user with no keys at all.
        assertEquals(Layer.LETTERS, Layer.of("nothing"))
        assertEquals(Layer.LETTERS, Layer.of(null))
        assertEquals(Layer.SYMBOLS, Layer.of("symbols"))
        assertEquals(KeyboardModel.letterRows(), KeyboardModel.rows(Layer.of("nothing")))
    }

    @Test fun theFunctionLayerHoldsTwelveKeys() {
        val all = KeyTable.FUNCTION_ROWS.flatten()
        assertEquals(12, all.size)
        assertEquals("f1", all[0])
        assertEquals("f12", all[11])
    }

    @Test fun theLetterLayerHoldsTheDigitsAboveTheLetters() {
        assertEquals(KeyTable.DIGITS, KeyTable.LETTER_ROWS[0])
        assertEquals(listOf("q", "w", "e", "r", "t", "y", "u", "i", "o", "p"), KeyTable.LETTER_ROWS[1])
        assertEquals(listOf("a", "s", "d", "f", "g", "h", "j", "k", "l"), KeyTable.LETTER_ROWS[2])
        assertEquals(listOf("z", "x", "c", "v", "b", "n", "m"), KeyTable.LETTER_ROWS[3])
    }

    @Test fun theLetterLayerShowsTheDigitsPlainAndTheSymbolsWhenShifted() {
        val plain = KeyboardModel.letterRows(shifted = false)[0]
        assertEquals("1", plain[0].label)
        assertEquals(emptyList<String>(), plain[0].modifiers)

        val shifted = KeyboardModel.letterRows(shifted = true)[0]
        assertEquals("!", shifted[0].label)
        assertEquals(listOf("shift"), shifted[0].modifiers)
    }

    @Test fun theNumberLayerShowsTheDigitsPlain() {
        // A number is often typed on its own, so the digits sit alone and
        // without a shift.
        for (row in KeyboardModel.numberRows()) {
            for (key in row) {
                assertEquals(emptyList<String>(), key.modifiers)
                assertFalse(key.chord)
            }
        }
        assertEquals(4, KeyboardModel.numberRows().size)
    }

    @Test fun aKeyThatIsNotInTheTableHasNoDescription() {
        assertNull(KeyboardModel.describe("nothing"))
    }

    @Test fun everyDescribedKeyHasAKeycode() {
        for (layer in Layer.entries) {
            for (row in KeyboardModel.rows(layer)) {
                for (key in row) {
                    assertTrue("the key \"" + key.id + "\" has no keycode", key.android > 0)
                    assertNotNull(key.label)
                }
            }
        }
    }
}
