package tech.devline.scropy_ui

import org.junit.Assert.*
import org.junit.Test

class ComputerEndpointTest {
    @Test fun endpoints() {
        assertEquals("server.local:3389", computerEndpoint("server.local", "3389"))
        assertEquals("[::1]:5900", computerEndpoint("[::1]", "5900"))
        for (bad in listOf("desk?a=b", "name@host", "bad/host", "")) assertNull(computerEndpoint(bad, "5900"))
        assertNull(computerEndpoint("desk", "65536"))
    }
}
