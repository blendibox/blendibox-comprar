import { useEffect } from 'react'
import { Settings2 } from './Icon'
import { useFollowed } from '../context/FollowedContext'

// Orientação com flecha pro "Permitir" das notificações (sininho da página do
// produto, lembrete e Favoritos abrem pelo FollowedContext).
//
// No Chrome (e no Edge/Firefox) a permissão fica no ícone à esquerda do
// endereço: a janela do pedido sai dali e, no modo discreto ou depois de
// bloquear, é ali que se liga a chave "Notificações". A página não alcança a
// barra do navegador, então a flecha aponta pra REGIÃO (topo, à esquerda), sem
// fingir o pixel exato. No celular o pedido aparece embaixo: sem flecha. No
// Safari do Mac o caminho é outro (Ajustes → Sites). Enquanto a orientação está
// aberta o contexto observa a permissão e liga os avisos sozinho.
type Platform = 'desktop' | 'mobile' | 'safari'

function detectPlatform(): Platform {
  const ua = navigator.userAgent
  if (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 700) return 'mobile'
  if (/Safari\//.test(ua) && !/Chrome|Chromium|Edg\/|OPR\//.test(ua)) return 'safari'
  return 'desktop'
}

export function PushPermissionGuide() {
  const { pushGuide, closePushGuide } = useFollowed()

  useEffect(() => {
    if (!pushGuide) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closePushGuide()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pushGuide, closePushGuide])

  if (!pushGuide) return null
  const platform = detectPlatform()
  const blocked = pushGuide === 'blocked'
  const chip = (
    <span className="push-guide__chip" aria-label="ícone de controles do site">
      <Settings2 size={14} aria-hidden="true" />
    </span>
  )

  return (
    <div className={`push-guide push-guide--${platform}`} role="dialog" aria-modal="false" aria-labelledby="push-guide-title">
      <div className="push-guide__veil" onClick={closePushGuide} />
      {platform === 'desktop' && (
        <svg className="push-guide__arrow" viewBox="0 0 120 150" aria-hidden="true">
          <path d="M100 145 C 95 80, 60 40, 18 14" />
          <path d="M8 8 L 34 10 M8 8 L 16 33" />
        </svg>
      )}
      <div className="push-guide__card">
        <button type="button" className="push-guide__close" onClick={closePushGuide} aria-label="Fechar orientação">
          ×
        </button>
        {platform === 'safari' ? (
          <>
            <p id="push-guide-title" className="push-guide__title">
              {blocked ? 'Os avisos estão bloqueados no Safari' : 'Clique em Permitir na janela do Safari'}
            </p>
            <p className="push-guide__step">
              Se não aparecer: menu <strong>Safari → Ajustes → Sites → Notificações</strong> e escolha <strong>Permitir</strong>{' '}
              pra comprar.blendibox.com.br.
            </p>
          </>
        ) : platform === 'mobile' ? (
          <>
            <p id="push-guide-title" className="push-guide__title">
              {blocked ? 'Os avisos estão bloqueados neste navegador' : 'Toque em Permitir no aviso do navegador'}
            </p>
            <p className="push-guide__step">
              {blocked ? 'Pra liberar: toque' : 'Não apareceu? Toque'} no ícone {chip} ao lado do endereço →{' '}
              <strong>Permissões</strong> → ligue <strong>Notificações</strong>.
            </p>
          </>
        ) : (
          <>
            <p id="push-guide-title" className="push-guide__title">
              {blocked ? 'Libere os avisos lá em cima' : 'Clique em Permitir lá em cima'}
            </p>
            <ol className="push-guide__steps">
              {!blocked && (
                <li>
                  Se abrir uma janelinha do navegador, escolha <strong>Permitir</strong>.
                </li>
              )}
              <li>
                {blocked ? 'Clique' : 'Não abriu? Clique'} no ícone {chip} à esquerda do endereço do site.
              </li>
              <li>
                Ligue a chave <strong>Notificações</strong>.
              </li>
            </ol>
          </>
        )}
        <p className="push-guide__auto">Assim que você permitir, a gente liga os avisos sozinho.</p>
      </div>
    </div>
  )
}
