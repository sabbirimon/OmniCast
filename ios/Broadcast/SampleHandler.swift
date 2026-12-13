import ReplayKit
import CoreImage
import ImageIO
import Network

final class SampleHandler: RPBroadcastSampleHandler {
    private let queue = DispatchQueue(label: "OmniCast.broadcast")
    private let context = CIContext(options: [.cacheIntermediates: false])
    private let color = CGColorSpaceCreateDeviceRGB()
    private let frameGate = DispatchSemaphore(value: 1)
    private var connection: NWConnection?
    private var connected = false
    private var quality = ShareQuality.balanced
    private var lastFrame = 0.0
    private var timeout: DispatchWorkItem?

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        guard let store = PairingStore.defaults, let link = store.string(forKey: PairingStore.key),
              let url = URL(string: link), let pairing = StudioPairing(url: url) else {
            fail("Open OmniCast Mobile and pair with your desktop first.")
            return
        }
        let selected = ShareQuality(rawValue: store.string(forKey: ShareQuality.pendingKey) ?? "") ?? .balanced
        store.removeObject(forKey: ShareQuality.pendingKey)
        store.removeObject(forKey: PairingStore.key)
        queue.async {
            self.quality = selected
            let client = pairing.connection()
            self.connection = client
            client.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .ready:
                    client.send(content: pairing.key, completion: .contentProcessed { error in
                        if error != nil { self.fail("Could not pair with Studio."); return }
                        self.connected = true
                        self.timeout?.cancel()
                        client.receive(minimumIncompleteLength: 1, maximumLength: 1) { _, _, _, _ in
                            if self.connected {
                                self.connected = false
                                self.fail("Studio closed this broadcast.")
                            }
                        }
                    })
                case .failed:
                    self.fail("Studio disconnected. Pair again to start a new broadcast.")
                default: break
                }
            }
            let timeout = DispatchWorkItem { [weak self] in self?.fail("Could not reach Studio. Check the Wi-Fi network and pairing link.") }
            self.timeout = timeout
            self.queue.asyncAfter(deadline: .now() + 12, execute: timeout)
            client.start(queue: self.queue)
        }
    }

    private func fail(_ message: String) {
        finishBroadcastWithError(NSError(domain: "OmniCast.Broadcast", code: 1,
                                         userInfo: [NSLocalizedDescriptionKey: message]))
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with type: RPSampleBufferType) {
        guard type == .video, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer),
              frameGate.wait(timeout: .now()) == .success else { return }
        let orientation = (CMGetAttachment(sampleBuffer, key: RPVideoSampleOrientationKey as CFString,
                                           attachmentModeOut: nil) as? NSNumber)?.int32Value ?? 1
        queue.async {
            let now = ProcessInfo.processInfo.systemUptime
            guard self.connected, let client = self.connection, now - self.lastFrame >= self.quality.frameInterval else {
                self.frameGate.signal()
                return
            }
            self.lastFrame = now
            let picture = CIImage(cvPixelBuffer: buffer).oriented(forExifOrientation: orientation)
            let scale = min(1, self.quality.longEdge / max(picture.extent.width, picture.extent.height))
            let image = picture.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
            guard let jpeg = self.context.jpegRepresentation(of: image, colorSpace: self.color,
                      options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): self.quality.compression]),
                  jpeg.count <= 2 * 1024 * 1024 else { self.frameGate.signal(); return }
            var length = UInt32(jpeg.count).bigEndian
            var packet = Data(bytes: &length, count: 4)
            packet.append(jpeg)
            client.send(content: packet, completion: .contentProcessed { error in
                self.frameGate.signal()
                if error != nil && self.connected { self.fail("Studio stopped receiving this broadcast.") }
            })
        }
    }

    override func broadcastFinished() {
        queue.async {
            self.connected = false
            self.timeout?.cancel()
            self.connection?.cancel()
            self.connection = nil
        }
    }
}
