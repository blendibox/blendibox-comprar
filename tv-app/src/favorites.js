// Favoritos automáticos: todo produto aberto entra aqui, e a TV confere o
// preço de tempos em tempos. Fica guardado na própria TV (localStorage).
import { loadProduct, cleanStore } from './data'

const KEY = 'co-favoritos-v1'
const MAX = 60
const CHECK_EVERY_MS = 30 * 60 * 1000 // enquanto o app está aberto

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch (e) {
    return []
  }
}
function write(list) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch (e) {
    // sem espaço: segue sem salvar
  }
}

const id = (m, s) => m + '/' + s

export function all() {
  return read()
}

export function has(merchantSlug, slug) {
  const k = id(merchantSlug, slug)
  return read().some(function (f) {
    return id(f.merchantSlug, f.slug) === k
  })
}

// chamado ao abrir um produto: entra (ou sobe pro topo) com o preço visto agora
export function remember(p) {
  if (!p || p.searchPrice == null) return
  const k = id(p.merchantSlug, p.slug)
  const list = read()
  let item = null
  for (let i = 0; i < list.length; i++) {
    if (id(list[i].merchantSlug, list[i].slug) === k) {
      item = list.splice(i, 1)[0]
      break
    }
  }
  const now = Date.now()
  if (!item) {
    item = {
      merchantSlug: p.merchantSlug,
      slug: p.slug,
      viewedPrice: p.searchPrice, // preço quando a pessoa olhou pela primeira vez
      viewedAt: now,
    }
  }
  item.name = p.productName
  item.store = cleanStore(p.merchantDisplayName || p.merchantSlug)
  item.img = p.awImageUrl || item.img || null
  item.price = p.searchPrice
  item.ackPrice = p.searchPrice // olhou agora: nada de novo pra avisar
  item.checkedAt = now
  item.gone = false
  list.unshift(item)
  write(list.slice(0, MAX))
  changed()
}

export function remove(merchantSlug, slug) {
  const k = id(merchantSlug, slug)
  write(
    read().filter(function (f) {
      return id(f.merchantSlug, f.slug) !== k
    })
  )
  changed()
}

// mudanças ainda não vistas
export function pending() {
  return read().filter(function (f) {
    return !f.gone && f.price != null && f.ackPrice != null && f.price !== f.ackPrice
  })
}

// marca tudo como visto (ao abrir a tela de favoritos)
export function acknowledgeAll() {
  const list = read()
  list.forEach(function (f) {
    f.ackPrice = f.price
  })
  write(list)
}

// busca o preço atual de todos; devolve os que mudaram desde o último aviso
export function checkPrices() {
  const list = read()
  if (!list.length) return Promise.resolve([])
  return Promise.all(
    list.map(function (f) {
      return loadProduct(f.merchantSlug, f.slug).then(
        function (p) {
          return { f: f, price: p.searchPrice, img: p.awImageUrl }
        },
        function (err) {
          // 404: saiu do catálogo. Outros erros (rede): tenta da próxima vez.
          return { f: f, price: /HTTP 404/.test(String(err && err.message)) ? null : undefined }
        }
      )
    })
  ).then(function (results) {
    // relê pra não apagar algo que mudou enquanto buscava
    const fresh = read()
    const byId = {}
    fresh.forEach(function (f) {
      byId[id(f.merchantSlug, f.slug)] = f
    })
    const now = Date.now()
    results.forEach(function (r) {
      const f = byId[id(r.f.merchantSlug, r.f.slug)]
      if (!f) return
      if (r.price === undefined) return // falha de rede: tenta da próxima vez
      if (r.price == null) {
        f.gone = true
        return
      }
      f.price = r.price
      if (r.img) f.img = r.img
      f.checkedAt = now
      f.gone = false
    })
    write(fresh)
    return pending()
  })
}

const listeners = []
export function onChange(fn) {
  listeners.push(fn)
}
function changed() {
  listeners.forEach(function (fn) {
    try {
      fn()
    } catch (e) {}
  })
}

let timer = null
export function startWatching(onChanges) {
  const run = function () {
    checkPrices()
      .then(function (changed) {
        if (changed.length) onChanges(changed)
      })
      .catch(function () {})
  }
  run()
  if (timer) clearInterval(timer)
  timer = setInterval(run, CHECK_EVERY_MS)
}
