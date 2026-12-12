package tech.devline.scropy_ui

import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Bundle
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup.LayoutParams
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.lifecycleScope
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.io.IOException
import tech.devline.scropy_ui.adb.AdbConnection
import tech.devline.scropy_ui.keymap.KeyboardModel
import tech.devline.scropy_ui.keymap.KeyboardModel.Described
import tech.devline.scropy_ui.keymap.VirtualKeyboard
import tech.devline.scropy_ui.lock.AppLockGate
import tech.devline.scropy_ui.scrcpy.AudioPlayer
import tech.devline.scropy_ui.scrcpy.ControlSender
import tech.devline.scropy_ui.scrcpy.ScrcpySession
import tech.devline.scropy_ui.scrcpy.VideoDecoder
import tech.devline.scropy_ui.ui.theme.ScropyTheme

class StreamActivity : ComponentActivity() {

    companion object {
        const val EXTRA_HOST = "host"
        const val EXTRA_PORT = "port"
        const val EXTRA_USB_DEVICE = "usb_device"
    }

    // ─── Session state ────────────────────────────────────────────────────────
    private var adbConn by mutableStateOf<AdbConnection?>(null)
    private var session:     ScrcpySession? = null
    private var videoDecoder: VideoDecoder? = null
    private var audioPlayer:  AudioPlayer?  = null
    private var controlSender: ControlSender? = null
    private var decodeJob: Job? = null
    private var audioJob:  Job? = null
    private var connecting: Job? = null
    private val snapshot = StreamSnapshot(this)
    private var source by mutableStateOf<CaptureSource?>(null)
    private var appsOpen by mutableStateOf(false)
    private var videoAspect by mutableFloatStateOf(0f)
    private var pickerOpen by mutableStateOf(false)
    // Whether the on-screen keyboard is open, and whether it is the dial pad.
    private var keyboardOpen by mutableStateOf(false)
    private var dialOpen by mutableStateOf(false)
    // Remembered connection params so we can offer Retry on failure
    private var pendingHost: String? = null
    private var pendingPort: Int = 5555
    private var pendingUsbDevice: UsbDevice? = null

    @Volatile private var surface: Surface? = null

    // ─── UI state ─────────────────────────────────────────────────────────────
    private var statusText  = mutableStateOf("Connecting…")
    private var errorText   = mutableStateOf<String?>(null)
    private var isConnected = mutableStateOf(false)
    // Whether the remote device's physical screen is currently powered on.
    private var screenOn    = mutableStateOf(true)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        snapshot.restore(savedInstanceState?.getString("pendingSnapshot"))

