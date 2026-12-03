import Foundation

enum PairingStore {
    static var defaults: UserDefaults? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "OmniCastAppGroup") as? String else { return nil }
        let provisioned = Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String] ?? []
        let candidates = [group] + provisioned.filter { $0.hasPrefix(group + ".") }
        guard let available = candidates.first(where: {
            FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: $0) != nil
        }) else { return nil }
        return UserDefaults(suiteName: available)
    }
    static let key = "pendingStudioPairing"
}
