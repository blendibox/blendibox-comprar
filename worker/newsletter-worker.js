// Cloudflare Worker — a ponte segura entre o site estático e a API do
// Resend (+ KV pra acompanhamento de queda de preço). A chave da API do
// Resend é secreta (não pode aparecer no JS do navegador), então esse Worker
// guarda a chave como secret e é o único lugar que fala com o Resend. Deploy
// com `wrangler deploy` (veja README).
//
// Variáveis de ambiente necessárias (configuradas via `wrangler secret put`):
//   RESEND_API_KEY     — chave secreta da API do Resend
//   RESEND_AUDIENCE_ID — ID da audience criada no painel do Resend (Audiences)
//   ALLOWED_ORIGIN     — origem permitida pro CORS, ex: https://comprar.blendibox.com.br
//
// Variáveis não-secretas (em wrangler.toml, [vars]):
//   RESEND_SEGMENT_ID  — segment da audience alvo do resumo semanal
//   DIGEST_FROM_EMAIL  — remetente dos e-mails automáticos, ex: "Compare Ofertas <ofertas@blendibox.com.br>"
//   SITE_URL           — origem do site publicado, usada pra buscar digest.json/price-drops.json
//
// Binding necessário (KV, ver wrangler.toml):
//   PRICE_WATCH — guarda, por produto (`watch:{merchantSlug}/{slug}`), a lista
//   de e-mails que pediram aviso de queda de preço.
//
// Rotas HTTP (`fetch`):
//   POST /          — cadastro na newsletter geral (Resend Audience)
//   POST /watch     — "avise-me quando baixar de preço" (grava em PRICE_WATCH,
//                      opcionalmente também cadastra na newsletter geral)
//   POST /tv/sync, GET /tv/preview — app de TV (ver tv-worker.js)
//   POST /pin-event — repassa eventos do site à API de Conversões da Pinterest
//                      (ver handlePinterestEvent; precisa do secret
//                      PINTEREST_ACCESS_TOKEN e da var PINTEREST_AD_ACCOUNT_ID)
//
// `scheduled` (Cron Triggers, ver [triggers] em wrangler.toml) tem duas
// rotinas, diferenciadas por `event.cron`:
//   - semanal: dispara o "resumo semanal de ofertas" via Resend Broadcast API
//     usando public/data/digest.json (scripts/generate-digest.mjs).
//   - diária: lê public/data/price-drops.json (scripts/update-price-history.mjs),
//     cruza com PRICE_WATCH e manda um e-mail avulso (não Broadcast, é
//     conteúdo por destinatário) pra cada e-mail que tinha algum produto
//     observado nessa lista. O aviso é único — a entrada é apagada do KV
//     assim que o e-mail é enviado, não fica reavisando todo dia enquanto o
//     preço continuar baixo.

import { handleTv, refreshTvPrices } from './tv-worker.js'
import { handlePush, runPushReminders } from './push-worker.js'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const MAX_WATCH_ITEMS = 20
const DAILY_CRON = '0 9 * * *'
// App de TV: preços dos favoritos das TVs (ver tv-worker.js). Num horário
// separado pra não dividir o limite de sub-requisições com o aviso por e-mail.
const TV_CRON = '30 9 * * *'
// Lembretes da lista "Acompanhando" no aparelho (Web Push, ver push-worker.js):
// de hora em hora, porque o primeiro lembrete é 1 h depois da visita.
const PUSH_CRON = '15 * * * *'
// Rotina diária do site (.github/workflows/deploy.yml: feed, vídeo, Telegram,
// publicação). O agendamento do próprio GitHub começa com horas de atraso
// (marcada pra 06:17, começou às 16:32 e às 23:36 em dez/2026), então quem
// dispara é este Worker, na rodada de hora em hora das 05:15 UTC = 02:15 em
// Brasília (sem horário de verão). Precisa do secret GITHUB_DISPATCH_TOKEN
// (token fine-grained só deste repositório, permissão Actions: leitura e
// escrita). Se o disparo falhar, .github/workflows/daily-watchdog.yml dispara
// a rotina mais tarde e manda e-mail.
const DEPLOY_DISPATCH_UTC_HOUR = 5
const DEPLOY_WORKFLOW_URL =
  'https://api.github.com/repos/blendibox/blendibox-comprar/actions/workflows/deploy.yml/dispatches'

async function dispatchDailyDeploy(env) {
  if (!env.GITHUB_DISPATCH_TOKEN) {
    console.log('[deploy] sem GITHUB_DISPATCH_TOKEN, rotina diária não disparada')
    return
  }
  const res = await fetch(DEPLOY_WORKFLOW_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'compare-ofertas-worker',
    },
    body: JSON.stringify({ ref: 'main' }),
  })
  if (res.status === 204) console.log('[deploy] rotina diária disparada')
  else console.log(`[deploy] falha ao disparar a rotina diária: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`)
}

function corsHeaders(env, request) {
  const allowed = env.ALLOWED_ORIGIN || '*'
  const origin = request?.headers?.get('Origin') || ''
  // Reflete a origem quando é o domínio de produção ou qualquer localhost
  // (dev) — sem abrir pra '*'. localhost só é acessível na máquina do dev.
  const allowOrigin =
    origin && (origin === allowed || /^https?:\/\/localhost(:\d+)?$/.test(origin)) ? origin : allowed
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  }
}

function jsonResponse(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
}

// Cadastra o e-mail na Audience geral do Resend (newsletter semanal) e
// dispara o evento de boas-vindas — usado tanto pelo cadastro direto quanto,
// opcionalmente, pelo cadastro de aviso de queda de preço.
async function addToNewsletterAudience(email, env) {
  const resendResponse = await fetch(`https://api.resend.com/audiences/${env.RESEND_AUDIENCE_ID}/contacts`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, unsubscribed: false }),
  })
  if (!resendResponse.ok) return { ok: false, detail: await resendResponse.text() }

  // Dispara o evento que aciona a automação de boas-vindas configurada no
  // painel do Resend (Automations → trigger de evento custom "subscriber").
  // Best-effort: se isso falhar, o cadastro em si já foi feito com sucesso.
  try {
    await fetch('https://api.resend.com/events/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'subscriber', email }),
    })
  } catch {
    // ignora — cadastro já confirmado, evento é best-effort
  }
  return { ok: true }
}

async function handleNewsletterSignup(request, env, headers) {
  let body
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'JSON inválido' }, 400, headers)
  }

  const email = String(body.email || '').trim().toLowerCase()
  if (!EMAIL_REGEX.test(email)) return jsonResponse({ error: 'E-mail inválido' }, 400, headers)

  const result = await addToNewsletterAudience(email, env)
  if (!result.ok) return jsonResponse({ error: 'Falha ao cadastrar', detail: result.detail }, 502, headers)

  return jsonResponse({ ok: true }, 200, headers)
}