        // Go fully immersive — hide status bar and navigation bar
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }

        // Determine connection mode: USB or TCP
        val usbDevice: UsbDevice? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(EXTRA_USB_DEVICE, UsbDevice::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent.getParcelableExtra(EXTRA_USB_DEVICE)
        }

        val host = intent.getStringExtra(EXTRA_HOST)
        val port = intent.getIntExtra(EXTRA_PORT, 5555)

        if (usbDevice == null && host == null) { finish(); return }

        requestedOrientation = android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
        if (savedInstanceState?.containsKey("displayId") == true) {
            val size = DesktopSize.entries.find { it.name == savedInstanceState.getString("desktopSize") }
            // The unique id of the display travels with the selection, so
            // that a monitor which comes back with a different id is not
            // mistaken for the one that was chosen.
            source = CaptureSource(savedInstanceState.getInt("displayId"), size,
                savedInstanceState.getString("displayUniqueId").orEmpty())
        }
        pendingHost = host
        pendingPort = port
        pendingUsbDevice = usbDevice

        setContent {
            ScropyTheme {
                // The lock is around the whole app, so the mirror is covered
                // by it as well.
                AppLockGate {
                val connection = adbConn
                val autoWireless = remember { MobilePreferences.read(this@StreamActivity).autoWireless }
                var wirelessOpen by remember { mutableStateOf(false) }
                var wirelessRequest by remember(connection) { mutableIntStateOf(0) }
                var wirelessRefresh by remember(connection) { mutableIntStateOf(0) }
                val wireless = rememberUsbWireless(if (usbDevice != null) connection else null, autoWireless,
                    wirelessRequest, wirelessRefresh)
                val showWireless: (() -> Unit)? = if (wireless == null) null else ({ wirelessOpen = true })
                StreamScreen(
                    statusText  = statusText.value,
                    errorText   = errorText.value,
                    isConnected = isConnected.value,
                    screenOn    = screenOn.value,
                    videoAspect = videoAspect,
                    onDisplays = { pickerOpen = true },
                    onWireless = showWireless,
                    onNavigate = { key ->
                        val sender = controlSender
                        lifecycleScope.launch(Dispatchers.IO) { sender?.pressKey(key) }
                    },
                    onSnapshot = { snapshot.capture(surface, controlSender?.deviceWidth ?: 0, controlSender?.deviceHeight ?: 0) },
                    onRotate = {
                        val sender = controlSender
                        lifecycleScope.launch(Dispatchers.IO) { sender?.sendRotateDevice() }
                    },
                    hasDisplayConnection = adbConn != null,
                    choosing = source == null && adbConn != null,
                    sourceLabel = source?.label.orEmpty(),
                    keyboardOpen = keyboardOpen,
                    onDesktopApps = if (source?.desktop != null) ({ appsOpen = true }) else null,
                    onToggleScreen = {
                        val newOn = !screenOn.value
                        screenOn.value = newOn
                        controlSender?.sendDisplayPower(newOn)
                    },
                    onSurfaceReady      = { s ->
                        surface = s
                        if (isConnected.value) {
                            if (decodeJob?.isActive == true) {
                                videoDecoder?.restartCodec(s)
                                controlSender?.sendResetVideo()
                            } else startDecoder(s)
                        } else {
                            if (errorText.value == null) connectDisplay()
                        }
                    },
                    onSurfaceDestroyed  = { surface = null },
                    onTouchEvent        = { ev, w, h -> controlSender?.sendTouchEvent(ev, w, h) },
                    onScrollEvent       = { ev, w, h -> controlSender?.sendScrollEvent(ev, w, h) },
                    onDisconnect        = { disconnectAll(); finish() },
                    onRetry             = { retryConnection() },
                    keyboardType        = if (dialOpen) KeyboardModel.Type.DIAL else KeyboardModel.Type.TEXT,
                    onKeyboardKey      = { key ->
                        // The key is sent to the device being mirrored, so the
                        // typing goes into the app that is on screen.
                        val sender = controlSender
                        val meta = KeyboardModel.metaState(key.modifiers)
                        lifecycleScope.launch(Dispatchers.IO) { sender?.pressKey(key.android, meta) }
                    },
                    onKeyboardToggle   = { dial ->
                        dialOpen = dial
                        keyboardOpen = true
                    },
                    onKeyboardClose    = {
                        keyboardOpen = false
                        dialOpen = false
                    },
                )
                if (wirelessOpen && connection != null && wireless != null) {
                    UsbWirelessDialog(connection, wireless, request = { wirelessRequest++ },
                        refresh = { wirelessRefresh++ }, onClose = { wirelessOpen = false })
                } else if (pickerOpen && connection != null) {
                    RemoteDisplaysDialog(connection, source, onSelect = { next ->
                        pickerOpen = false
                        if (next != source || !isConnected.value) {
                            stopPlayback()
                            source = next
                            errorText.value = null
                            connectDisplay()
                        }
                    }, onClose = { pickerOpen = false }, wireless = wireless, onWireless = { wirelessOpen = true })
                }
                if (appsOpen && connection != null && isConnected.value) {
                    DesktopAppsDialog(connection, onLaunch = { name ->
                        appsOpen = false
                        val sender = controlSender
                        lifecycleScope.launch(Dispatchers.IO) { sender?.launchApp(name) }
                    }, onClose = { appsOpen = false })
                }
                }
            }
        }
    }

    // ─── Connection lifecycle ─────────────────────────────────────────────────

    private fun connectDisplay() {
        if (surface == null || connecting?.isActive == true) return
        connecting = lifecycleScope.launch {
            try {
                val connection = adbConn ?: run {
                    val usb = pendingUsbDevice
                    statusText.value = if (usb == null) "Connecting to $pendingHost:$pendingPort…" else "Connecting via USB…"
                    if (usb != null) AdbConnection.connectUsb(this@StreamActivity, usb, getSystemService(USB_SERVICE) as UsbManager)
                    else AdbConnection.connectTcp(this@StreamActivity, requireNotNull(pendingHost), pendingPort)
                }.also { adbConn = it }

                val target = source
                if (target == null) {
                    statusText.value = "Choose a screen to stream"
                    pickerOpen = true
                    return@launch
                }
                // A wired display is matched on its id and its unique id, so
                // that a monitor which has been unplugged and plugged in
                // again is not mistaken for the one that was chosen. When
                // the match fails, the picker is opened instead of the
                // capture falling back to the phone's own screen.
                if (target.desktop == null && target.displayId > 0) {
                    val displays = try { discoverDisplays(connection) } catch (e: IOException) { emptyList() }
                    if (selectedExternalDisplay(displays, target) == null) {
                        statusText.value = "That display is not connected any more"
                        errorText.value = "The chosen display is not connected. Attach it and pick it again."
                        pickerOpen = true
                        return@launch
                    }
                }
                statusText.value = "Opening ${target.label}…"
                val preferences = MobilePreferences.read(this@StreamActivity)
                val stream = ScrcpySession.start(
                    this@StreamActivity, connection, enableAudio = preferences.audio,
                    maxSize = preferences.maxSize, maxFps = preferences.maxFps, videoBitRate = preferences.bitRate, source = target,
                )
                session = stream
                val info = stream.deviceInfo
                val sender = ControlSender(stream.controlStream)
                controlSender = sender
                sender.deviceWidth = info.width
                sender.deviceHeight = info.height
                videoAspect = info.width.toFloat() / info.height.coerceAtLeast(1)
                val decoder = VideoDecoder(stream.videoStream, info.videoCodec, info.width, info.height) { w, h ->
                    sender.deviceWidth = w
                    sender.deviceHeight = h
                    runOnUiThread { if (session === stream) videoAspect = w.toFloat() / h }
                }
                videoDecoder = decoder
                statusText.value = "Streaming ${info.name}"
                isConnected.value = true
                surface?.let(::startDecoder)
                if (target.desktop != null) appsOpen = true
                if (stream.audioStream != null && info.audioCodec > 1) {
                    val player = AudioPlayer(stream.audioStream, info.audioCodec)
                    audioPlayer = player
                    audioJob = lifecycleScope.launch(Dispatchers.IO) { player.start() }
                }
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.e("StreamActivity", "Display connection failed", e)
                stopPlayback()
                errorText.value = e.message ?: "Display connection failed"
                statusText.value = "Failed"
            }
        }
    }

    private fun startDecoder(readySurface: Surface) {
        val stream = session ?: return
        val decoder = videoDecoder ?: return
        decodeJob = lifecycleScope.launch {
            try { decoder.start(readySurface) }
            catch (e: kotlinx.coroutines.CancellationException) { throw e }
            catch (e: Exception) { android.util.Log.e("StreamActivity", "Display decoding failed", e) }
            if (session === stream) {
                stopPlayback()
                errorText.value = "${source?.label ?: "Display"} stopped streaming. Reconnect or choose another display."
            }
        }
    }

    private fun stopPlayback() {
        appsOpen = false
        isConnected.value = false
        session?.close()
        session = null
        decodeJob?.cancel()
        audioJob?.cancel()
        videoDecoder?.stop()
        audioPlayer?.stop()
        videoDecoder = null
        audioPlayer = null
        controlSender = null
    }

    private fun disconnectAll() {
        connecting?.cancel()
        stopPlayback()
        adbConn?.close()
        adbConn = null
    }

    private fun retryConnection() {
        disconnectAll()
        errorText.value = null
        connectDisplay()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString("pendingSnapshot", snapshot.pendingName)
        source?.let {
            outState.putInt("displayId", it.displayId)
            outState.putString("desktopSize", it.desktop?.name)
            outState.putString("displayUniqueId", it.displayUniqueId)
        }
        super.onSaveInstanceState(outState)
    }

    override fun onPause() {
        super.onPause()
        // Release the video codec before the surface is destroyed by the system
        videoDecoder?.releaseCodec()
        audioPlayer?.pauseAudio()
    }

    override fun onResume() {
        super.onResume()
        // Audio resumes here; video codec restarts in onSurfaceReady
        audioPlayer?.resumeAudio()
    }

    override fun onDestroy() {
        super.onDestroy()
        disconnectAll()
    }
}

