package tech.devline.scropy_ui

import java.net.InetSocketAddress
import java.net.URI
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.X509TrustManager

/** A Studio-generated, single-session capability. Never store or log this link. */
internal class StudioPairing private constructor(
    val host: String, val port: Int, val supportsInput: Boolean, private val pin: ByteArray, private val key: ByteArray
) {
    companion object {
        fun parse(link: String): StudioPairing {
            require(link.length <= 512)
            val uri = URI(link.trim())
            require(uri.scheme == "omnicast" && uri.rawAuthority == "pair" && uri.rawPath.isEmpty() && uri.rawFragment == null)
            val fields = requireNotNull(uri.rawQuery).split('&').map {
                val parts = it.split('=', limit = 2)
                require(parts.size == 2)
                parts[0] to parts[1]
            }
            val values = fields.toMap()
            val required = setOf("host", "port", "cert", "key")
            require(fields.size == values.size && (values.keys == required ||
                (values.keys == required + "input" && values["input"] == "1")))
            val host = values.getValue("host")
            val octets = host.split('.')
            require(octets.size == 4 && octets.all { Regex("0|[1-9][0-9]{0,2}").matches(it) && it.toInt() <= 255 })
            val port = values.getValue("port").toInt()
            require(port in 1..65535)
            fun hash(name: String): ByteArray {
                val hex = values.getValue(name)
                require(Regex("[a-fA-F0-9]{64}").matches(hex))
                return ByteArray(32) { hex.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
            }
            return StudioPairing(host, port, values["input"] == "1", hash("cert"), hash("key"))
        }
    }

    fun socket(): SSLSocket {
        val trust = object : X509TrustManager {
            override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            override fun checkClientTrusted(chain: Array<X509Certificate>, type: String) =
                throw CertificateException("Client certificates are unsupported")
            override fun checkServerTrusted(chain: Array<X509Certificate>, type: String) {
                val leaf = chain.firstOrNull() ?: throw CertificateException("Studio certificate missing")
                val digest = MessageDigest.getInstance("SHA-256").digest(leaf.encoded)
                if (!MessageDigest.isEqual(pin, digest)) throw CertificateException("Studio certificate mismatch")
            }
        }
        val tls = SSLContext.getInstance("TLS")
        tls.init(null, arrayOf(trust), null)
        return (tls.socketFactory.createSocket() as SSLSocket).apply {
            enabledProtocols = supportedProtocols.filter { it == "TLSv1.2" || it == "TLSv1.3" }.toTypedArray()
        }
    }

    fun authenticate(socket: SSLSocket) {
        try {
            socket.connect(InetSocketAddress(host, port), 7000)
            socket.soTimeout = 7000
            socket.startHandshake()
            socket.outputStream.write(key)
            socket.outputStream.flush()
            socket.soTimeout = 0
        } finally {
            key.fill(0)
        }
    }
}
