import qrcode from 'qrcode-generator'
import {
  SITE, getJson, loadManifest, merchantBySlug, getItem, fromIndexEntry, loadProduct, cleanStore,
  search, requestImage, clearImageQueue,
} from './data'
import { KEY, setRoot, focus, focusFirst, focused, move, activate } from './nav'
import { money, esc, msIso } from './format'
import { chartSvg, usefulPeriods, lowest90 } from './chart'

const app = document.getElementById('app')
const stack = []
let manifest = null

// ---------- utilitários de DOM ----------
function h(tag, cls, html) {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (html != null) el.innerHTML = html
  return el
}

function header(title) {
  const el = h('header', 'top')
  el.innerHTML =
    '<div class="brand">Compare <b>Ofertas</b><i>✱</i></div>' +
    (title ? '<div class="crumb">' + esc(title) + '</div>' : '') +
    '<div class="keys"><span class="k red"></span>Início <span class="k green"></span>Buscar <span class="k back">↩</span>Voltar</div>'
  return el
}

function message(text) {
  return h('p', 'msg', esc(text))
}

// ---------- telas ----------
function push(screen) {
  const prev = stack[stack.length - 1]
  if (prev) {
    prev.focusEl = focused()
    prev.el.style.display = 'none'
  }
  stack.push(screen)
  app.appendChild(screen.el)
  setRoot(screen.el)
  clearImageQueue()
  if (screen.initialFocus) focus(screen.initialFocus)
  else focusFirst()
}

function back() {
  const overlay = document.querySelector('.overlay')
  if (overlay) {
    overlay._close()
    return
  }
  if (stack.length <= 1) {
    try {
      tizen.application.getCurrentApplication().exit()
    } catch (e) {
      // fora da TV (teste no navegador)
    }
    return
  }
  const top = stack.pop()
  app.removeChild(top.el)
  if (top.onClose) top.onClose()
  const prev = stack[stack.length - 1]
  prev.el.style.display = ''
  setRoot(prev.el)
  if (prev.focusEl && prev.el.contains(prev.focusEl)) focus(prev.focusEl)
  else focusFirst()
}

function goHome() {
  while (stack.length > 1) back()
}

function screen(title) {
  const el = h('section', 'screen')
  el.appendChild(header(title))
  const scroller = h('div', 'scroller')
  el.appendChild(scroller)
  return { el: el, body: scroller }
}

// ---------- cards ----------
function priceHtml(c) {
  let s = '<div class="price">' + money(c.price) + '</div>'
  if (c.drop && c.prev) s += '<div class="was"><s>' + money(c.prev) + '</s></div>'
  return s
}

function cardEl(c) {
  const el = h('div', 'card f')
  el.innerHTML =
    '<div class="thumb"><img alt=""></div>' +
    (c.drop ? '<span class="badge">↓ ' + c.drop + '%</span>' : '') +
    '<div class="info"><div class="store">' + esc(c.store) + '</div>' +
    '<div class="name">' + esc(c.name) + '</div>' + priceHtml(c) + '</div>'
  const img = el.querySelector('img')
  img.onerror = function () {
    img.style.visibility = 'hidden'
  }
  requestImage(c, function (src) {
    img.src = src
  })
  el._act = function () {
    openProduct(c)
  }
  return el
}

function rowEl(title, items, sub) {
  const sec = h('section', 'block')
  sec.appendChild(h('h2', null, esc(title) + (sub ? ' <small>' + esc(sub) + '</small>' : '')))
  const row = h('div', 'row')
  const track = h('div', 'row-track')
  for (let i = 0; i < items.length; i++) track.appendChild(items[i])
  row.appendChild(track)
  sec.appendChild(row)
  return sec
}

function tileEl(label, sub, act, extraCls) {
  const el = h('div', 'tile f' + (extraCls ? ' ' + extraCls : ''), '<strong>' + esc(label) + '</strong>' + (sub ? '<span>' + esc(sub) + '</span>' : ''))
  el._act = act
  return el
}

