// Formatação sem depender do Intl da TV (o ICU das TVs antigas pode vir
// sem dados de pt-BR).
export function money(v) {
  if (v == null) return '—'
  const neg = v < 0
  const cents = Math.round(Math.abs(v) * 100)
  let int = String(Math.floor(cents / 100))
  const dec = String(cents % 100)
  int = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return (neg ? '-' : '') + 'R$ ' + int + ',' + (dec.length < 2 ? '0' + dec : dec)
}

export function pad2(n) {
  return n < 10 ? '0' + n : String(n)
}

// "2026-11-29" → "29/11"
export function shortDate(iso) {
  const p = iso.split('-')
  return p[2] + '/' + p[1]
}
export function fullDate(iso) {
  const p = iso.split('-')
  return p[2] + '/' + p[1] + '/' + p[0]
}

export function isoMs(iso) {
  const p = iso.slice(0, 10).split('-')
  return Date.UTC(+p[0], +p[1] - 1, +p[2])
}
export function msIso(ms) {
  const d = new Date(ms)
  return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate())
}

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
