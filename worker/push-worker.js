// Notificações no aparelho (Web Push) da lista "Acompanhando" do site.
//
// O site guarda a lista no próprio aparelho (src/context/FollowedContext.tsx) e
// mostra os lembretes com o site aberto. Quem aceita as notificações do
// navegador passa a mandar uma cópia da lista pra cá, e a rotina de hora em
// hora (PUSH_CRON) lembra mesmo com o site fechado, na mesma sequência: 1 h,
// 1, 2, 7, 15 e 30 dias depois da visita, e na hora se o preço cair 5%.
//
// Rotas (CORS do site):
//   POST /push/subscribe   { subscription, items }  inscreve o aparelho
//   POST /push/sync        { endpoint, items }      lista mudou no site
//   POST /push/unsubscribe { endpoint }             desligou os avisos
//   POST /push/clicked     { endpoint, keys }       foi à loja pela notificação
//
// Banco: tabelas push_devices/push_items no D1 da lista de presentes
// (REGISTRY_DB, schema em push-schema.sql). Secret: VAPID_PRIVATE_JWK.
// Var pública: VAPID_PUBLIC_KEY (wrangler.toml).
//
// Limites do plano gratuito por execução: 50 sub-requisições (preço + envio) e
// 50 consultas ao D1 — por isso tudo é gravado em lote (json_each).

import { sendWebPush } from './web-push.js'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const REMINDER_OFFSETS_MS = [HOUR_MS, DAY_MS, 2 * DAY_MS, 7 * DAY_MS, 15 * DAY_MS, 30 * DAY_MS]
const KEEP_MS = 30 * DAY_MS
const GRACE_MS = 35 * DAY_MS
const DROP_RATIO = 0.95
const MAX_ITEMS = 60
// Entre duas notificações pro mesmo aparelho; o que vencer no meio vai junto na próxima.
const MIN_GAP_MS = 4 * HOUR_MS
const CHECK_EVERY_MS = 12 * HOUR_MS
const MAX_PRICE_FETCH = 20
const MAX_PUSH_PER_RUN = 25
const SUBJECT = 'https://comprar.blendibox.com.br'

// Só serviços de push dos navegadores (evita encher o banco com endereço qualquer).
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
]
const KEY_RE = /^[a-z0-9-]{1,80}\/[a-z0-9-]{1,200}$/

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
}

function validEndpoint(endpoint) {
  try {
    const url = new URL(endpoint)
    return url.protocol === 'https:' && endpoint.length <= 1000 && PUSH_HOSTS.some((re) => re.test(url.hostname))
  } catch {
    return false
  }
}

function httpsUrl(value, max) {
  if (typeof value !== 'string' || value.length > max) return null
  try {
    return new URL(value).protocol === 'https:' ? value : null
  } catch {
    return null
  }
}

const positive = (n) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null)
const timestamp = (n, now) => (typeof n === 'number' && Number.isFinite(n) && n > 0 && n < now + DAY_MS ? Math.round(n) : null)

// Item da lista vindo do site; devolve null se algo não fizer sentido.
function cleanItem(raw, now) {
  if (!raw || typeof raw !== 'object' || typeof raw.k !== 'string' || !KEY_RE.test(raw.k)) return null
  const link = httpsUrl(raw.link, 1500)
  const seenPrice = positive(raw.seenPrice)
  const price = positive(raw.price) ?? seenPrice
  const lastSeenAt = timestamp(raw.lastSeenAt, now)
  if (!link || seenPrice == null || lastSeenAt == null) return null
  const step = Number.isInteger(raw.step) && raw.step >= 0 && raw.step <= REMINDER_OFFSETS_MS.length ? raw.step : 0
  return {
    k: raw.k,
    name: String(raw.name || '').slice(0, 200),
    image: httpsUrl(raw.image, 1500) || '',
    link,
    store: String(raw.store || '').slice(0, 80),
    currency: /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : 'BRL',
    seenPrice,
    price,
    lastSeenAt,
    step,
    nextAt: raw.nextAt === null ? null : (timestamp(raw.nextAt, now + 40 * DAY_MS) ?? lastSeenAt + REMINDER_OFFSETS_MS[0]),
    dropAlertPrice: positive(raw.dropAlertPrice),
    checkedAt: timestamp(raw.checkedAt, now) ?? 0,
  }
}

