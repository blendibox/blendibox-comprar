// Teste local de worker/push-worker.js: rotas e rotina de hora em hora contra um
// banco SQLite em memória (o D1 é SQLite; aqui um adaptador mínimo) e com a
// loja e o serviço de push simulados (nada vai pra rede).
// Uso: node scripts/test-push-worker.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import nodeCrypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { handlePush, runPushReminders } from '../worker/push-worker.js'
import { base64UrlDecode, base64UrlEncode } from '../worker/web-push.js'

// --- D1 em cima do node:sqlite ---------------------------------------------
const sqlite = new DatabaseSync(':memory:')
sqlite.exec(fs.readFileSync(new URL('../worker/push-schema.sql', import.meta.url), 'utf8'))
function statement(sql) {
  let params = []
  const numbered = /\?\d/.test(sql)
  const prepared = () => sqlite.prepare(numbered ? sql.replace(/\?(\d+)/g, ':p$1') : sql)
  const args = () => (numbered ? [Object.fromEntries(params.map((v, i) => [`p${i + 1}`, v]))] : params)
  const stmt = {
    bind: (...p) => ((params = p), stmt),
    all: async () => ({ results: prepared().all(...args()) }),
    first: async () => prepared().get(...args()) ?? null,
    run: async () => (prepared().run(...args()), { success: true }),
    exec: () => prepared().run(...args()),
  }
  return stmt
}
const db = {
  prepare: statement,
  batch: async (list) => {
    sqlite.exec('BEGIN')
    try {
      for (const s of list) s.exec()
      sqlite.exec('COMMIT')
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
    return []
  },
}

// --- ambiente do Worker ------------------------------------------------------
const vapid = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
const env = {
  REGISTRY_DB: db,
  SITE_URL: 'https://comprar.blendibox.com.br',
  VAPID_PUBLIC_KEY: base64UrlEncode(await crypto.subtle.exportKey('raw', vapid.publicKey)),
  VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', vapid.privateKey)),
}
const headers = {}

// "Navegador" inscrito, com chaves reais pra decifrar a notificação.
const ua = nodeCrypto.createECDH('prime256v1')
ua.generateKeys()
const auth = nodeCrypto.randomBytes(16)
const endpoint = 'https://fcm.googleapis.com/fcm/send/aparelho-de-teste'
const subscription = { endpoint, keys: { p256dh: base64UrlEncode(ua.getPublicKey()), auth: base64UrlEncode(auth) } }

function decrypt(body) {
  const buf = Buffer.from(body)
  const salt = buf.subarray(0, 16)
  const asPublic = buf.subarray(21, 86)
  const ciphertext = buf.subarray(86)
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic])
  const ikm = Buffer.from(nodeCrypto.hkdfSync('sha256', ua.computeSecret(asPublic), auth, keyInfo, 32))
  const cek = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16))
  const nonce = Buffer.from(nodeCrypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12))
  const decipher = nodeCrypto.createDecipheriv('aes-128-gcm', cek, nonce)
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16))
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, ciphertext.length - 16)), decipher.final()])
  return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'))
}

// Loja e serviço de push simulados.
const prices = { 'vivara/relogio-boss': 2500, 'lalibela/top-claire': 199 }
let pushStatus = 201
const sent = []
globalThis.fetch = async (url, init) => {
  url = String(url)
  const product = url.match(/\/data\/products\/(.+)\.json$/)
  if (product) {
    const price = prices[product[1]]
    return price == null ? new Response('', { status: 404 }) : Response.json({ searchPrice: price })
  }
  if (url === endpoint) {
    sent.push(decrypt(init.body))
    return new Response(null, { status: pushStatus })
  }
  throw new Error('rede inesperada: ' + url)
}

async function call(path, body) {
  const res = await handlePush(new Request(`https://w.test${path}`, { method: 'POST', body: JSON.stringify(body) }), env, new URL(`https://w.test${path}`), headers)
  return { status: res.status, body: await res.json() }
}
const row = (k) => sqlite.prepare('SELECT * FROM push_items WHERE product_key = ?').get(k)

const HOUR = 3600e3
const DAY = 24 * HOUR
const now = Date.now()
const visit = now - 2 * HOUR
const item = (k, extra = {}) => ({
  k,
  name: k === 'vivara/relogio-boss' ? 'Relógio Boss' : 'Top Claire',
  image: 'https://img.test/x.jpg',
  link: `https://www.awin1.com/pclick.php?p=${k.length}`,
  store: k.startsWith('vivara') ? 'Vivara BR' : 'Lalibela BR',
  currency: 'BRL',
  seenPrice: k === 'vivara/relogio-boss' ? 2850 : 199,
  price: k === 'vivara/relogio-boss' ? 2850 : 199,
  lastSeenAt: visit,
  step: 0,
  nextAt: visit + HOUR,
  checkedAt: visit - 13 * HOUR, // conferido há mais de 12 h: a rotina confere de novo
  ...extra,
})

