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

enum ShareQuality: String, CaseIterable {
    case saver = "Data saver"
    case balanced = "Balanced"
    case detail = "High detail"

    var longEdge: CGFloat {
        switch self { case .saver: return 640; case .balanced: return 960; case .detail: return 1280 }
    }
    var frameInterval: Double {
        switch self { case .saver: return 1.0 / 3; case .balanced: return 0.12; case .detail: return 0.1 }
    }
    var compression: Double {
        switch self { case .saver: return 0.45; case .balanced: return 0.65; case .detail: return 0.80 }
    }
    static let pendingKey = "nextBroadcastQuality"
}
