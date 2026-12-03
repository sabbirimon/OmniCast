package tech.devline.scropy_ui

import org.junit.Assert.*
import org.junit.Test
import tech.devline.scropy_ui.scrcpy.ScrcpyProtocol

class UsbWirelessTest {
    private val wifi = """
        sdk=34
        supported=true
        enabled=1
        guid=adb-test-abcd
        port=39177
        iface=wlan0
        4: rmnet0    inet 10.43.0.1/24 scope global rmnet0
        7: wlan0    inet6 2001:db8::2/64 scope global
        7: wlan0    inet 192.168.1.4/24 scope global wlan0
    """.trimIndent()

    @Test fun distinguishesTlsServiceFromCellularAndPairing() {
        val result = parseUsbWireless(wifi)
        assertEquals(listOf("192.168.1.4", java.net.InetAddress.getByName("2001:db8::2").hostAddress), result.ips)
        assertEquals("192.168.1.4:39177", result.endpoint)
        assertEquals("adb-test-abcd", result.guid)
        assertEquals("[2001:db8::2]:39177", result.copy(matchingHost="2001:db8::2").endpoint)
        assertNull(parseUsbWireless(wifi.replace("enabled=1", "enabled=0")).endpoint)
        assertNull(parseUsbWireless(wifi.replace("39177", "-1")).port)
        assertNull(parseUsbWireless(wifi.replace("39177", "5555")).port)
        assertFalse(parseUsbWireless(wifi.replace("sdk=34", "sdk=29")).supported!!)
    }
    @Test fun acceptsOnlyTlsAdvertisementsBoundToTheUsbIdentity() {
        val usb = parseUsbWireless(wifi).copy(guid = null, hardwareSerial = "12345")
        assertTrue(matchesTlsService(usb, DiscoveredDevice("adb-12345-abcd", "192.168.1.4", 39177)))
        assertFalse(matchesTlsService(usb, DiscoveredDevice("adb-other-abcd", "192.168.1.4", 39177)))
        assertFalse(matchesTlsService(usb, DiscoveredDevice("adb-12345-abcd", "192.168.1.5", 39177)))
        assertFalse(matchesTlsService(usb, DiscoveredDevice("adb-12345-abcd", "192.168.1.4", 39178)))
        assertFalse(parseUsbWireless(wifi.replace("enabled=1", "enabled=null")).enabled!!)
    }
    @Test fun parsesOnlySuccessfulPublicEndpointResults() {
        val result = """Broadcast completed: result=1, data="adb-12345-k9 192.168.1.4 39177" """
        assertEquals(DiscoveredDevice("adb-12345-k9", "192.168.1.4", 39177), endpointFromBroadcast(result))
        assertNull(endpointFromBroadcast(result.replace("result=1", "result=0")))
        assertNull(endpointFromBroadcast(result.replace("39177", "5555")))
        assertNull(endpointFromBroadcast(result.replace("192.168.1.4", "127.0.0.1")))
    }
    @Test fun scrollIncludesAllFourButtonBytes() {
        val packet = ScrcpyProtocol.buildScrollEvent(1, 2, 720, 480, 0f, 1f, 2)
        assertEquals(21, packet.size)
        assertEquals(2, packet.last().toInt())
    }
}
