package tech.devline.scropy_ui

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.app.KeyguardManager
import android.content.Intent
import android.graphics.Path
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.view.Display
import android.view.accessibility.AccessibilityEvent

/** Android dispatches gestures only while the active foreground share holds this session's handle. */
class RemoteInputPlugin : AccessibilityService() {
    private val main = Handler(Looper.getMainLooper())

    companion object {
        @Volatile private var connected: RemoteInputPlugin? = null
        @Volatile private var current: Session? = null
        val available: Boolean get() = connected != null
        @Synchronized fun beginSession(): Session? {
            val service = connected ?: return null
            return Session(service).also { current = it }
        }
        @Synchronized private fun revoke(handle: Session) {
            if (current === handle) current = null
        }
    }

    class Session internal constructor(private val service: RemoteInputPlugin) : AutoCloseable {
        override fun close() = revoke(this)
        private fun dispatch(action: () -> Unit) {
            if (current !== this) return
            service.main.post {
                if (current === this && connected === service &&
                    service.getSystemService(PowerManager::class.java).isInteractive &&
                    !service.getSystemService(KeyguardManager::class.java).isKeyguardLocked) action()
            }
        }
        fun navigation(action: String) {
            val key = when (action) {
                "back" -> GLOBAL_ACTION_BACK
                "home" -> GLOBAL_ACTION_HOME
                "recents" -> GLOBAL_ACTION_RECENTS
                else -> return
            }
            dispatch { service.performGlobalAction(key) }
        }
        fun tap(x: Float, y: Float) = swipe(x, y, x, y, 70L)
        fun swipe(x: Float, y: Float, endX: Float, endY: Float, ms: Long) {
            if (listOf(x, y, endX, endY).any { !it.isFinite() || it !in 0f..1f } || ms !in 1L..3000L) return
            dispatch {
                val screen = service.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY) ?: return@dispatch
                val size = Point()
                @Suppress("DEPRECATION")
                screen.getRealSize(size)
                if (size.x <= 1 || size.y <= 1) return@dispatch
                val path = Path().apply {
                    moveTo(x * (size.x - 1), y * (size.y - 1))
                    if (x != endX || y != endY) lineTo(endX * (size.x - 1), endY * (size.y - 1))
                }
                service.dispatchGesture(GestureDescription.Builder()
                    .addStroke(GestureDescription.StrokeDescription(path, 0L, ms)).build(), null, null)
            }
        }
    }

    override fun onServiceConnected() { super.onServiceConnected(); connected = this }
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {}
    override fun onInterrupt() { current?.close() }
    override fun onUnbind(intent: Intent?): Boolean { disconnect(); return super.onUnbind(intent) }
    override fun onDestroy() { disconnect(); super.onDestroy() }
    private fun disconnect() { if (connected === this) { connected = null; current?.close() } }
}
