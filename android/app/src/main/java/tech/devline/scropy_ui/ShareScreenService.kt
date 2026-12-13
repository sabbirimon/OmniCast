package tech.devline.scropy_ui

import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.*
import android.util.DisplayMetrics
import android.view.Display
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONObject
import java.io.*
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.SSLSocket
import kotlin.math.roundToInt

internal data class ShareStatus(val active: Boolean, val message: String)

class ShareScreenService : Service() {
    companion object {
        internal val status = MutableStateFlow(ShareStatus(false, "Android will ask what you want to share."))
        private const val CHANNEL = "screen_sharing"
        private const val STOP = "com.omnicast.mobile.STOP_SCREEN_SHARE"
    }

    private val main = Handler(Looper.getMainLooper())
    private val thread = HandlerThread("Screen share")
    private lateinit var worker: Handler
    private lateinit var prefs: MobilePreferences
    private val stopped = AtomicBoolean(false)
    private var started = false
    @Volatile private var socket: SSLSocket? = null
    private var projection: MediaProjection? = null
    private var display: VirtualDisplay? = null
    private var reader: ImageReader? = null
    private var bitmap: Bitmap? = null
    private var pixels: ByteBuffer? = null
    private lateinit var output: DataOutputStream
    private var width = 0
    private var height = 0
    private var sourceWidth = 0
    private var sourceHeight = 0
    private var previousFrame: ByteArray? = null
    private var frameTime = 0L
    private var usefulFrame = false
    private var inputAnnounced = false
    private var sendInputState = false
    private var command: ((JSONObject) -> Unit)? = null
    @Volatile private var inputSession: RemoteInputPlugin.Session? = null

    override fun onBind(intent: Intent?) = null

