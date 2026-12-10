// "Recomendados pra você": calculado só com o que a pessoa fez DENTRO do app
// (produtos abertos = favoritos, e buscas), e guardado só na própria TV.
// Nada sai do aparelho para montar essa lista.
import * as fav from './favorites'
import { getItem, merchantBySlug, normalize } from './data'
import { variantInfo } from './variants'

const SEARCH_KEY = 'co-buscas-v1'
const STOP = {}
;('de da do das dos com para por e a o as os em no na nos nas um uma the and for kit ' +
  'cor tamanho unidade unidades original novo nova modelo pecas peca').split(' ').forEach(function (w) {
  STOP[w] = true
})

export function recordSearch(term) {
  term = String(term || '').trim()
  if (!term) return
  try {
    const list = JSON.parse(localStorage.getItem(SEARCH_KEY) || '[]').filter(function (t) {
      return t !== term
    })
    list.unshift(term)
    localStorage.setItem(SEARCH_KEY, JSON.stringify(list.slice(0, 10)))
  } catch (e) {}
}

export function clearSearches() {
  try {
    localStorage.removeItem(SEARCH_KEY)
  } catch (e) {}
}

function searches() {
  try {
    return JSON.parse(localStorage.getItem(SEARCH_KEY) || '[]')
  } catch (e) {
    return []
  }
}

// palavras que descrevem o produto (sem cor, tamanho, número, preposição)
function words(text) {
  const base = variantInfo(text).key
  return normalize(base)
    .split(/[^a-z0-9]+/)
    .filter(function (w) {
      return w.length >= 3 && !STOP[w] && !/^\d+$/.test(w)
    })
}

function profile() {
  const kw = {}
  const stores = {}
  const seen = {}
  const add = function (w, weight) {
    kw[w] = (kw[w] || 0) + weight
  }
  fav.all().forEach(function (f, i) {
    const weight = 1 / (1 + i * 0.25) // os mais recentes pesam mais
    seen[f.merchantSlug + '/' + f.slug] = true
    seen[f.merchantSlug + '::' + variantInfo(f.name).key] = true // o mesmo modelo em outra cor também
    words(f.name).forEach(function (w) {
      add(w, weight)
    })
    stores[f.merchantSlug] = (stores[f.merchantSlug] || 0) + weight
  })
  searches().forEach(function (t, i) {
    const weight = 1.5 / (1 + i * 0.3) // busca é sinal forte de intenção
    words(t).forEach(function (w) {
      add(w, weight)
    })
  })
  return { kw: kw, stores: stores, seen: seen }
}

function score(card, prof) {
  let s = 0
  const ws = words(card.name)
  const used = {}
  ws.forEach(function (w) {
    if (used[w]) return
    used[w] = true
    if (prof.kw[w]) s += prof.kw[w]
    else {
      // "bolsas" ~ "bolsa", "tenis" ~ "tenis"
      for (const k in prof.kw) {
        if (k.length >= 4 && (w.indexOf(k) === 0 || k.indexOf(w) === 0)) {
          s += prof.kw[k] * 0.6
          break
        }
      }
    }
  })
  if (s === 0) return 0
  if (prof.stores[card.merchantSlug]) s += 0.3 * prof.stores[card.merchantSlug]
  if (card.drop) s += 0.4 + card.drop / 100
  return s
}

function range(start, count) {
  const out = []
  for (let i = 0; i < count; i++) out.push(start + i)
  return out
}

// devolve até `limit` cards. extra = cards já carregados (ex.: quedas da home)
export function recommend(manifest, extra, limit) {
  const prof = profile()
  if (!Object.keys(prof.kw).length) return Promise.resolve([])

  // lojas que a pessoa mais olhou (até 3) → primeiros itens de cada uma
  const topStores = Object.keys(prof.stores)
    .sort(function (a, b) {
      return prof.stores[b] - prof.stores[a]
    })
    .slice(0, 3)
  const jobs = []
  if (manifest) {
    topStores.forEach(function (slug) {
      const m = merchantBySlug(slug)
      if (!m) return
      range(m.start, Math.min(m.count, 150)).forEach(function (idx) {
        jobs.push(getItem(idx).catch(function () {
          return null
        }))
      })
    })
  }
  return Promise.all(jobs).then(function (items) {
    const pool = items.filter(Boolean).concat(extra || [])
    const best = {}
    pool.forEach(function (c) {
      const id = c.merchantSlug + '/' + c.slug
      // uma entrada por modelo (sem repetir cores)
      const key = c.merchantSlug + '::' + (variantInfo(c.name).key || c.slug)
      if (prof.seen[id] || prof.seen[key]) return
      const sc = score(c, prof)
      if (sc <= 0) return
      if (!best[key] || best[key].sc < sc) best[key] = { c: c, sc: sc }
    })
    return Object.keys(best)
      .map(function (k) {
        return best[k]
      })
      .sort(function (a, b) {
        return b.sc - a.sc
      })
      .slice(0, limit || 16)
      .map(function (x) {
        return x.c
      })
  })
}
