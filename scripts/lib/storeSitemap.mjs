// Feed parado continua dizendo "em estoque" pra produto que a loja já tirou do ar
// (PACCO, 14/12/2026: feed de 25/09, 15 produtos fora da loja, os 3 testados caindo
// na página da categoria). O mapa do site da loja lista o que está publicado: 2
// leituras por build, com robô identificado. Ligado por "sitemapHost" no
// merchants.config.json. Na dúvida (loja não respondeu, mapa vazio ou que
// derrubaria mais da metade), não filtra nada: o build segue com o feed como veio.
const USER_AGENT = 'CompareOfertasBot/1.0 (+https://comprar.blendibox.com.br)'
const MAX_DROP_RATIO = 0.5

function handleOf(url) {
  try {
    return new URL(url).pathname.split('/').filter(Boolean).pop() || ''
  } catch {
    return ''
  }
}

// Só <loc>: as <image:loc> de dentro de cada produto não casam.
const locs = (xml) => [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'))

export async function readSitemapHandles(host, { fetchImpl = fetch } = {}) {
  const get = async (url) => {
    const res = await fetchImpl(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30000) })
    if (!res.ok) throw new Error(`HTTP ${res.status} em ${new URL(url).pathname}`)
    return res.text()
  }
  const files = locs(await get(`https://${host}/sitemap.xml`)).filter((url) => url.includes('sitemap_products'))
  const handles = new Set()
  for (const file of files) {
    for (const url of locs(await get(file))) if (url.includes('/products/')) handles.add(handleOf(url))
  }
  return handles
}

export async function dropRemovedFromStore(rows, merchants, options) {
  let result = rows
  for (const [id, merchant] of Object.entries(merchants)) {
    if (!merchant.sitemapHost || !merchant.active) continue
    const own = result.filter((row) => String(row.merchant_id) === id)
    if (!own.length) continue
    let handles
    try {
      handles = await readSitemapHandles(merchant.sitemapHost, options)
    } catch (err) {
      console.warn(`[sitemap] ${merchant.slug}: ${err.message} — publicando o feed sem filtrar`)
      continue
    }
    const gone = new Set(own.filter((row) => !handles.has(handleOf(row.merchant_deep_link))))
    if (!handles.size || gone.size > own.length * MAX_DROP_RATIO) {
      console.warn(`[sitemap] ${merchant.slug}: mapa com ${handles.size} produtos derrubaria ${gone.size} de ${own.length} linhas — ignorado`)
      continue
    }
    console.log(`[sitemap] ${merchant.slug}: ${gone.size} linhas fora (produto saiu da loja), ${own.length - gone.size} ficam`)
    result = result.filter((row) => !gone.has(row))
  }
  return result
}