    override fun onCreate() {
        super.onCreate()
        thread.start()
        worker = Handler(thread.looper)
        prefs = MobilePreferences.read(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null || intent.action == STOP) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (started) return START_NOT_STICKY
        started = true
        try {
            val pairing = StudioPairing.parse(intent.getStringExtra("pairing").orEmpty())
            val consent = requireNotNull(intent.getParcelableExtra<Intent>("consent"))
            val controlled = Build.VERSION.SDK_INT < 34 && intent.getBooleanExtra("allowInput", false) && pairing.supportsInput
            status.value = ShareStatus(true, "Connecting to Studio at ${pairing.host}…")
            val notification = notification(pairing.host)
            if (Build.VERSION.SDK_INT >= 29) startForeground(101, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            else startForeground(101, notification)
            val grant = requireNotNull(getSystemService(MediaProjectionManager::class.java)
                .getMediaProjection(Activity.RESULT_OK, consent))
            projection = grant
            grant.registerCallback(callback, worker)
            worker.post { connect(pairing, grant, controlled) }
        } catch (_: Exception) { end("Android could not start screen sharing. Request a new session.") }
        return START_NOT_STICKY
    }

    private fun notification(host: String): Notification {
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CHANNEL, "Screen sharing", NotificationManager.IMPORTANCE_LOW))
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val stop = PendingIntent.getService(this, 0, Intent(this, ShareScreenService::class.java).setAction(STOP), flags)
        val open = PendingIntent.getActivity(this, 1, Intent(this, ShareScreenActivity::class.java), flags)
        return Notification.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.ic_menu_share)
            .setContentTitle("OmniCast is sharing your screen").setContentText("Studio · $host")
            .setContentIntent(open).setOngoing(true).addAction(android.R.drawable.ic_media_pause, "Stop sharing", stop).build()
    }

    private val callback = object : MediaProjection.Callback() {
        override fun onStop() = end("Screen sharing ended.")
        override fun onCapturedContentResize(w: Int, h: Int) {
            if (display != null && !stopped.get()) try { resize(w, h) } catch (_: Exception) { end("Could not resize the shared screen.") }
        }
    }
    private val rotation = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(id: Int) = Unit
        override fun onDisplayRemoved(id: Int) = Unit
        override fun onDisplayChanged(id: Int) {
            if (Build.VERSION.SDK_INT < 34 && id == Display.DEFAULT_DISPLAY && display != null && !stopped.get()) {
                try { metrics().also { resize(it.widthPixels, it.heightPixels) } }
                catch (_: Exception) { end("The display changed. Start a new share.") }
            }
        }
    }

    private fun metrics(): DisplayMetrics = DisplayMetrics().also {
        getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY).getRealMetrics(it)
    }

    private fun connect(pairing: StudioPairing, grant: MediaProjection, controlled: Boolean) {
        try {
            val connection = pairing.socket()
            socket = connection
            if (stopped.get()) { connection.close(); return }
            pairing.authenticate(connection)
            if (stopped.get()) return
            output = DataOutputStream(BufferedOutputStream(connection.outputStream))
            sendInputState = pairing.supportsInput
            if (controlled && RemoteInputPlugin.available) {
                val session = RemoteInputPlugin.beginSession()
                if (session != null) {
                    inputSession = session
                    if (stopped.get()) { session.close(); return }
                    command = { json ->
                        val action = json.getString("action")
                        if (action in listOf("back", "home", "recents")) session.navigation(action)
                        else if (json.optInt("width") == width && json.optInt("height") == height) {
                            fun unit(key: String) = json.getDouble(key).also { require(it in 0.0..1.0) }.toFloat()
                            val x = unit("x"); val y = unit("y")
                            when (action) {
                                "tap" -> session.tap(x, y)
                                "longPress" -> session.swipe(x, y, x, y, json.getLong("durationMs").coerceIn(500, 2000))
                                "swipe" -> session.swipe(x, y, unit("endX"), unit("endY"), json.getLong("durationMs").coerceIn(50, 2000))
                            }
                        }
                        Unit
                    }
                }
            }
            if (sendInputState) announce(false)
            val size = metrics()
            resize(size.widthPixels, size.heightPixels)
            display = grant.createVirtualDisplay("OmniCast screen share", width, height, size.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, reader!!.surface, null, worker)
            requireNotNull(display)
            getSystemService(DisplayManager::class.java).registerDisplayListener(rotation, worker)
            status.value = ShareStatus(true, "Sharing video with Studio at ${pairing.host}.")
            Thread({ receive(connection) }, "Studio session").start()
            worker.postDelayed(keepAlive, 10000)
        } catch (_: Exception) {
            end("Could not connect to Studio. Check the local network and create a fresh pairing link.")
        }
    }

    private fun resize(w: Int, h: Int) {
        if (w <= 0 || h <= 0 || (w == sourceWidth && h == sourceHeight)) return
        sourceWidth = w
        sourceHeight = h
        val scale = minOf(1f, prefs.shareLongEdge.coerceIn(640, 1280).toFloat() / maxOf(w, h))
        width = (w * scale).roundToInt().coerceAtLeast(1)
        height = (h * scale).roundToInt().coerceAtLeast(1)
        val next = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        val old = reader
        reader = next
        display?.resize(width, height, metrics().densityDpi)
        display?.surface = next.surface
        old?.close()
        bitmap?.recycle()
        bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        pixels = ByteBuffer.allocateDirect(width * height * 4)
        previousFrame = null
        usefulFrame = false
        if (inputAnnounced) announce(false)
        next.setOnImageAvailableListener({ current ->
            if (stopped.get() || current !== reader) return@setOnImageAvailableListener
            try {
                current.acquireLatestImage()?.use { image ->
                    val now = SystemClock.elapsedRealtime()
                    if (now - frameTime < 1000 / prefs.shareFps.coerceIn(1, 10)) return@use
                    val plane = image.planes[0]
                    require(plane.pixelStride == 4)
                    val buffer = plane.buffer
                    val frame = bitmap!!
                    if (plane.rowStride == width * 4) {
                        frame.copyPixelsFromBuffer(buffer)
                    } else {
                        val packed = pixels!!
                        packed.clear()
                        for (row in 0 until height) {
                            val start = row * plane.rowStride
                            buffer.limit(start + width * 4)
                            buffer.position(start)
                            packed.put(buffer)
                        }
                        packed.flip()
                        frame.copyPixelsFromBuffer(packed)
                    }
                    val encoded = ByteArrayOutputStream()
                    if (!frame.compress(Bitmap.CompressFormat.JPEG, prefs.shareJpegQuality, encoded)) return@use
                    val bytes = encoded.toByteArray()
                    writeFrame(bytes)
                    frameTime = now
                    previousFrame = bytes
                    if (sendInputState && command != null) {
                        usefulFrame = listOf(1, 2, 3).any { x -> listOf(1, 2, 3).any { y ->
                            val rgb = frame.getPixel(width * x / 4, height * y / 4)
                            maxOf((rgb shr 16) and 255, (rgb shr 8) and 255, rgb and 255) > 24
                        } }
                        val enabled = inputEligible()
                        if (enabled != inputAnnounced) announce(enabled)
                    }
                }
            } catch (_: Exception) { end("Studio stopped receiving this screen.") }
        }, worker)
    }

    private fun inputEligible(): Boolean {
        if (stopped.get() || !usefulFrame || command == null || !RemoteInputPlugin.available ||
            getSystemService(KeyguardManager::class.java).isDeviceLocked) return false
        val physical = metrics()
        return sourceWidth == physical.widthPixels && sourceHeight == physical.heightPixels
    }

    private fun announce(on: Boolean) {
        val bytes = (if (on) "input-v1:on" else "input-v1:off").toByteArray(Charsets.US_ASCII)
        output.writeInt(bytes.size + 1)
        output.writeByte(0x10)
        output.write(bytes)
        output.flush()
        inputAnnounced = on
    }

    private fun receive(connection: SSLSocket) {
        val queued = AtomicBoolean(false)
        try {
            val input = DataInputStream(connection.inputStream)
            while (!stopped.get()) {
                val size = input.readInt()
                require(size in 2..1024 && input.readUnsignedByte() == 0x11)
                val bytes = ByteArray(size - 1)
                input.readFully(bytes)
                if (command != null && queued.compareAndSet(false, true)) worker.post {
                    try {
                        if (inputAnnounced && inputEligible()) command?.invoke(JSONObject(String(bytes, Charsets.UTF_8)))
                    } catch (_: Exception) { /* reject malformed input */ }
                    finally { queued.set(false) }
                }
            }
        } catch (_: Exception) { end("Studio closed this share.") }
    }

    private fun writeFrame(bytes: ByteArray) {
        require(bytes.size in 1..2 * 1024 * 1024)
        output.writeInt(bytes.size)
        output.write(bytes)
        output.flush()
    }

    private val keepAlive = object : Runnable {
        override fun run() {
            if (stopped.get()) return
            try {
                if (SystemClock.elapsedRealtime() - frameTime >= 10000) previousFrame?.let(::writeFrame)
                worker.postDelayed(this, 10000)
            } catch (_: Exception) { end("Studio closed this share.") }
        }
    }
    private fun end(message: String) {
        if (!stopped.compareAndSet(false, true)) return
        inputSession?.close()
        main.post {
            status.value = ShareStatus(false, message)
            stopSelf()
        }
    }
    override fun onDestroy() {
        stopped.set(true)
        inputSession?.close()
        if (status.value.active) status.value = ShareStatus(false, "Screen sharing stopped.")
        // Closing the socket also releases a writer stalled on a slow receiver.
        val conn = socket
        if (conn != null) Thread({ runCatching { conn.close() } }, "Close Studio connection").start()
        projection?.unregisterCallback(callback)
        projection?.stop()
        worker.post {
            getSystemService(DisplayManager::class.java).unregisterDisplayListener(rotation)
            display?.release()
            reader?.close()
            bitmap?.recycle()
            previousFrame = null
            thread.quitSafely()
        }
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }
}
