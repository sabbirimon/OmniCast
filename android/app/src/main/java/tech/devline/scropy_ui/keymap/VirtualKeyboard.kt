package tech.devline.scropy_ui.keymap

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import tech.devline.scropy_ui.keymap.KeyboardModel.Described
import tech.devline.scropy_ui.keymap.KeyboardModel.Layer

/**
 * The on-screen keyboard of the companion.
 *
 * It is drawn over the mirrored picture and the keys are sent to the device
 * being mirrored, so typing goes into the app that is on screen rather than
 * into the companion.
 *
 * The keyboard has five layers and a dial pad, and the layer is chosen with
 * the row of buttons at the top. The shift is **sticky**: one shifted key is
 * sent and the shift clears, exactly as the desktop's keyboard does.
 */
@Composable
internal fun VirtualKeyboard(
    type: KeyboardModel.Type,
    onKey: (Described) -> Unit,
    onClose: () -> Unit,
    modifier: Modifier = Modifier,
) {
    // The layer that is open, and whether the shift is armed.
    var layer by remember(type) { mutableStateOf(Layer.LETTERS) }
    var shifted by remember(type) { mutableStateOf(false) }

    val background = Color.Black.copy(alpha = 0.72f)
    val keyColor = MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = 0.94f)
    val keyText = MaterialTheme.colorScheme.onSurface

    Column(
        modifier = modifier
            .fillMaxWidth()
            .background(background)
            .padding(horizontal = 6.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        // ── The top row: the layers, and the way out ──────────────────────
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (type == KeyboardModel.Type.TEXT) {
                for (name in KeyTable.LAYERS) {
                    val chosen = Layer.of(name)
                    KeyboardKey(
                        label = chosen.label,
                        modifier = Modifier.weight(1f),
                        selected = layer == chosen,
                        small = true,
                        onClick = {
                            layer = chosen
                            shifted = false
                        },
                    )
                }
                KeyboardKey(
                    label = if (shifted) "⇧" else "ABC",
                    modifier = Modifier.width(52.dp),
                    selected = shifted,
                    small = true,
                    onClick = { shifted = !shifted },
                )
            } else {
                Spacer(Modifier.weight(1f))
            }
            KeyboardKey(
                label = "✕",
                modifier = Modifier.width(52.dp),
                small = true,
                onClick = onClose,
            )
        }

        // ── The keys ───────────────────────────────────────────────────────
        if (type == KeyboardModel.Type.DIAL) {
            DialPad(onKey, keyColor, keyText)
        } else {
            for (row in KeyboardModel.rows(layer, shifted)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    for (key in row) {
                        KeyboardKey(
                            label = key.label,
                            modifier = Modifier.weight(1f),
                            onClick = {
                                onKey(key)
                                // The shift is sticky: one shifted key is
                                // sent and the shift clears.
                                if (shifted) shifted = false
                            },
                        )
                    }
                }
            }
            // The bottom row: the space bar, the backspace and the enter.
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                KeyboardKey(
                    label = "Space",
                    modifier = Modifier.weight(4f),
                    onClick = { KeyboardModel.describe("space")?.let(onKey) },
                )
                KeyboardKey(
                    label = "⌫",
                    modifier = Modifier.weight(1f),
                    onClick = { KeyboardModel.describe("backspace")?.let(onKey) },
                )
                KeyboardKey(
                    label = "Enter",
                    modifier = Modifier.weight(2f),
                    onClick = { KeyboardModel.describe("enter")?.let(onKey) },
                )
            }
        }
    }
}

/**
 * The dial pad.
 *
 * The plus sign is not in the grid, because a phone pad has no plus in it,
 * but it is a dial key and it sits beside the pad.
 */
@Composable
private fun DialPad(
    onKey: (Described) -> Unit,
    keyColor: Color,
    keyText: Color,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Column(
            modifier = Modifier.weight(3f),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            for (row in KeyboardModel.dialRows()) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    for (key in row) {
                        KeyboardKey(
                            label = key.label,
                            modifier = Modifier.weight(1f),
                            keyColor = keyColor,
                            keyText = keyText,
                            onClick = { onKey(key) },
                        )
                    }
                }
            }
        }
        // The key that sits beside the pad.
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            KeyboardKey(
                label = "+",
                modifier = Modifier.weight(1f),
                keyColor = keyColor,
                keyText = keyText,
                onClick = { KeyboardModel.describe("plus")?.let(onKey) },
            )
            KeyboardKey(
                label = "⌫",
                modifier = Modifier.weight(1f),
                keyColor = keyColor,
                keyText = keyText,
                onClick = { KeyboardModel.describe("backspace")?.let(onKey) },
            )
        }
    }
}

/**
 * One key of the keyboard.
 *
 * A key that is held down is drawn in the primary colour, so a person can
 * see that the shift is armed.
 */
@Composable
private fun KeyboardKey(
    label: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    selected: Boolean = false,
    small: Boolean = false,
    keyColor: Color = MaterialTheme.colorScheme.surfaceContainerHigh.copy(alpha = 0.94f),
    keyText: Color = MaterialTheme.colorScheme.onSurface,
) {
    val background = if (selected) MaterialTheme.colorScheme.primary else keyColor
    val foreground = if (selected) MaterialTheme.colorScheme.onPrimary else keyText
    Box(
        modifier = modifier
            .height(if (small) 34.dp else 44.dp)
            .background(background, RoundedCornerShape(6.dp))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            color = foreground,
            fontSize = if (small) 13.sp else 17.sp,
            fontWeight = if (small) FontWeight.Medium else FontWeight.Normal,
            textAlign = TextAlign.Center,
            maxLines = 1,
        )
    }
}
