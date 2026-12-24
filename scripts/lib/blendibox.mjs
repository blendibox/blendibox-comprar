// Loja própria da Blendibox (bolsas, Yampi) lida do XML Google Shopping que a
// própria Yampi publica — fonte única do rodapé "Produtos Blendibox" e do
// merchant "Blendibox" dentro do Compare Ofertas (cada variação de cor vira um
// produto).
//
// Até 22/12/2026 o preço e o estoque vinham das páginas de www.blendibox.com.br.
// A proteção da loja (GoCache, na infraestrutura da Yampi) passou a recusar o
// servidor do GitHub ("Acesso Bloqueado"), e a pedido da dona da loja o site nem
// é mais consultado: só o XML, que abre de qualquer lugar.
//
// Limite conhecido: o XML é um retrato que pode atrasar em relação à loja. Em
// 2026-10-28 ele listava 6 das 16 cores da Maxi Bolsa e marcava como "in stock"
// 4 produtos já despublicados. Em 22/12/2026 batia com o último estado lido das
// páginas. Se o site mostrar item que saiu da loja, é aqui que se olha.
//
// Último estado bom (data/blendibox-store.json, versionado como os outros
// snapshots do workflow): se o XML não responder ou vier sem produtos, o build
// reaproveita o último estado lido com sucesso (até 14 dias) e avisa em voz alta
// no log do Actions.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..', '..')
const SNAPSHOT_PATH = path.join(ROOT, 'data', 'blendibox-store.json')
const DAY_MS = 24 * 60 * 60 * 1000
const SNAPSHOT_MAX_AGE_DAYS = 14
// Só reescreve o snapshot se o conteúdo mudou ou se o último tem mais que isso:
// evita um commit diário de ~100KB sem mudança nenhuma.
const SNAPSHOT_REFRESH_DAYS = 3

const STORE_URL = 'https://www.blendibox.com.br'
// Feed público da loja, o mesmo que o Google Merchant lê.
const FEED_URL = 'https://s3.amazonaws.com/images.yampi.me/xml/5ad01bc0-b9e8-11ef-a5ab-4fac252c0534.xml'
const USER_AGENT = 'Mozilla/5.0 (compatible; CompareOfertasBot/1.0; +https://comprar.blendibox.com.br)'
const MERCHANT_ID = 'blendibox'
const MERCHANT_NAME = 'Blendibox'
const MAX_DESCRIPTION_CHARS = 1500
const FETCH_ATTEMPTS = 3