// "Avise-me quando baixar de preço": grava o e-mail contra cada produto
// informado no KV PRICE_WATCH. O checkbox de newsletter geral é uma
// finalidade separada e opcional (LGPD) — só cadastra na Audience se
// `subscribeNewsletter` vier true, nunca por padrão.
async function handleWatch(request, env, headers) {
  if (!env.PRICE_WATCH) {
    return jsonResponse({ error: 'Aviso de queda de preço não configurado neste Worker' }, 500, headers)
  }

  let body
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: 'JSON inválido' }, 400, headers)
  }

  const email = String(body.email || '').trim().toLowerCase()
  if (!EMAIL_REGEX.test(email)) return jsonResponse({ error: 'E-mail inválido' }, 400, headers)

  const items = Array.isArray(body.items) ? body.items.slice(0, MAX_WATCH_ITEMS) : []
  const validItems = items.filter(
    (item) => item && typeof item.merchantSlug === 'string' && typeof item.slug === 'string'
  )
  if (!validItems.length) return jsonResponse({ error: 'Nenhum produto pra acompanhar' }, 400, headers)

  // Índice dos produtos vigiados — o cron itera por ele pra buscar o preço
  // atual de cada um (necessário pra a "meta de preço", que precisa do valor
  // corrente mesmo quando o produto não caiu naquela rodada).
  const indexKey = 'watch:index'
  const indexRaw = await env.PRICE_WATCH.get(indexKey)
  const indexSet = new Set(indexRaw ? JSON.parse(indexRaw) : [])

  for (const item of validItems) {
    const productKey = `${item.merchantSlug}/${item.slug}`
    const key = `watch:${productKey}`
    const raw = await env.PRICE_WATCH.get(key)
    const watchers = raw ? JSON.parse(raw) : []
    // priceAtWatch = baseline (preço quando começou a acompanhar); targetPrice =
    // meta opcional. O aviso dispara na primeira queda abaixo do baseline OU ao
    // atingir a meta — o que vier primeiro (a meta pode nunca ser atingida).
    const priceAtWatch = typeof item.price === 'number' ? item.price : null
    const targetPrice = typeof item.targetPrice === 'number' && item.targetPrice > 0 ? item.targetPrice : null
    const idx = watchers.findIndex((w) => w.email === email)
    if (idx >= 0) {
      if (watchers[idx].active === false) {
        // Já tinha sido avisado antes — reabre o acompanhamento com o preço
        // de agora como novo baseline (senão "cairia" na hora, comparado a
        // um preço de semanas atrás).
        watchers[idx] = {
          ...watchers[idx],
          targetPrice,
          active: true,
          priceAtWatch,
          addedAt: new Date().toISOString(),
          notifiedAt: null,
        }
      } else {
        // Ainda ativo: só atualiza a meta, preserva baseline/addedAt originais.
        watchers[idx] = { ...watchers[idx], targetPrice }
      }
    } else {
      watchers.push({ email, addedAt: new Date().toISOString(), priceAtWatch, targetPrice, active: true })
    }
    await env.PRICE_WATCH.put(key, JSON.stringify(watchers))
    indexSet.add(productKey)
  }
  await env.PRICE_WATCH.put(indexKey, JSON.stringify([...indexSet]))

  if (body.subscribeNewsletter) {
    // Best-effort: se a newsletter geral falhar, o aviso de queda (o que a
    // pessoa realmente pediu) já foi gravado e não deve ser desfeito por isso.
    try {
      await addToNewsletterAudience(email, env)
    } catch {
      // ignora
    }
  }

  return jsonResponse({ ok: true }, 200, headers)
}

// ---------------------------------------------------------------------------
// Pinterest API de Conversões (server-side) — POST /pin-event.
//
// O site NÃO carrega a tag do Pinterest no navegador (a tag 2612469861288 da
// conta mora na loja virtual, via GTM). Em vez disso o navegador avisa este
// Worker de cada evento (page_visit, view_category, signup, lead, custom) e
// ele completa com IP e user-agent REAIS da visita (o navegador não vê o
// próprio IP) e repassa à API v5 da Pinterest com o token, que é secret e
// nunca chega ao navegador nem ao repositório (público).
//
// Variáveis: PINTEREST_AD_ACCOUNT_ID (não-secreta, wrangler.toml) e o secret
// PINTEREST_ACCESS_TOKEN (`wrangler secret put PINTEREST_ACCESS_TOKEN`). Sem
// qualquer um dos dois a rota vira no-op (204) — dá pra fazer o deploy antes
// de gerar o token.
//
// A rota é pública, então só aceita o que o site realmente manda: lista fixa
// de eventos, URL do nosso domínio, tamanho máximo, e descarta robôs. E-mail
// nunca passa por aqui (nem hash) — o pareamento é por IP + user-agent + o
// `epik` (id do clique vindo de um Pin) + o External ID: um código aleatório e
// anônimo do navegador (src/lib/pinterest.ts) que o Worker transforma em
// SHA-256 antes de repassar, então o valor bruto nunca chega à Pinterest.
// ---------------------------------------------------------------------------
const PIN_EVENTS = new Set(['page_visit', 'view_category', 'signup', 'lead', 'custom'])
const PIN_BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|python|curl|wget/i
const PIN_MAX_BODY = 2048
const PIN_MAX_CONTENTS = 5

function pinText(value, max) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null
}

