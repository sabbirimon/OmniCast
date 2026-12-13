package tech.devline.scropy_ui

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import tech.devline.scropy_ui.lock.AppLock
import tech.devline.scropy_ui.lock.AppLockStore
import tech.devline.scropy_ui.lock.LockScreen
import tech.devline.scropy_ui.lock.saveTo
import tech.devline.scropy_ui.lock.toLock

internal data class MobilePreferences(
    val autoWireless: Boolean = true,
    val maxSize: Int = 0,
    val maxFps: Int = 30,
    val bitRate: Int = 4_000_000,
    val audio: Boolean = true,
    val shareLongEdge: Int = 960,
    val shareFps: Int = 6,
    val shareJpegQuality: Int = 65,
) {
    companion object {
        private fun store(context: Context) = context.getSharedPreferences("mobile_settings", Context.MODE_PRIVATE)
        fun read(context: Context): MobilePreferences = with(store(context)) {
            MobilePreferences(getBoolean("autoWireless", true), getInt("maxSize", 0), getInt("maxFps", 30),
                getInt("bitRate", 4_000_000), getBoolean("audio", true), getInt("shareLongEdge", 960), getInt("shareFps", 6),
                getInt("shareJpegQuality", 65).coerceIn(45, 80))
        }
        fun setAutoWireless(context: Context, enabled: Boolean) =
            store(context).edit().putBoolean("autoWireless", enabled).apply()
    }
    fun save(context: Context) = store(context).edit().putBoolean("autoWireless", autoWireless)
        .putInt("maxSize", maxSize).putInt("maxFps", maxFps).putInt("bitRate", bitRate).putBoolean("audio", audio)
        .putInt("shareLongEdge", shareLongEdge).putInt("shareFps", shareFps)
        .putInt("shareJpegQuality", shareJpegQuality).apply()
}

@Composable
internal fun MobileSettings(context: Context, onClose: () -> Unit) {
    var config by remember { mutableStateOf(MobilePreferences.read(context)) }
    fun update(next: MobilePreferences) { next.save(context); config = next }
    Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Settings", style = MaterialTheme.typography.headlineMedium, modifier = Modifier.weight(1f))
            TextButton(onClick = onClose) { Text("Done") }
        }
        Text("USB connections", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)
        SettingSwitch("Set up wireless debugging", "Request secure Wi-Fi debugging on the phone you connect over USB.",
            config.autoWireless) { update(config.copy(autoWireless = it)) }
        HorizontalDivider()
        Text("Stream quality", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)
        Text("Applies to the next Android control session.", style = MaterialTheme.typography.bodySmall)
        SettingChoice("Resolution limit", config.maxSize, listOf(0 to "Original", 720 to "720 px", 1080 to "1080 px", 1440 to "1440 px")) { update(config.copy(maxSize = it)) }
        SettingChoice("Frame rate", config.maxFps, listOf(15, 30, 60).map { it to "$it fps" }) { update(config.copy(maxFps = it)) }
        SettingChoice("Video bitrate", config.bitRate, listOf(2, 4, 8, 16).map { it * 1_000_000 to "$it Mbps" }) { update(config.copy(bitRate = it)) }
        SettingSwitch("Play device audio", "Stream audio when the connected phone and app allow it.", config.audio) { update(config.copy(audio = it)) }
        HorizontalDivider()
        Text("Share with Studio", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)
        SettingChoice("Shared image size", config.shareLongEdge, listOf(640, 960, 1280).map { it to "$it px" }) { update(config.copy(shareLongEdge = it)) }
        SettingChoice("Sharing frame rate", config.shareFps, listOf(3, 6, 10).map { it to "$it fps" }) { update(config.copy(shareFps = it)) }
        SettingChoice("Picture detail", config.shareJpegQuality, listOf(45 to "Data saver", 65 to "Balanced", 80 to "High detail")) {
            update(config.copy(shareJpegQuality = it))
        }
        OutlinedButton(onClick = {
            context.startActivity(android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }, modifier = Modifier.fillMaxWidth()) { Text("Manage remote input plugin") }
        Text("Enable OmniCast Remote Input in Android Accessibility settings. A supported full-screen share also needs your permission for control each time.", style = MaterialTheme.typography.bodySmall)
        HorizontalDivider()
        AppLockSettings(context)
    }
}

/**
 * The app lock's own settings.
 *
 * The lock is off until a secret is chosen, so the switch is really "is
 * there a secret yet". Turning it on asks for the secret, and turning it
 * off asks for the secret again — a lock that could be opened by asking
 * for the settings would be no lock at all.
 */
