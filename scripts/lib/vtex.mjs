// Catálogo lido DIRETO da loja VTEX, pra anunciantes da Awin cujo feed de
// produtos parou (ou aponta pra loja antiga). Em 13/12/2026 ligado em Swiss Move
// (feed de 29/09 da plataforma anterior, links em 404) e Adcos (feed parado desde
// 15/05). Lojas com milhares de produtos (Monte Carlo, Clóvis, Eótica) exigem
// centenas de pedidos e barraram o leitor com 429: ficaram desligadas, pedindo
// feed novo ou liberação à própria loja.
//
// Ligado por loja em merchants.config.json:
//   "125142": { ..., "vtex": { "host": "www.swissmove.com.br" } }
//   ("categories": [1, 4] limita às categorias da loja com esses ids)
//
// Usa só a API pública de catálogo, identificado como robô e devagar (um pedido
// por vez): a busca inteligente da VTEX recusa robôs, e não nos passamos por
// navegador pra contornar isso.
//
// Devolve linhas nas MESMAS colunas do feed da Awin, então tudo depois (dedup,
// categoria, histórico de preço, páginas, feeds do Google) é o caminho normal.
// O link é o deep link da Awin (cread.php) pra página do produto: a comissão é
// rastreada igual. Uma linha por produto (a variação disponível mais barata):
// tamanho de anel/número de sapato não viram páginas separadas.
//
// Se a loja não responder (bloqueio ao GitHub, fora do ar) ou devolver menos da
// metade do normal, vale o último catálogo bom (.vtex-cache/, guardado no cache
// do GitHub Actions) por até 7 dias; depois disso a loja sai, pra não publicar
// preço velho.
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CACHE_DIR = path.join(ROOT, '.vtex-cache')
const AWIN_PUBLISHER_ID = '2104315'
const USER_AGENT = 'Mozilla/5.0 (compatible; CompareOfertasBot/1.0; +https://comprar.blendibox.com.br)'
const PAGE_SIZE = 50
// Teto da VTEX por consulta. Categoria maior que isso é lida pelas subcategorias.
const MAX_PER_QUERY = 2500
const PAUSE_MS = 700
const ATTEMPTS = 4
// Esperas depois de um 429 ("muitas requisições") ou erro do servidor
const BACKOFF_MS = [15_000, 45_000, 90_000]
const TIMEOUT_MS = 60_000
const CACHE_MAX_AGE_DAYS = 7
const MIN_RATIO_VS_CACHE = 0.5
const MAX_DESCRIPTION_CHARS = 1500
const IMAGE_WIDTH = 800

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function warn(message) {
  console.warn(message)
  if (process.env.GITHUB_ACTIONS) console.log(`::warning title=Catálogo VTEX::${message.replace(/\r?\n/g, ' ')}`)
}

export function awinDeepLink(advertiserId, url) {
  return `https://www.awin1.com/cread.php?awinmid=${advertiserId}&awinaffid=${AWIN_PUBLISHER_ID}&ued=${encodeURIComponent(url)}`
}

// Um pedido por vez, com pausa entre eles. Devolve o JSON e o total da consulta.
async function request(url, { fetchImpl, pause }) {
  let lastError
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    await pause(PAUSE_MS)
    let wait = BACKOFF_MS[attempt - 1]
    try {
      const res = await fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
      // 206 é a resposta normal da busca de catálogo paginada
      if (res.ok || res.status === 206) {
        const total = Number(res.headers?.get('resources')?.split('/')[1])
        return { data: await res.json(), total: Number.isFinite(total) ? total : null }
      }
      const retryAfter = Number(res.headers?.get('retry-after'))
      if (retryAfter > 0) wait = Math.min(retryAfter * 1000, 120_000)
      lastError = new Error(`HTTP ${res.status}`)
      if (res.status < 500 && res.status !== 429) break
    } catch (err) {
      lastError = err
    }
    if (attempt < ATTEMPTS) await pause(wait)
  }
  throw new Error(`${lastError?.message || lastError} em ${url}`)
}

const searchUrl = (host, categoryPath, from, order = '') =>
  `https://${host}/api/catalog_system/pub/products/search?${categoryPath ? `fq=C:/${categoryPath}/&` : ''}fq=isAvailablePerSalesChannel_1:1${order ? `&O=${order}` : ''}&_from=${from}&_to=${from + PAGE_SIZE - 1}`

async function firstPage(host, categoryPath, io, order = '') {
  const first = await request(searchUrl(host, categoryPath, 0, order), io)
  if (!Array.isArray(first.data)) throw new Error(`resposta inesperada da API de catálogo em ${host}`)
  return first
}

