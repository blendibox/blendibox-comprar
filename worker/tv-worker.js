// App de TV (tv-app/): favoritos e vitrine do Smart Hub com o app fechado.
//
// O app manda os produtos que a pessoa abriu (POST /tv/sync), identificado só
// por um código anônimo da TV (hash do aparelho, sem e-mail nem nome). A
// rotina diária (mesmo cron do aviso por e-mail) busca os preços atuais e,
// quando o serviço de segundo plano da TV roda, ele pede a vitrine pronta em
// GET /tv/preview?d=<código> e mostra ao passar sobre o ícone do app.
//
// KV (mesmo binding PRICE_WATCH, prefixo tv:):
//   tv:index        lista de códigos de TV
//   tv:dev:<id>     { items: [...], updatedAt } — expira 180 dias após a última sincronização
//
// POST /tv/forget apaga a lista da TV (quando a pessoa desliga os avisos no app).
//   tv:prices       { "<loja>/<slug>": { p: preço, t: quando conferiu } }
//   tv:drops        quedas do dia (top-price-drops.json do site), pra vitrine

const MAX_ITEMS = 60
const MAX_FETCH_PER_RUN = 40 // limite de sub-requisições do plano do Worker
const ID_RE = /^[a-f0-9]{16,64}$/
const DEVICE_TTL = 180 * 24 * 60 * 60 // segundos

const tvHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json',
}

function reply(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: tvHeaders })
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export async function handleTv(request, env, url) {
  if (request.method === 'OPTIONS') return new Response(null, { headers: tvHeaders })
  if (!env.PRICE_WATCH) return reply({ error: 'KV não configurado' }, 500)

  if (url.pathname === '/tv/sync' && request.method === 'POST') {
    let body
    try {
      body = await request.json()
    } catch {
      return reply({ error: 'JSON inválido' }, 400)
    }
    const id = str(body.device, 64)
    if (!ID_RE.test(id)) return reply({ error: 'Código da TV inválido' }, 400)
    const items = (Array.isArray(body.items) ? body.items : []).slice(0, MAX_ITEMS).map((i) => ({
      m: str(i.m, 60),
      s: str(i.s, 200),
      name: str(i.name, 140),
      store: str(i.store, 60),
      img: /^https:\/\//.test(i.img || '') ? str(i.img, 600) : '',
      viewedPrice: num(i.viewedPrice),
    })).filter((i) => i.m && i.s)

    await env.PRICE_WATCH.put(`tv:dev:${id}`, JSON.stringify({ items, updatedAt: new Date().toISOString() }), {
      expirationTtl: DEVICE_TTL,
    })
    const index = JSON.parse((await env.PRICE_WATCH.get('tv:index')) || '[]')
    if (!index.includes(id)) {
      index.push(id)
      await env.PRICE_WATCH.put('tv:index', JSON.stringify(index))
    }
    return reply({ ok: true, items: items.length })
  }

  if (url.pathname === '/tv/forget' && request.method === 'POST') {
    let body
    try {
      body = await request.json()
    } catch {
      return reply({ error: 'JSON inválido' }, 400)
    }
    const id = str(body.device, 64)
    if (!ID_RE.test(id)) return reply({ error: 'Código da TV inválido' }, 400)
    await env.PRICE_WATCH.delete(`tv:dev:${id}`)
    const index = JSON.parse((await env.PRICE_WATCH.get('tv:index')) || '[]')
    if (index.includes(id)) await env.PRICE_WATCH.put('tv:index', JSON.stringify(index.filter((x) => x !== id)))
    return reply({ ok: true })
  }

  if (url.pathname === '/tv/preview' && request.method === 'GET') {
    const id = url.searchParams.get('d') || ''
    if (!ID_RE.test(id)) return reply({ error: 'Código da TV inválido' }, 400)
    const [devRaw, pricesRaw, dropsRaw] = await Promise.all([
      env.PRICE_WATCH.get(`tv:dev:${id}`),
      env.PRICE_WATCH.get('tv:prices'),
      env.PRICE_WATCH.get('tv:drops'),
    ])
    const dev = devRaw ? JSON.parse(devRaw) : { items: [] }
    const prices = pricesRaw ? JSON.parse(pricesRaw) : {}
    const drops = dropsRaw ? JSON.parse(dropsRaw) : []
    return reply(buildPreview(dev.items || [], prices, drops))
  }

  return reply({ error: 'Rota não encontrada' }, 404)
}