async function deviceIdOf(endpoint) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

// null = sequência acabou, e "acabou" ganha de qualquer horário.
const laterNext = (a, b) => (a == null || b == null ? null : Math.max(a, b))

// Junta a lista do site com o que a rotina já fez (lembretes mandados com o
// site fechado, preço conferido, ida à loja pela notificação) e grava.
// Devolve o estado combinado pro site atualizar a cópia dele.
async function saveItems(db, deviceId, rawItems, now) {
  const items = (Array.isArray(rawItems) ? rawItems : [])
    .slice(0, MAX_ITEMS)
    .map((raw) => cleanItem(raw, now))
    .filter(Boolean)
  const { results } = await db
    .prepare(
      'SELECT product_key, last_seen_at, step, next_at, price, checked_at, drop_alert_price, done FROM push_items WHERE device_id = ?'
    )
    .bind(deviceId)
    .all()
  const existing = new Map(results.map((r) => [r.product_key, r]))
  const merged = []
  const removed = []
  for (const item of items) {
    const ex = existing.get(item.k)
    if (ex && ex.done && ex.last_seen_at >= item.lastSeenAt) {
      removed.push(item.k) // foi à loja pela notificação; o site tira da lista
      continue
    }
    const row = { ...item }
    if (ex && !ex.done && ex.last_seen_at === item.lastSeenAt) {
      // mesma visita: vale quem andou mais na sequência
      if (ex.step > item.step) {
        row.step = ex.step
        row.nextAt = ex.next_at
      } else if (ex.step === item.step) {
        row.nextAt = laterNext(ex.next_at, item.nextAt)
      }
      if (ex.checked_at > item.checkedAt) {
        row.price = ex.price
        row.checkedAt = ex.checked_at
      }
      if (ex.drop_alert_price != null && (row.dropAlertPrice == null || ex.drop_alert_price < row.dropAlertPrice)) {
        row.dropAlertPrice = ex.drop_alert_price
      }
    }
    merged.push(row)
  }
  const payload = JSON.stringify(merged)
  await db.batch([
    db
      .prepare('DELETE FROM push_items WHERE device_id = ?1 AND product_key NOT IN (SELECT json_extract(value, \'$.k\') FROM json_each(?2))')
      .bind(deviceId, payload),
    db
      .prepare(
        `INSERT OR REPLACE INTO push_items
           (device_id, product_key, name, image, link, store, currency, seen_price, price, last_seen_at, step, next_at, drop_alert_price, checked_at, done)
         SELECT ?1, json_extract(value, '$.k'), json_extract(value, '$.name'), json_extract(value, '$.image'),
                json_extract(value, '$.link'), json_extract(value, '$.store'), json_extract(value, '$.currency'),
                json_extract(value, '$.seenPrice'), json_extract(value, '$.price'), json_extract(value, '$.lastSeenAt'),
                json_extract(value, '$.step'), json_extract(value, '$.nextAt'), json_extract(value, '$.dropAlertPrice'),
                json_extract(value, '$.checkedAt'), 0
         FROM json_each(?2)`
      )
      .bind(deviceId, payload),
  ])
  return {
    items: merged.map((r) => ({
      k: r.k,
      lastSeenAt: r.lastSeenAt,
      step: r.step,
      nextAt: r.nextAt,
      price: r.price,
      checkedAt: r.checkedAt,
      dropAlertPrice: r.dropAlertPrice,
    })),
    removed,
  }
}