// custom_data.contents: na API da Pinterest id, item_price (texto) e quantity
// (inteiro) são OBRIGATÓRIOS em cada item; nome, categoria e marca são opcionais.
// Item sem os três obrigatórios válidos é descartado inteiro — um item mal formado
// poderia derrubar o evento todo.
function pinContents(list) {
  if (!Array.isArray(list)) return []
  const out = []
  for (const item of list.slice(0, PIN_MAX_CONTENTS)) {
    if (!item || typeof item !== 'object') continue
    const id = pinText(item.id, 80)
    const price = item.itemPrice
    const quantity = item.quantity
    if (!id || typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) continue
    const entry = { id, item_price: price.toFixed(2), quantity }
    const name = pinText(item.itemName, 150)
    const category = pinText(item.itemCategory, 100)
    const brand = pinText(item.itemBrand, 100)
    if (name) entry.item_name = name
    if (category) entry.item_category = category
    if (brand) entry.item_brand = brand
    out.push(entry)
  }
  return out
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function buildPinterestEvent(body, request, env) {
  if (!body || typeof body !== 'object' || !PIN_EVENTS.has(body.eventName)) return null
  if (typeof body.eventId !== 'string' || !/^[\w-]{8,64}$/.test(body.eventId)) return null

  let pageUrl
  try {
    pageUrl = new URL(body.url)
  } catch {
    return null
  }
  if (pageUrl.origin !== new URL(env.SITE_URL).origin) return null

  const ua = request.headers.get('User-Agent') || ''
  const ip = request.headers.get('CF-Connecting-IP') || ''
  // A Pinterest exige IP + user-agent quando não há e-mail; e robô não é visita.
  if (!ua || !ip || PIN_BOT_UA.test(ua)) return null

  const userData = { client_ip_address: ip, client_user_agent: ua }
  if (typeof body.epik === 'string' && /^[\w.-]{6,200}$/.test(body.epik)) userData.click_id = body.epik
  // External ID: só o hash SHA-256 (minúsculo) segue pra Pinterest.
  if (typeof body.externalId === 'string' && /^[\w-]{8,64}$/.test(body.externalId)) {
    userData.external_id = [await sha256Hex(body.externalId.toLowerCase())]
  }

  const customData = {}
  const contentName = pinText(body.contentName, 150)
  const contentCategory = pinText(body.contentCategory, 100)
  const contentBrand = pinText(body.contentBrand, 100)
  if (contentName) customData.content_name = contentName
  if (contentCategory) customData.content_category = contentCategory
  if (contentBrand) customData.content_brand = contentBrand
  const contents = pinContents(body.contents)
  if (contents.length) customData.contents = contents
  if (Array.isArray(body.contentIds)) {
    const ids = body.contentIds.map((id) => pinText(id, 80)).filter(Boolean).slice(0, 10)
    if (ids.length) customData.content_ids = ids
  }
  if (typeof body.value === 'number' && Number.isFinite(body.value) && body.value > 0) {
    customData.value = body.value.toFixed(2)
    customData.currency = /^[A-Z]{3}$/.test(body.currency) ? body.currency : 'BRL'
  }

  return {
    event_name: body.eventName,
    action_source: 'web',
    event_time: Math.floor(Date.now() / 1000),
    event_id: body.eventId,
    // Sem query string: a URL de edição da lista de presentes carrega token.
    event_source_url: `${pageUrl.origin}${pageUrl.pathname}`,
    user_data: userData,
    custom_data: customData,
  }
}

function postToPinterest(event, env) {
  return fetch(`https://api.pinterest.com/v5/ad_accounts/${encodeURIComponent(env.PINTEREST_AD_ACCOUNT_ID)}/events`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.PINTEREST_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: [event] }),
  })
}

async function forwardToPinterest(event, env) {
  try {
    let res = await postToPinterest(event, env)
    // Rede de segurança: se a Pinterest recusar (400) um evento com os dados de
    // produto (`contents`/`content_brand`), reenvia UMA vez sem eles — perder o
    // detalhe do produto é melhor do que perder a visita inteira.
    if (res.status === 400 && (event.custom_data?.contents || event.custom_data?.content_brand)) {
      console.error('pin-event: 400 com dados de produto, reenviando sem eles:', (await res.text()).slice(0, 300))
      const { contents, content_brand: brand, ...customData } = event.custom_data
      res = await postToPinterest({ ...event, custom_data: customData }, env)
    }
    if (!res.ok) console.error('pin-event: Pinterest respondeu', res.status, (await res.text()).slice(0, 300))
  } catch (err) {
    console.error('pin-event: falha de rede', String(err).slice(0, 200))
  }
}

async function handlePinterestEvent(request, env, ctx, headers) {
  const noContent = new Response(null, { status: 204, headers })
  if (!env.PINTEREST_ACCESS_TOKEN || !env.PINTEREST_AD_ACCOUNT_ID) return noContent

  let body
  try {
    // text/plain no cliente evita o preflight do CORS (sendBeacon/keepalive).
    const raw = await request.text()
    if (raw.length > PIN_MAX_BODY) return jsonResponse({ error: 'Corpo grande demais' }, 413, headers)
    body = JSON.parse(raw)
  } catch {
    return jsonResponse({ error: 'JSON inválido' }, 400, headers)
  }

  const event = await buildPinterestEvent(body, request, env)
  if (event) ctx.waitUntil(forwardToPinterest(event, env))
  return noContent
}

export default {
  async fetch(request, env, ctx) {
    const headers = corsHeaders(env, request)
    const url = new URL(request.url)

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers })
    }

    // Webhook da Awin (Transaction Notifications) — server-to-server, sem CORS.
    if (url.pathname === '/awin-transaction' && request.method === 'POST') {
      return handleAwinTransaction(request, env, ctx)
    }

    // App de TV (favoritos + vitrine do Smart Hub) — CORS próprio, aberto.
    if (url.pathname.startsWith('/tv/')) {
      return handleTv(request, env, url)
    }

    // Notificações no aparelho da lista "Acompanhando" (Web Push).
    if (url.pathname.startsWith('/push/')) {
      return handlePush(request, env, url, headers)
    }

    // API da lista de presentes (Fase 1).
    if (url.pathname === '/registry' || url.pathname.startsWith('/registry/')) {
      return handleRegistry(request, env, url, headers)
    }

    // Rotas existentes (newsletter/watch) — só POST.
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Método não permitido' }, 405, headers)
    }
    if (url.pathname === '/watch') return handleWatch(request, env, headers)
    if (url.pathname === '/pin-event') return handlePinterestEvent(request, env, ctx, headers)
    return handleNewsletterSignup(request, env, headers)
  },

  async scheduled(event, env, ctx) {
    if (event.cron === DAILY_CRON) {
      ctx.waitUntil(checkPriceDropsAndNotify(env))
    } else if (event.cron === TV_CRON) {
      ctx.waitUntil(refreshTvPrices(env))
    } else if (event.cron === PUSH_CRON) {
      // precisa vir antes do else: qualquer outro horário cai na newsletter semanal
      // O disparo vai antes dos lembretes: os dois dividem o limite de 50
      // sub-requisições da execução, e os lembretes usam até ~45.
      // DEPLOY_DISPATCH_TEST_HOUR (var opcional, ex. "2026-12-11T15"): disparo
      // único de teste naquela data e hora UTC; depois dela não faz nada.
      const when = new Date(event.scheduledTime)
      const testHour = env.DEPLOY_DISPATCH_TEST_HOUR
      if (when.getUTCHours() === DEPLOY_DISPATCH_UTC_HOUR || (testHour && when.toISOString().startsWith(testHour))) {
        ctx.waitUntil(dispatchDailyDeploy(env).catch((err) => console.log(`[deploy] erro: ${err}`)))
      }
      ctx.waitUntil(runPushReminders(env))
    } else {
      ctx.waitUntil(sendWeeklyDigest(env))
    }
  },
}

