import { useMemo, useState } from 'react'
import { Bell, Check } from './Icon'
import { useFollowed } from '../context/FollowedContext'

// Confete do sininho: peças com destino, giro, cor e atraso sorteados uma vez
// por clique (só no navegador, depois do clique, então não afeta o HTML do
// servidor). Não aparece com "reduzir movimento" (o CSS esconde).
const CONFETTI_COLORS = ['#0a7d3f', '#4ade80', '#db2777', '#f472b6', '#14b8a6', '#f59e0b', '#0f172a']

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => {
        const angle = (Math.PI * 2 * i) / 22 + (Math.random() - 0.5) * 0.5
        const distance = 46 + Math.random() * 46
        return {
          x: `${Math.round(Math.cos(angle) * distance)}px`,
          y: `${Math.round(Math.sin(angle) * distance * 0.8 - 26)}px`,
          r: `${Math.round((Math.random() - 0.5) * 720)}deg`,
          c: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          d: `${Math.round(Math.random() * 90)}ms`,
          round: i % 3 === 0,
        }
      }),
    []
  )
  return (
    <span className="push-confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <span
          key={i}
          className={`push-confetti__piece${p.round ? ' push-confetti__piece--round' : ''}`}
          style={{ '--x': p.x, '--y': p.y, '--r': p.r, '--c': p.c, '--d': p.d } as React.CSSProperties}
        />
      ))}
    </span>
  )
}

// Sininho da página do produto: liga os lembretes no aparelho (mesmo com o site
// fechado). O pedido de permissão do navegador sai daqui, no clique.
//
// O espaço (.push-bell-slot, altura mínima fixa) existe desde o HTML do
// servidor, que não sabe se o navegador aceita notificações: assim o sininho
// aparece depois de carregar sem empurrar o resto da página (CLS).
export function PushBell() {
  const { pushStatus, pushChecked, enablePush } = useFollowed()
  const [burst, setBurst] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  let content: React.ReactNode = null
  if (!pushChecked) {
    content = null
  } else if (pushStatus === 'unsupported') {
    // iPhone/iPad: Web Push só com o site na Tela de Início (iOS 16.4+)
    if (/iPhone|iPad|iPod/.test(navigator.userAgent)) {
      content = (
        <p className="push-bell__message">
          <Bell size={14} aria-hidden="true" /> No iPhone, adicione o site à Tela de Início pra receber avisos de preço.
        </p>
      )
    }
  } else if (pushStatus === 'denied') {
    content = (
      <p className="push-bell__message">
        {message ?? 'Avisos bloqueados neste navegador. Dá pra liberar no cadeado ao lado do endereço.'}
      </p>
    )
  } else if (pushStatus === 'on') {
    content = (
      <p className="push-bell push-bell--on" role="status">
        <span className="push-bell__icon">
          <Check size={16} strokeWidth={2.5} aria-hidden="true" />
        </span>
        <span>{message ?? 'Lembretes ligados neste aparelho'}</span>
        {burst > 0 && <Confetti key={burst} />}
      </p>
    )
  } else {
    const onClick = async () => {
      setBurst((b) => b + 1)
      setBusy(true)
      const status = await enablePush()
      setBusy(false)
      if (status === 'on') setMessage('Pronto! Vamos lembrar deste produto neste aparelho')
      else if (status === 'denied') setMessage('As notificações ficaram bloqueadas neste navegador. Dá pra liberar no cadeado ao lado do endereço.')
    }
    content = (
      <button type="button" className="push-bell" onClick={onClick} disabled={busy}>
        <span className="push-bell__icon push-bell__icon--swing">
          <Bell size={18} aria-hidden="true" />
        </span>
        <span className="push-bell__text">
          <strong>Avisar neste aparelho</strong>
          <small>quedas de preço e lembretes, mesmo com o site fechado</small>
        </span>
        {burst > 0 && <Confetti key={burst} />}
      </button>
    )
  }

  return <div className="push-bell-slot">{content}</div>
}
