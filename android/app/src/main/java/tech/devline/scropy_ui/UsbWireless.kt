package tech.devline.scropy_ui

import android.content.Context
import android.net.nsd.NsdManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import tech.devline.scropy_ui.adb.AdbConnection
import java.io.IOException

// Query only public connection metadata. Avoid reading device key stores or pairing secrets.
private val wirelessInfoCommand = """
    echo sdk=$(getprop ro.build.version.sdk)
    echo supported=$(cmd adb is-wifi-supported 2>/dev/null)
    echo enabled=$(settings get global adb_wifi_enabled)
    echo guid=$(getprop persist.adb.wifi.guid)
    echo port=$(getprop service.adb.tls.port)
    echo iface=$(getprop wifi.interface)
    echo hardware=$(getprop ro.serialno)
    cmd wifi status 2>/dev/null | grep -oE 'IP: /?[^, ]+'
    ip -o addr show up scope global
""".trimIndent()

private suspend fun readUsbWireless(adb: AdbConnection) = parseUsbWireless(remoteShellCommand(adb, wirelessInfoCommand))

private suspend fun lookupTlsService(context: Context, adb: AdbConnection, info: UsbWirelessState): UsbWirelessState {
    if (info.enabled != true || info.ips.isEmpty() || (info.port != null && info.guid != null)) return info
    val found = CompletableDeferred<DiscoveredDevice>()
    val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    val listener = try {
        discoverAdbViaBonjour(context) { service ->
            if (matchesTlsService(info, service)) found.complete(service)
        }
    } catch (_: RuntimeException) { null }
    val nearby = if (listener == null) null else try {
        withTimeoutOrNull(2600) { found.await() }
    } finally { runCatching { nsd.stopServiceDiscovery(listener) } }
    val serial = info.hardwareSerial
    val service = nearby ?: if (validLookupSerial(serial)) {
        // The authorized USB target can hear its own Wi-Fi advertisement even on a different subnet.
        try {
            val output = remoteShellCommand(adb, "am broadcast --receiver-foreground -a $QUERY_TLS_ENDPOINT " +
                "-n com.omnicast.mobile/tech.devline.scropy_ui.WirelessEndpointReceiver --es serial $serial")
            endpointFromBroadcast(output)?.takeIf { matchesTlsService(info, it) }
        } catch (_: IOException) { null }
    } else null
    return if (service == null) info else info.copy(advertisedName = service.name, matchingHost = service.host, port = service.port)
}

@Composable
internal fun rememberUsbWireless(adb: AdbConnection?, automatic: Boolean, request: Int, refresh: Int): UsbWirelessState? {
    val context = LocalContext.current
    var info by remember(adb) { mutableStateOf(UsbWirelessState(loading = true)) }
    var lastRequest by remember(adb) { mutableIntStateOf(-1) }
    LaunchedEffect(adb, request, refresh) {
        if (adb == null) return@LaunchedEffect
        info = info.copy(loading = true)
        val attempt = lastRequest != request && (automatic || request > 0)
        lastRequest = request
        try {
            var current = readUsbWireless(adb)
            var note: String? = null
            if (attempt && current.supported == true && current.enabled == false) {
                val output = remoteShellCommand(adb, "settings put global adb_wifi_enabled 1").trim()
                note = if (output.isEmpty()) "Request sent. Approve the Wi-Fi network prompt on the target if Android shows it."
                    else "Android did not accept the request. Open wireless debugging on the target."
                delay(550)
                current = readUsbWireless(adb)
            }
            info = current.copy(loading = true, message = note)
            info = lookupTlsService(context, adb, current).copy(message = note)
        } catch (e: IOException) {
            info = UsbWirelessState(message = e.message ?: "Could not read the USB target.")
        }
    }
    return if (adb == null) null else info
}

@Composable
internal fun UsbWirelessDialog(adb: AdbConnection, state: UsbWirelessState, request: () -> Unit, refresh: () -> Unit, onClose: () -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var feedback by remember { mutableStateOf("") }
    var opening by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Target wireless debugging") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(state.summary, style = MaterialTheme.typography.titleMedium)
                SelectionContainer {
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text("Wi-Fi IPs  " + state.ips.joinToString().ifEmpty { "Unavailable" })
                        Text("TLS connect port  " + (state.port?.toString() ?: "Unavailable"))
                        Text("Wireless GUID  " + (state.guid ?: state.advertisedName ?: "Unavailable"))
                    }
                }
                state.endpoint?.let { endpoint ->
                    TextButton(onClick = {
                        val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Wireless debugging address", endpoint))
                        feedback = "Connect address copied."
                    }) { Text("Copy connect address") }
                }
                Text("Join the same Wi-Fi network. On the target, open Wireless debugging → Pair device with pairing code. Enter that code and its pairing port in OmniCast’s Wi-Fi connection screen. The connect port is used after pairing.")
                if (state.supported == false) Text("Secure wireless debugging needs a supported Android 11 or later target.")
                state.message?.let { Text(it) }
                if (feedback.isNotEmpty()) Text(feedback)
                if (state.supported == true && state.enabled == false) {
                    OutlinedButton(onClick = request, enabled = !state.loading) { Text("Request wireless debugging") }
                }
                OutlinedButton(enabled = !opening, onClick = {
                    opening = true
                    scope.launch {
                        try {
                            val result = remoteShellCommand(adb, "am start -a android.settings.APPLICATION_DEVELOPMENT_SETTINGS")
                            feedback = if (result.contains("Error", true) || result.contains("Exception"))
                                "Open Developer options on the target phone."
                            else "On the target phone, tap Wireless debugging."
                        } catch (e: IOException) { feedback = e.message ?: "Could not open Developer options." }
                        finally { opening = false }
                    }
                }) { Text("Open target Developer options") }
            }
        },
        confirmButton = { TextButton(onClick = refresh, enabled = !state.loading) { Text("Refresh") } },
        dismissButton = { TextButton(onClick = onClose) { Text("Close") } },
    )
}
