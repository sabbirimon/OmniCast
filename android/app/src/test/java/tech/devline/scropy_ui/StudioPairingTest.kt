package tech.devline.scropy_ui

import org.junit.Assert.*
import org.junit.Test

class StudioPairingTest {
    private val link = "omnicast://pair?host=192.168.55.19&port=41237&key=" + "ab".repeat(32) + "&cert=" + "3d".repeat(32)

    @Test fun acceptsOriginalViewOnlyAndVersionedLinks() {
        assertFalse(StudioPairing.parse(link).supportsInput)
        assertTrue(StudioPairing.parse("$link&input=1").supportsInput)
        assertEquals(41237, StudioPairing.parse(link).port)
    }

    @Test fun rejectsAmbiguousCredentialsAndInvalidDestinations() {
        for (text in listOf("$link&key=" + "de".repeat(32), "$link&input=2", "$link&x=1", "$link#token",
            link.replace("192.168.55.19", "192.168.55.300"), link.replace("41237", "65536"),
            link.replace("pair?", "untrusted@pair?"), link.dropLast(1))) {
            assertTrue(runCatching { StudioPairing.parse(text) }.isFailure)
        }
    }
}
