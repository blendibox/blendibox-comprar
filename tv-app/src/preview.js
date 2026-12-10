// Vitrine do Smart Hub (Smart Hub Preview): a faixa que aparece quando a
// pessoa passa sobre o ícone do app fixado na barra da TV. O app monta o
// conteúdo (favoritos com preço alterado + vistos) e entrega ao serviço em
// segundo plano (tizen/service/service.js), que chama setPreviewData.
// Regras da Samsung: no máximo 40 tiles, imagem 1:1 entre 250 e 360 px, e um
// intervalo de pelo menos 10 minutos entre atualizações.
import * as fav from './favorites'
import { money } from './format'

const SERVICE_ID = 'CmpOfertas.service'
const LAST_KEY = 'co-preview-last'
const MIN_GAP_MS = 10 * 60 * 1000 + 15000
let pendingTimer = null
let latestDrops = []

function shortName(s) {
  s = String(s || '')
  return s.length > 42 ? s.slice(0, 40) + '…' : s
}

// as imagens da Awin aceitam tamanho na URL: pede 360x360
function tileImage(url) {
  if (!url) return null
  return url.replace(/([?&])w=\d+/, '$1w=360').replace(/([?&])h=\d+/, '$1h=360')
}

function tile(f, subtitle) {
  return {
    title: shortName(f.name),
    subtitle: subtitle,
    image_ratio: '1by1',
    image_url: tileImage(f.img),
    action_data: JSON.stringify({ m: f.merchantSlug, s: f.slug }),
    is_playable: false,
  }
}

export function buildPreview(extraDrops) {
  const list = fav.all().filter(function (f) {
    return !f.gone && f.img
  })
  const changed = []
  const rest = []
  list.forEach(function (f) {
    if (f.viewedPrice != null && f.price != null && f.price !== f.viewedPrice) changed.push(f)
    else rest.push(f)
  })
  const sections = []
  let budget = 40
  if (changed.length) {
    const tiles = changed.slice(0, Math.min(budget, 15)).map(function (f) {
      const pct = Math.round((Math.abs(f.price - f.viewedPrice) / f.viewedPrice) * 100)
      return tile(f, (f.price < f.viewedPrice ? 'Baixou ' : 'Subiu ') + (pct || '<1') + '% · agora ' + money(f.price))
    })
    budget -= tiles.length
    sections.push({ title: 'Seus favoritos mudaram de preço', tiles: tiles })
  }
  if (rest.length && budget > 0) {
    const tiles = rest.slice(0, Math.min(budget, 20)).map(function (f) {
      return tile(f, money(f.price))
    })
    budget -= tiles.length
    sections.push({ title: 'Vistos por você', tiles: tiles })
  }
  if (extraDrops && extraDrops.length && budget > 0) {
    const tiles = extraDrops
      .filter(function (c) {
        return c.img
      })
      .slice(0, Math.min(budget, 10))
      .map(function (c) {
        return tile(c, money(c.price) + (c.drop ? ' · ↓' + c.drop + '%' : ''))
      })
    if (tiles.length) sections.push({ title: 'Caiu de preço', tiles: tiles })
  }
  return { sections: sections }
}

function lastSent() {
  try {
    return +localStorage.getItem(LAST_KEY) || 0
  } catch (e) {
    return 0
  }
}

function send(data) {
  try {
    const appControl = new tizen.ApplicationControl(
      'http://tizen.org/appcontrol/operation/pick',
      null,
      'image/jpeg',
      null,
      [new tizen.ApplicationControlData('caller', ['ForegroundApp']), new tizen.ApplicationControlData('preview', [JSON.stringify(data)])]
    )
    tizen.application.launchAppControl(appControl, SERVICE_ID, function () {}, function () {})
    try {
      localStorage.setItem(LAST_KEY, String(Date.now()))
    } catch (e) {}
    return true
  } catch (e) {
    return false // fora da TV, ou TV sem suporte
  }
}

// atualiza a vitrine respeitando o intervalo mínimo; se ainda não pode,
// agenda para quando puder (enquanto o app estiver aberto)
export function updatePreview(extraDrops) {
  if (typeof tizen === 'undefined') return
  if (extraDrops && extraDrops.length) latestDrops = extraDrops
  // junta chamadas próximas (ex.: início do app) numa atualização só
  const wait = Math.max(lastSent() + MIN_GAP_MS - Date.now(), 4000)
  if (pendingTimer) clearTimeout(pendingTimer)
  pendingTimer = setTimeout(function () {
    pendingTimer = null
    send(buildPreview(latestDrops))
  }, wait)
}

// clique num tile da vitrine: devolve { m, s } ou null
export function readDeepLink() {
  try {
    const req = tizen.application.getCurrentApplication().getRequestedAppControl()
    if (!req || !req.appControl || !req.appControl.data) return null
    const data = req.appControl.data
    for (let i = 0; i < data.length; i++) {
      if (data[i].key !== 'PAYLOAD') continue
      let v = JSON.parse(data[i].value[0])
      if (v && typeof v.values === 'string') v = JSON.parse(v.values)
      if (v && v.m && v.s) return v
    }
  } catch (e) {}
  return null
}
