// Teste local de worker/web-push.js: cifra uma mensagem como o Worker faria e
// decifra com o módulo crypto do Node (implementação independente da RFC 8291),
// e confere a assinatura VAPID. Não manda nada pra rede (o fetch é trocado).
// Uso: node scripts/test-web-push.mjs
import assert from 'node:assert/strict'
import nodeCrypto from 'node:crypto'
import { base64UrlDecode, base64UrlEncode, encryptPayload, sendWebPush } from '../worker/web-push.js'

// "Navegador": par de chaves P-256 e segredo de 16 bytes, como numa inscrição real.
const ua = nodeCrypto.createECDH('prime256v1')
ua.generateKeys()
const uaPublic = ua.getPublicKey()
const auth = nodeCrypto.randomBytes(16)
const subscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/teste-local',
  p256dh: base64UrlEncode(uaPublic),
  auth: base64UrlEncode(auth),
}

function decrypt(body) {
  const buf = Buffer.from(body)
  const salt = buf.subarray(0, 16)
  const recordSize = buf.readUInt32BE(16)
  const idLength = buf[20]
  const asPublic = buf.subarray(21, 21 + idLength)
  const ciphertext = buf.subarray(21 + idLength)
  assert.equal(recordSize, 4096)
  assert.equal(idLength, 65)
  const ecdhSecret = ua.computeSecret(asPublic)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic])
  const ikm = Buffer.from(nodeCrypto.hkdfSync('sha256', ecdhSecret, auth, keyInfo, 32))
  const cek = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const tag = ciphertext.subarray(ciphertext.length - 16)
  const decipher = nodeCrypto.createDecipheriv('aes-128-gcm', cek, nonce)
  decipher.setAuthTag(tag)
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()])
  assert.equal(plain[plain.length - 1], 2, 'delimitador do último registro')
  return plain.subarray(0, plain.length - 1).toString('utf8')
}

const message = JSON.stringify({ title: 'Baixou de preço!', body: 'Relógio Boss — R$ 2.850,00 · ação' })
assert.equal(decrypt(await encryptPayload(message, subscription.p256dh, subscription.auth)), message)
console.log('ok: conteúdo cifrado é decifrado igual pelo Node')

// VAPID: chaves de teste, fetch de mentira que confere o cabeçalho.
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const publicKey = base64UrlEncode(await crypto.subtle.exportKey('raw', vapid.publicKey))
const privateJwk = await crypto.subtle.exportKey('jwk', vapid.privateKey)
let seen = null
globalThis.fetch = async (url, init) => {
  seen = { url, init }
  return new Response(null, { status: 201 })
}
const status = await sendWebPush(subscription, message, { publicKey, privateJwk, subject: 'https://comprar.blendibox.com.br' })
assert.equal(status, 201)
const authHeader = seen.init.headers.Authorization
const [, jwt, k] = authHeader.match(/^vapid t=([^,]+), k=(.+)$/)
assert.equal(k, publicKey)
const [h, c, s] = jwt.split('.')
const claims = JSON.parse(Buffer.from(base64UrlDecode(c)).toString())
assert.equal(claims.aud, 'https://fcm.googleapis.com')
assert.equal(claims.sub, 'https://comprar.blendibox.com.br')
const verifier = nodeCrypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: privateJwk.x, y: privateJwk.y }, format: 'jwk' })
const valid = nodeCrypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: verifier, dsaEncoding: 'ieee-p1363' }, Buffer.from(base64UrlDecode(s)))
assert.ok(valid, 'assinatura VAPID')
assert.equal(seen.init.headers['Content-Encoding'], 'aes128gcm')
assert.equal(decrypt(seen.init.body), message)
console.log('ok: cabeçalho VAPID assinado e verificado; corpo enviado decifra certo')
