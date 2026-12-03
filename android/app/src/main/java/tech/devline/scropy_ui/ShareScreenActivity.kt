package tech.devline.scropy_ui

import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle
import android.os.Build
import android.provider.Settings
import android.content.pm.PackageManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import tech.devline.scropy_ui.ui.theme.ScropyTheme

class ShareScreenModel : ViewModel() {
    var link by mutableStateOf("")
    var allowInput by mutableStateOf(false)
    var pendingInput = false
    var pendingLink by mutableStateOf<String?>(null)
    var feedback by mutableStateOf("")
}

class ShareScreenActivity : ComponentActivity() {
    private val model by lazy { ViewModelProvider(this)[ShareScreenModel::class.java] }
    private var inputAvailable by mutableStateOf(false)
    override fun onResume() {
        super.onResume()
        inputAvailable = Build.VERSION.SDK_INT < 34 && RemoteInputPlugin.available
        if (!inputAvailable) model.allowInput = false
    }
    private fun askForScreen() {
        val manager = getSystemService(MediaProjectionManager::class.java)
        consent.launch(manager.createScreenCaptureIntent())
    }
    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) { askForScreen() }
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val link = model.pendingLink
        model.pendingLink = null
        model.allowInput = false
        if (result.resultCode != Activity.RESULT_OK || result.data == null || link == null) {
            model.feedback = "Sharing was canceled. You can start a new session at any time."
        } else {
            model.feedback = ""
            startForegroundService(Intent(this, ShareScreenService::class.java)
                .putExtra("pairing", link).putExtra("allowInput", model.pendingInput).putExtra("consent", result.data))
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            ScropyTheme {
                Surface(Modifier.fillMaxSize()) {
                    Column(Modifier.systemBarsPadding().verticalScroll(rememberScrollState()).padding(22.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Text("Share this screen", style = MaterialTheme.typography.headlineMedium)
                        Text("In Studio, open Group control → Receive phone screen and create a pairing link. Connect both devices to the same local network.")
                        val status by ShareScreenService.status.collectAsState()
                        if (!status.active) {
                            OutlinedTextField(value = model.link, onValueChange = { model.link = it.take(513) },
                                label = { Text("Studio pairing link") }, singleLine = true,
                                visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                            if (inputAvailable) {
                                Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                                    Text("Allow remote input for this share", modifier = Modifier.weight(1f))
                                    Switch(checked = model.allowInput, onCheckedChange = { model.allowInput = it },
                                        enabled = model.pendingLink == null)
                                }
                            } else if (Build.VERSION.SDK_INT >= 34) {
                                Text("Screen sharing on Android 14 or later is view-only. For remote input, connect with authorized USB or wireless debugging.")
                            } else {
                                TextButton(onClick = { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }) {
                                    Text("Set up optional remote input")
                                }
                            }
                            Button(enabled = model.link.isNotBlank() && model.pendingLink == null, onClick = {
                                val link = model.link.trim()
                                val target = runCatching { StudioPairing.parse(link) }.getOrNull()
                                if (target == null) {
                                    model.feedback = "Paste the full pairing link created by Studio."
                                } else {
                                    model.pendingInput = model.allowInput && inputAvailable && target.supportsInput
                                    model.pendingLink = link
                                    model.link = ""
                                    model.feedback = ""
                                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                                        notifications.launch(android.Manifest.permission.POST_NOTIFICATIONS)
                                    else askForScreen()
                                }
                            }) { Text("Choose screen to share") }
                        } else {
                            Button(onClick = { stopService(Intent(this@ShareScreenActivity, ShareScreenService::class.java)) }) {
                                Text("Stop sharing")
                            }
                        }
                        Text(model.feedback.ifEmpty { status.message })
                        TextButton(onClick = { finish() }) { Text("Back") }
                    }
                }
            }
        }
    }
}
