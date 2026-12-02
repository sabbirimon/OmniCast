import SwiftUI
import ReplayKit

@main
struct OmniCastApp: App {
    var body: some Scene {
        WindowGroup { StudioView() }
    }
}

private struct BroadcastPicker: UIViewRepresentable {
    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 56, height: 56))
        picker.preferredExtension = (Bundle.main.bundleIdentifier ?? "") + ".Broadcast"
        picker.showsMicrophoneButton = false
        return picker
    }
    func updateUIView(_ uiView: RPSystemBroadcastPickerView, context: Context) {}
}

private struct StudioView: View {
    @State private var link = ""
    @State private var paired = false
    @State private var feedback = ""

    func pair(_ value: String) {
        let input = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: input), StudioPairing(url: url) != nil, let store = PairingStore.defaults else {
            feedback = "Paste the pairing link from OmniCast Studio."
            return
        }
        store.set(input, forKey: PairingStore.key)
        paired = true
        link = ""
        feedback = "Tap the broadcast button and choose Start Broadcast."
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Connect to OmniCast Studio") {
                    Text("On the same Wi-Fi network, open Group control in Studio and choose Pair iPhone or iPad. Scan the QR code with Camera or paste the link below.")
                    SecureField("Studio pairing link", text: $link)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Use pairing link") { pair(link) }.disabled(link.isEmpty)
                }
                if paired {
                    Section("Share this screen") {
                        BroadcastPicker().frame(width: 56, height: 56)
                            .accessibilityLabel("Start screen broadcast")
                        Text("End the broadcast with the screen recording indicator or Control Center.")
                    }
                }
                Link("Report an issue on GitHub", destination: URL(string: "https://github.com/sabbirimon/OmniCast/issues/new")!)
                if !feedback.isEmpty { Text(feedback).accessibilityLabel(feedback) }
            }
            .navigationTitle("OmniCast Mobile")
            .onOpenURL { pair($0.absoluteString) }
        }
    }
}
