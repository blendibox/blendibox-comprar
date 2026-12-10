import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Link } from '../components/Link'
import { useFavorites } from '../context/FavoritesContext'
import { useFollowed, type FollowedItem } from '../context/FollowedContext'
import { formatPrice } from '../components/ProductCard'
import { PriceDropWatchForm } from '../components/PriceDropWatchForm'
import { Bell, BellOff, Heart, TrendingDown, TrendingUp } from '../components/Icon'
import { PUSH_HELP } from '../lib/push'

// Liga/desliga os avisos da lista "Acompanhando" com o site fechado (Web Push).
function PushToggle() {
  const { pushStatus, enablePush, disablePush, openPushGuide } = useFollowed()
  const [busy, setBusy] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true)
    setHint(null)
    const status = await action()
    setBusy(false)
    if (status === 'default') setHint(PUSH_HELP.dismissed)
    else if (status === 'off' && action === enablePush) setHint(PUSH_HELP.failed)
  }
  if (pushStatus === 'unsupported') {
    // iPhone/iPad: Web Push só com o site instalado na Tela de Início (iOS 16.4+).
    const ios = typeof navigator !== 'undefined' && /iPhone|iPad|iPod/.test(navigator.userAgent)
    return ios ? (
      <p className="push-toggle push-toggle--tip">
        <Bell size={15} aria-hidden="true" /> No iPhone, os avisos com o site fechado funcionam depois de adicionar o site à
        Tela de Início (Compartilhar → Adicionar à Tela de Início).
      </p>
    ) : null
  }
  if (pushStatus === 'denied') {
    return (
      <p className="push-toggle push-toggle--tip">
        <BellOff size={15} aria-hidden="true" /> {PUSH_HELP.denied}{' '}
        <button type="button" className="push-bell__how" onClick={() => openPushGuide('blocked')}>
          Mostrar como liberar
        </button>
      </p>
    )
  }
  if (pushStatus === 'on') {
    return (
      <p className="push-toggle push-toggle--on">
        <Bell size={15} aria-hidden="true" /> Avisos com o site fechado: <strong>ligados neste aparelho</strong>
        <button type="button" className="push-toggle__off" disabled={busy} onClick={() => run(disablePush)}>
          Desligar
        </button>
      </p>
    )
  }
  return (
    <p className="push-toggle">
      <button type="button" className="push-toggle__on" disabled={busy} onClick={() => run(enablePush)}>
        <Bell size={15} aria-hidden="true" /> Avisar também com o site fechado
      </button>
      {hint && <span className="push-toggle__hint">{hint}</span>}
    </p>
  )
}

const HOUR_MS = 60 * 60 * 1000

// Diferença entre o preço de hoje e o da primeira visita, só quando passa de 1%
// (centavos de variação não contam como "baixou").
function priceChange(item: FollowedItem) {
  const ratio = item.price / item.viewedPrice
  if (ratio <= 0.99) return { kind: 'down' as const, percent: Math.round((1 - ratio) * 100) }
  if (ratio >= 1.01) return { kind: 'up' as const, percent: Math.round((ratio - 1) * 100) }
  return null
}

