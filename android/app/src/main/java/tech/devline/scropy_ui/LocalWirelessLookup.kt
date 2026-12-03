package tech.devline.scropy_ui

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.sync.Mutex
import java.net.InetAddress
import kotlin.coroutines.resume

internal const val QUERY_TLS_ENDPOINT = "com.omnicast.mobile.QUERY_TLS_ENDPOINT"
private val serialName = Regex("[A-Za-z0-9]{1,128}")
private val serviceName = Regex("adb-[A-Za-z0-9_.-]+-[A-Za-z0-9]+")
private val discoveryLock = Mutex()
private const val TLS_TYPE = "_adb-tls-connect._tcp"

internal fun validLookupSerial(serial: String?) = serial != null && serial.matches(serialName) &&
    !serial.equals("unknown", true) && !serial.equals("null", true)

private fun eligibleService(name: String, serial: String?): Boolean {
    if (name.length > 255 || !serviceName.matches(name)) return false
    return serial == null || (validLookupSerial(serial) && name.startsWith("adb-$serial-") &&
        name.removePrefix("adb-$serial-").all { it in 'A'..'Z' || it in 'a'..'z' || it in '0'..'9' })
}

private fun wifiAddresses(context: Context): Set<InetAddress> {
    val cm = context.getSystemService(ConnectivityManager::class.java)
    @Suppress("DEPRECATION")
    return cm.allNetworks.filter { cm.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true }
        .flatMap { cm.getLinkProperties(it)?.linkAddresses.orEmpty() }.map { it.address }
        .filterNot { it.isAnyLocalAddress || it.isLoopbackAddress || it.isLinkLocalAddress || it.isMulticastAddress }.toSet()
}

@Suppress("DEPRECATION")
private suspend fun resolveLocal(nsd: NsdManager, candidate: NsdServiceInfo): NsdServiceInfo? =
    suspendCancellableCoroutine { continuation ->
        val resolver = object : NsdManager.ResolveListener {
            override fun onResolveFailed(service: NsdServiceInfo, code: Int) { continuation.resume(null) }
            override fun onServiceResolved(service: NsdServiceInfo) { continuation.resume(service) }
        }
        if (Build.VERSION.SDK_INT >= 34) continuation.invokeOnCancellation {
            runCatching { nsd.stopServiceResolution(resolver) }
        }
        try { nsd.resolveService(candidate, resolver) }
        catch (_: RuntimeException) { continuation.resume(null) }
    }

/** One bounded DNS-SD request for the current phone's TLS connect service. */
@Suppress("DEPRECATION")
internal suspend fun localWirelessEndpoint(context: Context, serial: String? = null): DiscoveredDevice? {
    if (Build.VERSION.SDK_INT < 30 || (serial != null && !validLookupSerial(serial))) return null
    if (!discoveryLock.tryLock()) return null
    try {
        val addresses = wifiAddresses(context)
        if (addresses.isEmpty()) return null
        val nsd = context.getSystemService(NsdManager::class.java)
        val found = Channel<NsdServiceInfo>(16)
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(serviceType: String) = Unit
            override fun onDiscoveryStopped(serviceType: String) { found.close() }
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) { found.close() }
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) { found.close() }
            override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
            override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                if (serviceInfo.serviceType.trim('.') == TLS_TYPE && eligibleService(serviceInfo.serviceName, serial)) {
                    found.trySend(serviceInfo)
                }
            }
        }
        return try {
            nsd.discoverServices(TLS_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
            withTimeoutOrNull(3600L) {
                val seen = mutableSetOf<String>()
                for (candidate in found) {
                    if (!seen.add(candidate.serviceName)) continue
                    val result = resolveLocal(nsd, candidate) ?: continue
                    if (result.serviceName != candidate.serviceName || result.port !in 1..65535 || result.port == 5555) continue
                    val hosts = if (Build.VERSION.SDK_INT >= 34) result.hostAddresses else listOfNotNull(result.host)
                    val host = hosts.filter { it in addresses }.minByOrNull { it.address.size } ?: continue
                    val address = host.hostAddress?.substringBefore('%') ?: continue
                    return@withTimeoutOrNull DiscoveredDevice(result.serviceName, address, result.port)
                }
                null
            }
        } finally {
            found.close()
            runCatching { nsd.stopServiceDiscovery(listener) }
        }
    } catch (e: CancellationException) {
        throw e
    } catch (_: RuntimeException) {
        return null
    } finally { discoveryLock.unlock() }
}

/** Shell-only ordered broadcast; returns a public advertisement and never starts ADB. */
class WirelessEndpointReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != QUERY_TLS_ENDPOINT || !isOrderedBroadcast) return
        val serial = intent.getStringExtra("serial")
        if (!validLookupSerial(serial)) return
        val pending = goAsync()
        CoroutineScope(Dispatchers.Default).launch {
            try {
                localWirelessEndpoint(context.applicationContext, serial)?.let {
                    pending.setResult(1, "${it.name} ${it.host} ${it.port}", null)
                }
            } finally { pending.finish() }
        }
    }
}

@Composable
internal fun LocalWirelessLookup() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<DiscoveredDevice?>(null) }
    var checked by remember { mutableStateOf(false) }
    Column {
        OutlinedButton(enabled = !busy, onClick = {
            busy = true
            scope.launch {
                try {
                    result = localWirelessEndpoint(context)
                    checked = true
                } finally { busy = false }
            }
        }) { Text(if (busy) "Checking Wi-Fi…" else "Find wireless debugging address") }
        result?.let { endpoint ->
            val address = if (':' in endpoint.host) "[${endpoint.host}]" else endpoint.host
            SelectionContainer { Text("Connect address  $address:${endpoint.port}\nWireless GUID  ${endpoint.name}") }
        } ?: if (checked && !busy) {
            Text("No local TLS service was found. Open Wireless debugging to see Android’s current connect address.")
        } else Unit
    }
}
