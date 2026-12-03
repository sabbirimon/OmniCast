package tech.devline.scropy_ui

import android.graphics.Bitmap
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.Surface
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import kotlin.math.min
import kotlin.math.roundToInt

/** Copy the displayed frame before Android covers the stream with the document picker. */
internal class StreamSnapshot(private val activity: ComponentActivity) {
    private var staged: File? = null
    private var capturing = false
    val pendingName: String? get() = staged?.name
    fun restore(name: String?) {
        if (name != null && name.matches(Regex("omni-frame-[0-9]+\\.png"))) {
            staged = File(activity.cacheDir, name).takeIf { it.isFile }
        }
    }
    private fun notice(message: String) = Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()

    private val save = activity.registerForActivityResult(ActivityResultContracts.CreateDocument("image/png")) { uri ->
        val file = staged ?: return@registerForActivityResult
        staged = null
        if (uri == null) { file.delete(); return@registerForActivityResult }
        activity.lifecycleScope.launch {
            try {
                withContext(Dispatchers.IO) {
                    val target = activity.contentResolver.openOutputStream(uri) ?: throw IOException("Destination unavailable")
                    target.use { output -> file.inputStream().use { it.copyTo(output) } }
                }
                notice("Snapshot saved")
            } catch (_: IOException) { notice("Could not save the snapshot") }
            catch (_: SecurityException) { notice("Permission to save the snapshot was denied") }
            finally { file.delete() }
        }
    }

    fun capture(surface: Surface?, width: Int, height: Int) {
        if (capturing || staged != null) return
        if (surface == null || !surface.isValid || width < 1 || height < 1) {
            notice("Wait for a video frame and try again")
            return
        }
        val scale = min(1.0, 2560.0 / maxOf(width, height))
        val bitmap = Bitmap.createBitmap(maxOf(1, (width * scale).roundToInt()),
            maxOf(1, (height * scale).roundToInt()), Bitmap.Config.ARGB_8888)
        capturing = true
        try {
            PixelCopy.request(surface, bitmap, { result ->
                if (result != PixelCopy.SUCCESS || activity.isDestroyed || activity.isFinishing) {
                    capturing = false
                    bitmap.recycle()
                    if (!activity.isDestroyed) notice("This frame could not be captured")
                } else activity.lifecycleScope.launch {
                    var temporary: File? = null
                    try {
                        val file = File.createTempFile("omni-frame-", ".png", activity.cacheDir)
                        temporary = file
                        withContext(Dispatchers.IO) {
                            file.outputStream().use { if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) throw IOException() }
                        }
                        staged = file
                        save.launch("OmniCast-${System.currentTimeMillis()}.png")
                    } catch (_: IOException) { notice("Could not prepare the snapshot") }
                    catch (_: android.content.ActivityNotFoundException) { staged = null; notice("Document picker unavailable") }
                    finally {
                        capturing = false
                        bitmap.recycle()
                        if (staged != temporary) temporary?.delete()
                    }
                }
            }, Handler(Looper.getMainLooper()))
        } catch (_: IllegalArgumentException) {
            bitmap.recycle()
            capturing = false
            notice("The stream surface is unavailable")
        }
    }
}