// ─── Composable UI ─────────────────────────────────────────────────────────────

@Composable
private fun StreamScreen(
    statusText: String,
    errorText: String?,
    isConnected: Boolean,
    screenOn: Boolean,
    videoAspect: Float,
    hasDisplayConnection: Boolean,
    choosing: Boolean,
    sourceLabel: String,
    keyboardOpen: Boolean,
    onDesktopApps: (() -> Unit)?,
    onDisplays: () -> Unit,
    onWireless: (() -> Unit)?,
    onNavigate: (Int) -> Unit,
    onRotate: () -> Unit,
    onSnapshot: () -> Unit,
    onToggleScreen: () -> Unit,
    onSurfaceReady:     (Surface) -> Unit,
    onSurfaceDestroyed: () -> Unit,
    onTouchEvent:  (MotionEvent, Int, Int) -> Unit,
    onScrollEvent: (MotionEvent, Int, Int) -> Unit,
    onDisconnect: () -> Unit,
    onRetry: () -> Unit,
    keyboardType: KeyboardModel.Type,
    onKeyboardKey: (Described) -> Unit,
    onKeyboardToggle: (Boolean) -> Unit,
    onKeyboardClose: () -> Unit,
) {
    Box(Modifier.fillMaxSize()) {

        // ── SurfaceView for video output ────────────────────────────────────
        AndroidView(
            modifier = Modifier.align(Alignment.Center).then(
                if (videoAspect > 0f) Modifier.aspectRatio(videoAspect) else Modifier.fillMaxSize()
            ),
            factory  = { ctx ->
                SurfaceView(ctx).apply {
                    layoutParams = FrameLayout.LayoutParams(
                        LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)

                    holder.addCallback(object : SurfaceHolder.Callback {
                        override fun surfaceCreated(h: SurfaceHolder) =
                            onSurfaceReady(h.surface)
                        override fun surfaceChanged(h: SurfaceHolder, f: Int, w: Int, ht: Int) = Unit
                        override fun surfaceDestroyed(h: SurfaceHolder) =
                            onSurfaceDestroyed()
                    })

                    setOnGenericMotionListener { v, ev ->
                        if (ev.action == MotionEvent.ACTION_SCROLL) {
                            onScrollEvent(ev, v.width, v.height)
                            true
                        } else false
                    }
                    setOnTouchListener { v, ev ->
                        when (ev.action) {
                            MotionEvent.ACTION_SCROLL -> onScrollEvent(ev, v.width, v.height)
                            else                     -> onTouchEvent(ev,  v.width, v.height)
                        }
                        true
                    }
                }
            },
        )

        // ── Status / error overlay ──────────────────────────────────────────
        if (!isConnected) {
            Surface(
                modifier = Modifier.fillMaxSize(),
                color    = MaterialTheme.colorScheme.background,
            ) {
                Column(
                    modifier              = Modifier.fillMaxSize().padding(32.dp),
                    verticalArrangement   = Arrangement.Center,
                    horizontalAlignment   = Alignment.CenterHorizontally,
                ) {
                    if (errorText != null) {
                        Text(
                            text  = "Connection failed",
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.error,
                        )
                        Spacer(Modifier.height(12.dp))
                        Text(
                            text  = errorText,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(Modifier.height(24.dp))
                        if (hasDisplayConnection) TextButton(onClick = onDisplays) { Text("Choose display") }
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Button(onClick = onRetry) { Text("Retry") }
                            OutlinedButton(onClick = onDisconnect) { Text("Go Back") }
                        }
                    } else if (choosing) {
                        Button(onClick = onDisplays) { Text("Choose screen") }
                        TextButton(onClick = onDisconnect) { Text("Disconnect") }
                    } else {
                        CircularProgressIndicator()
                        Spacer(Modifier.height(16.dp))
                        Text(text = statusText)
                    }
                }
            }
        }

        // ── Floating, draggable control puck when connected ─────────────────
        if (isConnected) {
            FloatingControls(
                screenOn       = screenOn,
                onDisplays = onDisplays,
                onWireless = onWireless, onNavigate = onNavigate, onRotate = onRotate, onSnapshot = onSnapshot,
                sourceLabel = sourceLabel,
                onDesktopApps = onDesktopApps,
                onToggleScreen = onToggleScreen,
                onDisconnect   = onDisconnect,
                onKeyboard     = onKeyboardToggle,
            )
        }

        // ── The on-screen keyboard ──────────────────────────────────────────
        //
        // It is the last child of the box, so it draws over the picture and
        // over the puck, and it does not resize the picture.
        if (isConnected && keyboardOpen) {
            VirtualKeyboard(
                type = keyboardType,
                onKey = onKeyboardKey,
                onClose = onKeyboardClose,
                modifier = Modifier.align(Alignment.BottomCenter),
            )
        }
    }
}