function formatPrice(value, currency) {
  try {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency || 'BRL' }).format(value)
  } catch {
    return `${value} ${currency}`
  }
}

// Foto que só abre em navegador (loja que recusa servidores, inclusive o proxy de
// imagens do Gmail): no e-mail vai o nosso aviso. Ver storePhotoFallback.
function emailImage(url) {
  return /^https:\/\/www\.gigantec\.com\.br\//i.test(url || '')
    ? 'https://comprar.blendibox.com.br/foto-indisponivel.png'
    : url
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// Assunto/título do resumo semanal. Em época comemorativa o generate-digest.mjs
// grava `subject`/`heading`/`season` no digest.json; sem eles (digest antigo ou
// fora de época) fica o texto de sempre.
const DEFAULT_DIGEST_TITLE = 'Ofertas da semana no Compare Ofertas'

// generate-digest.mjs só grava previousPrice em queda verificada (preço atual
// abaixo do preço habitual monitorado). Digest antigo, ou loja sem queda
// verificada, vem sem o campo e o item segue só com o preço de hoje.
function hasDrop(item) {
  return typeof item.previousPrice === 'number' && typeof item.price === 'number' && item.price < item.previousPrice
}

const DROP_FOOTNOTE = '“De” é o preço habitual que monitoramos nessa loja nos últimos meses.'

function buildDigestHtml(digest) {
  const seasonHtml = digest.season?.url
    ? `<p style="margin:0 0 16px;font-size:14px;color:#444;">
        ${escapeHtml(digest.season.label)}: veja também as
        <a href="${escapeHtml(digest.season.url)}" style="color:#db2777;font-weight:700;">quedas de preço confirmadas</a>.
      </p>`
    : ''
  const itemsHtml = digest.items
    .map(
      (item) => `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
            <a href="${item.url}" style="text-decoration:none;color:inherit;display:flex;gap:12px;align-items:center;">
              <img src="${emailImage(item.image)}" width="72" height="72" style="border-radius:8px;background:#fafafa;object-fit:contain;" alt="${escapeHtml(item.productName)}" />
              <span>
                <span style="display:block;font-size:11px;color:#888;text-transform:uppercase;">${escapeHtml(item.merchantDisplayName)}</span>
                <span style="display:block;font-size:14px;color:#111;margin:2px 0;">${escapeHtml(item.productName)}</span>
                ${
                  hasDrop(item)
                    ? `<span style="display:block;font-size:12px;color:#888;">De <span style="text-decoration:line-through;">${formatPrice(item.previousPrice, item.currency)}</span> por</span>`
                    : ''
                }
                <span style="display:block;font-size:16px;font-weight:700;color:#0a7d3f;">${formatPrice(item.price, item.currency)}</span>
              </span>
            </a>
          </td>
        </tr>`
    )
    .join('')

  const couponsHtml = digest.coupons.length
    ? `
      <h3 style="margin:24px 0 8px;font-size:15px;">Cupons ativos</h3>
      ${digest.coupons
        .map(
          (c) => `
        <p style="margin:0 0 8px;font-size:13px;color:#444;">
          <strong>${escapeHtml(c.advertiser)}:</strong> ${escapeHtml(c.title)}
          — código <code style="background:#fdf2f8;color:#db2777;padding:2px 8px;border-radius:4px;">${escapeHtml(c.code)}</code>
        </p>`
        )
        .join('')}`
    : ''

  return `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;">
      <h2 style="color:#0f172a;">${escapeHtml(digest.heading || DEFAULT_DIGEST_TITLE)}</h2>
      ${seasonHtml}
      <table style="width:100%;border-collapse:collapse;">${itemsHtml}</table>
      ${digest.items.some(hasDrop) ? `<p style="margin:8px 0 0;font-size:11px;color:#888;">${DROP_FOOTNOTE}</p>` : ''}
      ${couponsHtml}
      <p style="margin-top:24px;font-size:12px;color:#888;">
        Você recebeu esse e-mail porque assinou a newsletter do Compare Ofertas.
        {{{RESEND_UNSUBSCRIBE_URL}}}
      </p>
    </div>`
}

// Versão em texto puro do mesmo conteúdo — e-mails só-HTML (sem a parte
// text/plain) são um sinal que filtros de spam penalizam.
function buildDigestText(digest) {
  const lines = [digest.heading || DEFAULT_DIGEST_TITLE, '']

  if (digest.season?.url) {
    lines.push(`${digest.season.label}: veja também as quedas de preço confirmadas:`)
    lines.push(digest.season.url)
    lines.push('')
  }

  for (const item of digest.items) {
    lines.push(`${item.merchantDisplayName} — ${item.productName}`)
    lines.push(
      hasDrop(item)
        ? `De ${formatPrice(item.previousPrice, item.currency)} por ${formatPrice(item.price, item.currency)}`
        : `${formatPrice(item.price, item.currency)}`
    )
    lines.push(item.url)
    lines.push('')
  }
  if (digest.items.some(hasDrop)) {
    lines.push(DROP_FOOTNOTE)
    lines.push('')
  }

  if (digest.coupons.length) {
    lines.push('Cupons ativos:')
    for (const c of digest.coupons) {
      lines.push(`- ${c.advertiser}: ${c.title} — código ${c.code}`)
    }
    lines.push('')
  }

  lines.push('Você recebeu esse e-mail porque assinou a newsletter do Compare Ofertas.')
  lines.push('{{{RESEND_UNSUBSCRIBE_URL}}}')

  return lines.join('\n')
}

async function sendWeeklyDigest(env) {
  const siteUrl = (env.SITE_URL || 'https://comprar.blendibox.com.br').replace(/\/$/, '')
  const digestRes = await fetch(`${siteUrl}/data/digest.json`)
  if (!digestRes.ok) {
    console.error(`sendWeeklyDigest: falha ao buscar digest.json (HTTP ${digestRes.status})`)
    return
  }
  const digest = await digestRes.json()
  if (!digest.items?.length) {
    console.error('sendWeeklyDigest: digest.json sem items, nada pra enviar')
    return
  }

  const broadcastRes = await fetch('https://api.resend.com/broadcasts', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      segment_id: env.RESEND_SEGMENT_ID,
      from: env.DIGEST_FROM_EMAIL,
      subject: digest.subject || DEFAULT_DIGEST_TITLE,
      name: `Resumo semanal ${new Date().toISOString().slice(0, 10)}`,
      html: buildDigestHtml(digest),
      text: buildDigestText(digest),
      send: true,
    }),
  })

  const broadcastBody = await broadcastRes.text()
  if (!broadcastRes.ok) {
    console.error(`sendWeeklyDigest: Resend recusou o broadcast (HTTP ${broadcastRes.status}): ${broadcastBody}`)
  } else {
    console.log(`sendWeeklyDigest: broadcast criado com sucesso: ${broadcastBody}`)
  }
}

