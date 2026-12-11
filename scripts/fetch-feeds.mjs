// Baixa o(s) feed(s) de produtos da Awin (CSV comprimido em gzip), descompacta,
// converte pra JSON e grava em public/data. Roda tanto localmente (npm run fetch-feed)
// quanto no GitHub Actions, onde a API key vem de um secret (nunca fica no repo).
//
// Saída (ver plano em .claude/plans, seção "Arquitetura da solução"):
//   public/data/index.json                          — array leve pra listagem/busca no SPA
//   public/data/products/{vertical}/{merchant}/{slug}.json — detalhe completo por produto
//   public/data/merchants.json, public/data/meta.json
import { gunzipSync } from 'node:zlib'
import { checkCatalog, MIN_CATALOG_RATIO, MERCHANT_MIN_RATIO } from './lib/catalogGuard.mjs'
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'csv-parse/sync'
import { slugify } from './lib/slugify.mjs'
import { fetchGrupoBoticarioRows } from './lib/grupoboticario.mjs'
import { fetchAmazonRows } from './lib/amazon.mjs'
import { fetchShopeeRows } from './lib/shopee.mjs'
import { fetchBlendiboxRows } from './lib/blendibox.mjs'
import { loadPriceDrop } from './lib/price-drop.mjs'
import { convertGoogleRows } from './lib/google-feed.mjs'
import { tidyFashionTitle, productPageGroup } from './lib/fashionTitle.mjs'
import { cutRepeatedTitle } from './lib/repeatedTitle.mjs'
import {
  upsizeProductServeImage,
  pickRealImage,
  getRealImageCandidates,
  getVerifiableImageCandidates,
  getOriginImageCandidates,
  verifyImageUrl,
  mapWithConcurrency,
  flagUnavailablePhotos,
} from './lib/images.mjs'
import { decodeHtmlEntities } from './lib/htmlEntities.mjs'
import { stripStoreCode } from './lib/stripStoreCode.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const OUTPUT_DIR = path.join(ROOT, 'public', 'data')
const PRODUCTS_DIR = path.join(OUTPUT_DIR, 'products')

// Sinal pro workflow (não versionado, ver .gitignore): existe quando o feed da
// Awin NÃO pôde ser usado hoje — fora do ar, 4xx/5xx, corpo corrompido ou
// incompleto (trava abaixo). O script continua saindo com erro, mas nenhuma
// dessas falhas toca em public/data (tudo acontece antes do rm/escrita), então o
// workflow pode reaproveitar o último catálogo restaurado do cache do Actions e
// publicar mesmo assim (ver deploy.yml e scripts/check-feed-fallback.mjs). Visto
// em 2026-11-23: feed respondendo HTTP 404, deploy abortado, e uma correção de
// imagens quebradas presa sem ir ao ar.
const FEED_UNAVAILABLE_FLAG = path.join(ROOT, '.feed-unavailable.json')
// Tempo máximo do download inteiro (cabeçalho + corpo). O feed leva ~1 min; sem
// limite, um servidor que aceita a conexão e não responde travaria o job
// (visto em 2026-11-23: a Awin aceitava a conexão e ficava muda por mais de 100 s).
// FEED_DOWNLOAD_TIMEOUT_MS só existe pra testar o caminho de falha sem esperar 8 min.
const FEED_DOWNLOAD_TIMEOUT_MS = Number(process.env.FEED_DOWNLOAD_TIMEOUT_MS) || 8 * 60 * 1000

async function markFeedUnavailable(err) {
  try {
    await writeFile(
      FEED_UNAVAILABLE_FLAG,
      JSON.stringify({ at: new Date().toISOString(), reason: String(err?.message || err).slice(0, 500) })
    )
  } catch {
    // o sinal é só conveniência: sem ele o build falha como sempre falhou
  }
}

const API_KEY = process.env.AWIN_API_KEY
if (!API_KEY) {
  console.error(
    'Erro: variável de ambiente AWIN_API_KEY não definida.\n' +
      'Defina-a localmente (ex: PowerShell: $env:AWIN_API_KEY = "sua-chave") ' +
      'ou configure o secret AWIN_API_KEY no GitHub Actions.'
  )
  process.exit(1)
}

// Quantos produtos "similares" (mesma categoria) guardar por produto, e o
// limiar mínimo pra considerar a página do produto elegível a virar HTML
// estático indexável (evita gerar página fina/duplicada pra produto isolado).
const MAX_SIMILAR = 6
const MIN_SIMILAR_FOR_STATIC_PAGE = 3

// Pares de merchantSlug que são a mesma marca em canais diferentes (feed de
// afiliado da Awin x revenda direta via Grupo Boticário) — usado pra
// cross-referenciar o mesmo produto vendido nos dois canais. Casamento por
// nome normalizado (sem acento/maiúscula/espaço extra) — não é garantia
// perfeita, mas testado manualmente com boa precisão (~360 pares corretos
// pra Eudora, sem falso positivo na amostra revisada).
const CROSS_CHANNEL_PAIRS = [
  ['eudora', 'eudora-revenda'],
  ['oboticario', 'boticario-revenda'],
]

// Palavras-chave que derrubam um produto do catálogo (case/acento-insensitive,
// casamento por substring) — só aplicado nos merchants com
// "titleBlacklistEnabled" em merchants.config.json (hoje: Shopee e Oceane,
// feeds de marketplace/nicho com risco maior de título impróprio). Lista
// única, compartilhada entre todos os merchants habilitados.
// ("facista" corrigido pra "fascista" — grafia correta em português.)
const TITLE_BLACKLIST = [
  'penis', 'vagina', 'orgasmo', 'masturbador', 'excitante', 'comunista', 'fascista', 'sexo', 'vibrador',
  'vibratoria', 'sugador', 'sexy', 'peniana', 'intimo', 'preservativo',
]

