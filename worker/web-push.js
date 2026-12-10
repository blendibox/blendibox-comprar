// Envio de notificação Web Push sem biblioteca: assinatura VAPID (RFC 8292) e
// criptografia do conteúdo aes128gcm (RFC 8291 + RFC 8188), só com WebCrypto.
// Roda igual no Worker da Cloudflare e no Node 20+ (usado no teste local
// scripts/test-web-push.mjs, que decifra o resultado e confere).
//
// Chaves: a pública (VAPID_PUBLIC_KEY, base64url do ponto P-256 sem
// compressão, 65 bytes) é pública mesmo — vai no site e no wrangler.toml. A
// privada é secret (VAPID_PRIVATE_JWK, JWK em JSON), gerada por
// scripts/generate-push-keys.mjs e posta pelo dono com `wrangler secret put`.

const encoder = new TextEncoder()

export function base64UrlEncode(bytes) {
  const array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (const b of array) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64UrlDecode(text) {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function concat(...parts) {
  const total = parts.reduce((sum, p) => sum + p.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8)
  return new Uint8Array(bits)
}

// JWT ES256 pro cabeçalho Authorization: vapid t=..., k=...
async function vapidAuthorization(endpoint, publicKey, privateJwk, subject) {
  const audience = new URL(endpoint).origin
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = base64UrlEncode(
    encoder.encode(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: subject }))
  )
  const unsigned = `${header}.${claims}`
  const key = await crypto.subtle.importKey('jwk', privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  // WebCrypto já devolve a assinatura no formato do JWS (r||s, 64 bytes).
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned))
  return `vapid t=${unsigned}.${base64UrlEncode(signature)}, k=${publicKey}`
}

// Cifra o conteúdo pro navegador da pessoa (chaves p256dh/auth da inscrição).
export async function encryptPayload(payload, p256dh, authSecret) {
  const uaPublic = base64UrlDecode(p256dh)
  const auth = base64UrlDecode(authSecret)
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const local = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey))
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256))

  const keyInfo = concat(encoder.encode('WebPush: info\0'), uaPublic, asPublic)
  const ikm = await hkdf(auth, ecdhSecret, keyInfo, 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, encoder.encode('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode('Content-Encoding: nonce\0'), 12)

  // Um registro só: conteúdo + delimitador 0x02 (último registro), sem padding.
  const plaintext = concat(typeof payload === 'string' ? encoder.encode(payload) : payload, new Uint8Array([2]))
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, plaintext))

  const recordSize = new Uint8Array(4)
  new DataView(recordSize.buffer).setUint32(0, 4096)
  return concat(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, ciphertext)
}

/**
 * Manda uma notificação. Devolve o status HTTP do serviço de push:
 * 201 = entregue; 404/410 = inscrição não existe mais (apagar).
 */
export async function sendWebPush(subscription, payload, { publicKey, privateJwk, subject, ttl = 24 * 60 * 60 }) {
  const body = await encryptPayload(payload, subscription.p256dh, subscription.auth)
  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidAuthorization(subscription.endpoint, publicKey, privateJwk, subject),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: 'normal',
    },
    body,
  })
  return response.status
}