function buildPriceDropEmailHtml(products, siteUrl) {
  const itemsHtml = products
    .map(
      (p) => `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #e5e7eb;">
            <a href="${siteUrl}/${p.merchantSlug}/${p.slug}" style="text-decoration:none;color:inherit;display:flex;gap:12px;align-items:center;">
              <img src="${emailImage(p.awImageUrl)}" width="72" height="72" style="border-radius:8px;background:#fafafa;object-fit:contain;" alt="${escapeHtml(p.productName)}" />
              <span>
                <span style="display:block;font-size:11px;color:#888;text-transform:uppercase;">${escapeHtml(p.merchantDisplayName)}</span>
                <span style="display:block;font-size:14px;color:#111;margin:2px 0;">${escapeHtml(p.productName)}</span>
                <span style="display:block;font-size:16px;font-weight:700;color:#0a7d3f;">
                  ${formatPrice(p.searchPrice, p.currency)}
                  ${p.priceDropPercent != null ? `<span style="font-size:12px;font-weight:700;color:#db2777;">(-${p.priceDropPercent}%)</span>` : ''}
                </span>
                ${
                  p.targetPrice != null
                    ? p.reachedTarget
                      ? `<span style="display:block;font-size:12px;font-weight:700;color:#0a7d3f;">✓ chegou à sua meta de ${formatPrice(p.targetPrice, p.currency)}!</span>`
                      : `<span style="display:block;font-size:12px;color:#888;">Ainda não é a sua meta (${formatPrice(p.targetPrice, p.currency)}), mas o preço caiu — resolvemos te avisar mesmo assim.</span>`
                    : ''
                }
              </span>
            </a>
          </td>
        </tr>`
    )
    .join('')

  return `
    <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;">
      <h2 style="color:#0f172a;">O preço caiu 📉</h2>
      <p style="color:#444;font-size:14px;">
        ${products.length === 1 ? 'Um produto' : `${products.length} produtos`} que você marcou pra acompanhar no
        Compare Ofertas ${products.length === 1 ? 'baixou' : 'baixaram'} de preço:
      </p>
      <table style="width:100%;border-collapse:collapse;">${itemsHtml}</table>
      <p style="margin-top:24px;font-size:12px;color:#888;">
        Você recebeu esse e-mail porque pediu, na página de Favoritos do Compare Ofertas, pra ser avisado quando
        esse(s) produto(s) baixasse(m) de preço. Esse aviso é único — não vamos mandar de novo pra essa mesma queda.
      </p>
    </div>`
}

function buildPriceDropEmailText(products, siteUrl) {
  const lines = ['O preço caiu!', '']
  for (const p of products) {
    lines.push(`${p.merchantDisplayName} — ${p.productName}`)
    lines.push(`${formatPrice(p.searchPrice, p.currency)}${p.priceDropPercent != null ? ` (-${p.priceDropPercent}%)` : ''}`)
    if (p.targetPrice != null) {
      lines.push(
        p.reachedTarget
          ? `✓ chegou à sua meta de ${formatPrice(p.targetPrice, p.currency)}!`
          : `Ainda não é a sua meta (${formatPrice(p.targetPrice, p.currency)}), mas o preço caiu — avisamos mesmo assim.`
      )
    }
    lines.push(`${siteUrl}/${p.merchantSlug}/${p.slug}`)
    lines.push('')
  }
  lines.push(
    'Você recebeu esse e-mail porque pediu, na página de Favoritos do Compare Ofertas, pra ser avisado quando esse(s) produto(s) baixasse(m) de preço. Esse aviso é único — não vamos mandar de novo pra essa mesma queda.'
  )
  return lines.join('\n')
}

async function sendPriceDropEmail(email, products, env, siteUrl) {
  const subject =
    products.length === 1
      ? `Baixou de preço: ${products[0].productName}`
      : `${products.length} produtos que você acompanha baixaram de preço`

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.DIGEST_FROM_EMAIL,
      to: email,
      subject,
      html: buildPriceDropEmailHtml(products, siteUrl),
      text: buildPriceDropEmailText(products, siteUrl),
    }),
  })

  if (!res.ok) {
    console.error(`sendPriceDropEmail: falha ao enviar pra ${email} (HTTP ${res.status}): ${await res.text()}`)
  }
}