export async function handlePush(request, env, url, headers) {
  if (request.method !== 'POST') return json({ error: 'Método não permitido' }, 405, headers)
  const db = env.REGISTRY_DB
  if (!db) return json({ error: 'Banco indisponível' }, 503, headers)
  let body
  try {
    body = await request.json()
  } catch {
    return json({ error: 'JSON inválido' }, 400, headers)
  }
  const now = Date.now()

  if (url.pathname === '/push/subscribe') {
    const sub = body?.subscription
    const endpoint = sub?.endpoint
    const p256dh = sub?.keys?.p256dh
    const auth = sub?.keys?.auth
    if (!validEndpoint(endpoint) || typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) {
      return json({ error: 'Inscrição inválida' }, 400, headers)
    }
    const id = await deviceIdOf(endpoint)
    await db
      .prepare(
        `INSERT INTO push_devices (id, endpoint, p256dh, auth, created_at, last_sync_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
         ON CONFLICT(id) DO UPDATE SET endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth, last_sync_at = excluded.last_sync_at`
      )
      .bind(id, endpoint, p256dh, auth, now)
      .run()
    return json(await saveItems(db, id, body.items, now), 200, headers)
  }

  const endpoint = body?.endpoint
  if (!validEndpoint(endpoint)) return json({ error: 'Aparelho inválido' }, 400, headers)
  const id = await deviceIdOf(endpoint)

  if (url.pathname === '/push/unsubscribe') {
    await db.batch([
      db.prepare('DELETE FROM push_items WHERE device_id = ?').bind(id),
      db.prepare('DELETE FROM push_devices WHERE id = ?').bind(id),
    ])
    return json({ ok: true }, 200, headers)
  }

  const device = await db.prepare('SELECT id FROM push_devices WHERE id = ?').bind(id).first()
  if (!device) return json({ error: 'Aparelho não inscrito' }, 404, headers)

  if (url.pathname === '/push/sync') {
    await db.prepare('UPDATE push_devices SET last_sync_at = ? WHERE id = ?').bind(now, id).run()
    return json(await saveItems(db, id, body.items, now), 200, headers)
  }

  if (url.pathname === '/push/clicked') {
    const keys = (Array.isArray(body.keys) ? body.keys : []).filter((k) => typeof k === 'string' && KEY_RE.test(k)).slice(0, MAX_ITEMS)
    if (keys.length) {
      await db
        .prepare('UPDATE push_items SET done = 1 WHERE device_id = ?1 AND product_key IN (SELECT value FROM json_each(?2))')
        .bind(id, JSON.stringify(keys))
        .run()
    }
    return json({ ok: true }, 200, headers)
  }

  return json({ error: 'Rota não encontrada' }, 404, headers)
}

// ---------------------------------------------------------------------------
// Rotina de hora em hora

function formatPrice(value, currency) {
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency || 'BRL' }).format(value)
  } catch {
    return `R$ ${Number(value).toFixed(2)}`
  }
}

function nextReminder(item, now) {
  for (let i = item.step; i < REMINDER_OFFSETS_MS.length; i++) {
    const at = item.last_seen_at + REMINDER_OFFSETS_MS[i]
    if (at > now) return { step: i, nextAt: at }
  }
  return { step: REMINDER_OFFSETS_MS.length, nextAt: null }
}

function remindLabel(ms) {
  if (ms < 20 * HOUR_MS) {
    const hours = Math.max(1, Math.round(ms / HOUR_MS))
    return `Lembrar em ${hours} hora${hours === 1 ? '' : 's'}`
  }
  const days = Math.max(1, Math.round(ms / DAY_MS))
  return `Lembrar em ${days} dia${days === 1 ? '' : 's'}`
}

const isDrop = (item) => item.price <= item.seen_price * DROP_RATIO
const withUtm = (url) => `${url}${url.includes('?') ? '&' : '?'}utm_source=lembrete&utm_medium=push&utm_campaign=acompanhando`

// Conteúdo da notificação (lido pelo public/push-sw.js). Um produto: o produto,
// com "Ver produto na loja"; vários: a lista.
function buildNotification(siteUrl, items, nextLabel) {
  const drops = items.filter(isDrop)
  if (items.length === 1) {
    const item = items[0]
    const price = formatPrice(item.price, item.currency)
    const store = item.store ? ` na ${item.store}` : ''
    return {
      title: drops.length ? 'Baixou de preço!' : 'Estamos acompanhando este produto pra você',
      body: drops.length
        ? `${item.name}: de ${formatPrice(item.seen_price, item.currency)} por ${price}${store}. Deseja comprar agora?`
        : `${item.name} — ${price}${store}. Deseja comprar agora?`,
      image: item.image || undefined,
      url: withUtm(`${siteUrl}/${item.product_key}/`),
      storeUrl: item.link,
      keys: [item.product_key],
      actions: [
        { action: 'store', title: item.store ? `Ver produto na ${item.store}` : 'Ver produto na loja' },
        ...(nextLabel ? [{ action: 'later', title: nextLabel }] : []),
      ],
    }
  }
  const first = drops[0] || items[0]
  return {
    title: drops.length
      ? `Baixou de preço: ${first.name}`
      : `Estamos acompanhando ${items.length} produtos pra você`,
    body: drops.length
      ? `De ${formatPrice(first.seen_price, first.currency)} por ${formatPrice(first.price, first.currency)}, e mais ${items.length - 1} que você viu. Deseja comprar agora?`
      : `${items.slice(0, 3).map((i) => i.name).join(' · ')}. Deseja comprar agora?`,
    image: first.image || undefined,
    url: `${withUtm(`${siteUrl}/favoritos/`)}#acompanhando`,
    keys: items.map((i) => i.product_key),
    actions: [{ action: 'open', title: 'Ver os produtos' }, ...(nextLabel ? [{ action: 'later', title: nextLabel }] : [])],
  }
}

