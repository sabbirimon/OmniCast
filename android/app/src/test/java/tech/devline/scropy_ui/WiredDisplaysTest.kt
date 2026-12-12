package tech.devline.scropy_ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class WiredDisplaysTest {
    @Test fun desktopUsesNewDisplayAndKeepsPhysicalSelectorsSeparate() {
        assertEquals(emptyList<String>(), CaptureSource().serverOptions())
        assertEquals(listOf("display_id=12"), CaptureSource(12).serverOptions())
        assertEquals(listOf("new_display=1280x720/160", "vd_destroy_content=false"),
            CaptureSource(desktop = DesktopSize.HD).serverOptions())
    }

    @Test fun appLaunchUsesAOneByteUtf8Length() {
        val packet = tech.devline.scropy_ui.scrcpy.ScrcpyProtocol.buildStartApp("com.android.settings")
        assertEquals(16, packet[0].toInt())
        assertEquals(20, packet[1].toInt())
        assertEquals("com.android.settings", String(packet, 2, packet.size - 2, Charsets.UTF_8))
    }

    @Test fun selectsPhysicalWiredOutputsByLogicalDisplayId() {
        val output = """
            Display id 0: DisplayInfo{"Phone", displayId 0, real 1260 x 2730, state ON, type INTERNAL}
            Display id 12: DisplayInfo{"Monitor", displayId 12, real 1920 x 1080, state ON, type EXTERNAL}
            Display id 3: DisplayInfo{"Virtual", displayId 3, state ON, type VIRTUAL}
            Display id 5: DisplayInfo{"TV", displayId 5, state ON, type WIFI}
            Display id 9: DisplayInfo{"Dock", displayId 9, state OFF, type EXTERNAL}
            mBaseDisplayInfo=DisplayInfo{"Monitor", displayId 12, state ON, type HDMI}
        """.trimIndent()
        assertEquals(listOf(WiredDisplay(12, "Monitor · 1920 × 1080")), wiredDisplays(output))
    }

    // ── The sizes of the virtual desktop ───────────────────────────────────

    @Test fun theDesktopOffersTheFourSizes() {
        assertEquals(
            listOf("720p", "1080p", "1440p", "2160p"),
            DesktopSize.entries.map { it.label })
    }

    @Test fun eachDesktopSizeKeepsItsDensity() {
        // The number after the slash is the density, not a refresh rate:
        // the server parses `new_display` as `<width>x<height>[/<dpi>]`.
        assertEquals("1280x720/160", DesktopSize.HD.option)
        assertEquals("1920x1080/200", DesktopSize.FULL_HD.option)
        assertEquals("2560x1440/240", DesktopSize.QHD.option)
        assertEquals("3840x2160/320", DesktopSize.UHD.option)
    }

    @Test fun aFourKDesktopIsNotMistakenForAFullOne() {
        assertEquals(listOf("new_display=3840x2160/320", "vd_destroy_content=false"),
            CaptureSource(desktop = DesktopSize.UHD).serverOptions())
        assertEquals(listOf("new_display=2560x1440/240", "vd_destroy_content=false"),
            CaptureSource(desktop = DesktopSize.QHD).serverOptions())
    }

    // ── The matching of a wired display ────────────────────────────────────

    @Test fun readsTheUniqueIdOfAWiredDisplay() {
        val output = """
            Display id 12: DisplayInfo{"Monitor", displayId 12, uniqueId "HDMI:1:0x1234", real 1920 x 1080, state ON, type EXTERNAL}
        """.trimIndent()
        val display = wiredDisplays(output).single()
        assertEquals(12, display.id)
        assertEquals("HDMI:1:0x1234", display.uniqueId)
    }

    @Test fun aWiredDisplayIsFoundByItsIdAndItsUniqueId() {
        val display = WiredDisplay(12, "Monitor", "HDMI:1:0x1234")
        assertEquals(display, selectedExternalDisplay(listOf(display), CaptureSource(12, null, "HDMI:1:0x1234")))
    }

    @Test fun aWiredDisplayIsNotFoundWhenItsUniqueIdHasChanged() {
        // The monitor was unplugged and plugged in again. Its id may have
        // stayed the same while the unique id did not, and the old
        // selection must not point at it.
        val display = WiredDisplay(12, "Monitor", "HDMI:1:0x9999")
        assertNull(selectedExternalDisplay(listOf(display), CaptureSource(12, null, "HDMI:1:0x1234")))
    }

    @Test fun aWiredDisplayIsNotFoundWhenItsIdHasChanged() {
        val display = WiredDisplay(14, "Monitor", "HDMI:1:0x1234")
        assertNull(selectedExternalDisplay(listOf(display), CaptureSource(12, null, "HDMI:1:0x1234")))
    }

    @Test fun aWiredDisplayIsNotFoundWhenThereIsNoSelection() {
        assertNull(selectedExternalDisplay(listOf(WiredDisplay(12, "Monitor")), null))
    }

    @Test fun theSelectionCarriesTheUniqueIdOfTheDisplay() {
        val source = CaptureSource(12, null, "HDMI:1:0x1234")
        assertEquals("HDMI:1:0x1234", source.displayUniqueId)
        assertEquals(listOf("display_id=12"), source.serverOptions())
    }
}
