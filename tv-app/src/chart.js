// Histórico de preço em SVG — mesma lógica do site (degrau no tempo, o
// último trecho termina no preço atual), sem balão, com períodos.
import { money, shortDate, isoMs, msIso } from './format'

const W = 760
const H = 220
const PAD = 12
const DAY = 86400000

export const PERIODS = [
  { key: 30, label: '30 dias' },
  { key: 90, label: '3 meses' },
  { key: 180, label: '6 meses' },
  { key: 0, label: 'Tudo' },
]

// períodos que realmente cortam algo do histórico (como no site)
export function usefulPeriods(points, todayIso) {
  if (!points || points.length < 2) return []
  const first = points.reduce(function (a, p) {
    return p.date < a ? p.date : a
  }, points[0].date)
  const span = (isoMs(todayIso) - isoMs(first)) / DAY
  const cut = PERIODS.filter(function (p) {
    return p.key && p.key < span
  })
  return cut.length ? cut.concat([PERIODS[3]]) : []
}

export function chartSvg(points, currentPrice, todayIso, days) {
  if (!points || points.length < 2) return null
  const sorted = points.slice().sort(function (a, b) {
    return isoMs(a.date) - isoMs(b.date)
  })
  const firstMs = isoMs(sorted[0].date)
  const t1 = isoMs(todayIso)
  const t0 = days ? Math.max(t1 - days * DAY, firstMs) : firstMs
  const span = t1 - t0 || 1
  const nowPrice = currentPrice != null ? currentPrice : sorted[sorted.length - 1].price

  const visible = []
  let carry = sorted[0].price
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]
    const ms = isoMs(p.date)
    if (ms <= t0) {
      carry = p.price
      continue
    }
    if (ms > t1 || p.date === todayIso) continue
    if (!visible.length) visible.push({ date: msIso(t0), price: carry })
    visible.push(p)
  }
  if (!visible.length) visible.push({ date: msIso(t0), price: carry })
  visible.push({ date: todayIso, price: nowPrice })

  const prices = visible.map(function (p) {
    return p.price
  })
  const min = Math.min.apply(null, prices)
  const max = Math.max.apply(null, prices)
  const range = max - min || 1
  const x = function (iso) {
    return PAD + ((isoMs(iso) - t0) / span) * (W - PAD * 2)
  }
  const y = function (v) {
    return H - PAD - ((v - min) / range) * (H - PAD * 2)
  }
  const pts = []
  for (let i = 0; i < visible.length; i++) {
    const vx = x(visible[i].date).toFixed(1)
    if (i > 0) pts.push(vx + ',' + y(visible[i - 1].price).toFixed(1))
    pts.push(vx + ',' + y(visible[i].price).toFixed(1))
  }
  let prevDistinct = null
  for (let i = visible.length - 2; i >= 0; i--) {
    if (visible[i].price !== nowPrice) {
      prevDistinct = visible[i].price
      break
    }
  }
  const down = prevDistinct != null && nowPrice < prevDistinct
  const color = down ? '#22c55e' : '#f472b6'
  const area = x(visible[0].date).toFixed(1) + ',' + H + ' ' + pts.join(' ') + ' ' + x(todayIso).toFixed(1) + ',' + H

  const labels = []
  for (let i = 0; i < 5; i++) labels.push('<span>' + shortDate(msIso(t0 + (span * i) / 4)) + '</span>')

  const caption =
    prevDistinct == null
      ? 'Estável em ' + money(nowPrice) + '.'
      : (down ? 'Baixou' : 'Subiu') + ' de ' + money(prevDistinct) + ' para ' + money(nowPrice) + '.'

  return (
    '<div class="chart">' +
    '<div class="chart-y"><span>' + money(max) + '</span><span>' + money(min) + '</span></div>' +
    '<div class="chart-plot"><svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" width="100%" height="100%">' +
    '<polygon points="' + area + '" fill="' + color + '" fill-opacity="0.15"></polygon>' +
    '<polyline points="' + pts.join(' ') + '" fill="none" stroke="' + color + '" stroke-width="4"></polyline>' +
    '</svg></div></div>' +
    '<div class="chart-x">' + labels.join('') + '</div>' +
    '<p class="chart-caption">' + caption + '</p>'
  )
}

// menor preço nos últimos 90 dias (como no site)
export function lowest90(points, currentPrice, todayIso) {
  if (!points || !points.length) return null
  const start = isoMs(todayIso) - 90 * DAY
  const c = points.filter(function (p) {
    return isoMs(p.date) >= start
  })
  if (currentPrice != null) c.push({ date: todayIso, price: currentPrice })
  if (!c.length) return null
  return c.reduce(function (a, p) {
    return p.price < a.price ? p : a
  })
}
