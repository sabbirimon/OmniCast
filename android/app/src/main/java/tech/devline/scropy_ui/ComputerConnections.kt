package tech.devline.scropy_ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import java.net.Inet6Address
import java.net.InetAddress

internal enum class ComputerProtocol(val title: String, val port: Int) { RDP("RDP", 3389), VNC("VNC", 5900) }

internal fun computerEndpoint(hostInput: String, portInput: String): String? {
    val input = hostInput.trim()
    val host = if (input.startsWith("[") && input.endsWith("]")) input.substring(1, input.length - 1) else input
    val port = portInput.toIntOrNull()?.takeIf { it in 1..65535 } ?: return null
    if (host.length !in 1..253) return null
    if (host.contains(':')) {
        if (!host.matches(Regex("[0-9a-fA-F:.]+")) || runCatching { InetAddress.getByName(host) }.getOrNull() !is Inet6Address) return null
        return "[$host]:$port"
    }
    if (host.split('.').any { !it.matches(Regex("[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?")) }) return null
    return "$host:$port"
}

@Composable
internal fun ComputerConnections(context: Context, back: () -> Unit) {
    val prefs = remember { context.getSharedPreferences("computer_connections", Context.MODE_PRIVATE) }
    var protocol by rememberSaveable { mutableStateOf(ComputerProtocol.valueOf(prefs.getString("protocol", "RDP") ?: "RDP")) }
    var host by rememberSaveable(protocol) { mutableStateOf(prefs.getString("host_${protocol.name}", "").orEmpty()) }
    var port by rememberSaveable(protocol) { mutableStateOf(prefs.getInt("port_${protocol.name}", protocol.port).toString()) }
    var status by remember { mutableStateOf("") }
    var missing by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TextButton(onClick = back) { Text("Back") }
        Text("Remote computer", style = MaterialTheme.typography.headlineMedium)
        Text("Open a computer in a compatible remote desktop app installed on this phone.")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ComputerProtocol.entries.forEach { value ->
                FilterChip(selected = protocol == value, onClick = { protocol = value; status = ""; missing = false },
                    label = { Text(value.title) })
            }
        }
        Text(if (protocol == ComputerProtocol.RDP) "Use the address of a computer with Remote Desktop enabled."
            else "Use the address of a Mac with Screen Sharing enabled or a computer running a VNC server.",
            style = MaterialTheme.typography.bodySmall)
        OutlinedTextField(host, { host = it.take(255); status = "" }, Modifier.fillMaxWidth(), singleLine = true,
            label = { Text("Hostname or IP address") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri))
        OutlinedTextField(port, { port = it.filter(Char::isDigit).take(5) }, Modifier.fillMaxWidth(), singleLine = true,
            label = { Text("Port") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
        Button(enabled = host.isNotBlank(), onClick = {
            val endpoint = computerEndpoint(host, port)
            if (endpoint == null) { status = "Enter a valid hostname or IP address and a port from 1 to 65535."; return@Button }
            val uri = Uri.parse(if (protocol == ComputerProtocol.RDP) "rdp://full%20address=s:$endpoint" else "vnc://$endpoint")
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, uri))
                prefs.edit().putString("protocol", protocol.name).putString("host_${protocol.name}", host.trim())
                    .putInt("port_${protocol.name}", port.toInt()).apply()
                status = ""; missing = false
            } catch (_: ActivityNotFoundException) {
                missing = true
                status = if (protocol == ComputerProtocol.RDP) "Install an RDP client such as Windows App to open this connection."
                    else "Install a VNC viewer that handles connection links, such as AVNC."
            }
        }) { Text("Open ${protocol.title} client") }
        if (status.isNotBlank()) Text(status)
        if (missing) TextButton(onClick = {
            val site = if (protocol == ComputerProtocol.RDP) "https://play.google.com/store/apps/details?id=com.microsoft.rdc.androidx"
                else "https://github.com/gujjwal00/avnc"
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(site))) }
        }) { Text(if (protocol == ComputerProtocol.RDP) "Windows App on Google Play" else "AVNC project") }
    }
}
