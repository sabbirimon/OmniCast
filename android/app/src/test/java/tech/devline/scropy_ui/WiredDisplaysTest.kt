package tech.devline.scropy_ui

import org.junit.Assert.assertEquals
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
}
