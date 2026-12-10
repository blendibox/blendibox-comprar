// Agrupa variações (cor/tamanho) do mesmo produto na mesma loja.
// Mesma lógica do build do site (scripts/generate-tv-catalog.mjs) — mantenha as duas iguais.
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
const COMBINING = new RegExp('[' + String.fromCharCode(0x300) + '-' + String.fromCharCode(0x36f) + ']', 'g')

function plain(s) {
  return String(s || '').normalize('NFD').replace(COMBINING, '').toLowerCase()
}
function clean(tok) {
  return tok.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
}

// "Maxi Bolsa Puffer - Blendibox Rosa Pop" → { key: "maxi bolsa puffer blendibox", base: "Maxi Bolsa Puffer - Blendibox" }
export function variantInfo(name) {
  const orig = String(name || '').trim().split(/\s+/)
  const toks = orig.map(function (t) {
    return clean(plain(t))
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

// Lista de produtos do site (destaques, quedas…) sem repetir variações:
// fica a primeira de cada grupo, com o nome sem a cor e a contagem.
export function dedupeCards(cards) {
  const seen = {}
  const out = []
  cards.forEach(function (c) {
    const v = variantInfo(c.name)
    const k = c.merchantSlug + '::' + (v.key || c.slug)
    if (seen[k]) {
      seen[k].variants = (seen[k].variants || 1) + 1
      seen[k].name = seen[k].baseName
      return
    }
    c.baseName = v.base
    seen[k] = c
    out.push(c)
  })
  return out
}
