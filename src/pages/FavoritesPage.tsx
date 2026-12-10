import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Link } from '../components/Link'
import { useFavorites } from '../context/FavoritesContext'
import { useFollowed, type FollowedItem } from '../context/FollowedContext'
import { formatPrice } from '../components/ProductCard'
import { PriceDropWatchForm } from '../components/PriceDropWatchForm'
import { Bell, BellOff, ChevronDown, Heart, TrendingDown, TrendingUp } from '../components/Icon'
import { PUSH_HELP } from '../lib/push'

// Painel de status dos avisos com o site fechado (Web Push) da lista
// "Seus produtos em acompanhamento". Tom de "o site trabalha por você", não de
// configuração técnica (texto revisto com a dona do site em 10/12/2026).
function PushStatusPanel() {
  const { pushStatus, pushChecked, enablePush, disablePush, openPushGuide } = useFollowed()
  const [busy, setBusy] = useState(false)
  const [hint, setHint] = useState<string | null>(null)
  if (!pushChecked) return null

  const run = async (action: () => Promise<unknown>, turningOn: boolean) => {
    setBusy(true)
    setHint(null)
    const status = await action()
    setBusy(false)
    if (status === 'default') setHint(PUSH_HELP.dismissed)
    else if (status === 'off' && turningOn) setHint(PUSH_HELP.failed)
  }

  if (pushStatus === 'unsupported') {
    // iPhone/iPad: Web Push só com o site instalado na Tela de Início (iOS 16.4+).
    if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) return null
    return (
      <div className="push-panel push-panel--off">
        <span className="push-panel__icon">
          <Bell size={20} aria-hidden="true" />
        </span>
        <div className="push-panel__body">
          <p className="push-panel__label">Avisos de preço</p>
          <p className="push-panel__text">
            No iPhone, os avisos com o site fechado funcionam depois de adicionar o site à Tela de Início (Compartilhar →
            Adicionar à Tela de Início).
          </p>
        </div>
      </div>
    )
  }

  const on = pushStatus === 'on'
  const blocked = pushStatus === 'denied'
  return (
    <div className={`push-panel push-panel--${on ? 'on' : blocked ? 'blocked' : 'off'}`} role="status">
      <span className="push-panel__icon">
        {blocked ? <BellOff size={20} aria-hidden="true" /> : <Bell size={20} aria-hidden="true" />}
      </span>
      <div className="push-panel__body">
        <p className="push-panel__label">Avisos de preço</p>
        <p className="push-panel__state">{on ? 'Ativados' : blocked ? 'Bloqueados neste navegador' : 'Desativados'}</p>
        <p className="push-panel__text">
          {on ? (
            <>
              <strong>Você está recebendo alertas!</strong> Avisaremos quando os preços baixarem, mesmo com o site fechado.
            </>
          ) : blocked ? (
            PUSH_HELP.denied
          ) : (
            'Ative para saber na hora quando um preço baixar e receber os lembretes, mesmo com o site fechado.'
          )}
        </p>
        {hint && <p className="push-panel__hint">{hint}</p>}
      </div>
      <div className="push-panel__action">
        {on ? (
          <button type="button" className="push-panel__off" disabled={busy} onClick={() => run(disablePush, false)}>
            Desativar avisos
          </button>
        ) : blocked ? (
          <button type="button" className="push-panel__on" onClick={() => openPushGuide('blocked')}>
            Mostrar como liberar
          </button>
        ) : (
          <button type="button" className="push-panel__on" disabled={busy} onClick={() => run(enablePush, true)}>
            <Bell size={16} aria-hidden="true" /> Ativar avisos
          </button>
        )}
      </div>
    </div>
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

  // Ao abrir a página: confere os preços da lista de acompanhamento se a última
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

  // Link do lembrete (/favoritos/#acompanhando): a lista só aparece depois de ler
  // o localStorage, então a rolagem nativa do navegador até a âncora não acontece.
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

      {hasFavorites && (
        <>
          <div className="compare-grid">
            {items.map((item) => (
              <div key={`${item.merchantSlug}-${item.slug}`} className="compare-card">
                {/* mesmo coração das listagens: cheio = favorito; clicar desfavorita e tira daqui */}
                <button
                  type="button"
                  className="product-card__favorite product-card__favorite--active compare-card__fav"
                  onClick={() => remove(item.merchantSlug, item.slug)}
                  aria-label={`Remover ${item.productName} dos favoritos`}
                  aria-pressed="true"
                >
                  <Heart size={18} fill="currentColor" aria-hidden="true" />
                </button>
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

      {/* Sempre visível (inclusive vazia): apresenta o recurso a quem ainda não abriu nenhum produto. */}
      <section
        id="acompanhando"
        ref={followedRef}
        className={`followed-section${hasFavorites ? '' : ' followed-section--first'}`}
        aria-labelledby="acompanhando-titulo"
      >
        <h2 id="acompanhando-titulo">Seus produtos em acompanhamento</h2>
        <p className="followed-section__lead">
          Gostou de um produto? É só abrir! Ele entra automaticamente nesta lista e nós acompanhamos o preço para você.
        </p>
        <p className="followed-section__intro">
          De tempos em tempos, lembramos você desses produtos. Se o preço baixar, avisamos para você aproveitar a
          oportunidade!
        </p>

        <PushStatusPanel />

        {hasFollowed ? (
          <>
            <div className="compare-grid">
              {followed.items.map((item) => {
                const change = priceChange(item)
                return (
                  <div
                    key={`${item.merchantSlug}-${item.slug}`}
                    className={`compare-card${change?.kind === 'down' ? ' compare-card--dropped' : ''}`}
                  >
                    {/* mesmo coração das listagens: favoritar passa o produto pros Favoritos (e ele sai daqui) */}
                    <button
                      type="button"
                      className="product-card__favorite compare-card__fav"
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
                      aria-label={`Favoritar ${item.productName}`}
                      aria-pressed="false"
                    >
                      <Heart size={18} fill="none" aria-hidden="true" />
                    </button>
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
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="load-more">
              <button onClick={followed.clear}>Limpar lista</button>
            </div>
          </>
        ) : (
          followedReady && (
            <p className="followed-section__empty">
              Ainda não tem nada aqui. <Link to="/">Abra qualquer produto</Link> e ele aparece nesta lista, com o preço
              acompanhado.
            </p>
          )
        )}

        {/* fechado por padrão (ocupa pouco no celular); <details> abre/fecha sem JS e é acessível */}
        <details className="followed-how">
          <summary className="followed-how__summary">
            <span>Como funciona?</span>
            <ChevronDown size={20} aria-hidden="true" className="followed-how__chevron" />
          </summary>
          <ul className="followed-how__list">
            <li>
              <strong>Automático:</strong> produtos que você abriu nos últimos 30 dias aparecem aqui.
            </li>
            <li>
              <strong>Lembretes:</strong> voltamos a mostrar seus produtos para você não esquecer deles.
            </li>
            <li>
              <strong>Alerta de preço:</strong> ative os avisos para saber quando houver uma queda, mesmo com o site
              fechado.
            </li>
            <li>
              <strong>Lista temporária:</strong> ao visitar a loja ou remover um produto, ele sai daqui. Se abrir
              novamente, volta para a lista.
            </li>
            <li>
              <strong>Favoritos:</strong> quer guardar um produto por mais tempo? Toque no coração!
            </li>
          </ul>

          <div className="followed-compare">
            <table>
              <caption>Acompanhamento ou Favoritos?</caption>
              <thead>
                <tr>
                  <td />
                  <th scope="col">Acompanhamento</th>
                  <th scope="col">
                    <Heart size={14} aria-hidden="true" /> Favoritos
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Como entra</th>
                  <td>Automático</td>
                  <td>Manual</td>
                </tr>
                <tr>
                  <th scope="row">O quê</th>
                  <td>Produtos visitados</td>
                  <td>Produtos escolhidos</td>
                </tr>
                <tr>
                  <th scope="row">Por quanto tempo</th>
                  <td>Últimos 30 dias</td>
                  <td>Guardados por mais tempo</td>
                </tr>
                <tr>
                  <th scope="row">Pra quê</th>
                  <td>Lembretes e alertas</td>
                  <td>Lista pessoal</td>
                </tr>
              </tbody>
            </table>
          </div>

          <p className="followed-how__privacy">
            Seus acompanhamentos ficam salvos neste aparelho. Ao ativar os avisos com o site fechado, uma cópia da lista é
            enviada ao nosso servidor, identificada por este aparelho, para que possamos enviar as notificações.
          </p>
        </details>

        <p className="followed-tagline">
          <span>Você abre. Nós acompanhamos.</span>
          <span>O preço baixa. Nós avisamos.</span>
          <small>Compare Ofertas — compre na hora certa.</small>
        </p>
      </section>
    </div>
  )
}