// Páginas seguintes. Sem o total no cabeçalho (algumas lojas não mandam), vai
// até vir uma página incompleta.
async function readPages(host, categoryPath, first, io, order = '') {
  const products = [...first.data]
  let last = first.data.length
  for (let from = PAGE_SIZE; from < MAX_PER_QUERY; from += PAGE_SIZE) {
    if (first.total !== null ? from >= first.total : last < PAGE_SIZE) break
    const page = (await request(searchUrl(host, categoryPath, from, order), io)).data
    last = page.length
    products.push(...page)
  }
  return products
}

async function readCategory(host, node, parentPath, io) {
  const categoryPath = parentPath ? `${parentPath}/${node.id}` : String(node.id)
  const first = await firstPage(host, categoryPath, io)
  if (first.total > MAX_PER_QUERY) {
    if (node.children?.length) {
      const products = []
      for (const child of node.children) products.push(...(await readCategory(host, child, categoryPath, io)))
      return products
    }
    // Sem subcategorias conhecidas: até o dobro do teto dá pra ler em duas ordens
    // opostas de preço (as 2.500 mais baratas + as 2.500 mais caras cobrem tudo; só
    // preços iguais exatamente no meio poderiam escapar). Clóvis, Feminino: 4.319.
    if (first.total <= MAX_PER_QUERY * 2) {
      const asc = await firstPage(host, categoryPath, io, 'OrderByPriceASC')
      const desc = await firstPage(host, categoryPath, io, 'OrderByPriceDESC')
      return [...(await readPages(host, categoryPath, asc, io, 'OrderByPriceASC')), ...(await readPages(host, categoryPath, desc, io, 'OrderByPriceDESC'))]
    }
    warn(`[vtex] ${host}: categoria ${categoryPath} tem ${first.total} produtos, só os primeiros ${MAX_PER_QUERY} lidos`)
  }
  return readPages(host, categoryPath, first, io)
}

// Loja que cabe numa consulta só é lida direto; o mapa de categorias (que a
// VTEX limita bem mais) só é pedido quando a loja passa de 2.500 produtos.
async function readStore({ host, categories }, io) {
  if (!categories) {
    const first = await firstPage(host, '', io)
    if (first.total === null || first.total <= MAX_PER_QUERY) return readPages(host, '', first, io)
  }
  let nodes = categories?.map((id) => ({ id }))
  if (!nodes) {
    nodes = (await request(`https://${host}/api/catalog_system/pub/category/tree/3`, io)).data
    if (!Array.isArray(nodes) || !nodes.length) throw new Error(`árvore de categorias vazia em ${host}`)
  }
  const products = []
  for (const node of nodes) products.push(...(await readCategory(host, node, '', io)))
  return products
}

function offerOf(item) {
  const sellers = item?.sellers ?? []
  return (sellers.find((s) => s.sellerDefault) ?? sellers[0])?.commertialOffer
}

