// Gera src/legacy.generated.css: alternativas de layout para navegadores sem
// CSS Grid — na prática TVs Samsung de 2018 (Tizen 4.0 = Chromium 56) e outros
// aparelhos antigos. Tudo fica dentro de `@supports not (display: grid)`, então
// navegadores modernos ignoram o arquivo inteiro.
//
// O que é convertido a partir do src/index.css:
//   - display: grid      → flexbox com larguras calculadas a partir do
//                           grid-template-columns (repeat, fr, px, %, minmax,
//                           auto-fill/auto-fit)
//   - gap (grid e flex)  → margens nos filhos (gap em flex só existe a partir do
//                           Chrome 84)
//   - place-items        → align-items/justify-content
//   - inset              → top/right/bottom/left
//   - clamp()            → valor máximo (a TV é uma tela larga)
//   - width: min(%, X)   → width % + max-width X
//   - aspect-ratio → truque do padding-top (no bloco, ou no wrap em volta da
//     imagem — ver ASPECT_WRAPS) ou altura fixa (ASPECT_HEIGHTS)
//   - seletores com :focus-visible → cópia da regra sem eles (senão o Chrome
//     antigo descarta a regra inteira, inclusive o :hover que vinha junto)
//
// Rodado no build (package.json) e no predev. Uso: node scripts/generate-legacy-css.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import postcss from 'postcss'

const here = path.dirname(fileURLToPath(import.meta.url))
const SRC = process.argv[2] || path.join(here, '..', 'src', 'index.css')
const OUT = process.argv[3] || path.join(here, '..', 'src', 'legacy.generated.css')

// Imagens com aspect-ratio que têm um elemento em volta (com position: relative):
// o wrap ganha a proporção via padding-top e a imagem ocupa ele inteiro.
const ASPECT_WRAPS = {
  '.product-card__image': '.product-card__image-wrap',
  '.product-detail__image': '.product-detail__image-wrap',
}
// Imagens sem wrap próprio: altura fixa, pensada pra largura que o card tem na TV.
const ASPECT_HEIGHTS = {
  '.blendibox-carousel__item img': '110px',
  '.compare-card img': '240px',
  '.registry-card__image': '220px',
  '.blog-post__showcase-card img': '220px',
}

const root = postcss.parse(fs.readFileSync(SRC, 'utf8'), { from: SRC })

// ---------- utilitários ----------
const LAYOUT_PROPS = new Set([
  'display', 'grid-template-columns', 'gap', 'row-gap', 'column-gap', 'grid-gap',
  'flex-direction', 'flex-wrap', 'flex-flow', 'place-items', 'align-items', 'justify-items',
])

