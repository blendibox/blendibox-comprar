// Navegação pelo controle remoto: foco "espacial" entre elementos com a
// classe .f dentro da tela atual. Setas escolhem o vizinho mais próximo na
// direção; linhas horizontais (.row) lembram o último item focado.
export const KEY = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27, BACKSPACE: 8,
  RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
  CH_UP: 427, CH_DOWN: 428,
  IME_DONE: 65376, IME_CANCEL: 65385,
}

let current = null
let root = null

export function setRoot(el) {
  root = el
}

export function focused() {
  return current
}

function candidates() {
  if (!root) return []
  const all = root.querySelectorAll('.f')
  const out = []
  for (let i = 0; i < all.length; i++) {
    const el = all[i]
    if (el.offsetParent !== null && !el.disabled) out.push(el)
  }
  return out
}

export function focus(el) {
  if (!el) return
  if (current && current !== el) {
    current.classList.remove('focused')
    if (current.tagName === 'INPUT' && document.activeElement === current) current.blur()
  }
  current = el
  el.classList.add('focused')
  const row = rowOf(el)
  if (row) row._last = el
  ensureVisible(el)
  if (el._onFocus) el._onFocus()
}

export function focusFirst() {
  const c = candidates()
  if (c.length) focus(c[0])
}

function rowOf(el) {
  let p = el.parentNode
  while (p && p !== root) {
    if (p.classList && p.classList.contains('row')) return p
    p = p.parentNode
  }
  return null
}

function center(r) {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

export function move(dir) {
  if (!current || !current.offsetParent) {
    focusFirst()
    return true
  }
  const from = current.getBoundingClientRect()
  const fc = center(from)
  let best = null
  let bestScore = Infinity
  const list = candidates()
  for (let i = 0; i < list.length; i++) {
    const el = list[i]
    if (el === current) continue
    const r = el.getBoundingClientRect()
    const c = center(r)
    let primary
    let cross
    if (dir === 'left') {
      if (r.right > from.left + 1 && c.x >= fc.x) continue
      primary = fc.x - c.x
      cross = Math.abs(c.y - fc.y)
    } else if (dir === 'right') {
      if (r.left < from.right - 1 && c.x <= fc.x) continue
      primary = c.x - fc.x
      cross = Math.abs(c.y - fc.y)
    } else if (dir === 'up') {
      if (r.bottom > from.top + 1 && c.y >= fc.y) continue
      primary = fc.y - c.y
      cross = Math.abs(c.x - fc.x)
    } else {
      if (r.top < from.bottom - 1 && c.y <= fc.y) continue
      primary = c.y - fc.y
      cross = Math.abs(c.x - fc.x)
    }
    if (primary < 0) continue
    // em linha horizontal, ficar na mesma altura pesa muito mais
    const score = primary + cross * (dir === 'left' || dir === 'right' ? 4 : 1.5)
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  if (!best) return false
  // ao trocar de linha, volta pro item que estava focado nela
  if (dir === 'up' || dir === 'down') {
    const row = rowOf(best)
    if (row && row !== rowOf(current) && row._last && row._last.offsetParent && row.contains(row._last)) best = row._last
  }
  focus(best)
  return true
}

// rola contêineres (.row-track horizontal, .scroller vertical) sem usar
// scrollIntoView com opções (não existe no Chrome 56)
export function ensureVisible(el) {
  let p = el.parentNode
  while (p && p !== document.body) {
    if (p.classList && p.classList.contains('row-track')) {
      const pr = p.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      const margin = 80
      if (r.right > pr.right - margin) p.scrollLeft += r.right - pr.right + margin
      else if (r.left < pr.left + margin) p.scrollLeft -= pr.left + margin - r.left
    }
    if (p.classList && p.classList.contains('scroller')) {
      const pr = p.getBoundingClientRect()
      // um elemento pode pedir que outro (maior) fique à vista — ex.: as abas
      // do histórico mostram o gráfico inteiro
      const r = (el._showArea || el).getBoundingClientRect()
      const top = 150
      const bottom = 90
      if (r.bottom > pr.bottom - bottom) p.scrollTop += r.bottom - pr.bottom + bottom
      else if (r.top < pr.top + top) p.scrollTop -= pr.top + top - r.top
      if (p.scrollTop < 0) p.scrollTop = 0
    }
    p = p.parentNode
  }
}

export function activate() {
  if (current && current._act) {
    current._act()
    return true
  }
  return false
}
