import qrcode from 'qrcode-generator'
import {
  SITE, getJson, loadManifest, merchantBySlug, getItem, fromIndexEntry, loadProduct, cleanStore,
  search, requestImage, clearImageQueue,
} from './data'
import { KEY, setRoot, focus, focusFirst, focused, move, activate } from './nav'
import { money, esc, msIso } from './format'
import { chartSvg, usefulPeriods, lowest90 } from './chart'
import * as fav from './favorites'
import { dedupeCards } from './variants'
import { updatePreview, readDeepLink } from './preview'
import { syncSoon, consent, setConsent } from './sync'

// false no certificado comum: sem serviço em segundo plano, então sem vitrine
// do Smart Hub nem envio ao servidor (ver build.mjs)
const PARTNER = __PARTNER__
function preview(drops) {
  if (PARTNER) updatePreview(drops)
}
import { recommend, recordSearch, clearSearches } from './recommend'

const app = document.getElementById('app')
let homeDrops = []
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
    '<div class="keys"><span class="k red"></span>Início <span class="k green"></span>Buscar <span class="k yellow"></span>Favoritos <span class="k back">↩</span>Voltar</div>'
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
  if (prev.onShow) prev.onShow()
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

function cardEl(c, f) {
  const el = h('div', 'card f')
  let badge = c.drop ? '<span class="badge">↓ ' + c.drop + '%</span>' : ''
  if (f) badge = changeBadge(f)
  el.innerHTML =
    '<div class="thumb"><img alt=""></div>' +
    badge +
    '<div class="info"><div class="store">' + esc(c.store) + (c.variants > 1 ? ' · <b class="opts">' + c.variants + ' opções</b>' : '') + '</div>' +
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
  const favBtn = h('div', 'favbtn f')
  favBtn._act = openFavorites
  hero.appendChild(searchBtn)
  hero.appendChild(favBtn)
  const alertBox = h('div', 'fav-alert f')
  alertBox._act = openFavorites
  hero.appendChild(alertBox)
  const siteQr = qrPanel(
    siteUrl('/'),
    'Compare Ofertas no celular',
    'Aponte a câmera e leve as ofertas com você: busca, favoritos e aviso de queda de preço.',
    'Aponte a câmera do celular para abrir o <b>Compare Ofertas</b>',
    'qr-home',
    CO_LOGO
  )
  hero.appendChild(siteQr)
  s.body.appendChild(hero)
  const seenRow = h('div')
  s.body.appendChild(seenRow)
  const recRow = h('div')
  s.body.appendChild(recRow)
  let recTurn = 0
  const refreshRecs = function () {
    const turn = ++recTurn
    recommend(manifest, homeDrops, 16).then(function (cards) {
      if (turn !== recTurn) return // já veio uma atualização mais nova
      const hadFocus = recRow.contains(focused())
      recRow.innerHTML = ''
      if (!cards.length) return
      recRow.appendChild(rowEl('Recomendados pra você', cards.map(function (c) {
        return cardEl(c)
      }), 'com base no que você viu e buscou aqui'))
      if (hadFocus) focusFirst()
    })
  }
  const rows = h('div')
  s.body.appendChild(rows)

  // favoritos: botão com contagem, aviso de mudança e fileira "Vistos por você"
  s.onShow = function () {
    const list = fav.all()
    const changed = fav.pending()
    favBtn.innerHTML = '<span class="heart">♥</span> Favoritos' + (list.length ? ' <i>' + list.length + '</i>' : '')
    if (changed.length) {
      alertBox.style.display = ''
      alertBox.innerHTML =
        '<b>' + (changed.length === 1 ? '1 produto que você viu mudou de preço' : changed.length + ' produtos que você viu mudaram de preço') + '</b>' +
        '<span>' + esc(changed[0].name) + ': ' + money(changed[0].ackPrice) + ' → ' + money(changed[0].price) + (changed.length > 1 ? ' e mais' : '') + '</span>'
    } else {
      alertBox.style.display = 'none'
    }
    seenRow.innerHTML = ''
    if (list.length) {
      seenRow.appendChild(
        rowEl('Vistos por você', list.slice(0, 20).map(function (f) {
          return cardEl(favCard(f), f)
        }), 'a TV avisa quando o preço mudar')
      )
    }
  }
  const baseOnShow = s.onShow
  s.onShow = function () {
    baseOnShow()
    refreshRecs()
  }
  s.onShow()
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
    setTimeout(refreshRecs, 0) // agora com o catálogo e as quedas
    const cards = function (list) {
      return dedupeCards((list || []).map(fromIndexEntry))
        .slice(0, 24)
        .map(function (c) {
          return cardEl(c)
        })
    }
    const dropItems = td && td.all && td.all.items && td.all.items.length ? td.all.items : hl && hl.priceDrops
    homeDrops = dedupeCards((dropItems || []).map(fromIndexEntry))
    preview(homeDrops)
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
    recordSearch(term)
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
      if (c.variants > 1) html += '<p class="p-opts">Disponível em <b>' + c.variants + ' opções</b> de cor ou tamanho. Esta é a mais barata; as outras você escolhe na loja.</p>'
      extra.innerHTML = html

      // QR codes: comprar na loja (link de afiliado) e ver no Compare Ofertas
      const store = cleanStore(p.merchantDisplayName || c.store)
      const productPath = '/' + c.merchantSlug + '/' + c.slug + '/'
      const qrs = h('div', 'qrs')
      const buy = qrPanel(
        p.awDeepLink || siteUrl(productPath),
        'Comprar pelo celular',
        'Finalize a compra na ' + store + '.',
        'Aponte a câmera do celular para comprar na <b>' + esc(store) + '</b>',
        null,
        storeLogo(p, store)
      )
      const view = qrPanel(
        siteUrl(productPath),
        'Ver no Compare Ofertas',
        'Histórico, aviso de queda e favoritos no celular.',
        'Aponte a câmera para abrir este produto no <b>Compare Ofertas</b> do celular',
        'qr-site',
        CO_LOGO
      )
      qrs.appendChild(buy)
      qrs.appendChild(view)
      body.querySelector('.p-info').appendChild(qrs)

      // abriu → entra nos favoritos automaticamente
      const favP = Object.assign({}, p, { merchantSlug: c.merchantSlug, slug: c.slug })
      fav.remember(favP)
      const favInfo = h('div', 'fav-toggle', '<span class="heart">♥</span> Salvo automaticamente nos seus favoritos · a TV avisa quando o preço mudar')
      body.querySelector('.p-info').appendChild(favInfo)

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

function makeQr(url, withLogo) {
  // Com logo no centro, correção 'H' (aguenta ~30% do código coberto); sem
  // logo, 'L' deixa o código menos denso e mais fácil de ler de longe.
  const qr = qrcode(0, withLogo ? 'H' : 'L')
  qr.addData(url)
  qr.make()
  return qr
}

// painel com QR (focável; OK amplia). bigText é HTML já escapado.
// logo: { src, letter } — imagem no centro do QR; se a imagem não carregar,
// fica a inicial (letter) num círculo
function logoHtml(logo) {
  if (!logo) return ''
  return (
    '<span class="qr-logo">' +
    (logo.src ? '<img alt="" src="' + esc(logo.src) + '">' : '') +
    '<b' + (logo.src ? ' class="hide"' : '') + '>' + esc(logo.letter || '') + '</b></span>'
  )
}
function wireLogo(el) {
  const imgs = el.querySelectorAll('.qr-logo img')
  for (let i = 0; i < imgs.length; i++) {
    imgs[i].onerror = function () {
      this.style.display = 'none'
      if (this.nextSibling) this.nextSibling.className = ''
    }
  }
}

function qrPanel(url, title, text, bigText, cls, logo) {
  const qr = makeQr(url, !!logo)
  const el = h('div', 'qr f' + (cls ? ' ' + cls : ''))
  el.innerHTML = '<div class="qr-code">' + qr.createSvgTag(5, 2) + logoHtml(logo) + '</div><div class="qr-text"><b>' + esc(title) + '</b><span>' + esc(text) + '</span><em>OK para ampliar</em></div>'
  wireLogo(el)
  el._act = function () {
    showBigQr(qr, bigText, logo)
  }
  return el
}

const CO_LOGO = { src: 'co-logo.png', letter: 'CO' }
function storeLogo(p, store) {
  const id = String(p.merchantId || '')
  return {
    src: /^\d+$/.test(id) ? 'https://ui.awin.com/images/upload/merchant/profile/' + id + '.png' : null,
    letter: (store || '?').charAt(0).toUpperCase(),
  }
}

function showBigQr(qr, bigText, logo) {
  const ov = h('div', 'overlay')
  ov.innerHTML = '<div class="overlay-box"><div class="qr-big">' + qr.createSvgTag(12, 2) + logoHtml(logo) + '</div><p>' + bigText + '</p><em>Aperte OK ou Voltar para fechar</em></div>'
  wireLogo(ov)
  const prevFocus = focused()
  ov._close = function () {
    document.body.removeChild(ov)
    if (prevFocus) focus(prevFocus)
  }
  document.body.appendChild(ov)
}

// ---------- favoritos ----------
function favCard(f) {
  return { slug: f.slug, merchantSlug: f.merchantSlug, store: f.store, name: f.name, price: f.price, prev: null, drop: null, img: f.img }
}

// selo do card: quanto mudou desde que a pessoa viu
function changeBadge(f) {
  if (f.gone) return '<span class="badge gray">Indisponível</span>'
  if (f.price == null || f.viewedPrice == null || f.price === f.viewedPrice) return ''
  const diff = f.price - f.viewedPrice
  const pct = Math.round((Math.abs(diff) / f.viewedPrice) * 100)
  const isNew = f.ackPrice != null && f.price !== f.ackPrice
  return '<span class="badge ' + (diff < 0 ? '' : 'up') + (isNew ? ' new' : '') + '">' + (diff < 0 ? '↓ ' : '↑ ') + (pct || '<1') + '%' + (isNew ? ' · novo' : '') + '</span>'
}

function openFavorites() {
  const top = stack[stack.length - 1]
  if (top && top.isFavorites) return
  const t = document.querySelector('.toast')
  if (t) t.style.display = 'none'
  const s = screen('Favoritos')
  s.isFavorites = true
  s.body.appendChild(h('h1', 'title', 'Favoritos'))
  s.body.appendChild(h('p', 'lead', 'Todo produto que você abre fica aqui. Quando o preço muda, a TV avisa. Use <b>Remover</b> para tirar um produto da lista.'))
  const opts = h('div', 'priv-opts')
  const cloud = h('div', 'rm f')
  const drawCloud = function () {
    cloud.innerHTML = 'Avisos com o app fechado: <b>' + (consent() === 'cloud' ? 'ligados' : 'desligados') + '</b>'
  }
  drawCloud()
  cloud._act = function () {
    setConsent(consent() === 'cloud' ? 'local' : 'cloud')
    drawCloud()
  }
  const privacy = h('div', 'rm f', 'Limpar buscas usadas nas recomendações')
  privacy._act = function () {
    clearSearches()
    privacy.textContent = '✓ Buscas apagadas'
  }
  const policy = h('div', 'rm f', 'Política de privacidade')
  policy._act = function () {
    showBigQr(makeQr(PRIVACY_URL, true), 'Política de privacidade<br><small>comprar.blendibox.com.br/privacidade-tv</small>', CO_LOGO)
  }
  if (PARTNER) opts.appendChild(cloud)
  opts.appendChild(privacy)
  opts.appendChild(policy)
  s.body.appendChild(opts)
  const grid = h('div', 'grid fav-grid')
  s.body.appendChild(grid)
  const draw = function () {
    grid.innerHTML = ''
    const list = fav.all()
    if (!list.length) {
      grid.appendChild(message('Ainda não há produtos. Abra qualquer oferta e ela aparece aqui.'))
      return
    }
    list.forEach(function (f) {
      const item = h('div', 'fav-item')
      const card = cardEl(favCard(f), f)
      item.appendChild(card)
      const info = h('div', 'fav-since')
      if (f.viewedPrice != null && f.price != null && f.viewedPrice !== f.price) info.innerHTML = 'Quando você viu: <s>' + money(f.viewedPrice) + '</s>'
      else info.innerHTML = 'Mesmo preço de quando você viu'
      item.appendChild(info)
      const rm = h('div', 'rm f', '✕ Remover')
      rm._act = function () {
        const pos = Array.prototype.indexOf.call(grid.children, item)
        fav.remove(f.merchantSlug, f.slug)
        draw()
        // foco vai pro produto que ficou no lugar (ou o último)
        const cards = grid.querySelectorAll('.card')
        if (cards.length) focus(cards[Math.min(pos, cards.length - 1)])
        else focusFirst()
      }
      item.appendChild(rm)
      grid.appendChild(item)
    })
  }
  draw()
  push(s)
  fav.acknowledgeAll() // a pessoa já está vendo as mudanças
}

// ---------- boas-vindas (primeira abertura) ----------
const PRIVACY_URL = 'https://comprar.blendibox.com.br/privacidade-tv/?utm_source=tv&utm_medium=qr'
function welcomeScreen() {
  const el = h('section', 'screen welcome')
  const box = h('div', 'welcome-box')
  box.innerHTML =
    '<h1>Seus produtos favoritos, com alerta de preço!</h1>' +
    '<p>Tudo o que você visita fica salvo automaticamente em <b>Favoritos</b>. Quando algum produto baixar de preço, avisaremos você diretamente nesta TV!</p>' +
    (PARTNER
      ? '<h2>Quer receber avisos mesmo quando o app estiver fechado?</h2>' +
        '<p>Enviamos ao nosso servidor apenas a lista de produtos visitados, identificada por um código anônimo desta TV. Sem nome, sem <span class="nw">e-mail</span> e sem login.</p>' +
        '<p class="note">Você pode alterar essa preferência a qualquer momento em Favoritos.</p>'
      : '<p class="note">Seus favoritos e buscas ficam só nesta TV. Você pode remover produtos a qualquer momento em Favoritos.</p>')
  const actions = h('div', 'welcome-actions')
  const choose = function (value) {
    return function () {
      setConsent(value)
      back()
    }
  }
  const yes = h('div', 'btn f', 'Ativar avisos e começar')
  yes._act = choose(PARTNER ? 'cloud' : 'local')
  const no = h('div', 'btn ghost f', 'Continuar sem ativar')
  no._act = choose('local')
  if (!PARTNER) yes.textContent = 'Começar'
  actions.appendChild(yes)
  if (PARTNER) actions.appendChild(no)
  box.appendChild(actions)
  el.appendChild(box)
  el.appendChild(qrPanel(PRIVACY_URL, 'Política de privacidade', 'Aponte a câmera do celular', 'Política de privacidade', 'welcome-qr', CO_LOGO))
  // Voltar sem escolher = só nesta TV (nada é enviado sem um sim)
  return { el: el, initialFocus: yes, onClose: function () { if (!consent()) setConsent('local') } }
}

let toastTimer = null
function toast(html) {
  let t = document.querySelector('.toast')
  if (!t) {
    t = h('div', 'toast')
    document.body.appendChild(t)
  }
  t.innerHTML = html
  t.style.display = ''
  clearTimeout(toastTimer)
  toastTimer = setTimeout(function () {
    t.style.display = 'none'
  }, 10000)
}

function onPriceChanges(changed) {
  preview(homeDrops)
  const first = changed[0]
  toast(
    '<span class="heart">♥</span><div><b>' + (changed.length === 1 ? 'Um produto que você viu mudou de preço' : changed.length + ' produtos que você viu mudaram de preço') + '</b>' +
      '<span>' + esc(first.name) + ': ' + money(first.ackPrice) + ' → ' + money(first.price) + '</span>' +
      '<em><i class="k yellow"></i> Aperte o amarelo para ver</em></div>'
  )
  if (stack[0] && stack[0].onShow && stack.length === 1) stack[0].onShow()
}

// ---------- teclas ----------
try {
  ;['ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ChannelUp', 'ChannelDown'].forEach(function (k) {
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
    case KEY.YELLOW: openFavorites(); break
    default: handled = false
  }
  if (handled) e.preventDefault()
})

push(homeScreen())
if (!consent()) push(welcomeScreen())
fav.startWatching(onPriceChanges)
fav.onChange(function () {
  preview(homeDrops)
  syncSoon()
})
syncSoon()

// clique num produto da vitrine do Smart Hub: abre direto o produto
function openDeepLink() {
  const link = readDeepLink()
  if (!link) return
  goHome()
  loadProduct(link.m, link.s)
    .then(function (p) {
      openProduct(fromIndexEntry(Object.assign({}, p, { merchantSlug: link.m, slug: link.s })))
    })
    .catch(function () {})
}
openDeepLink()
window.addEventListener('appcontrol', openDeepLink)