// Roda todo dia (DAILY_CRON): pra cada produto vigiado (índice `watch:index`),
// busca o preço atual e avisa cada watcher na PRIMEIRA queda abaixo do baseline
// OU ao atingir a meta (o que vier primeiro). Agrupa por e-mail antes de enviar.
async function checkPriceDropsAndNotify(env) {
  if (!env.PRICE_WATCH) {
    console.error('checkPriceDropsAndNotify: binding PRICE_WATCH não configurado')
    return
  }

  const siteUrl = (env.SITE_URL || 'https://comprar.blendibox.com.br').replace(/\/$/, '')

  const indexRaw = await env.PRICE_WATCH.get('watch:index')
  const productKeys = indexRaw ? JSON.parse(indexRaw) : []
  if (!productKeys.length) return

  // Fallback pra watchers legados (sem baseline nem meta): usa a lista de quedas
  // da rodada. Novos watchers não dependem disso (comparam com o preço atual).
  const droppedSet = new Set()
  try {
    const dres = await fetch(`${siteUrl}/data/price-drops.json`)
    if (dres.ok) for (const d of await dres.json()) droppedSet.add(`${d.merchantSlug}/${d.slug}`)
  } catch {
    // sem price-drops.json — segue (só afeta watcher legado)
  }

  const byEmail = new Map()
  const nextIndex = []

  for (const productKey of productKeys) {
    const key = `watch:${productKey}`
    const raw = await env.PRICE_WATCH.get(key)
    if (!raw) continue // sem watchers — sai do índice
    const watchers = JSON.parse(raw)

    // Preço atual do produto (necessário pra a meta, que não depende de "queda
    // na rodada"). Se não conseguir agora, mantém os watchers pra próxima vez.
    const sep = productKey.indexOf('/')
    const merchantSlug = productKey.slice(0, sep)
    const slug = productKey.slice(sep + 1)
    let product = null
    try {
      const pres = await fetch(`${siteUrl}/data/products/${merchantSlug}/${slug}.json`)
      if (pres.ok) product = await pres.json()
    } catch {
      // ignora — tratado abaixo
    }
    if (!product || typeof product.searchPrice !== 'number') {
      await env.PRICE_WATCH.put(key, JSON.stringify(watchers))
      nextIndex.push(productKey)
      continue
    }
    const current = product.searchPrice

    // Histórico nunca é apagado — quem já foi avisado antes (active: false)
    // fica no array, só não é reavaliado de novo. Isso preserva pra sempre
    // quem já usou o recurso, em vez de perder o registro assim que o aviso
    // sai (o que antes deixava a única fonte desse dado ser o histórico de
    // envio da própria Resend).
    const updatedWatchers = []
    let hasActive = false
    for (const w of watchers) {
      if (w.active === false) {
        updatedWatchers.push(w)
        continue
      }
      const baseline = typeof w.priceAtWatch === 'number' ? w.priceAtWatch : null
      const target = typeof w.targetPrice === 'number' ? w.targetPrice : null
      const reachedTarget = target != null && current <= target
      const droppedBelowBaseline = baseline != null && current < baseline
      const legacyDrop = baseline == null && target == null && droppedSet.has(productKey)

      if (reachedTarget || droppedBelowBaseline || legacyDrop) {
        const ref = baseline != null ? baseline : typeof product.previousPrice === 'number' ? product.previousPrice : null
        const priceDropPercent = ref != null && ref > current ? Math.round(((ref - current) / ref) * 100) : null
        const info = {
          merchantSlug: product.merchantSlug,
          slug: product.slug,
          productName: product.productName,
          merchantDisplayName: product.merchantDisplayName,
          awImageUrl: product.awImageUrl,
          searchPrice: current,
          currency: product.currency,
          previousPrice: ref,
          priceDropPercent,
          targetPrice: target,
          reachedTarget,
        }
        if (!byEmail.has(w.email)) byEmail.set(w.email, [])
        byEmail.get(w.email).push(info)
        updatedWatchers.push({ ...w, active: false, notifiedAt: new Date().toISOString() })
      } else {
        updatedWatchers.push(w)
        hasActive = true
      }
    }
    // Grava o histórico completo sempre. Só sai do índice diário (deixa de
    // ser checado) quando não sobra ninguém ativo — reentra sozinho se
    // alguém assinar de novo pro mesmo produto (ver handleWatch).
    await env.PRICE_WATCH.put(key, JSON.stringify(updatedWatchers))
    if (hasActive) nextIndex.push(productKey)
  }

  await env.PRICE_WATCH.put('watch:index', JSON.stringify(nextIndex))

  for (const [email, products] of byEmail) {
    await sendPriceDropEmail(email, products, env, siteUrl)
  }

  console.log(
    `checkPriceDropsAndNotify: ${byEmail.size} e-mail(s) enviado(s), ${productKeys.length} produto(s) vigiado(s).`
  )
}

// ---------------------------------------------------------------------------
// Lista de presentes (Fase 1) — D1 REGISTRY_DB. Ver worker/registry-schema.sql
// e docs/lista-presentes-spec.md. Estados do item:
//   disponível -> com interesse (alguém clicou) -> comprado (Awin confirmou).
// A compra SÓ é marcada pelo webhook da Awin, casada pelo clickref.
// ---------------------------------------------------------------------------

const EVENT_TYPES = [
  'casamento',
  'aniversario',
  'mesversario',
  'quinze-anos',
  'cha-bebe',
  'cha-casa',
  'pet',
  'formatura',
  'cha',
  'outro',
]

// Transforma texto num slug pra URL (sem acento, minúsculo, hífens) — usado
// pro id "amigável" da lista (ex.: "casamento-ana-e-joao-x7k2p9").
function slugifyRegistry(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

function randomToken(len) {
  const bytes = new Uint8Array(len)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => (b % 36).toString(36)).join('')
}

// Anexa o clickref ao deeplink de afiliado da Awin — volta no webhook da
// transação e é como casamos a compra ao item exato.
function appendClickref(deeplink, clickref) {
  const sep = deeplink.includes('?') ? '&' : '?'
  return `${deeplink}${sep}clickref=${encodeURIComponent(clickref)}`
}

// O formato exato do payload da Transaction Notification varia; tenta os
// locais mais prováveis do clickref (Click-source data ligado no painel).
function extractClickref(t) {
  return (
    t.clickRef ?? t.clickref ?? t.clickRefs?.clickRef ?? t.clickRefs?.clickref ?? t.clickSourceData?.clickRef ?? null
  )
}

async function handleRegistry(request, env, url, headers) {
  if (!env.REGISTRY_DB) return jsonResponse({ error: 'Lista de presentes não configurada neste Worker' }, 500, headers)

  const parts = url.pathname.split('/').filter(Boolean) // ['registry', id?, 'items'?, itemId?, action?]
  const method = request.method

  if (parts.length === 1 && method === 'POST') return createRegistry(request, env, headers)

  const id = parts[1]
  if (!id) return jsonResponse({ error: 'Rota inválida' }, 404, headers)

  if (parts.length === 2 && method === 'GET') return getRegistry(id, env, headers)
  if (parts.length === 3 && parts[2] === 'access' && method === 'POST') return registerGuest(id, request, env, headers)
  if (parts.length === 3 && parts[2] === 'items' && method === 'POST') return addItem(id, request, env, headers)
  if (parts.length === 4 && parts[2] === 'items' && method === 'DELETE') return removeItem(id, parts[3], request, env, headers)
  if (parts.length === 5 && parts[2] === 'items' && parts[4] === 'interest' && method === 'POST')
    return recordInterest(id, parts[3], request, env, headers)

  return jsonResponse({ error: 'Rota não encontrada' }, 404, headers)
}

async function createRegistry(request, env, headers) {
  const body = await request.json().catch(() => null)
  if (!body) return jsonResponse({ error: 'JSON inválido' }, 400, headers)

  const ownerEmail = String(body.ownerEmail || '').trim().toLowerCase()
  const title = String(body.title || '').trim().slice(0, 120)
  const eventType = EVENT_TYPES.includes(body.eventType) ? body.eventType : 'outro'
  const eventDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.eventDate || '')) ? body.eventDate : null
  if (!EMAIL_REGEX.test(ownerEmail)) return jsonResponse({ error: 'E-mail inválido' }, 400, headers)
  if (!title) return jsonResponse({ error: 'Título obrigatório' }, 400, headers)

  // ID amigável na URL: código personalizado (se informado e ainda livre) ou
  // gerado do título + sufixo curto pra garantir unicidade e legibilidade.
  let id
  if (body.customId != null && String(body.customId).trim() !== '') {
    const custom = slugifyRegistry(body.customId)
    if (custom.length < 3) return jsonResponse({ error: 'O código precisa ter pelo menos 3 letras ou números.' }, 400, headers)
    const taken = await env.REGISTRY_DB.prepare('SELECT id FROM registries WHERE id=?').bind(custom).first()
    if (taken) return jsonResponse({ error: 'Esse código já está em uso — escolha outro.' }, 409, headers)
    id = custom
  } else {
    const base = slugifyRegistry(title) || 'lista'
    for (let i = 0; i < 4 && !id; i++) {
      const candidate = `${base}-${randomToken(6)}`
      const taken = await env.REGISTRY_DB.prepare('SELECT id FROM registries WHERE id=?').bind(candidate).first()
      if (!taken) id = candidate
    }
    if (!id) id = `${base}-${crypto.randomUUID().slice(0, 8)}`
  }
  const editToken = crypto.randomUUID()
  await env.REGISTRY_DB.prepare(
    'INSERT INTO registries (id, edit_token, title, event_type, event_date, owner_email, created_at) VALUES (?,?,?,?,?,?,?)'
  )
    .bind(id, editToken, title, eventType, eventDate, ownerEmail, new Date().toISOString())
    .run()

  return jsonResponse({ ok: true, id, editToken }, 200, headers)
}