async function refreshPrices(env, db, now) {
  const siteUrl = (env.SITE_URL || SUBJECT).replace(/\/$/, '')
  const { results } = await db
    .prepare(
      'SELECT product_key FROM push_items WHERE done = 0 AND checked_at < ? GROUP BY product_key ORDER BY MIN(checked_at) LIMIT ?'
    )
    .bind(now - CHECK_EVERY_MS, MAX_PRICE_FETCH)
    .all()
  if (!results.length) return
  const prices = []
  const gone = []
  await Promise.all(
    results.map(async ({ product_key: key }) => {
      try {
        const res = await fetch(`${siteUrl}/data/products/${key}.json`, { cf: { cacheTtl: 600 } })
        if (res.status === 404) return gone.push(key)
        if (!res.ok) return
        const product = await res.json()
        if (typeof product.searchPrice === 'number' && product.searchPrice > 0) prices.push({ k: key, p: product.searchPrice })
      } catch {
        // rede: tenta na próxima rodada
      }
    })
  )
  const statements = []
  if (prices.length) {
    const payload = JSON.stringify(prices)
    statements.push(
      db
        .prepare(
          `UPDATE push_items SET
             price = (SELECT json_extract(j.value, '$.p') FROM json_each(?1) j WHERE json_extract(j.value, '$.k') = push_items.product_key),
             checked_at = ?2
           WHERE done = 0 AND product_key IN (SELECT json_extract(value, '$.k') FROM json_each(?1))`
        )
        .bind(payload, now),
      // Queda nova (5% abaixo do que a pessoa viu e da última já avisada): lembra agora.
      db
        .prepare(
          `UPDATE push_items SET next_at = ?2
           WHERE done = 0 AND product_key IN (SELECT json_extract(value, '$.k') FROM json_each(?1))
             AND price <= seen_price * ${DROP_RATIO}
             AND (drop_alert_price IS NULL OR price <= drop_alert_price * ${DROP_RATIO})
             AND (next_at IS NULL OR next_at > ?2)`
        )
        .bind(payload, now)
    )
  }
  if (gone.length) {
    statements.push(db.prepare('DELETE FROM push_items WHERE product_key IN (SELECT value FROM json_each(?))').bind(JSON.stringify(gone)))
  }
  if (statements.length) await db.batch(statements)
}

