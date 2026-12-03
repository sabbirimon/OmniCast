package tech.devline.scropy_ui

data class DiscoveredDevice(val name: String, val host: String, val port: Int)

internal data class UsbWirelessState(
    val supported: Boolean? = null,
    val enabled: Boolean? = null,
    val guid: String? = null,
    val hardwareSerial: String? = null,
    val ips: List<String> = emptyList(),
    val port: Int? = null,
    val advertisedName: String? = null,
    val matchingHost: String? = null,
    val message: String? = null,
    val loading: Boolean = false,
) {
    val summary: String get() = when {
        loading -> "Checking…"
        supported == false -> "Unavailable"
        enabled == false -> "Off"
        enabled == true && port != null && ips.isNotEmpty() -> "Available"
        enabled == true && ips.isEmpty() -> "Waiting for Wi-Fi"
        enabled == true -> "Waiting for TLS port"
        else -> "Unknown"
    }
    val endpoint: String? get() {
        val host = matchingHost ?: ips.firstOrNull() ?: return null
        if (port == null || enabled != true) return null
        return if (':' in host) "[$host]:$port" else "$host:$port"
    }
}

private val addressLine = Regex("""^\d+:\s+([^\s@:]+)(?:@[^\s]+)?\s+inet6?\s+([^/\s]+)/""")
private val idPattern = Regex("""[A-Za-z0-9_.:-]{1,255}""")
private fun validId(value: String) = idPattern.matches(value) &&
    !value.equals("unknown", true) && !value.equals("null", true)

// Only numeric literals, so normalizing an IPv6 spelling cannot trigger DNS.
private fun wifiAddress(value: String): String? {
    val literal = value.substringBefore('%')
    if (!literal.matches(Regex("""[a-fA-F0-9:.]+""")) || (!literal.contains(':') &&
            !literal.matches(Regex("""(?:\d{1,3}\.){3}\d{1,3}""")))) return null
    val parsed = try { java.net.InetAddress.getByName(literal) } catch (_: java.net.UnknownHostException) { return null }
    return parsed.hostAddress?.takeUnless { parsed.isAnyLocalAddress || parsed.isLoopbackAddress || parsed.isLinkLocalAddress || parsed.isMulticastAddress }
}

private fun tlsPort(port: Int) = port in 1..65535 && port != 5555

internal fun parseUsbWireless(text: String): UsbWirelessState {
    val fields = text.lineSequence().filter { it.substringBefore('=') in setOf("sdk","supported","enabled","guid","port","iface","hardware") }
        .associate { it.substringBefore('=') to it.substringAfter('=').trim() }
    val sdk = fields["sdk"]?.toIntOrNull()
    val supported = when {
        sdk != null && sdk < 30 -> false
        fields["supported"] == "true" -> true
        fields["supported"] == "false" -> false
        else -> null
    }
    val wifiIps = text.lineSequence().map { it.trim() }.filter { it.startsWith("IP:") }
        .mapNotNull { wifiAddress(it.substringAfter(':').trim().removePrefix("/")) }.toSet()
    val ips = text.lineSequence().filterNot { it.contains(Regex("""\b(tentative|dadfailed|deprecated)\b""")) }
        .mapNotNull { addressLine.find(it.trim()) }.filter {
        val iface = it.groupValues[1]
        iface == fields["iface"] || iface.matches(Regex("""(?:wlan|wifi|swlan|wl)\d+""")) || wifiAddress(it.groupValues[2]) in wifiIps
    }.mapNotNull { wifiAddress(it.groupValues[2]) }.distinct().sortedBy { ':' in it }.toList()
    val enabled = when (fields["enabled"]) {
        "1" -> true
        "0" -> false
        "null" -> if (supported == true) false else null
        else -> null
    }
    return UsbWirelessState(
        supported = supported, enabled = enabled, ips = ips,
        guid = fields["guid"]?.takeIf(::validId),
        hardwareSerial = fields["hardware"]?.takeIf(::validId),
        port = fields["port"]?.toIntOrNull()?.takeIf { enabled == true && tlsPort(it) },
    )
}

internal fun matchesTlsService(info: UsbWirelessState, service: DiscoveredDevice): Boolean {
    if (wifiAddress(service.host) !in info.ips || !tlsPort(service.port) || (info.port != null && service.port != info.port)) return false
    info.guid?.let { return it == service.name }
    val serial = info.hardwareSerial ?: return false
    val prefix = "adb-$serial-"
    return service.name.startsWith(prefix) && service.name.removePrefix(prefix).matches(Regex("[A-Za-z0-9]+"))
}

internal fun endpointFromBroadcast(output: String): DiscoveredDevice? {
    val result = Regex("""(?m)^Broadcast completed: result=1, data="([A-Za-z0-9_.-]{1,255}) ([A-Fa-f0-9:.]+) (\d{1,5})"\s*$""")
        .find(output.trim()) ?: return null
    val address = wifiAddress(result.groupValues[2]) ?: return null
    val port = result.groupValues[3].toIntOrNull()?.takeIf(::tlsPort) ?: return null
    return DiscoveredDevice(result.groupValues[1], address, port)
}
