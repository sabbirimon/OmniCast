package tech.devline.scropy_ui

import android.app.Presentation
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.hardware.display.DisplayManager
import android.os.Bundle
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import tech.devline.scropy_ui.ui.theme.ScropyTheme

/** The control window stays on the handset. Android owns USB-C link negotiation. */
class ExternalDisplayActivity : ComponentActivity(), DisplayManager.DisplayListener {
    private val manager by lazy { getSystemService(DisplayManager::class.java) }
    private var outputs by mutableStateOf(emptyList<Display>())
    private var activeId by mutableStateOf<Int?>(null)
    private var message by mutableStateOf("")
    private var pattern: Presentation? = null
    private var requestedId: Int? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestedId = if (savedInstanceState == null) targetFrom(intent)
            else savedInstanceState.getInt("active", -1).takeIf { it > 0 }
        setContent {
            ScropyTheme {
                Surface(Modifier.fillMaxSize()) {
                    Column(Modifier.safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text("External display", style = MaterialTheme.typography.headlineSmall)
                        if (outputs.isEmpty()) {
                            Card {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("No presentation display connected", style = MaterialTheme.typography.titleMedium)
                                    Text("For wired video, connect this phone to a monitor or HDMI capture card through a compatible USB-C video adapter.")
                                }
                            }
                            Text("Using a USB data cable?", style = MaterialTheme.typography.titleMedium)
                            Text("On the controlling computer or phone, open the display picker. Choose the phone screen to mirror it, or create a separate display for apps.")
                        } else {
                            Text("Choose where to show the companion. The phone keeps the picker and the control, and the display becomes a second view.")
                            for (output in outputs) {
                                val mode = output.mode
                                OutlinedButton(onClick = { startHost(output.displayId) },
                                    modifier = Modifier.fillMaxWidth(), enabled = activeId != output.displayId) {
                                    Text("${output.name} · ${mode.physicalWidth} × ${mode.physicalHeight}")
                                }
                            }
                            HorizontalDivider()
                            Text("Colour test", style = MaterialTheme.typography.titleMedium)
                            Text("Shows the colour bars on a display, for checking that the cable and the monitor work.")
                            for (output in outputs) {
                                OutlinedButton(onClick = { startPattern(output.displayId) },
                                    modifier = Modifier.fillMaxWidth(), enabled = activeId != output.displayId) {
                                    Text("Test on ${output.name}")
                                }
                            }
                        }
                        if (message.isNotEmpty()) Text(message)
                        if (activeId != null) OutlinedButton(onClick = { stopPattern(); message = "Stopped." }) {
                            Text("Stop")
                        }
                        TextButton(onClick = { finish() }) { Text("Done") }
                    }
                }
            }
        }
    }

    private fun targetFrom(intent: Intent) = intent.getIntExtra("display_id", -1).takeIf { it > 0 }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        requestedId = targetFrom(intent)
        if (requestedId != null) applyRequest()
    }

    override fun onStart() {
        super.onStart()
        manager.registerDisplayListener(this, null)
        refresh()
        applyRequest()
    }

    override fun onSaveInstanceState(state: Bundle) {
        activeId?.let { state.putInt("active", it) }
        super.onSaveInstanceState(state)
    }

    override fun onStop() {
        manager.unregisterDisplayListener(this)
        stopPattern()
        message = ""
        super.onStop()
    }

    private fun applyRequest() {
        val id = requestedId ?: return
        requestedId = null
        startHost(id)
    }

    private fun presentationDisplays() = manager.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION)
        .filter { it.displayId != Display.DEFAULT_DISPLAY && it.isValid }

    private fun refresh() {
        outputs = presentationDisplays()
        if (activeId != null && outputs.none { it.displayId == activeId }) {
            stopPattern()
            message = "The display disconnected."
        }
    }

    override fun onDisplayAdded(displayId: Int) = refresh()
    override fun onDisplayChanged(displayId: Int) = refresh()
    override fun onDisplayRemoved(displayId: Int) = refresh()

    private fun stopPattern() {
        val previous = pattern
        pattern = null
        activeId = null
        previous?.dismiss()
        // The companion's window on the display goes with the picker.
        ExternalDisplayHost.close()
    }

    /**
     * Put the companion's own screen on an external display.
     *
     * A real Activity is launched on the display, so it gets its own
     * lifecycle, its own Compose tree and its own input. The colour test
     * stays as the fallback for the displays that Android will not let an
     * Activity run on, so the screen still answers honestly on a phone
     * that refuses.
     */
    private fun startHost(id: Int) {
        val output = presentationDisplays().find { it.displayId == id }
        if (output == null) {
            message = "Android cannot show anything on the selected display."
            return
        }
        if (id == activeId) return
        stopPattern()
        if (launchOnExternalDisplay(this, id)) {
            activeId = id
            message = "Showing the companion on ${output.name}."
        } else {
            // Android would not let the Activity run there, so the colour
            // bars are the honest answer rather than a blank screen.
            startPattern(id)
            message = "Android would not open the companion on ${output.name}, so the colour test is shown instead."
        }
    }

    private fun startPattern(id: Int) {
        val output = presentationDisplays().find { it.displayId == id }
        if (output == null) {
            message = "Android cannot show a presentation on the selected display."
            return
        }
        if (id == activeId) return
        stopPattern()
        val next = ColorTest(this, output)
        next.setOnDismissListener {
            if (pattern === next) {
                pattern = null
                activeId = null
                message = "The display test ended."
            }
        }
        try {
            next.show()
            pattern = next
            activeId = id
            message = "Showing the test on ${output.name}."
        } catch (_: WindowManager.InvalidDisplayException) {
            message = "Android could not open the selected display. Reconnect it and try again."
        }
    }
}

private class ColorTest(context: Context, display: Display) : Presentation(context, display) {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val layout = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.BLACK)
        }
        val bars = LinearLayout(context)
        for (color in listOf(Color.WHITE, Color.YELLOW, Color.CYAN, Color.GREEN, Color.MAGENTA, Color.RED, Color.BLUE)) {
            bars.addView(View(context).apply { setBackgroundColor(color) }, LinearLayout.LayoutParams(0, -1, 1f))
        }
        layout.addView(bars, LinearLayout.LayoutParams(-1, 0, 4f))
        layout.addView(TextView(context).apply {
            text = "OmniCast · Display ${this@ColorTest.display.displayId}"
            textSize = 24f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
        }, LinearLayout.LayoutParams(-1, 0, 1f))
        setContentView(layout)
    }
}