async function sendDueReminders(env, db, now) {
  const privateJwk = JSON.parse(env.VAPID_PRIVATE_JWK)
  const siteUrl = (env.SITE_URL || SUBJECT).replace(/\/$/, '')
  const { results } = await db
    .prepare(
      `SELECT i.*, d.endpoint, d.p256dh, d.auth FROM push_items i JOIN push_devices d ON d.id = i.device_id
       WHERE i.done = 0 AND i.next_at IS NOT NULL AND i.next_at <= ?1 AND d.last_push_at <= ?2
       ORDER BY i.next_at LIMIT 300`
    )
    .bind(now, now - MIN_GAP_MS)
    .all()
  const byDevice = new Map()
  for (const row of results) {
    if (!byDevice.has(row.device_id)) {
      if (byDevice.size >= MAX_PUSH_PER_RUN) continue
      byDevice.set(row.device_id, [])
    }
    byDevice.get(row.device_id).push(row)
  }
  const updates = []
  const finished = []
  const pushedDevices = []
  const goneDevices = []
  await Promise.all(
    [...byDevice.entries()].map(async ([deviceId, items]) => {
      items.sort((a, b) => Number(isDrop(b)) - Number(isDrop(a)) || b.last_seen_at - a.last_seen_at)
      const nexts = items.map((item) => nextReminder(item, now))
      const soonest = nexts.map((n) => n.nextAt).filter((n) => n != null).sort((a, b) => a - b)[0]
      const notification = buildNotification(siteUrl, items, soonest ? remindLabel(soonest - now) : null)
      const first = items[0]
      let status
      try {
        status = await sendWebPush({ endpoint: first.endpoint, p256dh: first.p256dh, auth: first.auth }, JSON.stringify(notification), {
          publicKey: env.VAPID_PUBLIC_KEY,
          privateJwk,
          subject: SUBJECT,
        })
      } catch (error) {
        console.log('push: falha de rede', String(error))
        return
      }
      if (status === 404 || status === 410) return goneDevices.push(deviceId)
      if (status < 200 || status >= 300) return console.log('push: serviço respondeu', status)
      pushedDevices.push(deviceId)
      items.forEach((item, index) => {
        const next = nexts[index]
        if (next.nextAt == null && now - item.last_seen_at >= KEEP_MS) {
          finished.push({ d: deviceId, k: item.product_key })
        } else {
          updates.push({ d: deviceId, k: item.product_key, s: next.step, n: next.nextAt, a: isDrop(item) ? item.price : item.drop_alert_price })
        }
      })
    })
  )
  const statements = []
  if (updates.length) {
    const lookup = (field) =>
      `(SELECT json_extract(j.value, '$.${field}') FROM json_each(?1) j WHERE json_extract(j.value, '$.d') = push_items.device_id AND json_extract(j.value, '$.k') = push_items.product_key)`
    statements.push(
      db
        .prepare(
          `UPDATE push_items SET step = ${lookup('s')}, next_at = ${lookup('n')}, drop_alert_price = ${lookup('a')}
           WHERE EXISTS (SELECT 1 FROM json_each(?1) j WHERE json_extract(j.value, '$.d') = push_items.device_id AND json_extract(j.value, '$.k') = push_items.product_key)`
        )
        .bind(JSON.stringify(updates))
    )
  }
  if (finished.length) {
    statements.push(
      db
        .prepare(
          `DELETE FROM push_items WHERE EXISTS (SELECT 1 FROM json_each(?1) j WHERE json_extract(j.value, '$.d') = push_items.device_id AND json_extract(j.value, '$.k') = push_items.product_key)`
        )
        .bind(JSON.stringify(finished))
    )
  }
  if (pushedDevices.length) {
    statements.push(db.prepare('UPDATE push_devices SET last_push_at = ?2 WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(pushedDevices), now))
  }
  if (goneDevices.length) {
    const gone = JSON.stringify(goneDevices)
    statements.push(
      db.prepare('DELETE FROM push_items WHERE device_id IN (SELECT value FROM json_each(?))').bind(gone),
      db.prepare('DELETE FROM push_devices WHERE id IN (SELECT value FROM json_each(?))').bind(gone)
    )
  }
  if (statements.length) await db.batch(statements)
  console.log(`push: ${pushedDevices.length} notificações, ${goneDevices.length} aparelhos removidos`)
}

export async function runPushReminders(env) {
  const db = env.REGISTRY_DB
  if (!db || !env.VAPID_PRIVATE_JWK || !env.VAPID_PUBLIC_KEY) {
    console.log('push: falta REGISTRY_DB, VAPID_PUBLIC_KEY ou o secret VAPID_PRIVATE_JWK')
    return
  }
  const now = Date.now()
  await refreshPrices(env, db, now)
  await sendDueReminders(env, db, now)
  // Limpeza: visita há mais de 35 dias, e aparelho sem lista há mais de 35 dias.
  await db.batch([
    db.prepare('DELETE FROM push_items WHERE last_seen_at < ?').bind(now - GRACE_MS),
    db
      .prepare('DELETE FROM push_devices WHERE last_sync_at < ? AND id NOT IN (SELECT DISTINCT device_id FROM push_items)')
      .bind(now - GRACE_MS),
  ])
}
