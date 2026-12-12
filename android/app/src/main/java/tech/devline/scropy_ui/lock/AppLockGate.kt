package tech.devline.scropy_ui.lock

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext

/**
 * The gate of the lock.
 *
 * The lock is around the whole app and not a screen of it, because a screen
 * can be popped around, and because the mirror, the share and the external
 * display are separate Activities that a screen of the main one would never
 * cover.
 *
 * Every Activity of the app wraps its own content in this, so the lock is
 * asked for whichever of them is on the screen.
 *
 * The lock that is read is the one that was written last, so a secret that
 * is set in the settings is the secret that opens the app.
 */
@Composable
internal fun AppLockGate(
    content: @Composable () -> Unit,
) {
    val context = LocalContext.current
    // The lock, read when the app comes to the screen.
    var lock by remember { mutableStateOf(readLock(context)) }
    // Whether the lock is on and has not been opened.
    var locked by remember { mutableStateOf(lock.isLocked()) }

    // The idle timer: the lock comes back when the app has been left alone.
    LaunchedEffect(locked) {
        if (!locked) {
            lock.touch()
            lock.saveTo(context)
        }
    }

    if (locked) {
        LockScreen(
            kind = lock.kind,
            onSecret = { secret ->
                val answer = lock.matches(secret)
                if (answer.ok) {
                    lock.saveTo(context)
                    locked = false
                } else {
                    // The lock keeps the tries and the wait, so the screen
                    // has to be told about them.
                    locked = true
                }
            },
        )
    } else {
        content()
    }
}

/** Read the lock out of the preferences. */
internal fun readLock(context: Context): AppLockState = AppLockStore.read(context).toLock()
