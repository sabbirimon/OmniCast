package tech.devline.scropy_ui

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withTimeout
import tech.devline.scropy_ui.adb.AdbConnection
import java.io.IOException

/**
 * The sizes of the virtual desktop display.
 *
 * The number after the slash is the density of the display, not a refresh
 * rate: the server parses `new_display` as `<width>x<height>[/<dpi>]`, so
 * the suffix has to stay.
 */
internal enum class DesktopSize(val option: String, val label: String) {
    HD("1280x720/160", "720p"),
    FULL_HD("1920x1080/200", "1080p"),
    QHD("2560x1440/240", "1440p"),
    UHD("3840x2160/320", "2160p"),
}

/**
 * Where the capture comes from.
 *
 * A wired display is remembered by its id *and* its unique id. A display
 * id is not stable across a reconnect: a monitor that was id 12 can be id
 * 14 the next time, and the old selection would then point at the phone.
 * The unique id is the part that does not change.
 */
internal data class CaptureSource(
    val displayId: Int = 0,
    val desktop: DesktopSize? = null,
    val displayUniqueId: String = "",
) {
    init { require(displayId >= 0 && (desktop == null || displayId == 0)) }
    val label: String get() = when {
        desktop != null -> "Desktop · ${desktop.label}"
        displayId > 0 -> "Wired display $displayId"
        else -> "Phone screen"
    }
    fun serverOptions(): List<String> = when {
        desktop != null -> listOf("new_display=${desktop.option}", "vd_destroy_content=false")
        displayId > 0 -> listOf("display_id=$displayId")
        else -> emptyList()
    }
}

/**
 * A wired display, as the phone sees it.
 *
 * The `uniqueId` is what tells one monitor from another. A display id is
 * not stable: a monitor that was id 12 can be id 14 after it is plugged
 * in again, and an old selection would then point at the phone's own
 * screen. The unique id is the part that does not change.
 */
internal data class WiredDisplay(val id: Int, val label: String, val uniqueId: String = "")