@Composable
private fun AppLockSettings(context: Context) {
    var lock by remember { mutableStateOf(AppLockStore.read(context).toLock()) }
    var pendingKind by remember { mutableStateOf(AppLock.Kind.PIN) }
    var askKind by remember { mutableStateOf(false) }
    var askSecret by remember { mutableStateOf(false) }
    var clearing by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf("") }

    Text("App lock", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium)
    Text("The companion mirrors another phone and can tap and type on it, so it is worth locking.", style = MaterialTheme.typography.bodySmall)

    if (askKind) {
        AlertDialog(
            onDismissRequest = { askKind = false },
            title = { Text("Choose the kind of lock") },
            text = {
                Column {
                    AppLock.Kind.entries.forEach { kind ->
                        TextButton(onClick = {
                            askKind = false
                            askSecret = true
                            // The kind is only remembered once the secret is
                            // accepted, so a cancelled dialog changes nothing.
                            pendingKind = kind
                        }, modifier = Modifier.fillMaxWidth()) { Text(kind.label) }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { askKind = false }) { Text("Cancel") } },
        )
    }

    if (askSecret) {
        AlertDialog(
            onDismissRequest = { askSecret = false; problem = "" },
            title = { Text(if (pendingKind == AppLock.Kind.PATTERN) "Draw a pattern" else "Enter a PIN") },
            text = {
                Column {
                    Text(
                        if (pendingKind == AppLock.Kind.PATTERN)
                            "Draw a shape on the grid. It has to touch at least ${AppLock.PATTERN_MINIMUM} dots."
                        else "Four to eight digits. It cannot be the same digit over and over.",
                        style = MaterialTheme.typography.bodySmall,
                    )
                    LockScreen(kind = pendingKind, compact = true, onSecret = { secret ->
                        val answer = lock.setSecret(secret, pendingKind)
                        if (answer.isEmpty()) {
                            lock.saveTo(context)
                            askSecret = false
                            problem = ""
                            lock = AppLockStore.read(context).toLock()
                        } else {
                            problem = answer
                        }
                    })
                    if (problem.isNotEmpty()) Text(problem, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = { TextButton(onClick = { askSecret = false; problem = "" }) { Text("Cancel") } },
        )
    }

    if (clearing) {
        AlertDialog(
            onDismissRequest = { clearing = false },
            title = { Text("Turn the lock off") },
            text = {
                Column {
                    Text("Enter the current secret to turn the lock off.", style = MaterialTheme.typography.bodySmall)
                    LockScreen(kind = lock.kind, compact = true, onSecret = { secret ->
                        val answer = lock.clearSecret(secret)
                        if (answer.isEmpty()) {
                            lock.saveTo(context)
                            clearing = false
                            problem = ""
                            lock = AppLockStore.read(context).toLock()
                        } else {
                            problem = answer
                        }
                    })
                    if (problem.isNotEmpty()) Text(problem, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                }
            },
            confirmButton = { TextButton(onClick = { clearing = false; problem = "" }) { Text("Cancel") } },
        )
    }

    val hasSecret = lock.toStore().stored() != null
    if (hasSecret) {
        SettingSwitch("Lock the app", "Asks for the secret before the companion can be used.", true) {
            clearing = true
        }
        SettingChoice("Kind of lock", lock.kind.ordinal,
            AppLock.Kind.entries.mapIndexed { index, kind -> index to kind.label }) { index ->
            // The kind is the shape of the secret, so changing it means
            // giving a new secret of the new shape. The old one stops
            // working at once, and the new one is asked for here.
            pendingKind = AppLock.Kind.entries[index]
            askSecret = true
        }
        SettingChoice("When it asks", lock.mode.ordinal,
            AppLock.Mode.entries.mapIndexed { index, mode -> index to mode.label }) { index ->
            lock.setMode(AppLock.Mode.entries[index], lock.idleMinutes)
            lock.saveTo(context)
            lock = AppLockStore.read(context).toLock()
        }
        if (lock.mode == AppLock.Mode.IDLE) {
            SettingChoice("After", lock.idleMinutes,
                AppLock.IDLE_MINUTES.map { it to "$it minute${if (it == 1) "" else "s"}" }) { minutes ->
                lock.setMode(AppLock.Mode.IDLE, minutes)
                lock.saveTo(context)
                lock = AppLockStore.read(context).toLock()
            }
        }
        OutlinedButton(onClick = {
            pendingKind = lock.kind
            askSecret = true
        }, modifier = Modifier.fillMaxWidth()) { Text("Change the secret") }
    } else {
        SettingSwitch("Lock the app", "Asks for a PIN or a pattern before the companion can be used.", false) {
            askKind = true
        }
    }
}

@Composable
internal fun SettingSwitch(title: String, detail: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked, onChange)
    }
}

@Composable
internal fun SettingChoice(title: String, current: Int, choices: List<Pair<Int, String>>, select: (Int) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
            Text(title, Modifier.weight(1f))
            Text(choices.firstOrNull { it.first == current }?.second.orEmpty())
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            choices.forEach { (value, label) -> DropdownMenuItem(text = { Text(label) }, onClick = { select(value); open = false }) }
        }
    }
}
