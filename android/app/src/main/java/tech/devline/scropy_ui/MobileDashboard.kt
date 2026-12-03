package tech.devline.scropy_ui

import android.os.Build
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun DashboardHeader(onSettings: () -> Unit) {
    Row(Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 20.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Image(painterResource(R.mipmap.ic_launcher), null, Modifier.size(36.dp))
        Text("OmniCast", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        IconButton(onClick = onSettings) { Icon(painterResource(R.drawable.ic_tune), "Settings") }
    }
}

@Composable
internal fun ConnectionDashboard(onShare: () -> Unit, onLocal: () -> Unit, onUsb: () -> Unit, onWifi: () -> Unit, onComputer: () -> Unit) {
    val model = if (Build.MODEL == "A202SH") "AQUOS R7" else Build.MODEL
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.fillMaxWidth().background(
            Brush.horizontalGradient(listOf(Color(0xFF102E39), Color(0xFF164C4B))), RoundedCornerShape(22.dp)
        ).padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Icon(painterResource(R.drawable.ic_display), null, Modifier.size(20.dp), tint = Color(0xFF83E4CA))
                Text("This device", color = Color(0xFFAFE3DA), style = MaterialTheme.typography.labelLarge)
            }
            Text(model, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = Color.White)
            Text("Android ${Build.VERSION.RELEASE}", style = MaterialTheme.typography.bodyMedium, color = Color(0xFFD1E6E4))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Button(onClick = onShare, colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF9AE7CE), contentColor = Color(0xFF063C31))) { Text("Share screen") }
                TextButton(onClick = onLocal) { Text("Device info", color = Color.White) }
            }
        }
        Text("Connect to a device", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            TransportCard("USB cable", "Direct control", R.drawable.ic_usb, onUsb, Modifier.weight(1f).fillMaxHeight())
            TransportCard("Wi-Fi", "Pair or reconnect", R.drawable.ic_wifi, onWifi, Modifier.weight(1f).fillMaxHeight())
        }
        OutlinedCard(onClick = onComputer, modifier = Modifier.fillMaxWidth()) {
            Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(painterResource(R.drawable.ic_display), null, tint = MaterialTheme.colorScheme.primary)
                Column {
                    Text("Remote computer", style = MaterialTheme.typography.titleMedium)
                    Text("Open an RDP or VNC client", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun TransportCard(title: String, subtitle: String, icon: Int, open: () -> Unit, modifier: Modifier) {
    OutlinedCard(onClick = open, modifier = modifier) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Icon(painterResource(icon), null, tint = MaterialTheme.colorScheme.primary)
            Spacer(Modifier.height(3.dp))
            Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