private val displayInfo = Regex("""DisplayInfo\{"([^"]*)", displayId (\d+)\b""")
private val physicalType = Regex("""\btype (EXTERNAL|HDMI)\b""")
private val resolution = Regex("""\breal (\d+) x (\d+)\b""")
private val uniqueId = Regex("""\buniqueId "([^"]*)"""")

internal fun wiredDisplays(output: String): List<WiredDisplay> = output.lineSequence().mapNotNull { line ->
    val info = displayInfo.find(line) ?: return@mapNotNull null
    val id = info.groupValues[2].toIntOrNull() ?: return@mapNotNull null
    val fields = line.substring(info.range.last + 1)
    if (id == 0 || !physicalType.containsMatchIn(fields) || fields.contains("state OFF,")) return@mapNotNull null
    val size = resolution.find(fields)
    val suffix = size?.let { " · ${it.groupValues[1]} × ${it.groupValues[2]}" }.orEmpty()
    WiredDisplay(id, info.groupValues[1].ifBlank { "External display $id" } + suffix,
        uniqueId.find(fields)?.groupValues?.get(1).orEmpty())
}.distinctBy { it.id }.toList()

/**
 * The wired display that a capture source points at.
 *
 * The display has to match on its id *and* its unique id, the way the
 * desktop matches it. A monitor that has been unplugged and plugged in
 * again may come back with a different id, and matching on the id alone
 * would then hand the selection to the phone's own screen.
 *
 * @return the display, or nothing when it is gone
 */
internal fun selectedExternalDisplay(displays: List<WiredDisplay>, source: CaptureSource?): WiredDisplay? =
    displays.find { it.id == source?.displayId && it.uniqueId == source?.displayUniqueId }

internal suspend fun remoteShellCommand(adb: AdbConnection, command: String): String {
    try {
        return withTimeout(8000) {
            runInterruptible(Dispatchers.IO) {
                val stream = adb.open("shell:$command")
                try {
                    val result = StringBuilder()
                    val reader = stream.inputStream.bufferedReader()
                    val buffer = CharArray(2048)
                    while (true) {
                        val size = reader.read(buffer)
                        if (size < 0) break
                        if (result.length + size > 512 * 1024) throw IOException("The device response is too large.")
                        result.append(buffer, 0, size)
                    }
                    result.toString()
                } finally { stream.close() }
            }
        }
    } catch (_: TimeoutCancellationException) {
        throw IOException("The phone did not respond. Check the connection and refresh.")
    }
}

internal suspend fun discoverDisplays(adb: AdbConnection): List<WiredDisplay> {
    val current = remoteShellCommand(adb, "cmd display get-displays")
    if (displayInfo.containsMatchIn(current)) return wiredDisplays(current)
    val fallback = remoteShellCommand(adb, "dumpsys display | grep 'mBaseDisplayInfo=DisplayInfo'")
    if (!displayInfo.containsMatchIn(fallback)) throw IOException("Android could not list its displays.")
    return wiredDisplays(fallback)
}

private suspend fun openOutputControls(adb: AdbConnection, selectedId: Int): String {
    val component = "com.omnicast.mobile/tech.devline.scropy_ui.ExternalDisplayActivity"
    val selection = if (selectedId > 0) " --ei display_id $selectedId" else ""
    val output = remoteShellCommand(adb, "am start --display 0 -n $component$selection")
    val error = Regex("""Error|Exception|Permission Denial""", RegexOption.IGNORE_CASE)
    if (!error.containsMatchIn(output)) return "Output controls opened on the target phone."
    val settings = remoteShellCommand(adb, "am start -a android.settings.DISPLAY_SETTINGS")
    if (error.containsMatchIn(settings)) throw IOException("Open Display settings on the target phone.")
    return "Android Display settings opened. Install the OmniCast companion on the target for the output test."
}

@Composable
internal fun RemoteDisplaysDialog(adb: AdbConnection, selected: CaptureSource?, onSelect: (CaptureSource) -> Unit, onClose: () -> Unit, wireless: UsbWirelessState? = null, onWireless: () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    var revision by remember { mutableIntStateOf(0) }
    var devices by remember { mutableStateOf<List<WiredDisplay>?>(null) }
    var sdk by remember { mutableIntStateOf(0) }
    var message by remember { mutableStateOf("") }
    var opening by remember { mutableStateOf(false) }
    var size by remember { mutableStateOf(selected?.desktop ?: DesktopSize.HD) }
    LaunchedEffect(adb, revision) {
        devices = null
        message = ""
        try {
            sdk = remoteShellCommand(adb, "getprop ro.build.version.sdk").trim().toIntOrNull() ?: 0
            devices = discoverDisplays(adb)
        } catch (e: IOException) { message = e.message ?: "Display scan failed." }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Choose a screen") },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                wireless?.let {
                    TextButton(onClick = onWireless) { Text("Wireless setup · " + it.summary) }
                }
                selected?.let { Text("Streaming ${it.label}", style = MaterialTheme.typography.labelLarge) }
                Button(onClick = { onSelect(CaptureSource()) }, modifier = Modifier.fillMaxWidth()) {
                    Text("Mirror phone screen")
                }
                HorizontalDivider()
                Text("Desktop display", style = MaterialTheme.typography.titleMedium)
                val supported = sdk == 0 || sdk >= 29
                Text(if (supported) "Run apps on a separate Android screen over your current connection."
                    else "Creating a desktop needs Android 10 or later on the target.")
                if (supported) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        DesktopSize.entries.forEach { mode ->
                            FilterChip(selected = mode == size, onClick = { size = mode }, label = { Text(mode.label) })
                        }
                    }
                    OutlinedButton(onClick = { onSelect(CaptureSource(desktop = size)) }, modifier = Modifier.fillMaxWidth()) {
                        Text(if (selected?.desktop == size) "Return to desktop" else "Create desktop")
                    }
                }
                HorizontalDivider()
                Text("Wired output", style = MaterialTheme.typography.titleMedium)
                devices?.forEach { display ->
                    OutlinedButton(onClick = {
                        // The unique id travels with the selection, so that a
                        // monitor that comes back with a different id is not
                        // mistaken for the one that was chosen.
                        onSelect(CaptureSource(display.id, null, display.uniqueId))
                    }, modifier = Modifier.fillMaxWidth()) {
                        Text(display.label)
                    }
                }
                if (devices?.isEmpty() == true) Text("To capture a monitor, attach it to the target and refresh. Wireless debugging keeps the USB-C port free.")
                if (devices == null && message.isEmpty()) Text("Checking for a monitor…")
                if (message.isNotEmpty()) Text(message)
                TextButton(enabled = !opening, onClick = {
                    opening = true
                    scope.launch {
                        try { message = openOutputControls(adb, selected?.displayId ?: 0) }
                        catch (e: IOException) { message = e.message ?: "Output controls unavailable." }
                        finally { opening = false }
                    }
                }) { Text("Open target output controls") }
            }
        },
        confirmButton = { TextButton(onClick = { revision++ }) { Text("Refresh") } },
        dismissButton = { TextButton(onClick = onClose) { Text("Close") } },
    )
}

@Composable
internal fun DesktopAppsDialog(adb: AdbConnection, onLaunch: (String) -> Unit, onClose: () -> Unit) {
    var apps by remember { mutableStateOf<List<String>?>(null) }
    var query by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    LaunchedEffect(adb) {
        try {
            val components = remoteShellCommand(adb, "cmd package query-activities --components -a android.intent.action.MAIN -c android.intent.category.LAUNCHER")
            apps = components.lineSequence().map { it.trim().substringBefore('/') }
                .filter { it.matches(Regex("[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+")) && it.length <= 255 }
                .distinct().sorted().toList()
        } catch (e: IOException) { error = e.message ?: "App list unavailable." }
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("Open on desktop") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(query, { query = it }, singleLine = true, label = { Text("Find app by package") })
                val filtered = apps?.filter { it.contains(query, ignoreCase = true) }
                when {
                    error.isNotEmpty() -> Text(error)
                    filtered == null -> Text("Loading apps…")
                    filtered.isEmpty() -> Text("No matching launcher apps.")
                    else -> LazyColumn(Modifier.heightIn(max = 320.dp)) {
                        items(filtered, key = { it }) { name ->
                            TextButton(onClick = { onLaunch(name) }) { Text(name) }
                        }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("Close") } },
    )
}