function stripAccents(str) {
  return String(str ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
}

function hasBlacklistedWord(title) {
  const normalized = stripAccents(title).toLowerCase()
  return TITLE_BLACKLIST.some((word) => normalized.includes(stripAccents(word).toLowerCase()))
}

// Trechos de título que derrubam o produto SÓ no merchant que os lista em
// "excludeTitles" (merchants.config.json) — lixo de feed que não é produto real
// (SKU de teste, taxa de conexão de chip etc.) ou linha que não queremos no site
// (Oceane: "flutua" é a linha íntima; em outras lojas a palavra é tênis Olympikus,
// LEGO e boia, por isso não vai pra TITLE_BLACKLIST). Casamento por substring,
// sem acento nem maiúscula.
function hasExcludedTitle(merchant, title) {
  const list = merchant.excludeTitles
  if (!Array.isArray(list) || list.length === 0) return false
  const normalized = stripAccents(title).toLowerCase()
  return list.some((word) => normalized.includes(stripAccents(word).toLowerCase()))
}

const NUMERIC_FIELDS = new Set([
  'searchPrice',
  'storePrice',
  'deliveryCost',
  'displayPrice',
  'reviews',
  'rating',
  'averageRating',
  'numberAvailable',
  'stockQuantity',
  'discountPercentage',
])

const FIELD_MAP = {
  aw_deep_link: 'awDeepLink',
  product_name: 'productName',
  aw_product_id: 'awProductId',
  merchant_product_id: 'merchantProductId',
  merchant_image_url: 'merchantImageUrl',
  description: 'description',
  merchant_category: 'merchantCategory',
  search_price: 'searchPrice',
  merchant_name: 'merchantName',
  merchant_id: 'merchantId',
  category_name: 'categoryName',
  category_id: 'categoryId',
  aw_image_url: 'awImageUrl',
  currency: 'currency',
  store_price: 'storePrice',
  delivery_cost: 'deliveryCost',
  merchant_deep_link: 'merchantDeepLink',
  language: 'language',
  last_updated: 'lastUpdated',
  display_price: 'displayPrice',
  data_feed_id: 'dataFeedId',
  alternate_image_two: 'alternateImageTwo',
  reviews: 'reviews',
  rating: 'rating',
  average_rating: 'averageRating',
  number_available: 'numberAvailable',
  in_stock: 'inStock',
  stock_quantity: 'stockQuantity',
  product_GTIN: 'productGtin',
  discount_percentage: 'discountPercentage',
  large_image: 'largeImage',
  alternate_image: 'alternateImage',
  alternate_image_three: 'alternateImageThree',
  alternate_image_four: 'alternateImageFour',
  aw_thumb_url: 'awThumbUrl',
  delivery_restrictions: 'deliveryRestrictions',
  delivery_weight: 'deliveryWeight',
  warranty: 'warranty',
  terms_of_contract: 'termsOfContract',
  delivery_time: 'deliveryTime',
  // Colunas reais de cor/tamanho/material/marca/tipo — existem na Awin
  // (genéricas + o bloco "Moda"), mas não pedíamos antes. generate-google-
  // merchant-feed.mjs já lia product.color/product.size como primeira
  // opção (fallback pra extractJewelryColor/defaults) — só nunca vinham
  // preenchidos. Sem essas colunas, a recomendação do Merchant Center
  // "adicione detalhes que os clientes procuram" (cor/tamanho/material)
  // batia em ~11 mil produtos só na categoria de calçados esportivos.
  colour: 'color',
  size: 'size',
  material: 'material',
  brand_name: 'brandName',
  product_type: 'productType',
}

// Campos "opcionais" da Awin — nem todo anunciante preenche. Contados aqui
// (log no fim do fetch) pra saber, com dado real do próprio feed, se vale a
// pena construir alguma UI em cima deles antes de gastar esse esforço.
const OPTIONAL_FIELD_LABELS = {
  deliveryRestrictions: 'delivery_restrictions',
  deliveryWeight: 'delivery_weight',
  warranty: 'warranty',
  termsOfContract: 'terms_of_contract',
  deliveryTime: 'delivery_time',
  // Rastreamos o preenchimento de estoque/frete pra saber, por advertiser,
  // em quais o snippet de "disponibilidade" tem lastro real no feed.
  inStock: 'in_stock',
  stockQuantity: 'stock_quantity',
  deliveryCost: 'delivery_cost',
  // Preenchimento de colour/size/material/brand_name/product_type varia MUITO
  // por merchant (ex: Centauro não manda nada disso hoje, feeds diretos de
  // marca costumam mandar) — esse log mostra a taxa real depois do primeiro
  // fetch com as colunas novas.
  color: 'colour',
  size: 'size',
  material: 'material',
  brandName: 'brand_name',
  productType: 'product_type',
}

// Aplica em toda imagem servida pela proxy images2.productserve.com (não só
// no feed do Google Merchant) — mesma foto em resolução maior, tanto pro
// site quanto pro Merchant, sem duplicar essa lógica em dois lugares.
const IMAGE_FIELDS = [
  'awImageUrl',
  'merchantImageUrl',
  'alternateImageTwo',
  'largeImage',
  'alternateImage',
  'alternateImageThree',
  'alternateImageFour',
  'awThumbUrl',
]

// Campos de texto livre — alguns anunciantes (ex: Kabum) mandam entidade
// HTML crua aqui ("Incompar&aacute;veis" em vez de "Incomparáveis").
const TEXT_FIELDS = ['productName', 'description', 'merchantCategory', 'categoryName', 'color', 'size', 'material', 'brandName', 'productType']

// Quantas descrições chegaram com CSS/código da loja e foram limpas (por loja)
const cleanedDescriptions = new Map()

function mapRow(row) {
  const mapped = {}
  for (const [csvKey, value] of Object.entries(row)) {
    const key = FIELD_MAP[csvKey] ?? csvKey
    if (NUMERIC_FIELDS.has(key)) {
      const num = parseFloat(String(value).replace(',', '.'))
      mapped[key] = Number.isNaN(num) ? null : num
    } else if (IMAGE_FIELDS.includes(key)) {
      mapped[key] = upsizeProductServeImage(value)
    } else if (TEXT_FIELDS.includes(key)) {
      mapped[key] = decodeHtmlEntities(value)
    } else {
      mapped[key] = value
    }
  }
  const cleaned = stripStoreCode(mapped.description)
  if (cleaned !== mapped.description) {
    mapped.description = cleaned
    const count = cleanedDescriptions.get(mapped.merchantName) || { total: 0, empty: 0 }
    cleanedDescriptions.set(mapped.merchantName, { total: count.total + 1, empty: count.empty + (cleaned ? 0 : 1) })
  }
  return mapped
}

function resolveMerchant(merchantsConfig, merchantId, merchantName) {
  const known = merchantsConfig.merchants[merchantId]
  if (known) return { ...known, merchantId }
  // Merchant não mapeado em merchants.config.json: fallback pra manter o
  // pipeline funcionando (ex: novo fid adicionado sem atualizar o config ainda).
  return {
    slug: slugify(merchantName) || `loja-${merchantId}`,
    displayName: merchantName,
    vertical: 'geral',
    active: true,
    merchantId,
  }
}

// O catálogo da Shopee é reselecionado do zero todo dia (top-N por
// subcategoria, ver scripts/lib/shopee.mjs) — um produto que estava no top
// ontem pode sair hoje mesmo sem nada de errado com ele, e sua URL vira 404
// puro (confirmado no Search Console: maior fonte isolada de "não encontrado").
// Mantém um redirect temporário (produto → hub do vertical) pelas primeiras
// semanas depois da queda, tempo suficiente pro Google reprocessar a URL, sem
// acumular pra sempre — expira sozinho e tem teto de tamanho, porque uma URL
// antiga o bastante já não vale mais a pena rastrear.
const SHOPEE_KNOWN_PATHS_FILE = path.join(ROOT, 'data', 'shopee-known-paths.json')
const SHOPEE_REDIRECTS_FILE = path.join(ROOT, 'data', 'shopee-redirects.json')
// 90 dias (era 30): com a Shopee desativada em 17/09 não entra mais produto
// novo na tabela, então ela só encolhe — e as visitas que ainda chegam pelas
// URLs antigas (resultados já indexados no Google) preferem cair no hub do
// vertical a um 404. Os ~10 mil stubs custam poucos MB no deploy.
const SHOPEE_REDIRECT_RETENTION_DAYS = 90
const SHOPEE_REDIRECT_MAX_ENTRIES = 10000

async function updateShopeeRedirects(publishedProducts) {
  const todayIso = new Date().toISOString().slice(0, 10)
  const todayShopee = {}
  for (const p of publishedProducts) {
    if (p.merchantSlug !== 'shopee') continue
    todayShopee[`/${p.merchantSlug}/${p.slug}`] = `/${p.vertical}`
  }

  let previousKnown = {}
  try {
    previousKnown = JSON.parse(await readFile(SHOPEE_KNOWN_PATHS_FILE, 'utf-8'))
  } catch {
    // Primeira execução — sem histórico anterior pra comparar ainda.
  }

  let redirects = []
  try {
    redirects = JSON.parse(await readFile(SHOPEE_REDIRECTS_FILE, 'utf-8'))
  } catch {
    // Primeira execução.
  }

  let newlyDropped = 0
  for (const [p, target] of Object.entries(previousKnown)) {
    if (!(p in todayShopee)) {
      redirects.push({ path: p, target, droppedAt: todayIso })
      newlyDropped++
    }
  }

  // Produto que voltou a aparecer não precisa mais de redirect — a página
  // real existe de novo, não faz sentido competir com ela.
  redirects = redirects.filter((r) => !(r.path in todayShopee))

  const cutoffMs = Date.now() - SHOPEE_REDIRECT_RETENTION_DAYS * 24 * 60 * 60 * 1000
  redirects = redirects
    .filter((r) => new Date(`${r.droppedAt}T00:00:00Z`).getTime() >= cutoffMs)
    .sort((a, b) => (a.droppedAt < b.droppedAt ? 1 : -1))
    .slice(0, SHOPEE_REDIRECT_MAX_ENTRIES)

  await writeFile(SHOPEE_KNOWN_PATHS_FILE, JSON.stringify(todayShopee))
  await writeFile(SHOPEE_REDIRECTS_FILE, JSON.stringify(redirects))

  console.log(
    `[shopee] ${Object.keys(todayShopee).length} produtos publicados hoje, ${newlyDropped} saíram desde a última execução, ` +
      `${redirects.length} redirects ativos (retenção de ${SHOPEE_REDIRECT_RETENTION_DAYS} dias).`
  )
}

// Alguns feeds não trazem categoria nenhuma (a Technos manda tudo sem
// categoria, e cairia inteira em "geral"). `categoryByTitle` no
// merchants.config.json — [{ "pattern": "regex", "slug": "relogios" }] —
// classifica pelo título, e SÓ quando o feed não informou categoria: nunca
// sobrescreve uma categoria que veio da loja.
const categoryRuleCache = new WeakMap()
function categoryFromTitle(product, merchant) {
  const rules = merchant?.categoryByTitle
  if (!rules?.length) return null
  let compiled = categoryRuleCache.get(merchant)
  if (!compiled) {
    compiled = rules.map((rule) => ({ re: new RegExp(rule.pattern, 'i'), slug: rule.slug }))
    categoryRuleCache.set(merchant, compiled)
  }
  return compiled.find((rule) => rule.re.test(product.productName || ''))?.slug ?? null
}

// `categorySlug` no merchants.config.json: loja de um tipo só cuja categoria
// do feed não bate com a do site (a Euro Relógios manda "Relógio", e a página
// que já existe é /joias/categoria/relogios). Vale pra loja inteira.
function buildCategorySlug(product, merchant) {
  if (merchant?.categorySlug) return merchant.categorySlug
  const raw = product.merchantCategory || product.categoryName
  if (!raw) return categoryFromTitle(product, merchant) || 'geral'
  const segments = raw.split('>').map((s) => s.trim()).filter(Boolean)
  const deepest = segments[segments.length - 1] || raw
  return slugify(deepest) || 'geral'
}

async function downloadFeed(feed) {
  const url = feed.url.replaceAll('{{AWIN_API_KEY}}', API_KEY)
  console.log(`[${feed.id}] baixando feed...`)

  const response = await fetch(url, { signal: AbortSignal.timeout(FEED_DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok) {
    throw new Error(`[${feed.id}] falha ao baixar feed: HTTP ${response.status}`)
  }

  const compressed = Buffer.from(await response.arrayBuffer())
  console.log(`[${feed.id}] baixado (${(compressed.length / 1024 / 1024).toFixed(2)} MB comprimido), descompactando...`)

  const csvBuffer = gunzipSync(compressed)
  // "format": "google" = feed no formato Google Novo da Awin (separado por ";"),
  // convertido pras colunas do feed padrão em lib/google-feed.mjs.
  const isGoogle = feed.format === 'google'
  const records = parse(csvBuffer, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
    relax_column_count: true,
    ...(isGoogle ? { delimiter: ';' } : {}),
  })

  console.log(`[${feed.id}] ${records.length} linhas encontradas`)
  const rows = isGoogle ? convertGoogleRows(records) : records
  if (isGoogle) console.log(`[${feed.id}] ${rows.length} linhas utilizáveis (formato Google: sem estoque ou sem preço ficam de fora)`)
  // Feed secundário que chega vazio/pela metade apagaria o histórico de preços
  // da loja sem a trava geral perceber (ela só olha o total do catálogo) —
  // tratado como feed indisponível.
  if (feed.minRows && rows.length < feed.minRows) {
    throw new Error(`[${feed.id}] só ${rows.length} linhas utilizáveis (mínimo ${feed.minRows}) — feed incompleto?`)
  }
  return rows
}

// Escreve muitos arquivos pequenos em paralelo, mas em lotes, pra não estourar
// o limite de file handles abertos simultaneamente.
async function writeInBatches(items, batchSize, writeFn) {
  for (let i = 0; i < items.length; i += batchSize) {
    await Promise.all(items.slice(i, i + batchSize).map(writeFn))
  }
}

// A Awin às vezes devolve o feed combinado INCOMPLETO com HTTP 200 e sem erro
// nenhum (visto em 09/10/2026: 79.662 linhas em vez de ~190 mil, só 8 das ~50
// lojas). Sem trava, o build publicava o site com metade do catálogo, e o
// update-price-history.mjs — que reconstrói o histórico só com o que está no
// catálogo do dia — apagava o histórico de ~76 mil produtos e o commit
// automático gravava isso na main. A vitrine do dia anterior é a referência: o
// price-history.json (versionado) tem exatamente uma chave por produto da
// vitrine do último build bom. Queda abaixo de 70% aborta o build antes de
// publicar ou podar qualquer coisa — site "velho e completo" ganha de "novo e
// pela metade". Se a redução for de propósito (loja desativada), rodar o
// workflow manualmente com "allow_shrink" marcado.
// Regras (catálogo inteiro abaixo de 70% OU uma loja grande quase sumindo) em
// scripts/lib/catalogGuard.mjs.
const BASELINE_HISTORY_PATH = path.join(ROOT, 'data', 'price-history.json')

async function assertCatalogNotCollapsed(todayKeys) {
  let baselineKeys = []
  try {
    baselineKeys = Object.keys(JSON.parse(await readFile(BASELINE_HISTORY_PATH, 'utf-8')))
  } catch {
    console.log('[trava] sem price-history.json versionado pra comparar — seguindo sem a checagem.')
    return
  }
  if (!baselineKeys.length) return
  const { ok, summary } = checkCatalog(baselineKeys, todayKeys)
  if (ok) {
    console.log(`[trava] catálogo ok — ${summary}.`)
    return
  }
  if (process.env.ALLOW_FEED_SHRINK === 'true') {
    console.log(`[trava] ALLOW_FEED_SHRINK=true — publicando mesmo com a queda: ${summary}.`)
    return
  }
  throw new Error(
    `Feed da Awin parece incompleto (${summary}; mínimo ${MIN_CATALOG_RATIO * 100}% do total e ${MERCHANT_MIN_RATIO * 100}% de cada loja grande). ` +
      `Build abortado pra não publicar o catálogo incompleto nem apagar o histórico de preços. ` +
      `Se a redução é intencional (loja desativada), rode o workflow manualmente com "allow_shrink" marcado.`
  )
}

async function main() {
  const [feedsConfig, merchantsConfig] = await Promise.all([
    readFile(path.join(__dirname, 'feeds.config.json'), 'utf-8').then(JSON.parse),
    readFile(path.join(__dirname, 'merchants.config.json'), 'utf-8').then(JSON.parse),
  ])

  if (!feedsConfig.feeds?.length) {
    throw new Error('Nenhum feed configurado em scripts/feeds.config.json')
  }

  // "disabled": true deixa o feed cadastrado sem publicar (ex.: esperando o
  // anunciante corrigir os preços).
  const activeFeeds = feedsConfig.feeds.filter((feed) => !feed.disabled)

  let downloaded
  try {
    downloaded = await Promise.all(activeFeeds.map(downloadFeed))
  } catch (err) {
    await markFeedUnavailable(err)
    throw err
  }
  const rawRows = downloaded.flat()
  rawRows.push(...(await fetchGrupoBoticarioRows()))
  rawRows.push(...(await fetchAmazonRows()))
  // Shopee foi desativada em 2026-09-17: o catálogo (top-N por nota, de um feed
  // sem curtidas) virava sorteio e trocava todo dia — o teto de 10 mil
  // redirects (updateShopeeRedirects, abaixo) ficava saturado e a maioria dos
  // produtos que saíam virava 404. Reativada com curadoria nova (ver
  // scripts/lib/shopee.mjs): só lojas oficiais, caros e muito curtidos, ~500
  // itens, com histerese pra lista não oscilar. Sem SHOPEE_FEED_URL, ou com o
  // feed errado, devolve [] e o build segue.
  // PRECISA vir antes do dedup logo abaixo: o loop principal lê dedupedRows, e
  // linha empurrada em rawRows depois dele nunca chega ao catálogo (foi o que
  // aconteceu em 12/10: 374 itens curados, 0 publicados).
  rawRows.push(...(await fetchShopeeRows()))
  // Loja própria (Blendibox): cada variação de cor disponível vira um produto,
  // lido ao vivo das páginas da loja (ver scripts/lib/blendibox.mjs). Também
  // PRECISA vir antes do dedup. Loja fora do ar devolve [] e o build segue.
  rawRows.push(...(await fetchBlendiboxRows()))
  // Alguns merchants têm mais de um fid combinado na URL (ex: Eudora 67677 +
  // 116994, LG, Nike) e os catálogos quase sempre se completam — mas quando o
  // MESMO SKU (merchant_product_id) aparece nas duas feeds com dado diferente
  // (preço, descrição...), sem isso o produto físico vira duas linhas: dois
  // slugs, dois preços, e um <g:id> duplicado no feed do Google
  // Merchant/Pinterest (que rejeita o arquivo inteiro por causa disso — achado
  // real: erro 9156 do Pinterest, 14 IDs duplicados de Eudora num único
  // arquivo). Mantém só a primeira ocorrência, na ordem em que as fids
  // aparecem na URL de feeds.config.json — a fid listada primeiro é tratada
  // como a fonte "principal" desse merchant.
  const seenProductKeys = new Set()
  let skippedDuplicateProductId = 0
  const dedupedRows = []
  for (const row of rawRows) {
    const merchantId = row.merchant_id
    const merchantProductId = row.merchant_product_id
    if (merchantId && merchantProductId) {
      const key = `${merchantId}::${merchantProductId}`
      if (seenProductKeys.has(key)) {
        skippedDuplicateProductId++
        continue
      }
      seenProductKeys.add(key)
    }
    dedupedRows.push(row)
  }
  if (skippedDuplicateProductId > 0) {
    console.log(`[dedup] ${skippedDuplicateProductId} linhas ignoradas por merchant_product_id repetido entre feeds combinadas do mesmo merchant`)
  }

  // Monta cada produto com slug/vertical/merchant resolvidos, e um índice por
  // "vertical/categoria" pra depois calcular os produtos similares.
  const byCategoryKey = new Map()
  const products = []
  const merchantsUsed = new Map()
  let skippedNoImage = 0
  let skippedBrokenLiveImage = 0
  let skippedBlacklistedTitle = 0
  let skippedExcludedTitle = 0
  // Preço-isca (ver MAX_PLAUSIBLE_PRICE em src/lib/priceDrop.ts): a loja troca o preço
  // por um valor absurdo (R$ 899.999.999,10) em vez de marcar o produto sem estoque.
  // Esse produto está indisponível — não publica, e volta sozinho quando o preço real voltar.
  let skippedAbsurdPrice = 0
  const { isPlausiblePrice } = await loadPriceDrop()

  // Lojas com "flagBrokenPhotos": produtos cuja foto é testada depois, por loja
  const photoCheckByMerchant = new Map()

  function finalizeProduct(mapped, merchant, realImage) {
    mapped.awImageUrl = realImage
    // Alguns feeds mandam a moeda errada (ex: LG BR reporta tudo como USD
    // mesmo os preços sendo reais) — forceCurrency no merchants.config.json
    // corrige isso na fonte, antes do valor se espalhar pro site inteiro.
    if (merchant.forceCurrency) mapped.currency = merchant.forceCurrency
    const categorySlug = buildCategorySlug(mapped, merchant)
    const slugBase = slugify(mapped.productName) || 'produto'
    // Usa o merchant_product_id (SKU da loja) como sufixo quando existe — é o
    // mesmo padrão que o site antigo usava nas URLs já indexadas no Google,
    // então produtos que já existiam lá tendem a cair no mesmo slug agora.
    const slugId = slugify(mapped.merchantProductId) || mapped.awProductId
    const slug = `${slugBase}-${slugId}`
    // Normalmente um merchant inteiro tem um vertical fixo (definido no
    // config), mas fontes como o feed da Shopee cobrem categorias muito
    // diferentes dentro do mesmo "merchant" — nesses casos o vertical vem
    // calculado por produto (ver scripts/lib/shopee.mjs) e tem prioridade.
    const vertical = mapped.vertical || merchant.vertical

    const product = {
      ...mapped,
      slug,
      merchantSlug: merchant.slug,
      merchantDisplayName: merchant.displayName,
      vertical,
      categorySlug,
    }

    products.push(product)
    if (merchant.flagBrokenPhotos) {
      if (!photoCheckByMerchant.has(merchant.slug)) photoCheckByMerchant.set(merchant.slug, [])
      photoCheckByMerchant.get(merchant.slug).push(product)
    }
    merchantsUsed.set(merchant.slug, {
      slug: merchant.slug,
      displayName: merchant.displayName,
      vertical: merchant.vertical,
      priority: Boolean(merchant.priority),
      alwaysStaticPage: Boolean(merchant.alwaysStaticPage),
      merchantId: merchant.merchantId ?? null,
    })

    const categoryKey = `${vertical}/${categorySlug}`
    if (!byCategoryKey.has(categoryKey)) byCategoryKey.set(categoryKey, [])
    byCategoryKey.get(categoryKey).push(product)
  }

  // Merchants marcados com "verifyImages" (ver merchants.config.json) passam
  // por uma checagem ao vivo antes de fechar a imagem principal — a proxy
  // images2.productserve.com responde 200 mesmo com a URL de origem quebrada
  // (redireciona pra /noimage.gif), então a checagem por string sozinha
  // deixa passar imagem quebrada. Fica pra uma segunda fase porque é
  // assíncrono e caro demais pra rodar em todo o catálogo.
  const pendingVerification = []

  for (const row of dedupedRows) {
    const mapped = mapRow(row)
    const listedPrice = mapped.searchPrice ?? mapped.displayPrice
    if (listedPrice != null && !isPlausiblePrice(listedPrice)) {
      skippedAbsurdPrice++
      continue
    }
    const merchant = resolveMerchant(merchantsConfig, mapped.merchantId, mapped.merchantName)
    // Feed de moda com uma linha por tamanho (merchants.config.json): título em
    // caixa alta com cor repetida e tamanho no fim vira "Saia Longa ... Preta", e
    // os tamanhos se agrupam pela página do produto na loja (a regra pelo nome
    // não reconhece "34/XPP"). Ver scripts/lib/fashionTitle.mjs.
    if (merchant.tidyTitles) mapped.productName = tidyFashionTitle(mapped.productName)
    if (merchant.cutRepeatedTitle) mapped.productName = cutRepeatedTitle(mapped.productName)
    if (merchant.groupByLink && mapped.merchantDeepLink) mapped.variantGroup = productPageGroup(mapped.merchantDeepLink) || undefined
    if (merchant.titleBlacklistEnabled && hasBlacklistedWord(mapped.productName)) {
      skippedBlacklistedTitle++
      continue
    }
    if (hasExcludedTitle(merchant, mapped.productName)) {
      skippedExcludedTitle++
      continue
    }
    // verifyImages: testa também a URL original embutida na proxy da Awin (a
    // proxy às vezes quebra e o arquivo no lojista continua lá — Dufrio, Jo Malone)
    const candidates = merchant.originImages
      ? getOriginImageCandidates(mapped)
      : merchant.verifyImages
        ? getVerifiableImageCandidates(mapped)
        : getRealImageCandidates(mapped)
    if (!candidates.length) {
      skippedNoImage++
      continue
    }
    if (merchant.verifyImages && !merchant.originImages) {
      pendingVerification.push({ mapped, merchant, candidates })
      continue
    }
    finalizeProduct(mapped, merchant, candidates[0])
  }

  if (pendingVerification.length) {
    console.log(`[imagens] verificando ao vivo ${pendingVerification.length} produtos de merchants marcados com verifyImages...`)
    const startedAt = Date.now()
    let verifiedCount = 0
    // Conta os motivos de cada checagem — sem isso, um timeout (que "passa"
    // por segurança) fica indistinguível de uma imagem de verdade confirmada,
    // escondendo se a checagem ao vivo está funcionando ou só falhando aberto
    // sob a carga de 20 requisições em paralelo.
    const reasonCounts = {}
    function logProgress() {
      verifiedCount++
      if (verifiedCount % 200 === 0 || verifiedCount === pendingVerification.length) {
        const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(0)
        console.log(`[imagens] ${verifiedCount}/${pendingVerification.length} verificados (${elapsedSec}s decorridos)`)
      }
    }
    // Por produto: para no primeiro candidato que passar (early exit), em vez
    // de checar todos os campos de imagem — evita requisição desnecessária
    // quando o primeiro já funciona. Concorrência é por produto, não por URL.
    await mapWithConcurrency(pendingVerification, 20, async ({ mapped, merchant, candidates }) => {
      for (const url of candidates) {
        const { ok, reason } = await verifyImageUrl(url)
        reasonCounts[reason] = (reasonCounts[reason] || 0) + 1
        if (ok) {
          finalizeProduct(mapped, merchant, url)
          logProgress()
          return
        }
      }
      skippedNoImage++
      skippedBrokenLiveImage++
      logProgress()
    })
    const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(0)
    console.log(`[imagens] verificação ao vivo concluída em ${elapsedSec}s — motivos: ${JSON.stringify(reasonCounts)}`)
  }

  for (const [name, { total, empty }] of cleanedDescriptions) {
    console.log(`[descrições] ${name}: ${total} com CSS/código da loja limpos (${empty} sem nenhum texto de verdade)`)
  }
  if (skippedNoImage > 0) {
    console.log(
      `[imagens] ${skippedNoImage} produtos sem foto real ignorados (placeholder ou campo vazio)` +
        (skippedBrokenLiveImage > 0 ? `, ${skippedBrokenLiveImage} deles confirmados via checagem ao vivo` : '')
    )
  }
  if (skippedExcludedTitle > 0) {
    console.log(`[excludeTitles] ${skippedExcludedTitle} produtos ignorados por título de lixo do feed`)
  }
  if (skippedAbsurdPrice > 0) {
    console.log(`[preço-isca] ${skippedAbsurdPrice} produtos ignorados por preço absurdo (provável marcador de "sem estoque": a loja põe um valor-isca em vez de tirar o produto do ar)`)
  }
  if (skippedBlacklistedTitle > 0) {
    console.log(`[blacklist] ${skippedBlacklistedTitle} produtos ignorados por palavra bloqueada no título`)
  }

  // "flagBrokenPhotos" (merchants.config.json): se a proxy só devolve o "No image
  // available", o produto fica no catálogo com o nosso aviso (ver
  // flagUnavailablePhotos). Antes dos similares e do crossChannel, pra eles já
  // levarem o aviso.
  for (const [merchantSlug, list] of photoCheckByMerchant) {
    console.log(`[fotos] ${merchantSlug}: testando ${list.length} fotos...`)
    const { flagged, unchecked, reasons, seconds } = await flagUnavailablePhotos(list)
    console.log(
      `[fotos] ${merchantSlug}: ${flagged} sem foto (aviso no lugar, fim das listagens, fora dos feeds do Google/Pinterest); ` +
        `${seconds}s — motivos: ${JSON.stringify(reasons)}`
    )
    if (unchecked) {
      console.log(`::warning::[fotos] ${merchantSlug}: ${unchecked} fotos sem testar (limite de tempo), seguem como vieram do feed.`)
    }
  }

  {
    const filledCounts = Object.fromEntries(Object.keys(OPTIONAL_FIELD_LABELS).map((key) => [key, 0]))
    for (const product of products) {
      for (const key of Object.keys(OPTIONAL_FIELD_LABELS)) {
        if (product[key]) filledCounts[key]++
      }
    }
    const summary = Object.entries(filledCounts)
      .map(([key, count]) => `${OPTIONAL_FIELD_LABELS[key]}: ${count}/${products.length} (${((count / products.length) * 100).toFixed(1)}%)`)
      .join(', ')
    console.log(`[campos opcionais] preenchimento no feed: ${summary}`)
  }

  // Alguns merchants de calçado/roupa (ex: Mizuno, ASICS) registram cada
  // tamanho do mesmo modelo como um "produto" à parte no feed — sem nenhum
  // campo de "produto pai" pra agrupar. Como o preço é idêntico entre
  // tamanhos, esses irmãos dominavam o topo do ranqueamento por proximidade
  // de preço abaixo, lotando "produtos similares" com o MESMO produto em
  // outro tamanho em vez de alternativa de verdade (achado real: um tênis
  // Mizuno com 11 tamanhos cadastrados, todos a R$1.299,99). Sem campo
  // confiável pra agrupar, baseProductKey() tira o número de tamanho
  // (ex: 34-46) e o tamanho em letra (P/M/G/GG/XG) isolados do nome —
  // heurística, não perfeita, mas o pior caso é só mostrar um pouco menos
  // de itens no carrossel, nunca junta produto errado de verdade.
  const SIZE_LETTER_TOKENS = new Set(['pp', 'p', 'm', 'g', 'gg', 'xg', 'xgg', 'xxg'])
  function baseProductKey(name) {
    return stripAccents(name)
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => !/^\d{2,3}$/.test(token) && !SIZE_LETTER_TOKENS.has(token))
      .join(' ')
      .trim()
  }
  // Quando a fonte informa o grupo de variações (feed no formato Google:
  // endereço do produto na loja), ele vale mais que a heurística pelo nome — ali
  // cor e tamanho vêm no título ("Sofá X - Azul / 2,70m").
  const baseKeyByProduct = new Map(products.map((p) => [p, p.variantGroup || baseProductKey(p.productName)]))

  // Produtos similares: mesma categoria dentro do mesmo vertical, ordenados
  // por proximidade de preço (fallback pros primeiros da categoria se não
  // houver preço em algum dos dois lados).
  for (const product of products) {
    const categoryKey = `${product.vertical}/${product.categorySlug}`
    const ownBaseKey = baseKeyByProduct.get(product)
    const siblings = byCategoryKey
      .get(categoryKey)
      .filter((p) => p.awProductId !== product.awProductId && (!ownBaseKey || baseKeyByProduct.get(p) !== ownBaseKey))
    const price = product.searchPrice ?? product.displayPrice
    const sorted =
      price == null
        ? siblings
        : [...siblings].sort((a, b) => {
            const priceA = a.searchPrice ?? a.displayPrice
            const priceB = b.searchPrice ?? b.displayPrice
            const diffA = priceA == null ? Infinity : Math.abs(priceA - price)
            const diffB = priceB == null ? Infinity : Math.abs(priceB - price)
            return diffA - diffB
          })

    // Só a referência mínima — o snapshot completo (nome/imagem/preço)
    // duplicado até 6x por produto era ~70% do tamanho do JSON individual,
    // sobretudo a URL da imagem repetida. A tela busca o produto completo
    // sob demanda (fetchProduct) em vez de embutir a cópia aqui.
    product.similar = sorted.slice(0, MAX_SIMILAR).map((p) => ({
      slug: p.slug,
      merchantSlug: p.merchantSlug,
    }))

    const merchantMeta = merchantsUsed.get(product.merchantSlug)
    // alwaysStaticPage: loja própria (Blendibox) — toda variação tem página,
    // sem depender de ter 3 similares na categoria (e sem o destaque na home
    // que o "priority" também traria).
    product.eligibleForStaticPage =
      Boolean(merchantMeta?.priority) || Boolean(merchantMeta?.alwaysStaticPage) || product.similar.length >= MIN_SIMILAR_FOR_STATIC_PAGE
  }

  // Cross-referencia o mesmo produto entre canais (ex: Eudora via Awin x
  // Eudora via revenda) — precisa rodar depois do slug já estar definido.
  const relevantMerchants = new Set(CROSS_CHANNEL_PAIRS.flat())
  const byMerchantNameSlug = new Map()
  for (const product of products) {
    if (!relevantMerchants.has(product.merchantSlug)) continue
    byMerchantNameSlug.set(`${product.merchantSlug}::${slugify(product.productName)}`, product)
  }
  for (const [merchantA, merchantB] of CROSS_CHANNEL_PAIRS) {
    for (const product of products) {
      if (product.merchantSlug !== merchantA && product.merchantSlug !== merchantB) continue
      const otherMerchant = product.merchantSlug === merchantA ? merchantB : merchantA
      const match = byMerchantNameSlug.get(`${otherMerchant}::${slugify(product.productName)}`)
      if (!match) continue
      product.crossChannel = {
        slug: match.slug,
        vertical: match.vertical,
        merchantSlug: match.merchantSlug,
        merchantDisplayName: match.merchantDisplayName,
        productName: match.productName,
        awImageUrl: match.awImageUrl || match.merchantImageUrl,
        searchPrice: match.searchPrice,
        currency: match.currency,
      }
    }
  }

  // Só grava JSON individual (e só entra no index/busca) pro produto elegível
  // a página estática — produto isolado não tem página, não aparece em
  // busca/listagem/destaque em lugar nenhum do site (ver generate-home-
  // highlights.mjs, generate-digest.mjs, generate-banners.mjs, que também
  // filtram por isso), então gravar o JSON dele só ocupa espaço no deploy
  // sem nunca ser buscado por ninguém. Mesmo princípio já usado pra produto
  // sem foto ou com título na blacklist — se não vai ser exibido, não entra.
  const publishedProducts = products.filter((p) => p.eligibleForStaticPage)

  // Agrupa por merchant+modelo (mesmo baseProductKey usado acima pra excluir
  // irmãos de tamanho/cor da lista de "similares") pra escolher um único
  // representante por grupo — o de menor preço. Usado em dois lugares: (1)
  // a vitrine (index.json, abaixo) só lista o representante, em vez de
  // repetir o mesmo modelo uma vez por tamanho/cor; (2) todo produto grava
  // o slug do representante do seu grupo em `canonicalSlug` — o prerender usa
  // isso pra apontar o <link rel="canonical"> dos outros membros do grupo pro
  // representante e tirá-los do sitemap, em vez de competir por indexação
  // com dezenas de páginas praticamente idênticas (achado real: Centauro
  // sinalizada no Search Console como conteúdo duplicado — "Tênis Feminino
  // Nike Structure Plus" tem ~24 variações de cor/tamanho, título e
  // descrição idênticos nas duas, porque o feed não manda nome de cor/
  // tamanho legível, só embutido no SKU). A página de cada variação continua
  // existindo normalmente — link direto, comparador, histórico de preço —
  // só não compete mais por indexação com o representante do grupo.
  const groupRepresentative = new Map()
  for (const p of publishedProducts) {
    const groupKey = `${p.merchantSlug}::${baseKeyByProduct.get(p) || p.slug}`
    const current = groupRepresentative.get(groupKey)
    if (!current) {
      groupRepresentative.set(groupKey, p)
      continue
    }
    const price = p.searchPrice ?? p.displayPrice
    const currentPrice = current.searchPrice ?? current.displayPrice
    if (price != null && (currentPrice == null || price < currentPrice)) {
      groupRepresentative.set(groupKey, p)
    }
  }
  for (const p of publishedProducts) {
    const groupKey = `${p.merchantSlug}::${baseKeyByProduct.get(p) || p.slug}`
    p.canonicalSlug = groupRepresentative.get(groupKey).slug
  }

  // Ponto sem volta: daqui pra frente o script apaga/regrava o catálogo e o
  // estado versionado (redirects da Shopee). Se o feed da Awin veio pela
  // metade, é aqui que tem que parar — antes de tocar em qualquer coisa.
  try {
    await assertCatalogNotCollapsed([...groupRepresentative.values()].map((p) => `${p.merchantSlug}/${p.slug}`))
  } catch (err) {
    await markFeedUnavailable(err)
    throw err
  }

  // Limpa a saída anterior (evita arquivo órfão de produto removido do feed).
  await rm(PRODUCTS_DIR, { recursive: true, force: true })
  await mkdir(PRODUCTS_DIR, { recursive: true })

  await updateShopeeRedirects(publishedProducts)

  await writeInBatches(publishedProducts, 500, async (product) => {
    // URL/arquivo fica plano em /{merchant}/{slug} (sem o vertical no path) pra
    // bater com o esquema de URL que já está indexado no Google no site antigo.
    // O vertical continua no JSON como metadado, só não faz parte da rota.
    const dir = path.join(PRODUCTS_DIR, product.merchantSlug)
    await mkdir(dir, { recursive: true })
    await writeFile(path.join(dir, `${product.slug}.json`), JSON.stringify(product))
  })

  // Produto sem foto vai pro fim: a ordem do índice é a ordem "Relevância" da
  // busca e das categorias (o sort é estável; ordenar por preço não muda).
  const indexProducts = [...groupRepresentative.values()].sort(
    (a, b) => Number(Boolean(a.photoUnavailable)) - Number(Boolean(b.photoUnavailable))
  )

  const index = indexProducts.map((p) => ({
    slug: p.slug,
    vertical: p.vertical,
    merchantSlug: p.merchantSlug,
    merchantDisplayName: p.merchantDisplayName,
    categorySlug: p.categorySlug,
    productName: p.productName,
    searchPrice: p.searchPrice,
    currency: p.currency,
    awImageUrl: p.awImageUrl || p.merchantImageUrl,
    // só quando verdadeiro, pra não engordar o índice
    ...(p.photoUnavailable ? { photoUnavailable: true } : {}),
    eligibleForStaticPage: p.eligibleForStaticPage,
    // Só vem preenchido pra fontes que realmente têm o dado (ex: Shopee) —
    // não inventamos nota/desconto pra quem não informa.
    rating: p.rating ?? p.averageRating ?? null,
    storePrice: p.storePrice,
    discountPercentage: p.discountPercentage,
  }))

  await writeFile(path.join(OUTPUT_DIR, 'index.json'), JSON.stringify(index))
  await writeFile(path.join(OUTPUT_DIR, 'merchants.json'), JSON.stringify([...merchantsUsed.values()]))
  await writeFile(
    path.join(OUTPUT_DIR, 'meta.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        // "produtos monitorados" no rodapé/listagem — precisa ser o que
        // realmente está publicado (tem página, aparece em busca), não o
        // total bruto do feed, senão o número conta produto que ninguém
        // consegue achar no site. Desde a redução de variação de
        // tamanho na vitrine, isso é index.length (não publishedProducts):
        // uma página de tamanho isolado continua existindo, mas só o
        // representante do grupo "aparece em busca" de verdade.
        totalProducts: index.length,
        feeds: activeFeeds.map((f) => f.id),
        merchants: [...merchantsUsed.values()].map((m) => m.slug),
      },
      null,
      2
    )
  )

  console.log(
    `Pronto: ${products.length} produtos no feed, ${publishedProducts.length} publicados (com página estática) em public/data/`
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
