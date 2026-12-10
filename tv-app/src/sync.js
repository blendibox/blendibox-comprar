// Envia os favoritos ao Worker do Compare Ofertas (worker/tv-worker.js) com um
// código anônimo da TV — sem e-mail, sem cadastro. Com isso a rotina diária
// do Worker confere os preços e o serviço da vitrine consegue mostrar as
// mudanças mesmo com o app fechado.
import * as fav from './favorites'

export const WORKER = 'https://blendibox-newsletter.blendibox.workers.dev'
const LOCAL_ID_KEY = 'co-tv-id'

// FNV-1a em 4 sementes → 32 caracteres hex. Mesma conta em tizen/service/service.js.
export function hashId(text) {
  const seeds = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b]
  let out = ''
  for (let k = 0; k < seeds.length; k++) {
    let h = seeds[k] >>> 0
    const s = 'compare-ofertas-tv:' + k + ':' + text
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i)
      h = Math.imul(h, 0x01000193) >>> 0
    }
    out += ('0000000' + h.toString(16)).slice(-8)
  }
  return out
}

let cachedId = null
export function deviceId() {
  if (cachedId) return cachedId
  try {
    const duid = webapis.productinfo.getDuid()
    if (duid) return (cachedId = hashId(duid))
  } catch (e) {
    // fora da TV
  }
  try {
    let id = localStorage.getItem(LOCAL_ID_KEY)
    if (!id) {
      id = hashId(String(Math.random()) + Date.now())
      localStorage.setItem(LOCAL_ID_KEY, id)
    }
    return (cachedId = id)
  } catch (e) {
    return null
  }
}

// Escolha feita na tela de boas-vindas: 'cloud' (avisos com o app fechado)
// ou 'local' (nada sai da TV). Sem escolha ainda = null.
const CONSENT_KEY = 'co-consent-v1'
export function consent() {
  try {
    return localStorage.getItem(CONSENT_KEY)
  } catch (e) {
    return null
  }
}
export function setConsent(value) {
  try {
    localStorage.setItem(CONSENT_KEY, value)
  } catch (e) {
    // sem armazenamento
  }
  if (value === 'cloud') syncSoon()
  else forget()
}

// apaga a lista desta TV no servidor
function forget() {
  if (timer) clearTimeout(timer)
  if (!__PARTNER__) return
  const id = deviceId()
  if (!id) return
  fetch(WORKER + '/tv/forget', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device: id }),
  }).catch(function () {})
}

let timer = null
export function syncSoon() {
  if (!__PARTNER__ || consent() !== 'cloud') return
  if (timer) clearTimeout(timer)
  timer = setTimeout(syncNow, 5000)
}

export function syncNow() {
  if (!__PARTNER__ || consent() !== 'cloud') return
  const id = deviceId()
  if (!id) return
  const items = fav.all().map(function (f) {
    return { m: f.merchantSlug, s: f.slug, name: f.name, store: f.store, img: f.img, viewedPrice: f.viewedPrice }
  })
  fetch(WORKER + '/tv/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ device: id, items: items }),
  }).catch(function () {})
}
