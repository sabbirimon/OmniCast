package tech.devline.scropy_ui.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val night = darkColorScheme(
    primary = Color(0xFF74DCC9), onPrimary = Color(0xFF00382F),
    secondary = Color(0xFFB0D0D7), primaryContainer = Color(0xFF184542),
    onPrimaryContainer = Color(0xFFBBF9EB), background = Color(0xFF10191D),
    surface = Color(0xFF10191D), surfaceContainer = Color(0xFF19292D),
    surfaceContainerHigh = Color(0xFF213338), surfaceVariant = Color(0xFF293E42),
    outline = Color(0xFF81999D), outlineVariant = Color(0xFF3D5559),
)
private val day = lightColorScheme(
    primary = Color(0xFF00695D), onPrimary = Color.White,
    secondary = Color(0xFF395F69), primaryContainer = Color(0xFFC5EFE7),
    onPrimaryContainer = Color(0xFF003D35), background = Color(0xFFF4F8F7),
    surface = Color(0xFFF4F8F7), surfaceContainer = Color(0xFFEAF1EF),
    surfaceContainerHigh = Color(0xFFE0EAE7), surfaceVariant = Color(0xFFDCE9E6),
    outline = Color(0xFF637E79), outlineVariant = Color(0xFFC1D0CC),
)

@Composable
fun ScropyTheme(darkTheme: Boolean = isSystemInDarkTheme(), content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (darkTheme) night else day, typography = Typography, content = content)
}