function splitTop(value, sep = /\s/) {
  // divide por espaço (ou vírgula) só no nível de cima, respeitando parênteses
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of value) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (depth === 0 && sep.test(ch)) {
      if (cur.trim()) out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

function inner(fn) {
  return fn.slice(fn.indexOf('(') + 1, fn.lastIndexOf(')'))
}

function ctxKey(node) {
  const parts = []
  let p = node.parent
  while (p && p.type !== 'root') {
    if (p.type === 'atrule') parts.unshift(`@${p.name} ${p.params}`)
    p = p.parent
  }
  return parts
}

function selectorsOf(rule) {
  return splitTop(rule.selector, /,/).map((s) => s.replace(/\s+/g, ' ').trim())
}

function half(v) {
  return v === '0' || v === '0px' ? '0px' : `calc(${v} / 2)`
}
function neg(v) {
  return v === '0' || v === '0px' ? '0px' : `calc(${v} * -1)`
}

function parseGap(props) {
  let row = '0px'
  let col = '0px'
  const g = props.gap ?? props['grid-gap']
  if (g) {
    const parts = splitTop(g)
    row = parts[0]
    col = parts[1] ?? parts[0]
  }
  if (props['row-gap']) row = props['row-gap']
  if (props['column-gap']) col = props['column-gap']
  return { row, col, any: Boolean(g || props['row-gap'] || props['column-gap']) }
}

// Lê um valor de largura de coluna: { kind: 'fr'|'len'|'auto', fr?, len?, min? }
function parseTrack(t) {
  t = t.trim()
  if (/^minmax\(/.test(t)) {
    const [a, b] = splitTop(inner(t), /,/)
    const max = parseTrack(b)
    const minLen = a === '0' || a === 'auto' ? null : unwrapMin(a)
    return { ...max, min: minLen }
  }
  const fr = t.match(/^([\d.]+)fr$/)
  if (fr) return { kind: 'fr', fr: parseFloat(fr[1]) }
  if (t === 'auto' || t === 'min-content' || t === 'max-content') return { kind: 'auto' }
  return { kind: 'len', len: unwrapMin(t) }
}

// min(100%, 290px) → 290px (dentro de minmax o 100% só existe pra telas estreitas)
function unwrapMin(v) {
  const m = v.match(/^min\((.*)\)$/)
  if (!m) return v
  const parts = splitTop(m[1], /,/)
  return parts.find((p) => !/%/.test(p)) || parts[parts.length - 1]
}

function expandTemplate(value) {
  const tokens = splitTop(value)
  const tracks = []
  for (const tok of tokens) {
    const rep = tok.match(/^repeat\(/)
    if (rep) {
      const [count, ...rest] = splitTop(inner(tok), /,/)
      const pattern = splitTop(rest.join(','))
      if (/auto-(fill|fit)/.test(count)) {
        return { auto: true, track: parseTrack(pattern[0]) }
      }
      for (let i = 0; i < parseInt(count, 10); i++) pattern.forEach((p) => tracks.push(parseTrack(p)))
    } else tracks.push(parseTrack(tok))
  }
  return { auto: false, tracks }
}

// ---------- coleta: propriedades de layout por seletor, na ordem da cascata ----------
// base[seletor] = props de regras fora de @media (acumuladas)
const base = new Map()
const events = [] // { ctx, sel, props } em ordem de aparição
root.walkRules((rule) => {
  if (rule.parent?.type === 'atrule' && /keyframes/.test(rule.parent.name)) return
  const props = {}
  rule.each((d) => {
    if (d.type === 'decl' && LAYOUT_PROPS.has(d.prop)) props[d.prop] = d.value
  })
  if (!Object.keys(props).length) return
  const ctx = ctxKey(rule)
  for (const sel of selectorsOf(rule)) {
    if (!ctx.length) base.set(sel, { ...(base.get(sel) || {}), ...props })
    events.push({ ctx, sel, props })
  }
})

function effective(ev) {
  return ev.ctx.length ? { ...(base.get(ev.sel) || {}), ...ev.props } : { ...(base.get(ev.sel) || {}) }
}

// ---------- geração ----------
const blocks = [] // { ctx: string[], css: string }
const emit = (ctx, css) => blocks.push({ ctx, css })
const decls = (o) => Object.entries(o).map(([k, v]) => `  ${k}: ${v};`).join('\n')
const rule = (sel, o) => `${sel} {\n${decls(o)}\n}`

function gridToFlex(sel, p, ctx) {
  const inline = /inline-grid/.test(p.display)
  const gap = parseGap(p)
  const out = []
  const container = { display: inline ? 'inline-flex' : 'flex' }

  // place-items / align-items
  const place = p['place-items'] ? splitTop(p['place-items']) : null
  const align = p['align-items'] || place?.[0]
  const justify = p['justify-items'] || place?.[1] || place?.[0]
  if (align && align !== 'normal') container['align-items'] = align === 'start' ? 'flex-start' : align === 'end' ? 'flex-end' : align

  const tpl = p['grid-template-columns']
  if (!tpl || tpl === 'none') {
    // grid sem colunas: um embaixo do outro (ou centralizado, nos ícones)
    if (justify === 'center' && (!align || align === 'center')) {
      container['justify-content'] = 'center'
      container['align-items'] = 'center'
    } else {
      container['flex-direction'] = 'column'
      if (justify === 'center') container['align-items'] = 'center'
    }
    out.push(rule(sel, container))
    if (gap.row !== '0px') out.push(rule(`${sel} > * + *`, { 'margin-top': gap.row }))
    emit(ctx, out.join('\n'))
    return
  }

  const t = expandTemplate(tpl)
  container['flex-wrap'] = 'wrap'

  if (t.auto) {
    // auto-fill/auto-fit: largura mínima vira flex-basis; margem negativa no
    // contêiner compensa o espaço lateral dos filhos
    const tr = t.track
    const basis = tr.min || tr.len || '200px'
    const child = { 'flex': `1 1 ${basis}`, 'min-width': '0', 'box-sizing': 'border-box',
      'margin': `0 ${half(gap.col)} ${gap.row}` }
    // evita que os cards da última linha fiquem gigantes
    child['max-width'] = tr.kind === 'len' && tr.min ? tr.len : `calc(${basis} * 1.6)`
    container['margin-left'] = neg(half(gap.col))
    container['margin-right'] = neg(half(gap.col))
    out.push(rule(sel, container))
    out.push(rule(`${sel} > *`, child))
    emit(ctx, out.join('\n'))
    return
  }

  const tracks = t.tracks
  const n = tracks.length
  const hasAuto = tracks.some((x) => x.kind === 'auto')
  out.push(rule(sel, hasAuto ? { ...container, 'flex-wrap': 'nowrap' } : container))

  // larguras exatas: comprimentos fixos ficam fixos; frações dividem o resto
  const fixed = tracks.filter((x) => x.kind === 'len').map((x) => x.len)
  const frSum = tracks.reduce((s, x) => s + (x.kind === 'fr' ? x.fr : 0), 0)
  const gapsTotal = n > 1 ? `${n - 1} * ${gap.col}` : '0px'
  const free = `(100% - ${[...fixed, gapsTotal].join(' - ')})`

  // todos os seletores dos filhos têm a mesma especificidade (:nth-child), pra
  // que um grid-template-columns redefinido num @media substitua o anterior
  out.push(rule(`${sel} > *:nth-child(n)`, { 'box-sizing': 'border-box', 'min-width': '0', 'margin-top': gap.row }))
  tracks.forEach((tr, i) => {
    const s = `${sel} > *:nth-child(${n}n+${i + 1})`
    const o = { 'margin-left': i === 0 ? '0' : gap.col }
    if (tr.kind === 'len') Object.assign(o, { flex: `0 1 ${tr.len}`, width: tr.len, 'max-width': 'none' })
    else if (tr.kind === 'auto') Object.assign(o, { flex: '0 0 auto', width: 'auto', 'max-width': 'none' })
    else if (hasAuto) Object.assign(o, { flex: `${tr.fr} 1 0px`, width: 'auto', 'max-width': 'none' })
    else {
      const w = `calc(${free} * ${+(tr.fr / frSum).toFixed(4)})`
      Object.assign(o, { flex: `0 0 ${w}`, width: w, 'max-width': w })
    }
    if (tr.min) o['min-width'] = tr.min
    out.push(rule(s, o))
  })
  out.push(rule(`${sel} > *:nth-child(-n+${hasAuto ? 999 : n})`, { 'margin-top': '0' }))
  emit(ctx, out.join('\n'))
}

function flexGap(sel, p, ctx) {
  const gap = parseGap(p)
  if (!gap.any) return
  const flow = p['flex-flow'] ? splitTop(p['flex-flow']) : []
  const dir = p['flex-direction'] || flow.find((x) => /row|column/.test(x)) || 'row'
  const wrap = (p['flex-wrap'] || flow.find((x) => /wrap/.test(x)) || 'nowrap') !== 'nowrap'
  const out = []
  if (/column/.test(dir)) {
    out.push(rule(`${sel} > * + *`, { 'margin-top': gap.row }))
  } else if (wrap) {
    out.push(rule(`${sel} > *`, { 'margin-right': gap.col, 'margin-bottom': gap.row }))
  } else {
    // margin-left nos irmãos (quem usa margin-left: auto é restaurado no fim).
    // Ícone seguido só de texto (ex.: <svg/> Início): o texto não é elemento,
    // então a margem vai no próprio ícone.
    out.push(rule(`${sel} > * + *`, { 'margin-left': gap.col }))
    out.push(rule(`${sel} > svg:first-child:last-child,\n${sel} > img:first-child:last-child`, { 'margin-right': gap.col }))
  }
  emit(ctx, out.join('\n'))
}

for (const ev of events) {
  const p = effective(ev)
  if (!p.display) continue
  if (/grid/.test(p.display)) gridToFlex(ev.sel, p, ev.ctx)
  else if (/flex/.test(p.display)) flexGap(ev.sel, p, ev.ctx)
}

// filhos que ocupam a linha inteira (grid-column: 1 / -1)
root.walkDecls('grid-column', (d) => {
  if (/-1|span\s+\d{2,}/.test(d.value)) {
    emit(ctxKey(d.parent), rule(d.parent.selector, { flex: '0 0 100%', width: '100%', 'max-width': '100%', 'margin-left': '0' }))
  }
})

// inset, clamp(), width:min(), aspect-ratio
root.walkDecls((d) => {
  const r = d.parent
  if (r.type !== 'rule') return
  const ctx = ctxKey(r)
  if (d.prop === 'inset') {
    const v = splitTop(d.value)
    const [t, rr = t, b = t, l = rr] = v
    emit(ctx, rule(r.selector, { top: t, right: rr, bottom: b, left: l }))
  } else if (/^clamp\(/.test(d.value)) {
    const [, , max] = splitTop(inner(d.value), /,/)
    emit(ctx, rule(r.selector, { [d.prop]: max }))
  } else if (/^(max-)?width$/.test(d.prop) && /^min\(/.test(d.value)) {
    const parts = splitTop(inner(d.value), /,/)
    const pct = parts.find((x) => /%|calc/.test(x))
    const fixed = parts.find((x) => x !== pct)
    if (pct && fixed) emit(ctx, rule(r.selector, d.prop === 'width' ? { width: pct, 'max-width': fixed } : { 'max-width': fixed }))
  } else if (d.prop === 'aspect-ratio') {
    const [w, h = 1] = d.value.split('/').map((x) => parseFloat(x))
    const pad = `${+((h / w) * 100).toFixed(3)}%`
    const sel = r.selector.replace(/\s+/g, ' ').trim()
    if (ASPECT_WRAPS[sel]) {
      emit(ctx, rule(ASPECT_WRAPS[sel], { height: '0', 'padding-top': pad, overflow: 'hidden' }))
      emit(ctx, rule(sel, { position: 'absolute', top: '0', left: '0', width: '100%', height: '100%', 'box-sizing': 'border-box' }))
    } else if (ASPECT_HEIGHTS[sel]) {
      emit(ctx, rule(sel, { height: ASPECT_HEIGHTS[sel] }))
    } else if (/\bimg\b|image/.test(sel)) {
      console.warn(`aviso: ${sel} usa aspect-ratio e não está em ASPECT_WRAPS nem ASPECT_HEIGHTS`)
    } else {
      emit(ctx, rule(sel, { height: '0', 'padding-top': pad }))
    }
  } else if (/dvh/.test(d.value)) {
    emit(ctx, rule(r.selector, { [d.prop]: d.value.replace(/dvh/g, 'vh') }))
  }
})

// regras que misturam :focus-visible com outros seletores
root.walkRules((r) => {
  if (!/:focus-visible/.test(r.selector)) return
  const keep = selectorsOf(r).filter((s) => !/:focus-visible/.test(s))
  if (!keep.length) return
  const body = r.nodes.filter((n) => n.type === 'decl').map((n) => `  ${n.prop}: ${n.value}${n.important ? ' !important' : ''};`).join('\n')
  emit(ctxKey(r), `${keep.join(',\n')} {\n${body}\n}`)
})

// margin-left/right: auto (empurrar pro lado) precisam vencer as margens de gap
// acima, que têm a mesma especificidade — então são repetidas no fim
root.walkDecls(/^margin(-left|-right)?$/, (d) => {
  const r = d.parent
  if (r.type !== 'rule' || !/\bauto\b/.test(d.value)) return
  const o = {}
  if (d.prop === 'margin') {
    const v = splitTop(d.value)
    const right = v[1] ?? v[0]
    const left = v[3] ?? right
    if (left === 'auto') o['margin-left'] = 'auto'
    if (right === 'auto') o['margin-right'] = 'auto'
  } else o[d.prop] = 'auto'
  if (Object.keys(o).length) emit(ctxKey(r), rule(r.selector, o))
})

// ---------- saída ----------
const indent = (s, n) => s.split('\n').map((l) => (l ? ' '.repeat(n) + l : l)).join('\n')
let css = `/* GERADO por scripts/generate-legacy-css.mjs a partir de src/index.css — não edite à mão.\n   Só vale em navegadores sem CSS Grid (ex.: TVs Samsung 2018, Chromium 56). */\n@supports not (display: grid) {\n`
for (const b of blocks) {
  let body = b.css
  for (const c of [...b.ctx].reverse()) body = `${c} {\n${indent(body, 2)}\n}`
  css += indent(body, 2) + '\n\n'
}
css = css.trimEnd() + '\n}\n'

// confere que o resultado é CSS válido antes de gravar
postcss.parse(css)
fs.writeFileSync(OUT, css)
console.log(`legacy css: ${blocks.length} blocos → ${path.relative(process.cwd(), OUT)}`)
