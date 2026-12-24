import { useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Link } from './Link'
import { formatPrice } from './ProductCard'
import { Bell, TrendingDown } from './Icon'
import { isFollowedDrop, nextReminder, useFollowed } from '../context/FollowedContext'
import { PUSH_HELP } from '../lib/push'

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

// "Lembrar em 1 dia", "em 5 dias"... conforme o próximo lembrete da sequência.
function remindLabel(ms: number) {
  if (ms < HOUR_MS) {
    const minutes = Math.max(1, Math.round(ms / MINUTE_MS))
    return `Lembrar em ${minutes} min`
  }
  if (ms < 20 * HOUR_MS) {
    const hours = Math.round(ms / HOUR_MS)
    return `Lembrar em ${hours} hora${hours === 1 ? '' : 's'}`
  }
  const days = Math.max(1, Math.round(ms / DAY_MS))
  return `Lembrar em ${days} dia${days === 1 ? '' : 's'}`
}

// Lembrete da lista "Acompanhando", no estilo carrinho abandonado (1 h, 1, 2, 7,
// 15 e 30 dias depois da visita; na hora, se o preço cair). Um produto por vez
// e no máximo um lembrete por página: depois de "Lembrar em…", fechar ou "Ver
// produto", só volta a aparecer quando a pessoa muda de página. "Ver produto na
// loja" é o link de afiliado (rel="sponsored"), e o clique encerra o
// acompanhamento (ver FollowedContext). Fixo no canto (sem CLS) e some com a barra fixa de
// "avise-me" (has-fixed-bottombar).
export function FollowedReminder() {
  const { due, snooze, pushStatus, enablePush } = useFollowed()
  const { pathname } = useLocation()
  const [quietOn, setQuietOn] = useState<string | null>(null)
  const [pushMessage, setPushMessage] = useState<string | null>(null)

  if (quietOn === pathname) return null
  // não lembra do produto que a pessoa está vendo agora
  const item = due.find((i) => !pathname.startsWith(`/${i.merchantSlug}/${i.slug}`))
  if (!item) return null

  const dropped = isFollowedDrop(item)
  const now = Date.now()
  const upcoming = nextReminder(item, now).nextAt
  const close = () => {
    snooze(item.merchantSlug, item.slug)
    setQuietOn(pathname)
  }
  // Foi pra loja: o próximo produto só aparece em outra página. Adiado pra não
  // mexer no botão antes de o navegador abrir o link.
  const quietAfterLeaving = () => window.setTimeout(() => setQuietOn(pathname), 0)

  return (
    // key por produto: o botão de um lembrete nunca é reaproveitado no seguinte
    <aside key={`${item.merchantSlug}/${item.slug}`} className="followed-reminder" aria-label="Lembrete de produto acompanhado">
      <button type="button" className="followed-reminder__close" onClick={close} aria-label="Fechar lembrete">
        ×
      </button>
      <Link to={`/${item.merchantSlug}/${item.slug}/`} className="followed-reminder__thumb" tabIndex={-1} aria-hidden="true">
        <img src={item.awImageUrl} alt="" loading="lazy" />
      </Link>
      <div className="followed-reminder__body">
        <p className="followed-reminder__lead">
          {dropped ? (
            <>
              <TrendingDown size={15} aria-hidden="true" /> Baixou de preço!
            </>
          ) : (
            'Estamos acompanhando este produto pra você'
          )}
        </p>
        <Link to={`/${item.merchantSlug}/${item.slug}/`} className="followed-reminder__name">
          {item.productName}
        </Link>
        <p className="followed-reminder__price">
          {dropped && <s>{formatPrice(item.seenPrice, item.currency)}</s>} <strong>{formatPrice(item.price, item.currency)}</strong>
        </p>
        <p className="followed-reminder__question">Deseja comprar agora?</p>
        <div className="followed-reminder__actions">
          <a
            className="followed-reminder__yes"
            href={item.link}
            target="_blank"
            rel="noopener noreferrer sponsored"
            onClick={quietAfterLeaving}
            onAuxClick={(event) => event.button === 1 && quietAfterLeaving()}
          >
            Ver produto na {item.merchantDisplayName}
          </a>
          <button type="button" className="followed-reminder__no" onClick={close}>
            {upcoming == null ? 'Não, obrigado' : remindLabel(upcoming - now)}
          </button>
        </div>
        {/* oferta das notificações no aparelho: é o melhor momento, a pessoa acabou de pedir pra ser lembrada */}
        {pushMessage ? (
          <p className="followed-reminder__push-done" role="status">
            {/* ligou sozinho depois do "Permitir" na barra de endereço (ver FollowedContext) */}
            {pushStatus === 'on' ? 'Pronto! Vamos lembrar neste aparelho, mesmo com o site fechado.' : pushMessage}
          </p>
        ) : (
          (pushStatus === 'default' || pushStatus === 'off') && (
            <button
              type="button"
              className="followed-reminder__push"
              onClick={async () => {
                const status = await enablePush()
                if (status === 'on') setPushMessage('Pronto! Vamos lembrar neste aparelho, mesmo com o site fechado.')
                else if (status === 'denied') setPushMessage(PUSH_HELP.denied)
                else if (status === 'default') setPushMessage(PUSH_HELP.dismissed)
                else setPushMessage(PUSH_HELP.failed)
              }}
            >
              <Bell size={14} aria-hidden="true" /> Lembrar também com o site fechado
            </button>
          )
        )}
        <Link to="/favoritos/#acompanhando" className="followed-reminder__list">
          Ver tudo que estamos acompanhando
        </Link>
      </div>
    </aside>
  )
}
