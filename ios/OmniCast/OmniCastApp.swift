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
        if let plugIns = Bundle.main.builtInPlugInsURL {
            picker.preferredExtension = Bundle(url: plugIns.appendingPathComponent("Broadcast.appex"))?.bundleIdentifier
        }
        picker.showsMicrophoneButton = false
        return picker
    }
    func updateUIView(_ uiView: RPSystemBroadcastPickerView, context: Context) {}
}

private struct StudioView: View {
    @State private var link = ""
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("sharingQuality") private var quality = ShareQuality.balanced.rawValue
    @State private var paired = false
    @State private var feedback = ""

    func pair(_ value: String) {
        let input = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: input), StudioPairing(url: url) != nil else {
            feedback = "Paste the pairing link from OmniCast Studio."
            return
        }
        guard let store = PairingStore.defaults else {
            feedback = "Enable the same OmniCast App Group when signing the app and its Broadcast extension."
            return
        }
        store.set(quality, forKey: ShareQuality.pendingKey)
        store.set(input, forKey: PairingStore.key)
        paired = true
        link = ""
        feedback = "Tap the broadcast button and choose Start Broadcast."
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Connect to OmniCast Studio") {
                    Text("On the same Wi-Fi network, open Group control in Studio and choose Receive a phone screen over Wi-Fi. Scan the QR code with Camera or paste the link below.")
                    SecureField("Studio pairing link", text: $link)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Use pairing link") { pair(link) }.disabled(link.isEmpty)
                }
                Section("Picture quality") {
                    Picker("Sharing preset", selection: $quality) {
                        ForEach(ShareQuality.allCases, id: \.self) { Text($0.rawValue).tag($0.rawValue) }
                    }
                    Text("Data saver uses less Wi-Fi bandwidth. High detail makes small text easier to read.")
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
            .onChange(of: quality) { value in
                if paired { PairingStore.defaults?.set(value, forKey: ShareQuality.pendingKey) }
            }
            .onAppear { paired = PairingStore.defaults?.string(forKey: PairingStore.key) != nil }
            .onChange(of: scenePhase) { phase in
                if phase == .active {
                    paired = PairingStore.defaults?.string(forKey: PairingStore.key) != nil
                    if !paired { feedback = "" }
                }
            }
            .onOpenURL { pair($0.absoluteString) }
        }
    }
}
