// Acesso aos dados públicos do comprar.blendibox.com.br.
// Tudo vem de /data/ (o mesmo que o site usa) + /data/tv/ (gerado pelo
// scripts/generate-tv-catalog.mjs só pra este app).
export const SITE = 'https://comprar.blendibox.com.br'
const BASE = SITE + '/data/'
const TIMEOUT_MS = 20000

const cache = {}

function withTimeout(promise, ms) {
  return new Promise(function (resolve, reject) {
    const t = setTimeout(function () {
      reject(new Error('Tempo esgotado'))
    }, ms)
    promise.then(
      function (v) {
        clearTimeout(t)
        resolve(v)
      },
      function (e) {
        clearTimeout(t)
        reject(e)
      }
    )
  })
}

export function getJson(path) {
  if (!cache[path]) {
    cache[path] = withTimeout(fetch(BASE + path), TIMEOUT_MS)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' em ' + path)
        return res.json()
      })
      .catch(function (err) {
        delete cache[path] // deixa tentar de novo depois
        throw err
      })
  }
  return cache[path]
}

// ---------- catálogo (pedaços) ----------
let manifest = null
export function loadManifest() {
  return getJson('tv/manifest.json').then(function (m) {
    manifest = m
    return m
  })
}

export function merchantAt(idx) {
  const list = manifest.merchants
  for (let i = 0; i < list.length; i++) {
    if (idx >= list[i].start && idx < list[i].start + list[i].count) return list[i]
  }
  return null
}

export function merchantBySlug(slug) {
  if (!manifest) return null
  for (let i = 0; i < manifest.merchants.length; i++) if (manifest.merchants[i].slug === slug) return manifest.merchants[i]
  return null
}

// item do catálogo → formato único de card
export function getItem(idx) {
  const n = Math.floor(idx / manifest.chunkSize)
  return getJson('tv/c/' + n + '.json').then(function (chunk) {
    const row = chunk[idx - n * manifest.chunkSize]
    const m = merchantAt(idx)
    return {
      slug: row[0],
      name: row[1],
      price: row[2],
      prev: row[3] || null,
      drop: row[4] || null,
      variants: row[5] || 1,
      merchantSlug: m.slug,
      store: m.name,
      img: null,
    }
  })
}

// entrada do index/destaques do site → card
export function fromIndexEntry(p) {
  return {
    slug: p.slug,
    name: p.productName,
    price: p.searchPrice,
    prev: p.previousPrice || null,
    drop: p.priceDropPercent || null,
    merchantSlug: p.merchantSlug,
    store: cleanStore(p.merchantDisplayName || p.merchantSlug),
    img: p.photoUnavailable ? null : p.awImageUrl || null,
  }
}

export function cleanStore(name) {
  return String(name || '').replace(/\s+BR$/i, '')
}

export function loadProduct(merchantSlug, slug) {
  return getJson('products/' + merchantSlug + '/' + slug + '.json')
}

// ---------- busca ----------
const COMBINING = new RegExp('[' + String.fromCharCode(0x300) + '-' + String.fromCharCode(0x36f) + ']', 'g')
const APOSTROPHES = new RegExp('[' + String.fromCharCode(0x27, 0x2018, 0x2019) + ']', 'g')
export function normalize(s) {
  return String(s).normalize('NFD').replace(COMBINING, '').replace(APOSTROPHES, '').toLowerCase()
}

export function search(term, limit) {
  const words = normalize(term).trim().split(/\s+/).filter(Boolean)
  if (!words.length) return Promise.resolve([])
  return getJson('tv/names.json').then(function (names) {
    const found = []
    for (let i = 0; i < names.length && found.length < limit; i++) {
      const n = names[i]
      let ok = true
      for (let w = 0; w < words.length; w++) {
        if (n.indexOf(words[w]) === -1) {
          ok = false
          break
        }
      }
      if (ok) found.push(i)
    }
    return found
  })
}

// ---------- imagens sob demanda (fila com limite) ----------
const imgQueue = []
let imgRunning = 0
const IMG_PARALLEL = 4
export function requestImage(card, cb) {
  if (card.img) {
    cb(card.img)
    return
  }
  imgQueue.push({ card: card, cb: cb })
  pumpImages()
}
function pumpImages() {
  while (imgRunning < IMG_PARALLEL && imgQueue.length) {
    const job = imgQueue.shift()
    imgRunning++
    loadProduct(job.card.merchantSlug, job.card.slug)
      .then(function (p) {
        job.card.img = p.awImageUrl || null
        if (job.card.img) job.cb(job.card.img)
      })
      .catch(function () {})
      .then(function () {
        imgRunning--
        pumpImages()
      })
  }
}
export function clearImageQueue() {
  imgQueue.length = 0
}