// ---------- início ----------
function homeScreen() {
  const s = screen(null)
  const hero = h('div', 'hero')
  hero.innerHTML = '<h1>Compare preços<br><em>antes de comprar.</em></h1>'
  const searchBtn = h('div', 'searchbar f', '<span class="ico">⌕</span> O que você está procurando?')
  searchBtn._act = openSearch
  hero.appendChild(searchBtn)
  const siteQr = qrPanel(
    siteUrl('/'),
    'Compare Ofertas no celular',
    'Aponte a câmera e leve as ofertas com você: busca, favoritos e aviso de queda de preço.',
    'Aponte a câmera do celular para abrir o <b>Compare Ofertas</b>',
    'qr-home'
  )
  hero.appendChild(siteQr)
  s.body.appendChild(hero)
  const rows = h('div')
  s.body.appendChild(rows)
  const loading = message('Carregando ofertas…')
  rows.appendChild(loading)

  const highlights = getJson('home-highlights.json').catch(function () {
    return null
  })
  const drops = getJson('top-price-drops.json').catch(function () {
    return null
  })
  const cat = loadManifest().catch(function () {
    return null
  })

  Promise.all([highlights, drops, cat]).then(function (r) {
    const hl = r[0]
    const td = r[1]
    manifest = r[2]
    rows.removeChild(loading)
    const cards = function (list) {
      return (list || []).slice(0, 24).map(function (p) {
        return cardEl(fromIndexEntry(p))
      })
    }
    const dropItems = td && td.all && td.all.items && td.all.items.length ? td.all.items : hl && hl.priceDrops
    if (dropItems && dropItems.length) rows.appendChild(rowEl('Caiu de preço', cards(dropItems), 'quedas confirmadas'))
    if (hl && hl.giftDrops && hl.giftDrops.length) rows.appendChild(rowEl('Presentes em queda', cards(hl.giftDrops)))
    if (hl && hl.featured && hl.featured.length) rows.appendChild(rowEl('Destaques', cards(hl.featured)))
    if (hl && hl.recentSales && hl.recentSales.length)
      rows.appendChild(
        rowEl('Comprados recentemente', cards(hl.recentSales.map(function (x) {
          return x.product
        })))
      )
    if (manifest) {
      rows.appendChild(
        rowEl('Departamentos', manifest.verticals.map(function (v) {
          const n = manifest.merchants.filter(function (m) {
            return m.vertical === v.slug
          }).length
          return tileEl(v.name, n + (n === 1 ? ' loja' : ' lojas'), function () {
            openDept(v)
          })
        }))
      )
      rows.appendChild(
        rowEl('Lojas', manifest.merchants.map(function (m) {
          return tileEl(m.name, fmtInt(m.count) + ' produtos', function () {
            openStore(m)
          }, 'store-tile')
        }))
      )
    } else {
      rows.appendChild(message('A lista completa de lojas e a busca ainda não estão disponíveis. Tente mais tarde.'))
    }
    if (!rows.children.length) rows.appendChild(message('Não foi possível carregar as ofertas. Confira a internet da TV.'))
  })
  s.initialFocus = searchBtn
  return s
}

function fmtInt(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}

// ---------- grade com rolagem infinita (loja e busca) ----------
function gridOf(indexes, container) {
  const grid = h('div', 'grid')
  container.appendChild(grid)
  let rendered = 0
  let loading = null
  const PAGE = 20
  function more() {
    if (loading) return loading
    const end = Math.min(rendered + PAGE, indexes.length)
    const slice = indexes.slice(rendered, end)
    loading = Promise.all(slice.map(getItem)).then(function (items) {
      rendered = end
      loading = null
      items.forEach(function (c) {
        const el = cardEl(c)
        // perto do fim do que já foi desenhado, carrega mais
        el._onFocus = function () {
          const pos = Array.prototype.indexOf.call(grid.children, el)
          if (rendered < indexes.length && grid.children.length - pos <= 10) more()
        }
        grid.appendChild(el)
      })
    })
    return loading
  }
  return more()
}