async function getRegistry(id, env, headers) {
  const reg = await env.REGISTRY_DB.prepare(
    'SELECT id, title, event_type, event_date FROM registries WHERE id=?'
  )
    .bind(id)
    .first()
  if (!reg) return jsonResponse({ error: 'Lista não encontrada' }, 404, headers)

  const items = await env.REGISTRY_DB.prepare(
    `SELECT i.id, i.merchant_slug, i.slug, i.snap_name, i.snap_image, i.snap_price, i.quantity, i.purchased_count,
       (SELECT COUNT(*) FROM registry_interest ri WHERE ri.item_id = i.id) AS interest_count
     FROM registry_items i WHERE i.registry_id=? ORDER BY i.added_at`
  )
    .bind(id)
    .all()

  const list = (items.results || []).map((it) => {
    const quantity = it.quantity ?? 1
    const purchased = it.purchased_count ?? 0
    // "comprado" só quando toda a quantidade foi confirmada. Com quantidade
    // parcial ainda dá pra presentear (ex.: faltam 3 pacotes de fralda).
    const status = purchased >= quantity ? 'comprado' : it.interest_count > 0 ? 'interesse' : 'disponivel'
    return {
      id: it.id,
      merchantSlug: it.merchant_slug,
      slug: it.slug,
      name: it.snap_name,
      image: it.snap_image,
      price: it.snap_price,
      quantity,
      purchasedCount: purchased,
      status,
    }
  })

  // Nunca expõe e-mails de dono/convidados — só o que é público.
  return jsonResponse(
    { registry: { id: reg.id, title: reg.title, eventType: reg.event_type, eventDate: reg.event_date }, items: list },
    200,
    headers
  )
}

// Convidado se cadastra pra acessar a lista (captura o lead + permite
// atribuir interesse). Consentimento explícito é obrigatório (LGPD). A
// newsletter geral é opt-in separado.
async function registerGuest(id, request, env, headers) {
  const body = await request.json().catch(() => null)
  if (!body) return jsonResponse({ error: 'JSON inválido' }, 400, headers)
  const email = String(body.email || '').trim().toLowerCase()
  if (!EMAIL_REGEX.test(email)) return jsonResponse({ error: 'E-mail inválido' }, 400, headers)
  if (!body.consent) return jsonResponse({ error: 'Consentimento necessário' }, 400, headers)

  const reg = await env.REGISTRY_DB.prepare('SELECT id FROM registries WHERE id=?').bind(id).first()
  if (!reg) return jsonResponse({ error: 'Lista não encontrada' }, 404, headers)

  const existing = await env.REGISTRY_DB.prepare(
    'SELECT access_token FROM registry_guests WHERE registry_id=? AND email=?'
  )
    .bind(id, email)
    .first()

  let accessToken = existing?.access_token
  if (!accessToken) {
    accessToken = crypto.randomUUID()
    await env.REGISTRY_DB.prepare(
      'INSERT INTO registry_guests (id, registry_id, email, access_token, registered_at) VALUES (?,?,?,?,?)'
    )
      .bind(crypto.randomUUID(), id, email, accessToken, new Date().toISOString())
      .run()
    if (body.subscribeNewsletter) {
      try {
        await addToNewsletterAudience(email, env)
      } catch {
        // ignora — cadastro na lista já feito
      }
    }
  }

  return jsonResponse({ ok: true, accessToken }, 200, headers)
}

async function addItem(id, request, env, headers) {
  const body = await request.json().catch(() => null)
  if (!body) return jsonResponse({ error: 'JSON inválido' }, 400, headers)

  const reg = await env.REGISTRY_DB.prepare('SELECT edit_token FROM registries WHERE id=?').bind(id).first()
  if (!reg) return jsonResponse({ error: 'Lista não encontrada' }, 404, headers)
  if (reg.edit_token !== String(body.editToken || '')) return jsonResponse({ error: 'Não autorizado' }, 403, headers)

  const item = body.item || {}
  if (!item.merchantSlug || !item.slug || !item.name || !item.deeplink)
    return jsonResponse({ error: 'Item incompleto' }, 400, headers)

  const quantity = Math.min(99, Math.max(1, Math.floor(Number(item.quantity) || 1)))
  const itemId = crypto.randomUUID()
  await env.REGISTRY_DB.prepare(
    'INSERT INTO registry_items (id, registry_id, merchant_slug, slug, snap_name, snap_image, snap_price, snap_deeplink, quantity, added_at) VALUES (?,?,?,?,?,?,?,?,?,?)'
  )
    .bind(
      itemId,
      id,
      String(item.merchantSlug),
      String(item.slug),
      String(item.name).slice(0, 300),
      item.image ? String(item.image) : null,
      item.price != null ? Number(item.price) : null,
      String(item.deeplink),
      quantity,
      new Date().toISOString()
    )
    .run()

  return jsonResponse({ ok: true, itemId }, 200, headers)
}

async function removeItem(id, itemId, request, env, headers) {
  const body = await request.json().catch(() => ({}))
  const reg = await env.REGISTRY_DB.prepare('SELECT edit_token FROM registries WHERE id=?').bind(id).first()
  if (!reg) return jsonResponse({ error: 'Lista não encontrada' }, 404, headers)
  if (reg.edit_token !== String(body.editToken || '')) return jsonResponse({ error: 'Não autorizado' }, 403, headers)

  await env.REGISTRY_DB.prepare('DELETE FROM registry_items WHERE id=? AND registry_id=?').bind(itemId, id).run()
  return jsonResponse({ ok: true }, 200, headers)
}