/**
 * A small floating, draggable control puck overlaid on the stream — like the
 * toolbar in an RDP session. Drag it anywhere (it stays where you drop it, and
 * can't be lost off-screen), tap it to expand quick actions, tap ✕ to collapse.
 */
@Composable
private fun BoxScope.FloatingControls(
    screenOn: Boolean,
    sourceLabel: String,
    onDesktopApps: (() -> Unit)?,
    onDisplays: () -> Unit,
    onWireless: (() -> Unit)?,
    onNavigate: (Int) -> Unit,
    onRotate: () -> Unit,
    onSnapshot: () -> Unit,
    onToggleScreen: () -> Unit,
    onDisconnect: () -> Unit,
    onKeyboard: (Boolean) -> Unit,
) {
    val density = LocalDensity.current
    val config = LocalConfiguration.current
    val screenW = with(density) { config.screenWidthDp.dp.toPx() }
    val screenH = with(density) { config.screenHeightDp.dp.toPx() }
    val puckPx = with(density) { 46.dp.toPx() }
    val marginPx = with(density) { 8.dp.toPx() }


    // Offset from the top-right corner, starting just inside it.
    var offset by remember { mutableStateOf(Offset(-marginPx, marginPx)) }
    var expanded by remember { mutableStateOf(false) }

    fun clampOffset(o: Offset) = Offset(
        o.x.coerceIn(-(screenW - puckPx), 0f),
        o.y.coerceIn(0f, screenH - puckPx),
    )

    LaunchedEffect(screenW, screenH) { offset = clampOffset(offset) }

    // ── The puck. Its container holds nothing but the puck, so its position
    //    depends only on `offset` — opening the menu can never shift it.
    Box(
        modifier = Modifier
            .align(Alignment.TopEnd)
            .offset { IntOffset(offset.x.roundToInt(), offset.y.roundToInt()) }
            .pointerInput(screenW, screenH) {
                detectDragGestures { change, drag ->
                    change.consume()
                    offset = clampOffset(offset + drag)
                }
            },
    ) {
        Surface(
            onClick = { expanded = !expanded },
            shape = CircleShape,
            color = Color.Black.copy(alpha = 0.55f),
            contentColor = Color.White,
            modifier = Modifier.size(46.dp).semantics { contentDescription = "Stream controls" },
        ) {
            Box(contentAlignment = Alignment.Center) {
                Text(if (expanded) "✕" else "☰", style = MaterialTheme.typography.titleMedium)
            }
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            Text(sourceLabel, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                style = MaterialTheme.typography.labelLarge)
            HorizontalDivider()
            Row(Modifier.padding(horizontal = 4.dp)) {
                listOf("Back" to android.view.KeyEvent.KEYCODE_BACK, "Home" to android.view.KeyEvent.KEYCODE_HOME,
                    "Recents" to android.view.KeyEvent.KEYCODE_APP_SWITCH).forEach { (title, key) ->
                    TextButton(onClick = { expanded = false; onNavigate(key) }) { Text(title) }
                }
            }
            HorizontalDivider()
            DropdownMenuItem(text = { Text("Keyboard") }, onClick = { expanded = false; onKeyboard(false) })
            DropdownMenuItem(text = { Text("Dial pad") }, onClick = { expanded = false; onKeyboard(true) })
            HorizontalDivider()
            DropdownMenuItem(text = { Text("Choose screen") }, onClick = { expanded = false; onDisplays() })
            if (onDesktopApps != null) DropdownMenuItem(text = { Text("Open app on desktop") },
                onClick = { expanded = false; onDesktopApps() })
            if (onDesktopApps == null) DropdownMenuItem(text = { Text(if (screenOn) "Turn phone screen off" else "Turn phone screen on") },
                onClick = { expanded = false; onToggleScreen() })
            DropdownMenuItem(text = { Text("Save snapshot") }, onClick = { expanded = false; onSnapshot() })
            DropdownMenuItem(text = { Text("Rotate display") }, onClick = { expanded = false; onRotate() })
            if (onWireless != null) DropdownMenuItem(text = { Text("Wireless connection") }, onClick = { expanded = false; onWireless() })
            DropdownMenuItem(text = { Text("Disconnect") }, onClick = onDisconnect)
        }
    }
}