function range(start, count) {
  const out = []
  for (let i = 0; i < count; i++) out.push(start + i)
  return out
}

function openStore(m) {
  const s = screen(m.name)
  s.body.appendChild(h('h1', 'title', esc(m.name) + ' <small>' + fmtInt(m.count) + ' produtos' + (m.drops ? ' · ' + m.drops + ' em queda' : '') + '</small>'))
  push(s)
  gridOf(range(m.start, m.count), s.body)
    .then(function () {
      focusFirst()
    })
    .catch(function () {
      s.body.appendChild(message('Não foi possível carregar os produtos desta loja.'))
    })
}

function openDept(v) {
  const s = screen(v.name)
  s.body.appendChild(h('h1', 'title', esc(v.name)))
  const wrap = h('div', 'tiles')
  manifest.merchants
    .filter(function (m) {
      return m.vertical === v.slug
    })
    .forEach(function (m) {
      wrap.appendChild(tileEl(m.name, fmtInt(m.count) + ' produtos', function () {
        openStore(m)
      }, 'store-tile'))
    })
  s.body.appendChild(wrap)
  push(s)
}

// ---------- busca ----------
const SUGGESTIONS = ['bolsa', 'tênis', 'perfume', 'fone', 'smart tv', 'geladeira', 'relógio', 'óculos', 'presente']

function openSearch() {
  const top = stack[stack.length - 1]
  if (top && top.isSearch) return
  const s = screen('Buscar')
  s.isSearch = true
  const box = h('div', 'search')
  const input = h('input', 'search-input f')
  input.type = 'text'
  input.placeholder = 'Digite e aperte Concluído'
  input._act = function () {
    input.focus()
  }
  box.appendChild(input)
  const chips = h('div', 'row chips')
  const chipTrack = h('div', 'row-track')
  SUGGESTIONS.forEach(function (w) {
    const c = h('div', 'chip f', esc(w))
    c._act = function () {
      input.value = w
      run(w)
    }
    chipTrack.appendChild(c)
  })
  chips.appendChild(chipTrack)
  box.appendChild(chips)
  s.body.appendChild(box)
  const results = h('div')
  s.body.appendChild(results)

  function run(term) {
    term = String(term || '').trim()
    if (!term) return
    input.blur()
    results.innerHTML = ''
    results.appendChild(message(manifest ? 'Buscando…' : 'Carregando catálogo…'))
    const ready = manifest ? Promise.resolve(manifest) : loadManifest().then(function (m) {
      manifest = m
      return m
    })
    ready
      .then(function () {
        return search(term, 300)
      })
      .then(function (idx) {
        results.innerHTML = ''
        if (!idx.length) {
          results.appendChild(message('Nada encontrado para "' + term + '". Tente outra palavra.'))
          return
        }
        results.appendChild(h('h2', 'count', (idx.length >= 300 ? 'Mais de 300' : idx.length) + ' resultados para "' + esc(term) + '"'))
        return gridOf(idx, results).then(function () {
          const first = results.querySelector('.card')
          if (first) focus(first)
        })
      })
      .catch(function () {
        results.innerHTML = ''
        results.appendChild(message('A busca não está disponível agora. Confira a internet da TV.'))
      })
  }
  input._submit = function () {
    run(input.value)
  }
  s.initialFocus = input
  push(s)
}

