package tech.devline.scropy_ui

import android.app.ActivityOptions
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import tech.devline.scropy_ui.lock.AppLockGate
import tech.devline.scropy_ui.ui.theme.ScropyTheme

/**
 * The companion's own screen, shown on an external display.
 *
 * The external display is a second view of the companion, not a second
 * copy of the mirrored picture. The phone keeps the picker and the
 * control, because the phone is where the person holds it; the monitor
 * becomes the place where the companion's own screens are read.
 *
 * This is a real Activity on the display rather than a `Presentation`,
 * because a Presentation is a window inside the Activity that made it
 * and can only hold what that Activity draws. A real Activity on the
 * display gets its own lifecycle, its own Compose tree and its own
 * input.
 *
 * The Activity is not exported. It is launched by the companion itself,
 * with the id of the display it should appear on.
 */
class ExternalDisplayHostActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ExternalDisplayHost.attach(this)
        setContent {
            ScropyTheme {
                // The lock is around the whole app and not a screen of it, so
                // the display cannot show the companion to someone who has
                // not given the secret.
                AppLockGate {
                    Surface(Modifier.fillMaxSize()) {
                        HostScreen()
                    }
                }
            }
        }
    }

    override fun onDestroy() {
        ExternalDisplayHost.detach(this)
        super.onDestroy()
    }

    @Composable
    private fun HostHeader(onSettings: () -> Unit) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("OmniCast", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.weight(1f))
            TextButton(onClick = onSettings) { Text("Settings") }
        }
    }

    /**
     * The screens the companion offers on the display.
     *
     * They are the same screens the phone shows, so the monitor is a
     * second view of the companion rather than a dead panel. The choice
     * of what to show is made here, because the monitor is being looked
     * at.
     */
    @Composable
    private fun HostScreen() {
        var screen by remember { mutableStateOf("devices") }
        // The settings screen brings its own header and fills the screen,
        // so it stands alone rather than sitting under the host's own.
        if (screen == "settings") {
            MobileSettings(LocalContext.current, onClose = { screen = "devices" })
            return
        }
        Column(Modifier.fillMaxSize()) {
            HostHeader(onSettings = { screen = "settings" })
            HostDeviceList()
        }
    }

    /**
     * The list of devices, without the parts that need a touch on the
     * phone.
     *
     * Starting a mirror is the phone's job, because the mirror needs the
     * USB permission dialog and the surface that the video is drawn on.
     */
    @Composable
    private fun HostDeviceList() {
        val context = LocalContext.current
        val prefs = remember { context.getSharedPreferences("scropy_prefs", Context.MODE_PRIVATE) }
        val devices = remember { loadDevices(prefs) }
        if (devices.isEmpty()) {
            Card {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("No saved devices", style = MaterialTheme.typography.titleMedium)
                    Text("Connect a phone over USB or Wi-Fi on the handset, and it will appear here.")
                }
            }
        } else {
            LazyColumn(Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(devices, key = { it.id }) { device ->
                    OutlinedButton(onClick = {}, modifier = Modifier.fillMaxWidth()) {
                        Text("${device.name} · ${device.model ?: "Android"}")
                    }
                }
            }
        }
    }
}

/**
 * Launch the companion's screen on an external display.
 *
 * The display is named by its id, and the Activity is told which display
 * it is on by Android itself.
 *
 * @return whether Android accepted the launch
 */
internal fun launchOnExternalDisplay(context: Context, displayId: Int): Boolean {
    val intent = Intent(context, ExternalDisplayHostActivity::class.java)
    val options = ActivityOptions.makeBasic().setLaunchDisplayId(displayId)
    return try {
        context.startActivity(intent, options.toBundle())
        true
    } catch (_: Exception) {
        false
    }
}

/**
 * The host Activity that is currently on an external display.
 *
 * There is only ever one, because the phone has one companion and the
 * display is a second view of it. The reference is held so that the
 * phone can close the display's window when the person stops it.
 */
internal object ExternalDisplayHost {
    private var activity: ExternalDisplayHostActivity? = null

    /** Remember the Activity, so that it can be closed later. */
    fun attach(host: ExternalDisplayHostActivity) { activity = host }

    /** Forget the Activity when it goes away. */
    fun detach(host: ExternalDisplayHostActivity) { if (activity === host) activity = null }

    /** Close the window on the external display, if there is one. */
    fun close() {
        val host = activity ?: return
        host.runOnUiThread { host.finish() }
        activity = null
    }
}
