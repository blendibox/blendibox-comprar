// Gera public/data/tv/: o catálogo em pedaços pequenos para o app de TV
// (tv-app/). O index.json inteiro passa de 80 MB — pesado demais pra uma TV
// baixar e ler. Aqui ele vira:
//
//   tv/manifest.json      lojas (com a faixa de itens de cada uma), departamentos
//   tv/names.json         nomes já normalizados (sem acento, minúsculos), um por
//                         item, na mesma ordem dos pedaços — só é baixado quando
//                         alguém usa a busca
//   tv/c/<n>.json         pedaços de CHUNK itens: [slug, nome, preço, preço
//                         anterior, % de queda, nº de opções]. Imagem e histórico
//                         vêm do JSON de cada produto (data/products/...), sob demanda.
//
// Variações do mesmo produto (cores e tamanhos) viram um item só: o de menor
// preço representa o grupo, com o nome sem a cor ("Maxi Bolsa Puffer -
// Blendibox") e a quantidade de opções. A busca ainda acha pelas cores.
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

const COLOR_WORDS = ('preto preta branco branca azul verde vermelho vermelha rosa roxo roxa lilas cinza bege marrom ' +
  'amarelo amarela laranja vinho creme areia nude dourado dourada prata prateado prateada pink rose chocolate cherry ' +
  'cereja marinho serenity pessego lima oliva garrafa bandeira cobalto caramelo mostarda terracota grafite chumbo ' +
  'turquesa coral salmao fucsia magenta mescla jeans offwhite off-white off grafite camel caqui cobre bronze ' +
  'champagne petroleo musgo militar menta jade marfim gelo perola transparente colorido colorida estampado estampada ' +
  'multicolor black white blue red green gray grey brown beige silver gold purple yellow orange').split(' ')
const COLORS = {}
COLOR_WORDS.forEach(function (w) {
  COLORS[w] = true
})
const SIZES = { pp: 1, p: 1, m: 1, g: 1, gg: 1, xg: 1, xgg: 1, xxg: 1, u: 1, unico: 1, tam: 1 }

function plainText(s) {
  return normalize(String(s || ''))
}
function clean(tok) {
  return tok.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
}

// "Maxi Bolsa Puffer - Blendibox Rosa Pop" → { key: "maxi bolsa puffer blendibox", base: "Maxi Bolsa Puffer - Blendibox" }
function variantInfo(name) {
  const orig = String(name || '').trim().split(/\s+/)
  const toks = orig.map(function (t) {
    return clean(plainText(t))
  })
  let cut = toks.length
  for (let i = 2; i < toks.length; i++) {
    if (COLORS[toks[i]]) {
      cut = i
      break
    }
  }
  const keyToks = []
  for (let i = 0; i < cut; i++) {
    const t = toks[i]
    if (!t || SIZES[t] || /^\d{2,3}$/.test(t)) continue
    keyToks.push(t)
  }
  let base = orig.slice(0, cut).join(' ').replace(/[\s\-–—,/|]+$/, '')
  if (!base) base = String(name || '')
  return { key: keyToks.join(' '), base: base, colors: toks.slice(cut).filter(function (t) { return COLORS[t] }) }
}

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
  // agrupa variações (cor/tamanho): representante = o de menor preço
  const groups = new Map()
  list.forEach((p, i) => {
    const v = variantInfo(p.productName)
    const key = v.key || p.slug
    let g = groups.get(key)
    if (!g) {
      g = { first: i, base: v.base, rep: p, count: 0, maxDrop: 0, colors: new Set() }
      groups.set(key, g)
    }
    g.count++
    g.maxDrop = Math.max(g.maxDrop, p.priceDropPercent || 0)
    v.colors.forEach((c) => g.colors.add(c))
    if (p.searchPrice < g.rep.searchPrice) g.rep = p
  })
  // quedas de preço primeiro (maior queda antes); o resto mantém a ordem do feed
  const ordered = [...groups.values()].sort((a, b) => b.maxDrop - a.maxDrop || a.first - b.first)
  const first = list[0]
  const meta = metaBySlug.get(slug)
  merchants.push({
    slug,
    name: cleanStore(meta?.displayName || first.merchantDisplayName || slug),
    vertical: meta?.vertical || first.vertical || 'outros',
    start: items.length,
    count: ordered.length,
    drops: ordered.filter((g) => g.rep.priceDropPercent).length,
  })
  for (const g of ordered) {
    const p = g.rep
    const name = g.count > 1 ? g.base : p.productName
    items.push([p.slug, name, round2(p.searchPrice), round2(p.previousPrice), p.priceDropPercent || 0, g.count])
    names.push(normalize(name + ' ' + [...g.colors].join(' ')))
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
  `tv catalog: ${index.length} produtos → ${items.length} itens sem variações repetidas, ${merchants.length} lojas, ${Math.ceil(items.length / CHUNK)} pedaços ` +
    `(${(chunksBytes / 1e6).toFixed(1)} MB) + nomes ${(bytes('names.json') / 1e6).toFixed(1)} MB`
)