// ---------- produto ----------
function openProduct(c) {
  const s = screen(c.store)
  s.el.className += ' product-screen'
  push(s)
  const body = h('div', 'product')
  body.innerHTML =
    '<div class="p-img"><img alt=""></div>' +
    '<div class="p-info"><div class="store">' + esc(c.store) + '</div><h1>' + esc(c.name) + '</h1>' +
    '<div class="p-price">' + money(c.price) + '</div><div class="p-extra"></div></div>'
  s.body.appendChild(body)
  const img = body.querySelector('img')
  if (c.img) img.src = c.img

  loadProduct(c.merchantSlug, c.slug)
    .then(function (p) {
      if (p.awImageUrl && img.src !== p.awImageUrl) img.src = p.awImageUrl
      const extra = body.querySelector('.p-extra')
      const hist = p.priceHistory || []
      const lastHist = hist.length ? hist[hist.length - 1].date : msIso(Date.now())
      const upd = p.lastUpdated ? String(p.lastUpdated).slice(0, 10) : ''
      const today = upd && upd > lastHist ? upd : lastHist
      let html = ''
      if (p.priceDropPercent && p.previousPrice)
        html += '<div class="p-drop"><span class="badge big">↓ ' + p.priceDropPercent + '%</span> Preço habitual <s>' + money(p.previousPrice) + '</s></div>'
      const low = lowest90(hist, p.searchPrice, today)
      if (low) html += '<p class="p-low">Menor preço nos últimos 90 dias: <b>' + money(low.price) + '</b>' + (low.date === today ? ' (preço atual)' : '') + '</p>'
      extra.innerHTML = html

      // QR codes: comprar na loja (link de afiliado) e ver no Compare Ofertas
      const store = cleanStore(p.merchantDisplayName || c.store)
      const productPath = '/' + c.merchantSlug + '/' + c.slug + '/'
      const qrs = h('div', 'qrs')
      const buy = qrPanel(
        p.awDeepLink || siteUrl(productPath),
        'Comprar pelo celular',
        'Finalize a compra na ' + store + '.',
        'Aponte a câmera do celular para comprar na <b>' + esc(store) + '</b>'
      )
      const view = qrPanel(
        siteUrl(productPath),
        'Ver no Compare Ofertas',
        'Histórico, aviso de queda e favoritos no celular.',
        'Aponte a câmera para abrir este produto no <b>Compare Ofertas</b> do celular',
        'qr-site'
      )
      qrs.appendChild(buy)
      qrs.appendChild(view)
      body.querySelector('.p-info').appendChild(qrs)

      // gráfico
      const periods = usefulPeriods(hist, today)
      if (hist.length >= 2) {
        const sec = h('section', 'block history')
        sec.appendChild(h('h2', null, 'Histórico de preço'))
        const tabs = h('div', 'row tabs')
        const tabTrack = h('div', 'row-track')
        tabs.appendChild(tabTrack)
        const holder = h('div')
        let active = periods.length ? periods[0].key : 0
        const draw = function () {
          holder.innerHTML = chartSvg(hist, p.searchPrice, today, active) || ''
          const btns = tabTrack.children
          for (let i = 0; i < btns.length; i++) btns[i].classList.toggle('on', btns[i]._key === active)
        }
        periods.forEach(function (per) {
          const b = h('div', 'tab f', per.label)
          b._key = per.key
          b._showArea = sec
          b._act = function () {
            active = per.key
            draw()
          }
          tabTrack.appendChild(b)
        })
        if (periods.length) {
          sec.appendChild(tabs)
          tabs._last = tabTrack.firstChild // ao descer, começa na primeira aba
        }
        sec.appendChild(holder)
        draw()
        s.body.appendChild(sec)
      }

      if (p.description) {
        const d = h('section', 'block desc')
        const text = String(p.description).replace(/\s+/g, ' ').trim()
        d.innerHTML = '<h2>Descrição</h2><p>' + esc(text.length > 600 ? text.slice(0, 600) + '…' : text) + '</p>'
        s.body.appendChild(d)
      }

      // semelhantes
      const sim = (p.similar || []).slice(0, 10)
      if (sim.length) {
        Promise.all(
          sim.map(function (st) {
            return loadProduct(st.merchantSlug, st.slug)
              .then(function (sp) {
                return fromIndexEntry(sp)
              })
              .catch(function () {
                return null
              })
          })
        ).then(function (list) {
          const cards = list.filter(Boolean).map(cardEl)
          if (cards.length && s.el.parentNode) s.body.appendChild(rowEl('Semelhantes', cards))
        })
      }
      if (focused() == null || !s.el.contains(focused())) focus(buy)
    })
    .catch(function () {
      body.querySelector('.p-extra').appendChild(message('Não foi possível carregar os detalhes deste produto.'))
    })
}

