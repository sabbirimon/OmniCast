import Foundation
import Network
import CryptoKit
import Security

struct StudioPairing {
    let host: NWEndpoint.Host
    let port: NWEndpoint.Port
    let key: Data
    let certificateHash: Data

    init?(url: URL) {
        guard url.scheme?.lowercased() == "omnicast", url.host == "pair",
              let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems else { return nil }
        func field(_ name: String) -> String? { items.first { $0.name == name }?.value }
        guard let address = field("host"), IPv4Address(address) != nil,
              let value = field("port").flatMap(UInt16.init), value > 0, let port = NWEndpoint.Port(rawValue: value),
              let hex = field("key"), let pin = field("cert") else { return nil }
        func decode(_ value: String) -> Data? {
            guard value.utf8.count == 64, value.allSatisfy({ $0.isASCII && $0.isHexDigit }) else { return nil }
            var bytes = Data()
            for offset in stride(from: 0, to: 64, by: 2) {
                let start = value.index(value.startIndex, offsetBy: offset)
                guard let byte = UInt8(value[start..<value.index(start, offsetBy: 2)], radix: 16) else { return nil }
                bytes.append(byte)
            }
            return bytes
        }
        guard let bytes = decode(hex), let digest = decode(pin) else { return nil }
        self.certificateHash = digest
        self.host = NWEndpoint.Host(address)
        self.port = port
        self.key = bytes
    }

    func connection() -> NWConnection {
        let options = NWProtocolTLS.Options()
        let tls = options.securityProtocolOptions
        sec_protocol_options_set_min_tls_protocol_version(tls, .TLSv12)
        let expected = certificateHash
        sec_protocol_options_set_verify_block(tls, { _, trust, complete in
            let serverTrust = sec_trust_copy_ref(trust).takeRetainedValue()
            guard let chain = SecTrustCopyCertificateChain(serverTrust) as? [SecCertificate],
                  let leaf = chain.first else { complete(false); return }
            let bytes = SecCertificateCopyData(leaf) as Data
            complete(Data(SHA256.hash(data: bytes)) == expected)
        }, DispatchQueue(label: "OmniCast.verifyCertificate"))
        return NWConnection(host: host, port: port, using: NWParameters(tls: options))
    }
}