// Rastreio de origem na loja (GA4 da loja): quanto do tráfego que sai do
// Compare Ofertas realmente compra.
const UTM = 'utm_source=compareofertas&utm_medium=catalogo&utm_campaign=blendibox-bolsas'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// Aviso que não passa batido: além do log, vira anotação amarela no resumo da
// execução do GitHub Actions.
function warn(message) {
  console.warn(message)
  if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Blendibox::${message.replace(/\r?\n/g, ' ')}`)
}

async function fetchFeed() {
  let lastError = null
  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(FEED_URL, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.text()
    } catch (err) {
      lastError = err
      if (attempt < FETCH_ATTEMPTS) await sleep(attempt * 1500)
    }
  }
  throw lastError
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

function decodeXml(text) {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, code) => {
      if (code[0] !== '#') return ENTITIES[code.toLowerCase()]
      return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
    })
    .trim()
}

function tagValues(item, tag) {
  return [...item.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => decodeXml(m[1])).filter(Boolean)
}

const tagValue = (item, tag) => tagValues(item, tag)[0] || ''

// "89.90 BRL" → 89.9
const toPrice = (text) => Number(String(text).replace(/[^\d.]/g, '')) || 0

function cleanDescription(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    // o cadastro da loja às vezes cola link de vídeo do Shopee na descrição
    .replace(/https?:\/\/\S+\.(mp4|mov|webm)\S*/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_DESCRIPTION_CHARS)
}

function capitalizeWords(text) {
  return text.replace(/(^|\s|\/)(\p{L})/gu, (_, sep, letter) => `${sep}${letter.toUpperCase()}`)
}

// O título de cada item é "<nome do produto> <cor>", e o 3 em 1 ainda traz um
// código interno no meio ("... - Blendibox | 3em1_puffer preto"). O nome vai até
// "Blendibox"; sem essa palavra, até onde os títulos do produto são iguais.
function splitTitle(title, commonWords) {
  const match = title.match(/^(.*\bblendibox)(?:\s*\|\s*\S*_\S*)?(?:\s+(.*))?$/i)
  if (match) return { name: match[1], color: capitalizeWords((match[2] || '').trim()) }
  const words = title.split(/\s+/)
  return { name: words.slice(0, commonWords).join(' '), color: capitalizeWords(words.slice(commonWords).join(' ')) }
}

function countCommonWords(titles) {
  const lists = titles.map((t) => t.split(/\s+/))
  if (lists.length < 2) return lists[0].length
  let n = 0
  while (lists.every((words) => n < words.length && words[n] === lists[0][n])) n++
  return n
}

// Uma variação só é "disponível" quando o XML diz "in stock", com preço válido e
// foto. (A quantidade 0 é venda sem controle de quantidade: o status manda.)
function parseItem(item, commonWords) {
  const { name, color } = splitTitle(tagValue(item, 'title'), commonWords)
  const full = toPrice(tagValue(item, 'g:price'))
  const sale = toPrice(tagValue(item, 'g:sale_price'))
  const price = sale > 0 && sale < full ? sale : full
  const images = [...tagValues(item, 'g:image_link'), ...tagValues(item, 'g:additional_image_link')]
  const id = tagValue(item, 'g:id')

  let skipReason = null
  if (tagValue(item, 'g:availability').toLowerCase() !== 'in stock') skipReason = 'out_of_stock'
  else if (price <= 0) skipReason = 'no_price'
  else if (!images.length) skipReason = 'no_image'

  return {
    name,
    variant: {
      skipReason,
      id,
      sku: tagValue(item, 'g:mpn') || id,
      color,
      title: color ? `${name} ${color}` : name,
      price,
      listPrice: full > price ? full : null,
      quantity: Number(tagValue(item, 'g:quantity')) || 0,
      images: [...new Set(images)],
    },
  }
}

// Um <item> por variação; o <link> (…/p) diz de qual produto ela é.
function parseFeed(xml) {
  const groups = new Map()
  for (const item of xml.split(/<item>/).slice(1)) {
    const url = tagValue(item, 'link')
    if (!url.startsWith(`${STORE_URL}/`) || !tagValue(item, 'g:id') || !tagValue(item, 'title')) continue
    if (!groups.has(url)) groups.set(url, [])
    groups.get(url).push(item)
  }
  return [...groups].map(([url, items]) => {
    const commonWords = countCommonWords(items.map((item) => tagValue(item, 'title')))
    const parsed = items.map((item) => parseItem(item, commonWords))
    return {
      url,
      name: parsed[0].name,
      description: cleanDescription(tagValue(items[0], 'description')),
      category: tagValue(items[0], 'g:product_type') || 'Bolsas',
      variants: parsed.map((p) => p.variant),
    }
  })
}

// Mantém a ordem de produtos e cores do último estado: a primeira cor é a que
// representa o produto, e o XML não garante ordem. O que for novo vai pro fim.
function keepOrder(list, previous, key) {
  const position = new Map((previous || []).map((entry, i) => [key(entry), i]))
  const at = (entry) => position.get(key(entry)) ?? Number.MAX_SAFE_INTEGER
  return [...list].sort((a, b) => at(a) - at(b))
}

// Último estado bom gravado por uma leitura COMPLETA e limpa da loja (ou null).
async function readSnapshot() {
  try {
    const snap = JSON.parse(await readFile(SNAPSHOT_PATH, 'utf-8'))
    return Array.isArray(snap.products) && Number.isFinite(Date.parse(snap.savedAt)) ? snap : null
  } catch {
    return null
  }
}

function snapshotAgeDays(snapshot) {
  return (Date.now() - Date.parse(snapshot.savedAt)) / DAY_MS
}

async function writeSnapshotIfNeeded(products, previous) {
  if (!products.length) return // loja realmente sem produto à venda: não vira "estado bom"
  const unchanged = previous && JSON.stringify(previous.products) === JSON.stringify(products)
  if (unchanged && snapshotAgeDays(previous) < SNAPSHOT_REFRESH_DAYS) return
  await mkdir(path.dirname(SNAPSHOT_PATH), { recursive: true })
  await writeFile(SNAPSHOT_PATH, JSON.stringify({ savedAt: new Date().toISOString(), products }))
}

// → { products: [{ url, name, description, category, variants: [disponíveis] }], stats }
// Nunca lança: XML fora do ar vira aviso + o último estado bom (ou lista vazia se
// não houver um recente) — o build do Compare Ofertas não pode parar por causa de
// um catálogo tão pequeno.
export async function fetchBlendiboxStore() {
  const stats = { pages: 0, fromSnapshot: 0, variants: 0, skipped: {} }
  const snapshot = await readSnapshot()
  const usable = snapshot && snapshotAgeDays(snapshot) <= SNAPSHOT_MAX_AGE_DAYS ? snapshot : null

  let parsed = []
  let problem = null
  try {
    parsed = parseFeed(await fetchFeed())
    if (!parsed.length) problem = 'o XML veio sem nenhum produto'
  } catch (err) {
    problem = err.message
  }
  if (problem) {
    if (!usable) {
      warn(`[blendibox] XML da Yampi indisponível (${problem}) e sem estado bom recente guardado — sem produtos da Blendibox nesta rodada.`)
      return { products: [], stats }
    }
    warn(
      `[blendibox] XML da Yampi indisponível (${problem}) — usando o último estado bom ` +
        `(${usable.savedAt.slice(0, 10)}, ${Math.floor(snapshotAgeDays(usable))} dia(s) atrás): ${usable.products.length} produtos.`
    )
    stats.fromSnapshot = usable.products.length
    stats.variants = usable.products.reduce((n, p) => n + p.variants.length, 0)
    return { products: usable.products, stats }
  }

  const products = []
  for (const product of keepOrder(parsed, snapshot?.products, (p) => p.url)) {
    stats.pages++
    const before = snapshot?.products.find((p) => p.url === product.url)
    const available = []
    for (const variant of keepOrder(product.variants, before?.variants, (v) => v.id)) {
      if (variant.skipReason) stats.skipped[variant.skipReason] = (stats.skipped[variant.skipReason] || 0) + 1
      else available.push(variant)
    }
    if (!available.length) continue
    stats.variants += available.length
    products.push({ ...product, variants: available })
  }

  console.log(
    `[blendibox] XML: ${stats.pages} produtos, ${products.length} com variação disponível (${stats.variants} variações)` +
      `${Object.keys(stats.skipped).length ? `; variações descartadas: ${JSON.stringify(stats.skipped)}` : ''}.`
  )
  await writeSnapshotIfNeeded(products, snapshot)
  return { products, stats }
}

// Uma linha por VARIAÇÃO disponível, no formato das colunas da Awin que o
// fetch-feeds.mjs já sabe consumir (mesmo padrão de scripts/lib/shopee.mjs).
// merchant_product_id = SKU da loja (estável: vira o g:id do Merchant/Pinterest).
export async function fetchBlendiboxRows() {
  const { products } = await fetchBlendiboxStore()
  const rows = []
  const usedIds = new Set()
  const now = new Date().toISOString()
  for (const product of products) {
    for (const variant of product.variants) {
      // SKU repetido entre produtos derrubaria uma das linhas no dedup por
      // merchant_product_id — cai pro id numérico da Yampi, que é único.
      const productId = usedIds.has(variant.sku) ? variant.id : variant.sku
      usedIds.add(productId)
      const link = `${product.url}${product.url.includes('?') ? '&' : '?'}${UTM}`
      const [main, second, third, fourth] = variant.images
      rows.push({
        aw_deep_link: link,
        product_name: variant.title,
        aw_product_id: variant.id,
        merchant_product_id: productId,
        merchant_image_url: main,
        description: product.description,
        merchant_category: product.category,
        search_price: variant.price,
        merchant_name: MERCHANT_NAME,
        merchant_id: MERCHANT_ID,
        category_name: product.category,
        category_id: '',
        aw_image_url: main,
        currency: 'BRL',
        store_price: variant.listPrice ?? variant.price,
        delivery_cost: '',
        merchant_deep_link: link,
        language: 'pt',
        last_updated: now,
        display_price: variant.price,
        data_feed_id: MERCHANT_ID,
        alternate_image_two: second || '',
        alternate_image_three: third || '',
        alternate_image_four: fourth || '',
        large_image: main,
        reviews: '',
        rating: '',
        average_rating: '',
        number_available: '',
        in_stock: 'in stock',
        // 0 = "sem controle de quantidade" na Yampi, não "esgotado": só informa quando há número real.
        stock_quantity: variant.quantity > 0 ? variant.quantity : '',
        product_GTIN: '',
        colour: variant.color,
        brand_name: MERCHANT_NAME,
      })
    }
  }
  return rows
}