function resizeImage(url) {
  return String(url ?? '').replace(/\/arquivos\/ids\/(\d+)\//, `/arquivos/ids/$1-${IMAGE_WIDTH}-auto/`)
}

function plainText(html) {
  return String(html ?? '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_DESCRIPTION_CHARS)
}

// "/Malas/Mala de bordo/" -> "Mala de bordo"
// Opcional por loja (config "vtex"): "categoryDepth" usa o nível N do caminho em vez do
// último (Clóvis: "/Feminino/Sandália/Salto baixo/" vira "Sandália", não "Salto baixo");
// "categoryDepthByRoot" troca o nível quando o caminho começa por certa raiz
// ("Infantil" tem o gênero no meio) e "categorySuffixByRoot" acrescenta um sufixo
// ("Sandália infantil", pra não misturar com a adulta).
function deepestCategory(product, vtex = {}) {
  const parts = String(product.categories?.[0] ?? '').split('/').filter(Boolean)
  const depth = vtex.categoryDepthByRoot?.[parts[0]] ?? vtex.categoryDepth
  if (!depth) return parts.pop() ?? ''
  const name = parts[Math.min(depth, parts.length) - 1] ?? ''
  const suffix = vtex.categorySuffixByRoot?.[parts[0]]
  return suffix && name ? `${name} ${suffix}` : name
}

export function vtexProductToRow(product, { merchantId, merchantName, host, vtex, now = new Date().toISOString() }) {
  const available = (product.items ?? [])
    .map((item) => ({ item, offer: offerOf(item) }))
    .filter(({ offer }) => offer && offer.AvailableQuantity > 0 && offer.Price > 0)
    .sort((a, b) => a.offer.Price - b.offer.Price)[0]
  if (!available || !product.productName || !product.linkText) return null
  const { item, offer } = available
  const images = (item.images ?? []).map((image) => resizeImage(image.imageUrl)).filter(Boolean)
  if (!images.length) return null

  const page = `https://${host}/${product.linkText}/p`
  // O link leva à variação que tem o preço mostrado
  const link = awinDeepLink(merchantId, `${page}?skuId=${item.itemId}`)
  const [main, second = '', third = '', fourth = ''] = images
  const category = deepestCategory(product, vtex)
  return {
    aw_deep_link: link,
    product_name: product.productName.trim(),
    aw_product_id: `vtex-${merchantId}-${product.productId}`,
    // Código do PRODUTO (não da variação): a URL da página não muda quando a
    // variação mais barata troca de um dia pro outro.
    merchant_product_id: String(product.productReference || product.productId).trim(),
    merchant_image_url: main,
    description: plainText(product.description),
    merchant_category: category,
    search_price: String(offer.Price),
    merchant_name: merchantName,
    merchant_id: String(merchantId),
    category_name: category,
    category_id: '',
    aw_image_url: main,
    currency: 'BRL',
    store_price: String(offer.ListPrice > offer.Price ? offer.ListPrice : offer.Price),
    delivery_cost: '',
    merchant_deep_link: page,
    language: 'pt',
    last_updated: now,
    display_price: String(offer.Price),
    data_feed_id: `vtex-${merchantId}`,
    alternate_image_two: second,
    alternate_image_three: third,
    alternate_image_four: fourth,
    large_image: main,
    in_stock: '1',
    stock_quantity: '',
    product_GTIN: /^\d{8,14}$/.test(item.ean ?? '') ? item.ean : '',
    brand_name: product.brand ?? '',
  }
}

// Dois produtos com o mesmo código na loja virariam um só no dedup: o segundo
// fica com o id numérico da VTEX, que é único.
function uniqueRows(products, context) {
  const seenProducts = new Set()
  const seenCodes = new Set()
  const rows = []
  for (const product of products) {
    if (seenProducts.has(product.productId)) continue // produto em mais de uma categoria
    seenProducts.add(product.productId)
    const row = vtexProductToRow(product, context)
    if (!row) continue
    if (seenCodes.has(row.merchant_product_id)) row.merchant_product_id = String(product.productId)
    seenCodes.add(row.merchant_product_id)
    rows.push(row)
  }
  return rows
}

async function readCache(file) {
  try {
    return JSON.parse(await readFile(file, 'utf-8'))
  } catch {
    return null
  }
}

async function fetchStoreRows(merchantId, merchant, { fetchImpl, pause, now, cacheDir }) {
  const { host } = merchant.vtex
  const cacheFile = path.join(cacheDir, `${merchant.slug}.json`)
  const cache = await readCache(cacheFile)
  const ageDays = cache ? (now - Date.parse(cache.savedAt)) / 86_400_000 : Infinity

  let problem
  try {
    const products = await readStore(merchant.vtex, { fetchImpl, pause })
    const rows = uniqueRows(products, { merchantId, merchantName: merchant.displayName, host, vtex: merchant.vtex, now: new Date(now).toISOString() })
    const enough = !cache || ageDays > CACHE_MAX_AGE_DAYS || rows.length >= cache.rows.length * MIN_RATIO_VS_CACHE
    if (rows.length && enough) {
      await mkdir(cacheDir, { recursive: true })
      await writeFile(cacheFile, JSON.stringify({ savedAt: new Date(now).toISOString(), rows }))
      console.log(`[vtex] ${merchant.slug}: ${rows.length} produtos lidos de ${host}`)
      return rows
    }
    problem = rows.length ? `só ${rows.length} produtos (antes ${cache.rows.length})` : 'nenhum produto disponível'
  } catch (err) {
    problem = err.message
  }

  if (cache && ageDays <= CACHE_MAX_AGE_DAYS) {
    warn(`[vtex] ${merchant.slug}: ${problem}. Usando o catálogo de ${cache.savedAt.slice(0, 10)} (${cache.rows.length} produtos).`)
    return cache.rows
  }
  warn(`[vtex] ${merchant.slug}: ${problem}. Sem catálogo recente guardado, loja fora deste build.`)
  return []
}

// Todas as lojas ativas com "vtex" no merchants.config.json. Uma loja que
// falhe não derruba as outras nem o build.
export async function fetchVtexRows(
  merchants,
  { fetchImpl = fetch, pause = sleep, now = Date.now(), cacheDir = CACHE_DIR } = {}
) {
  const rows = []
  for (const [merchantId, merchant] of Object.entries(merchants)) {
    if (merchant.active === false || !merchant.vtex) continue
    rows.push(...(await fetchStoreRows(merchantId, merchant, { fetchImpl, pause, now, cacheDir })))
  }
  return rows
}
