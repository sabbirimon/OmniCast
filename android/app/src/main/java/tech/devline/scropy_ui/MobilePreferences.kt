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

internal data class MobilePreferences(
    val autoWireless: Boolean = true,
    val maxSize: Int = 0,
    val maxFps: Int = 30,
    val bitRate: Int = 4_000_000,
    val audio: Boolean = true,
    val shareLongEdge: Int = 960,
    val shareFps: Int = 6,
) {
    companion object {
        private fun store(context: Context) = context.getSharedPreferences("mobile_settings", Context.MODE_PRIVATE)
        fun read(context: Context): MobilePreferences = with(store(context)) {
            MobilePreferences(getBoolean("autoWireless", true), getInt("maxSize", 0), getInt("maxFps", 30),
                getInt("bitRate", 4_000_000), getBoolean("audio", true), getInt("shareLongEdge", 960), getInt("shareFps", 6))
        }
        fun setAutoWireless(context: Context, enabled: Boolean) =
            store(context).edit().putBoolean("autoWireless", enabled).apply()
    }
    fun save(context: Context) = store(context).edit().putBoolean("autoWireless", autoWireless)
        .putInt("maxSize", maxSize).putInt("maxFps", maxFps).putInt("bitRate", bitRate).putBoolean("audio", audio)
        .putInt("shareLongEdge", shareLongEdge).putInt("shareFps", shareFps).apply()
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
        OutlinedButton(onClick = {
            context.startActivity(android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }, modifier = Modifier.fillMaxWidth()) { Text("Manage remote input plugin") }
        Text("Enable OmniCast Remote Input in Android Accessibility settings. A supported full-screen share also needs your permission for control each time.", style = MaterialTheme.typography.bodySmall)

    }
}

@Composable
private fun SettingSwitch(title: String, detail: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Switch(checked, onChange)
    }
}

@Composable
private fun SettingChoice(title: String, current: Int, choices: List<Pair<Int, String>>, select: (Int) -> Unit) {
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
