import Foundation

enum PairingStore {
    static var defaults: UserDefaults? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "OmniCastAppGroup") as? String else { return nil }
        return UserDefaults(suiteName: group)
    }
    static let key = "pendingStudioPairing"
}