// ---------- vitrine (mesmo formato de tv-app/src/preview.js) ----------
function money(v) {
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v)
  } catch {
    return `R$ ${v}`
  }
}
const shortName = (s) => (s.length > 42 ? `${s.slice(0, 40)}…` : s)
const tileImage = (u) => (u ? u.replace(/([?&])w=\d+/, '$1w=360').replace(/([?&])h=\d+/, '$1h=360') : null)

function tile(item, subtitle) {
  return {
    title: shortName(item.name || ''),
    subtitle,
    image_ratio: '1by1',
    image_url: tileImage(item.img),
    action_data: JSON.stringify({ m: item.m, s: item.s }),
    is_playable: false,
  }
}

export function buildPreview(items, prices, drops) {
  const changed = []
  const rest = []
  for (const it of items) {
    if (!it.img) continue
    const cur = prices[`${it.m}/${it.s}`]
    const price = cur && typeof cur.p === 'number' ? cur.p : it.viewedPrice
    if (cur && cur.gone) continue
    const row = { ...it, price }
    if (it.viewedPrice != null && price != null && price !== it.viewedPrice) changed.push(row)
    else rest.push(row)
  }
  const sections = []
  let budget = 40
  if (changed.length) {
    const tiles = changed.slice(0, 15).map((it) => {
      const pct = Math.round((Math.abs(it.price - it.viewedPrice) / it.viewedPrice) * 100)
      return tile(it, `${it.price < it.viewedPrice ? 'Baixou' : 'Subiu'} ${pct || '<1'}% · agora ${money(it.price)}`)
    })
    budget -= tiles.length
    sections.push({ title: 'Seus favoritos mudaram de preço', tiles })
  }
  if (rest.length && budget > 0) {
    const tiles = rest.slice(0, Math.min(budget, 20)).map((it) => tile(it, it.price != null ? money(it.price) : ''))
    budget -= tiles.length
    sections.push({ title: 'Vistos por você', tiles })
  }
  if (drops.length && budget > 0) {
    const tiles = drops.slice(0, Math.min(budget, 10)).map((d) => tile(d, `${money(d.price)}${d.drop ? ` · ↓${d.drop}%` : ''}`))
    sections.push({ title: 'Caiu de preço', tiles })
  }
  return { sections }
}

// ---------- rotina diária ----------
export async function refreshTvPrices(env) {
  if (!env.PRICE_WATCH) return
  const siteUrl = (env.SITE_URL || 'https://comprar.blendibox.com.br').replace(/\/$/, '')
  const index = JSON.parse((await env.PRICE_WATCH.get('tv:index')) || '[]')

  // produtos de todas as TVs (sem repetir)
  const wanted = new Set()
  const liveIds = []
  for (const id of index) {
    const raw = await env.PRICE_WATCH.get(`tv:dev:${id}`)
    if (!raw) continue
    liveIds.push(id)
    for (const it of JSON.parse(raw).items || []) wanted.add(`${it.m}/${it.s}`)
  }
  if (liveIds.length !== index.length) await env.PRICE_WATCH.put('tv:index', JSON.stringify(liveIds))

  const prices = JSON.parse((await env.PRICE_WATCH.get('tv:prices')) || '{}')
  for (const k of Object.keys(prices)) if (!wanted.has(k)) delete prices[k]

  // confere primeiro os que estão há mais tempo sem conferir
  const queue = [...wanted].sort((a, b) => (prices[a]?.t || 0) - (prices[b]?.t || 0)).slice(0, MAX_FETCH_PER_RUN - 1)
  const now = Date.now()
  for (const key of queue) {
    try {
      const res = await fetch(`${siteUrl}/data/products/${key}.json`)
      if (res.status === 404) prices[key] = { p: null, t: now, gone: true }
      else if (res.ok) {
        const p = await res.json()
        if (typeof p.searchPrice === 'number') prices[key] = { p: p.searchPrice, t: now }
      }
    } catch {
      // rede: fica pra próxima rodada
    }
  }
  await env.PRICE_WATCH.put('tv:prices', JSON.stringify(prices))

  // quedas do dia para a vitrine
  try {
    const res = await fetch(`${siteUrl}/data/top-price-drops.json`)
    if (res.ok) {
      const data = await res.json()
      const drops = ((data.all && data.all.items) || []).slice(0, 10).map((d) => ({
        m: d.merchantSlug,
        s: d.slug,
        name: d.productName,
        img: d.awImageUrl,
        price: d.searchPrice,
        drop: d.priceDropPercent || null,
      }))
      await env.PRICE_WATCH.put('tv:drops', JSON.stringify(drops))
    }
  } catch {
    // mantém as quedas anteriores
  }
}