// Convidado clicou pra ir à loja: registra o interesse com um clickref único
// e devolve o deeplink já com &clickref=... A compra só é confirmada depois,
// pelo webhook da Awin.
async function recordInterest(id, itemId, request, env, headers) {
  const body = await request.json().catch(() => ({}))
  const item = await env.REGISTRY_DB.prepare(
    'SELECT id, snap_deeplink FROM registry_items WHERE id=? AND registry_id=?'
  )
    .bind(itemId, id)
    .first()
  if (!item) return jsonResponse({ error: 'Item não encontrado' }, 404, headers)

  let guestId = null
  const accessToken = String(body.accessToken || '')
  if (accessToken) {
    const g = await env.REGISTRY_DB.prepare(
      'SELECT id FROM registry_guests WHERE registry_id=? AND access_token=?'
    )
      .bind(id, accessToken)
      .first()
    guestId = g?.id || null
  }

  const clickref = 'reg' + randomToken(14)
  await env.REGISTRY_DB.prepare(
    'INSERT INTO registry_interest (id, item_id, guest_id, clickref, created_at) VALUES (?,?,?,?,?)'
  )
    .bind(crypto.randomUUID(), itemId, guestId, clickref, new Date().toISOString())
    .run()

  return jsonResponse({ ok: true, deeplink: appendClickref(item.snap_deeplink, clickref), clickref }, 200, headers)
}

// Webhook da Awin (Transaction Notifications). Guarda a transação (idempotente
// por transaction_id) e, se o clickref bater com um interesse conhecido, marca
// o item como comprado. Responde 200 sempre que consegue processar — a Awin
// reenviaria em caso de erro.
async function handleAwinTransaction(request, env, ctx) {
  if (!env.REGISTRY_DB) return new Response('registry db not configured', { status: 500 })

  let body
  try {
    body = await request.json()
  } catch {
    return new Response('bad json', { status: 400 })
  }

  const txns = Array.isArray(body) ? body : Array.isArray(body?.transactions) ? body.transactions : [body]
  let matched = 0

  for (const t of txns) {
    const txnId = String(t.id ?? t.transactionId ?? '')
    if (!txnId) continue

    // Idempotência: a Awin pode reenviar a mesma notificação — se já
    // processamos essa transação, pula (senão contaria a compra duas vezes).
    const seen = await env.REGISTRY_DB.prepare('SELECT transaction_id FROM awin_transactions WHERE transaction_id=?')
      .bind(txnId)
      .first()
    if (seen) continue

    const clickref = extractClickref(t)
    const status = t.commissionStatus ?? t.status ?? null
    const amount = Number(t.saleAmount?.amount ?? t.transactionAmount ?? t.commissionAmount ?? 0) || null
    const currency = t.saleAmount?.currency ?? t.currency ?? null
    const advertiserId = String(t.advertiserId ?? t.advertiser?.id ?? '')

    await env.REGISTRY_DB.prepare(
      'INSERT INTO awin_transactions (transaction_id, clickref, advertiser_id, amount, currency, status, received_at, raw) VALUES (?,?,?,?,?,?,?,?)'
    )
      .bind(txnId, clickref, advertiserId, amount, currency, status, new Date().toISOString(), JSON.stringify(t))
      .run()

    if (!clickref) continue
    const interest = await env.REGISTRY_DB.prepare('SELECT item_id FROM registry_interest WHERE clickref=?')
      .bind(clickref)
      .first()
    if (!interest?.item_id) continue

    // +1 na quantidade comprada, sem passar do total desejado (quantity).
    const upd = await env.REGISTRY_DB.prepare(
      'UPDATE registry_items SET purchased_count = purchased_count + 1, purchased_at = COALESCE(purchased_at, ?), purchased_clickref = COALESCE(purchased_clickref, ?) WHERE id=? AND purchased_count < quantity'
    )
      .bind(new Date().toISOString(), clickref, interest.item_id)
      .run()

    if ((upd.meta?.changes ?? 0) > 0) {
      matched++
      // Avisa o dono por e-mail, sem segurar a resposta pra Awin.
      const notify = notifyOwnerOfPurchase(env, interest.item_id)
      if (ctx?.waitUntil) ctx.waitUntil(notify)
      else await notify
    }
  }

  console.log(`handleAwinTransaction: ${txns.length} transação(ões), ${matched} compra(s) confirmada(s) em item de lista`)
  return new Response('ok', { status: 200 })
}

// Avisa o dono da lista por e-mail (Resend) quando uma compra é confirmada.
// Best-effort — falha aqui não deve afetar a resposta pro webhook da Awin.
async function notifyOwnerOfPurchase(env, itemId) {
  try {
    if (!env.RESEND_API_KEY) return
    const row = await env.REGISTRY_DB.prepare(
      `SELECT ri.snap_name, ri.quantity, ri.purchased_count, r.owner_email, r.title, r.id AS registry_id, r.edit_token
       FROM registry_items ri JOIN registries r ON r.id = ri.registry_id WHERE ri.id=?`
    )
      .bind(itemId)
      .first()
    if (!row?.owner_email) return

    const siteUrl = (env.SITE_URL || 'https://comprar.blendibox.com.br').replace(/\/$/, '')
    const manageUrl = `${siteUrl}/lista/${row.registry_id}/editar?token=${row.edit_token}`
    const quantity = row.quantity ?? 1
    const purchased = row.purchased_count ?? 0
    const remaining = Math.max(0, quantity - purchased)
    const qtyLine = quantity > 1 ? ` (${purchased} de ${quantity})` : ''

    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.DIGEST_FROM_EMAIL,
        to: row.owner_email,
        subject: `🎁 Presente comprado da sua lista "${row.title}"`,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;">
            <h2 style="color:#0f172a;">Alguém comprou um presente 🎁</h2>
            <p style="font-size:15px;color:#333;">Um convidado comprou <strong>${escapeHtml(row.snap_name)}</strong>${qtyLine} da sua lista <strong>${escapeHtml(row.title)}</strong>.</p>
            ${remaining > 0 ? `<p style="font-size:14px;color:#666;">Ainda ${remaining === 1 ? 'falta' : 'faltam'} ${remaining} deste item.</p>` : ''}
            <p style="margin-top:20px;"><a href="${manageUrl}" style="color:#0a7d3f;">Ver a lista</a></p>
          </div>`,
        text: `Alguém comprou "${row.snap_name}"${qtyLine} da sua lista "${row.title}".${remaining > 0 ? ` ${remaining === 1 ? 'Falta' : 'Faltam'} ${remaining}.` : ''}\n${manageUrl}`,
      }),
    })
  } catch (e) {
    console.error('notifyOwnerOfPurchase falhou:', e)
  }
}