// 1. inscrição com dois produtos vistos há 2 h (o lembrete de 1 h já venceu)
let res = await call('/push/subscribe', { subscription, items: [item('vivara/relogio-boss'), item('lalibela/top-claire')] })
assert.equal(res.status, 200)
assert.equal(res.body.items.length, 2)
// endereço que não é de serviço de push é recusado
assert.equal((await call('/push/subscribe', { subscription: { ...subscription, endpoint: 'https://example.com/x' }, items: [] })).status, 400)
console.log('ok: inscrição grava a lista; endereço estranho é recusado')

// 2. rotina: confere preço (relógio caiu 12%) e manda UMA notificação juntando os dois
await runPushReminders(env)
assert.equal(sent.length, 1)
assert.match(sent[0].title, /Baixou de preço: Relógio Boss/)
assert.match(sent[0].url, /\/favoritos\/\?utm_source=lembrete&utm_medium=push&utm_campaign=acompanhando#acompanhando$/)
assert.deepEqual(sent[0].actions.map((a) => a.action), ['open', 'later'])
assert.equal(sent[0].actions[1].title, 'Lembrar em 1 dia')
let r = row('vivara/relogio-boss')
assert.equal(r.price, 2500)
assert.equal(r.step, 1)
assert.equal(r.next_at, visit + DAY)
assert.equal(r.drop_alert_price, 2500)
console.log('ok: queda detectada, notificação única com os dois produtos, sequência avançou pro lembrete de 1 dia')

// 3. rodar de novo logo em seguida: nada (intervalo mínimo e nada vencido)
await runPushReminders(env)
assert.equal(sent.length, 1)
console.log('ok: sem notificação repetida na rodada seguinte')

// 4. o site ainda tinha a cópia antiga (passo 0): a sincronização devolve o passo 1
res = await call('/push/sync', { endpoint, items: [item('vivara/relogio-boss'), item('lalibela/top-claire')] })
const synced = res.body.items.find((i) => i.k === 'vivara/relogio-boss')
assert.equal(synced.step, 1)
assert.equal(synced.price, 2500)
console.log('ok: sincronização junta o que a rotina já fez com a cópia do site')

// 5. um produto só vencido, com intervalo mínimo vencido: notificação com botão da loja
sqlite.prepare('UPDATE push_devices SET last_push_at = 0').run()
sqlite.prepare("UPDATE push_items SET next_at = ? WHERE product_key = 'lalibela/top-claire'").run(now - 1000)
sqlite.prepare("UPDATE push_items SET next_at = ? WHERE product_key = 'vivara/relogio-boss'").run(now + DAY)
await runPushReminders(env)
assert.equal(sent.length, 2)
assert.equal(sent[1].title, 'Estamos acompanhando este produto pra você')
assert.match(sent[1].body, /Top Claire — R\$\s?199,00 na Lalibela BR\. Deseja comprar agora\?/)
assert.deepEqual(sent[1].actions.map((a) => a.title), ['Ver produto na Lalibela BR', 'Lembrar em 1 dia'])
assert.equal(sent[1].storeUrl, item('lalibela/top-claire').link)
console.log('ok: lembrete de um produto com "Ver produto na loja" e "Lembrar em…"')

// 6. foi à loja pela notificação: o site recebe o produto como removido
await call('/push/clicked', { endpoint, keys: ['lalibela/top-claire'] })
res = await call('/push/sync', { endpoint, items: [item('vivara/relogio-boss', { step: 1, nextAt: visit + DAY }), item('lalibela/top-claire')] })
assert.deepEqual(res.body.removed, ['lalibela/top-claire'])
// ...mas se a pessoa abrir o produto de novo (visita nova), volta
res = await call('/push/sync', { endpoint, items: [item('vivara/relogio-boss', { step: 1, nextAt: visit + DAY }), item('lalibela/top-claire', { lastSeenAt: now, nextAt: now + HOUR })] })
assert.deepEqual(res.body.removed, [])
assert.equal(row('lalibela/top-claire').done, 0)
console.log('ok: ida à loja pela notificação tira da lista; visita nova põe de volta')

// 7. produto removido no site sai do banco; produto que saiu do catálogo também
res = await call('/push/sync', { endpoint, items: [item('vivara/relogio-boss', { step: 1, nextAt: visit + DAY })] })
assert.equal(row('lalibela/top-claire'), undefined)
console.log('ok: remover no site apaga do banco')

// 8. inscrição expirada no navegador (410): aparelho e lista apagados
sqlite.prepare('UPDATE push_devices SET last_push_at = 0').run()
sqlite.prepare('UPDATE push_items SET next_at = ?').run(now - 1000)
pushStatus = 410
await runPushReminders(env)
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM push_devices').get().n, 0)
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM push_items').get().n, 0)
console.log('ok: inscrição que não existe mais é apagada')

// 9. desinscrever apaga tudo
pushStatus = 201
await call('/push/subscribe', { subscription, items: [item('vivara/relogio-boss')] })
await call('/push/unsubscribe', { endpoint })
assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM push_items').get().n, 0)
assert.equal((await call('/push/sync', { endpoint, items: [] })).status, 404)
console.log('ok: desligar os avisos apaga o aparelho e a lista')
