'use strict';

const tls = require('node:tls');
const os = require('node:os');
const { generateKeyPair, randomBytes, randomUUID, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const forge = require('node-forge');

function interfaces() {
  return Object.entries(os.networkInterfaces()).flatMap(([name, addresses]) =>
    addresses.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => ({ name, address: a.address })),
  );
}

// One short-lived TLS pairing secret per broadcast. Studio accepts one source per listener.
async function createReceiver({ address, onFrame, onStatus, ttl = 180000 }) {
  const secret = randomBytes(32),
    id = randomUUID();
  const pending = new Set();
  let client,
    closed = false,
    timer;
  const keys = await promisify(generateKeyPair)('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const cert = forge.pki.createCertificate();
  cert.serialNumber = '01' + randomBytes(12).toString('hex');
  cert.publicKey = forge.pki.publicKeyFromPem(keys.publicKey);
  cert.validity.notBefore = new Date(Date.now() - 60000);
  cert.validity.notAfter = new Date(Date.now() + 24 * 3600 * 1000);
  cert.setSubject([{ name: 'commonName', value: 'OmniCast Studio' }]);
  cert.setIssuer(cert.subject.attributes);
  cert.setExtensions([
    { name: 'keyUsage', digitalSignature: true },
    { name: 'extKeyUsage', serverAuth: true },
    { name: 'subjectAltName', altNames: [{ type: 7, ip: address }] },
  ]);
  cert.sign(forge.pki.privateKeyFromPem(keys.privateKey), forge.md.sha256.create());
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const fingerprint = createHash('sha256').update(der, 'latin1').digest('hex');
  const server = tls.createServer({
    cert: forge.pki.certificateToPem(cert),
    key: keys.privateKey,
    minVersion: 'TLSv1.2',
    handshakeTimeout: 5000,
  });
  server.maxConnections = 6;
  function close(message = 'Stopped') {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    server.close();
    client?.destroy();
    for (const socket of pending) socket.destroy();
    secret.fill(0);
    onStatus(id, message, true);
  }
  server.on('connection', (socket) => {
    pending.add(socket);
    socket.once('close', () => pending.delete(socket));
  });
  server.on('secureConnection', (socket) => {
    if (closed || client) {
      socket.destroy();
      return;
    }
    const proof = Buffer.alloc(secret.length);
    let proofBytes = 0;
    let header = Buffer.alloc(4),
      headerBytes = 0,
      frame,
      offset = 0;
    socket.setTimeout(5000, () => socket.destroy());
    socket.on('data', (chunk) => {
      if (client !== socket) {
        if (closed || client) {
          socket.destroy();
          return;
        }
        const n = Math.min(proof.length - proofBytes, chunk.length);
        chunk.copy(proof, proofBytes, 0, n);
        proofBytes += n;
        chunk = chunk.subarray(n);
        if (proofBytes < proof.length) return;
        if (!timingSafeEqual(secret, proof)) {
          socket.destroy();
          return;
        }
        client = socket;
        clearTimeout(timer);
        server.close();
        secret.fill(0);
        proof.fill(0);
        socket.setTimeout(30000);
        onStatus(id, 'Connected', false);
      }
      while (chunk.length && !closed) {
        if (!frame) {
          const n = Math.min(4 - headerBytes, chunk.length);
          chunk.copy(header, headerBytes, 0, n);
          headerBytes += n;
          chunk = chunk.subarray(n);
          if (headerBytes < 4) return;
          const size = header.readUInt32BE();
          if (!size || size > 2 * 1024 * 1024) {
            close('Invalid frame length.');
            return;
          }
          frame = Buffer.allocUnsafe(size);
          offset = 0;
          headerBytes = 0;
        }
        const n = Math.min(frame.length - offset, chunk.length);
        chunk.copy(frame, offset, 0, n);
        offset += n;
        chunk = chunk.subarray(n);
        if (offset === frame.length) {
          if (frame[0] !== 255 || frame[1] !== 216) {
            close('Invalid screen frame.');
            return;
          }
          onFrame(id, frame);
          frame = undefined;
        }
      }
    });
    socket.on('error', () => {
      if (client === socket) close('Connection ended.');
    });
    socket.on('close', () => {
      if (client === socket) close('Broadcast ended.');
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', (error) => {
      close('Receiver unavailable.');
      reject(error);
    });
    server.listen(0, address, () => {
      timer = setTimeout(() => close('Pairing expired.'), ttl);
      timer.unref();
      resolve({
        id,
        close,
        url:
          'omnicast://pair?host=' +
          address +
          '&port=' +
          server.address().port +
          '&cert=' +
          fingerprint +
          '&key=' +
          secret.toString('hex'),
      });
    });
  });
}

module.exports = { createReceiver, interfaces };
