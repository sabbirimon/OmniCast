package tech.devline.scropy_ui.lock

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.math.abs

/**
 * The lock screen of the companion.
 *
 * It covers the whole app, so a person who picks up an unlocked phone sees
 * nothing of the app until they give the secret.
 *
 * There are two shapes: a pad of digits for the PIN, and a grid of nine
 * dots for the pattern. The pattern grid uses the same geometry as the
 * desktop's lock screen — the dots sit at a sixth, a half and five sixths of
 * the width and the height — so a pattern drawn on one is the same pattern
 * on the other.
 */
@Composable
internal fun LockScreen(
    kind: AppLock.Kind,
    onSecret: (Any?) -> Unit,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
) {
    Surface(
        modifier = modifier.then(if (compact) Modifier else Modifier.fillMaxSize()),
        color = if (compact) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.background,
    ) {
        Column(
            modifier = Modifier.fillMaxWidth().then(if (compact) Modifier else Modifier.fillMaxSize())
                .padding(if (compact) 0.dp else 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            if (!compact) {
                Text("OmniCast", style = MaterialTheme.typography.headlineMedium)
                Spacer(Modifier.height(8.dp))
                Text(
                    if (kind == AppLock.Kind.PIN) "Enter your PIN" else "Draw your pattern",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(Modifier.height(24.dp))
            }
            if (kind == AppLock.Kind.PIN) PinPad(onSecret) else PatternPad(onSecret)
        }
    }
}

/**
 * The pad of digits.
 *
 * The dots above the pad show how many digits have been typed, so a person
 * can see that the number is going in and how long it is.
 */
@Composable
private fun PinPad(onSecret: (Any?) -> Unit) {
    var typed by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }

    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        // The dots of the PIN.
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            for (index in 0 until 8) {
                Box(
                    modifier = Modifier.size(12.dp).background(
                        if (index < typed.length) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.outlineVariant,
                        CircleShape,
                    ),
                )
            }
        }
        if (message.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(20.dp))
        for (row in listOf(
            listOf("1", "2", "3"),
            listOf("4", "5", "6"),
            listOf("7", "8", "9"),
        )) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                for (digit in row) DigitKey(digit) { typed = typed + digit; message = "" }
            }
            Spacer(Modifier.height(12.dp))
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            // The way out of the pattern, so the person is not trapped.
            Spacer(Modifier.size(72.dp))
            DigitKey("0") { typed = typed + "0"; message = "" }
            DigitKey("⌫") {
                typed = typed.dropLast(1)
                message = ""
            }
        }
        Spacer(Modifier.height(20.dp))
        Surface(
            onClick = {
                if (typed.isEmpty()) {
                    message = "Type the PIN first."
                } else {
                    onSecret(typed)
                    typed = ""
                }
            },
            enabled = typed.isNotEmpty(),
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.primary,
            contentColor = MaterialTheme.colorScheme.onPrimary,
        ) {
            Text("Unlock", modifier = Modifier.padding(horizontal = 40.dp, vertical = 12.dp))
        }
    }
}

/** One key of the pad of digits. */
@Composable
private fun DigitKey(label: String, onClick: () -> Unit) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        contentColor = MaterialTheme.colorScheme.onSurface,
        modifier = Modifier.size(72.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(label, fontSize = 22.sp)
        }
    }
}

/**
 * The grid of nine dots.
 *
 * The dot exactly halfway between two dots is counted when the line passes
 * over it, which is the way a person draws a pattern and the way the
 * desktop's lock screen does it.
 */
@Composable
private fun PatternPad(onSecret: (Any?) -> Unit) {
    var drawn by remember { mutableStateOf<List<Int>>(emptyList()) }
    var message by remember { mutableStateOf("") }
    val density = LocalDensity.current
    val primary = MaterialTheme.colorScheme.primary
    val outline = MaterialTheme.colorScheme.outline

    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        if (message.isNotEmpty()) {
            Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
            Spacer(Modifier.height(12.dp))
        }
        Box(
            modifier = Modifier.fillMaxWidth().aspectRatio(1f).pointerInput(Unit) {
                val places = dotPlaces(size.width.toFloat(), size.height.toFloat())
                detectDragGestures(
                    onDragStart = { offset ->
                        val index = dotAt(places, offset)
                        drawn = if (index == null) emptyList() else listOf(index)
                    },
                    onDrag = { change, _ ->
                        change.consume()
                        val index = dotAt(places, change.position)
                        if (index != null && !drawn.contains(index)) {
                            val skipped = skippedDot(places, drawn.last(), index)
                            val next = drawn.toMutableList()
                            if (skipped != null && !next.contains(skipped)) next.add(skipped)
                            next.add(index)
                            drawn = next
                        }
                    },
                    onDragEnd = {
                        if (drawn.size < AppLock.PATTERN_MINIMUM) {
                            message = "The pattern must touch at least four dots."
                            drawn = emptyList()
                        } else {
                            onSecret(drawn)
                            drawn = emptyList()
                        }
                    },
                )
            },
        ) {
            // The lines of the pattern, and the dots.
            Canvas(modifier = Modifier.fillMaxSize()) {
                val places = dotPlaces(size.width, size.height)
                for (index in 0 until drawn.size - 1) {
                    drawLine(
                        color = primary,
                        start = Offset(places[drawn[index]].x, places[drawn[index]].y),
                        end = Offset(places[drawn[index + 1]].x, places[drawn[index + 1]].y),
                        strokeWidth = 6f * density.density,
                    )
                }
                for (index in 0 until 9) {
                    val touched = drawn.contains(index)
                    drawCircle(
                        color = if (touched) primary else outline,
                        radius = if (touched) 14f * density.density else 10f * density.density,
                        center = Offset(places[index].x, places[index].y),
                    )
                }
            }
        }
        Spacer(Modifier.height(16.dp))
        Text("Draw at least four dots", style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

/**
 * The place of each of the nine dots.
 *
 * The grid is three by three, and the places are a share of the size of the
 * pad, so the pattern is the same at any size.
 */
private fun dotPlaces(width: Float, height: Float): List<Offset> {
    val xs = listOf(width / 6f, width / 2f, width * 5f / 6f)
    val ys = listOf(height / 6f, height / 2f, height * 5f / 6f)
    val places = mutableListOf<Offset>()
    for (y in ys) for (x in xs) places.add(Offset(x, y))
    return places
}

/** The dot that a touch at this place falls on, or nothing when it falls between them. */
private fun dotAt(places: List<Offset>, offset: Offset): Int? {
    val radius = places.minOf { 100f } // the touch is near a dot when it is near one
    var best: Int? = null
    var bestDistance = Float.MAX_VALUE
    for (index in places.indices) {
        val distance = abs(places[index].x - offset.x) + abs(places[index].y - offset.y)
        if (distance < bestDistance) {
            bestDistance = distance
            best = index
        }
    }
    val limit = 80f
    return if (bestDistance <= limit) best else null
}

/**
 * The dot exactly halfway between two dots.
 *
 * The nine dots are in a three by three grid, so the dot in the middle of a
 * line is found by the place of the two dots.
 */
private fun skippedDot(places: List<Offset>, from: Int, to: Int): Int? {
    val a = places[from]
    val b = places[to]
    for (index in places.indices) {
        if (index == from || index == to) continue
        val c = places[index]
        // The dot has to be exactly halfway between the two.
        val onLine = abs((a.x + b.x) / 2f - c.x) < 0.001f && abs((a.y + b.y) / 2f - c.y) < 0.001f
        if (onLine) return index
    }
    return null
}
