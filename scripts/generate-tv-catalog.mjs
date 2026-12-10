// Gera public/data/tv/: o catálogo em pedaços pequenos para o app de TV
// (tv-app/). O index.json inteiro passa de 80 MB — pesado demais pra uma TV
// baixar e ler. Aqui ele vira:
//
//   tv/manifest.json      lojas (com a faixa de itens de cada uma), departamentos
//   tv/names.json         nomes já normalizados (sem acento, minúsculos), um por
//                         item, na mesma ordem dos pedaços — só é baixado quando
//                         alguém usa a busca
//   tv/c/<n>.json         pedaços de CHUNK itens: [slug, nome, preço, preço
//                         anterior, % de queda]. Imagem e histórico vêm do JSON
//                         de cada produto (data/products/...), sob demanda.
//
// Os itens ficam agrupados por loja (cada loja é uma faixa contínua), e dentro
// da loja as quedas de preço vêm primeiro.
//
// Uso: node scripts/generate-tv-catalog.mjs [pasta-data]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const DATA = process.argv[2] || path.join(here, '..', 'public', 'data')
const OUT = path.join(DATA, 'tv')
const CHUNK = 400

const VERTICAL_LABELS = {
  moda: 'Moda',
  casa: 'Casa',
  eletronicos: 'Eletrônicos',
  beleza: 'Beleza',
  joias: 'Joias e Relógios',
  esporte: 'Esporte',
  calcados: 'Calçados',
  infantil: 'Infantil',
  pet: 'Pet',
  automotivo: 'Automotivo',
  oculos: 'Óculos',
  brinquedos: 'Brinquedos',
}

const COMBINING = new RegExp(`[${String.fromCharCode(0x0300)}-${String.fromCharCode(0x036f)}]`, 'g')
const APOSTROPHES = new RegExp(`[${String.fromCharCode(0x27)}${String.fromCharCode(0x2018)}${String.fromCharCode(0x2019)}]`, 'g')
const normalize = (s) => s.normalize('NFD').replace(COMBINING, '').replace(APOSTROPHES, '').toLowerCase()
const cleanStore = (name) => name.replace(/\s+BR$/i, '').trim()
const round2 = (n) => (n == null ? 0 : Math.round(n * 100) / 100)

const index = JSON.parse(fs.readFileSync(path.join(DATA, 'index.json'), 'utf8'))
let merchantsMeta = []
try {
  merchantsMeta = JSON.parse(fs.readFileSync(path.join(DATA, 'merchants.json'), 'utf8'))
} catch {
  // sem merchants.json, os nomes saem do próprio índice
}
const metaBySlug = new Map(merchantsMeta.map((m) => [m.slug, m]))

// agrupa por loja, só com o que tem preço
const byMerchant = new Map()
for (const p of index) {
  if (p.searchPrice == null || !p.slug || !p.merchantSlug) continue
  if (!byMerchant.has(p.merchantSlug)) byMerchant.set(p.merchantSlug, [])
  byMerchant.get(p.merchantSlug).push(p)
}

const merchants = []
const items = []
const names = []
const sortedSlugs = [...byMerchant.keys()].sort((a, b) => {
  const pa = metaBySlug.get(a)?.priority ? 0 : 1
  const pb = metaBySlug.get(b)?.priority ? 0 : 1
  return pa - pb || byMerchant.get(b).length - byMerchant.get(a).length
})
for (const slug of sortedSlugs) {
  const list = byMerchant.get(slug)
  // quedas de preço primeiro (maior queda antes); o resto mantém a ordem do feed
  const withOrder = list.map((p, i) => ({ p, i }))
  withOrder.sort((a, b) => (b.p.priceDropPercent || 0) - (a.p.priceDropPercent || 0) || a.i - b.i)
  const first = list[0]
  const meta = metaBySlug.get(slug)
  merchants.push({
    slug,
    name: cleanStore(meta?.displayName || first.merchantDisplayName || slug),
    vertical: meta?.vertical || first.vertical || 'outros',
    start: items.length,
    count: list.length,
    drops: list.filter((p) => p.priceDropPercent).length,
  })
  for (const { p } of withOrder) {
    items.push([p.slug, p.productName, round2(p.searchPrice), round2(p.previousPrice), p.priceDropPercent || 0])
    names.push(normalize(p.productName))
  }
}

const verticals = [...new Set(merchants.map((m) => m.vertical))].map((v) => ({
  slug: v,
  name: VERTICAL_LABELS[v] || v.charAt(0).toUpperCase() + v.slice(1),
}))

fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(path.join(OUT, 'c'), { recursive: true })
for (let c = 0; c * CHUNK < items.length; c++) {
  fs.writeFileSync(path.join(OUT, 'c', `${c}.json`), JSON.stringify(items.slice(c * CHUNK, (c + 1) * CHUNK)))
}
fs.writeFileSync(path.join(OUT, 'names.json'), JSON.stringify(names))
fs.writeFileSync(
  path.join(OUT, 'manifest.json'),
  JSON.stringify({ version: 1, generatedAt: new Date().toISOString(), chunkSize: CHUNK, total: items.length, merchants, verticals })
)

const bytes = (f) => fs.statSync(path.join(OUT, f)).size
const chunksBytes = fs.readdirSync(path.join(OUT, 'c')).reduce((s, f) => s + bytes(path.join('c', f)), 0)
console.log(
  `tv catalog: ${items.length} itens, ${merchants.length} lojas, ${Math.ceil(items.length / CHUNK)} pedaços ` +
    `(${(chunksBytes / 1e6).toFixed(1)} MB) + nomes ${(bytes('names.json') / 1e6).toFixed(1)} MB`
)