// Links do site abertos pelo QR levam a marcação de origem, pra medir no
// Google Analytics quanta gente chega pela TV.
function siteUrl(path) {
  return SITE + path + '?utm_source=tv&utm_medium=qr'
}

function makeQr(url) {
  // correção 'L': código menos denso, mais fácil de ler da TV a alguns metros
  const qr = qrcode(0, 'L')
  qr.addData(url)
  qr.make()
  return qr
}

// painel com QR (focável; OK amplia). bigText é HTML já escapado.
function qrPanel(url, title, text, bigText, cls) {
  const qr = makeQr(url)
  const el = h('div', 'qr f' + (cls ? ' ' + cls : ''))
  el.innerHTML = '<div class="qr-code">' + qr.createSvgTag(5, 2) + '</div><div class="qr-text"><b>' + esc(title) + '</b><span>' + esc(text) + '</span><em>OK para ampliar</em></div>'
  el._act = function () {
    showBigQr(qr, bigText)
  }
  return el
}

function showBigQr(qr, bigText) {
  const ov = h('div', 'overlay')
  ov.innerHTML = '<div class="overlay-box"><div class="qr-big">' + qr.createSvgTag(12, 2) + '</div><p>' + bigText + '</p><em>Aperte OK ou Voltar para fechar</em></div>'
  const prevFocus = focused()
  ov._close = function () {
    document.body.removeChild(ov)
    if (prevFocus) focus(prevFocus)
  }
  document.body.appendChild(ov)
}

// ---------- teclas ----------
try {
  ;['ColorF0Red', 'ColorF1Green', 'ChannelUp', 'ChannelDown'].forEach(function (k) {
    tizen.tvinputdevice.registerKey(k)
  })
} catch (e) {
  // fora da TV
}

document.addEventListener('keydown', function (e) {
  const k = e.keyCode
  const el = focused()
  const typing = el && el.tagName === 'INPUT' && document.activeElement === el

  if (document.querySelector('.overlay')) {
    if (k === KEY.ENTER || k === KEY.BACK || k === KEY.ESC || k === KEY.BACKSPACE) {
      e.preventDefault()
      back()
    }
    return
  }

  if (typing) {
    if (k === KEY.ENTER || k === KEY.IME_DONE) {
      e.preventDefault()
      if (el._submit) el._submit()
      return
    }
    if (k === KEY.IME_CANCEL || k === KEY.ESC || k === KEY.BACK) {
      e.preventDefault()
      el.blur()
      return
    }
    if (k === KEY.DOWN || k === KEY.UP) {
      e.preventDefault()
      el.blur()
      move(k === KEY.DOWN ? 'down' : 'up')
    }
    return // o resto é digitação
  }

  let handled = true
  switch (k) {
    case KEY.LEFT: move('left'); break
    case KEY.RIGHT: move('right'); break
    case KEY.UP: move('up'); break
    case KEY.DOWN: move('down'); break
    case KEY.CH_UP: move('up'); move('up'); move('up'); break
    case KEY.CH_DOWN: move('down'); move('down'); move('down'); break
    case KEY.ENTER: activate(); break
    case KEY.BACK:
    case KEY.ESC:
    case KEY.BACKSPACE: back(); break
    case KEY.RED: goHome(); break
    case KEY.GREEN: openSearch(); break
    default: handled = false
  }
  if (handled) e.preventDefault()
})

push(homeScreen())