export function FavoritesPage() {
  const { items, remove, clear, toggle } = useFavorites()
  const followed = useFollowed()
  const { hash } = useLocation()
  const followedRef = useRef<HTMLElement>(null)

  // Ao abrir a página: confere os preços da lista "Acompanhando" se a última
  // conferência tiver mais de 1 h (vale também com "Economia de dados", porque
  // aqui foi a pessoa que pediu).
  const { ready: followedReady, refresh, due, snooze } = followed
  useEffect(() => {
    if (followedReady) refresh(HOUR_MS)
  }, [followedReady, refresh])

  // Abrir a lista conta como ter visto os lembretes pendentes: cada um passa
  // pro próximo da sequência (1 h, 1, 2, 7, 15, 30 dias).
  useEffect(() => {
    for (const item of due) snooze(item.merchantSlug, item.slug)
  }, [due, snooze])

  // Link do aviso (/favoritos/#acompanhando): a seção só existe depois de ler o
  // localStorage, então a rolagem nativa do navegador até a âncora não acontece.
  useEffect(() => {
    if (followedReady && hash === '#acompanhando') {
      requestAnimationFrame(() => followedRef.current?.scrollIntoView({ block: 'start' }))
    }
  }, [followedReady, hash])

  const hasFavorites = items.length > 0
  const hasFollowed = followed.items.length > 0

  return (
    <div className="page">
      <header className="page__header">
        <h1>Favoritos</h1>
        <p className="page__meta">
          {!hasFavorites
            ? 'Clique no coração de um produto na listagem pra salvar aqui e acompanhar depois.'
            : `${items.length} produto${items.length === 1 ? '' : 's'} salvo${items.length === 1 ? '' : 's'}`}
        </p>
        <p style={{ textAlign: 'center', margin: '4px 0 0' }}>
          <Link to="/quizzes/como-funcionam-os-favoritos" className="registry-landing__seelink">
            Teste o que você sabe sobre os Favoritos →
          </Link>
          {' · '}
          <Link to="/quizzes/como-funciona-o-aviso-de-queda-de-preco" className="registry-landing__seelink">
            Como funciona o aviso de queda de preço →
          </Link>
        </p>
      </header>

      {!hasFavorites && !hasFollowed ? (
        <p className="status">
          <Link to="/">Voltar pra listagem</Link>
        </p>
      ) : null}

      {hasFavorites && (
        <>
          <div className="compare-grid">
            {items.map((item) => (
              <div key={`${item.merchantSlug}-${item.slug}`} className="compare-card">
                <button
                  className="compare-card__remove"
                  onClick={() => remove(item.merchantSlug, item.slug)}
                  aria-label={`Remover ${item.productName} dos favoritos`}
                >
                  ×
                </button>
                <img src={item.awImageUrl} alt={item.productName} />
                <span className="product-card__merchant">{item.merchantDisplayName}</span>
                <h3>{item.productName}</h3>
                <div className="compare-card__price">{formatPrice(item.searchPrice, item.currency)}</div>
                <Link className="cta-button" to={`/${item.merchantSlug}/${item.slug}/`}>
                  Ver detalhes
                </Link>
              </div>
            ))}
          </div>
          <div className="load-more">
            <button onClick={clear}>Limpar favoritos</button>
          </div>
          <PriceDropWatchForm
            items={items.map((item) => ({
              merchantSlug: item.merchantSlug,
              slug: item.slug,
              price: item.searchPrice,
            }))}
          />
        </>
      )}

      {hasFollowed && (
        <section id="acompanhando" ref={followedRef} className="followed-section" aria-labelledby="acompanhando-titulo">
          <h2 id="acompanhando-titulo">Acompanhando</h2>
          <p className="followed-section__intro">
            Produtos que você abriu nos últimos 30 dias. Lembramos deles aqui no site de tempos em tempos, e na hora se o
            preço baixar. Sai da lista quando você vai à loja ou remove (e volta se você abrir o produto de novo); pra
            guardar de vez, toque no coração. Fica neste aparelho; só se você ligar os avisos com o site fechado uma
            cópia da lista vai pro nosso servidor, pra poder avisar.
          </p>
          <PushToggle />
          <div className="compare-grid">
            {followed.items.map((item) => {
              const change = priceChange(item)
              return (
                <div
                  key={`${item.merchantSlug}-${item.slug}`}
                  className={`compare-card${change?.kind === 'down' ? ' compare-card--dropped' : ''}`}
                >
                  <button
                    className="compare-card__remove"
                    onClick={() => followed.remove(item.merchantSlug, item.slug)}
                    aria-label={`Parar de acompanhar ${item.productName}`}
                  >
                    ×
                  </button>
                  <img src={item.awImageUrl} alt={item.productName} loading="lazy" />
                  <span className="product-card__merchant">{item.merchantDisplayName}</span>
                  <h3>{item.productName}</h3>
                  <div className="compare-card__price">{formatPrice(item.price, item.currency)}</div>
                  <div className="followed-price">
                    {change?.kind === 'down' ? (
                      <span className="followed-price__down">
                        <TrendingDown size={14} aria-hidden="true" /> {change.percent}% menor que quando você viu (
                        {formatPrice(item.viewedPrice, item.currency)})
                      </span>
                    ) : change?.kind === 'up' ? (
                      <span className="followed-price__up">
                        <TrendingUp size={14} aria-hidden="true" /> subiu {change.percent}% desde que você viu (
                        {formatPrice(item.viewedPrice, item.currency)})
                      </span>
                    ) : (
                      <span>Mesmo preço de quando você viu</span>
                    )}
                  </div>
                  <div className="followed-card__actions">
                    <Link className="cta-button" to={`/${item.merchantSlug}/${item.slug}/`}>
                      Ver detalhes
                    </Link>
                    <button
                      type="button"
                      className="followed-card__favorite"
                      onClick={() =>
                        toggle({
                          merchantSlug: item.merchantSlug,
                          slug: item.slug,
                          productName: item.productName,
                          merchantDisplayName: item.merchantDisplayName,
                          awImageUrl: item.awImageUrl,
                          searchPrice: item.price,
                          currency: item.currency,
                        })
                      }
                    >
                      <Heart size={16} aria-hidden="true" /> Favoritar
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="load-more">
            <button onClick={followed.clear}>Limpar lista</button>
          </div>
        </section>
      )}
    </div>
  )
}
