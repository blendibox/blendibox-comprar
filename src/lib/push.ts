// Notificações no aparelho (Web Push) da lista "Acompanhando".
//
// O pedido de permissão do navegador só acontece aqui, em enablePush(), e
// enablePush só é chamado num clique da pessoa (sininho da página do produto
// ou o lembrete). Quem aceita passa a mandar uma cópia da lista pro Worker
// (worker/push-worker.js), que lembra com o site fechado.
//
// No iPhone/iPad (iOS 16.4+) o Web Push só existe com o site instalado na Tela
// de Início como app: por isso public/manifest.webmanifest (display:
// standalone) e o apple-touch-icon no index.html. Fora disso, pushSupported()
// dá falso e o site mostra a dica de instalar.
import { VAPID_PUBLIC_KEY } from '../config/push'
import { NEWSLETTER_WORKER_URL } from '../config/newsletter'

/**
 * unsupported: navegador sem Web Push (ex.: iPhone sem o site na tela de início)
 * default:     nunca perguntamos
 * denied:      a pessoa bloqueou no navegador (só ela desfaz, nas configurações)
 * on:          inscrito
 * off:         permitido, mas desligado no site
 */
export type PushStatus = 'unsupported' | 'default' | 'denied' | 'on' | 'off'

export interface PushItem {
  k: string
  name: string
  image: string
  link: string
  store: string
  currency: string
  seenPrice: number
  price: number
  lastSeenAt: number
  step: number
  nextAt: number | null
  dropAlertPrice?: number
  checkedAt: number
}

export interface PushMerge {
  items: { k: string; lastSeenAt: number; step: number; nextAt: number | null; price: number; checkedAt: number; dropAlertPrice?: number | null }[]
  removed: string[]
}

// Orientação quando o pedido não vira "Permitir". Com as "mensagens mais
// discretas" (o Chrome liga sozinho pra quem costuma recusar notificações; no
// Edge vem ligado) não abre janela: aparece só um sininho riscado na barra de
// endereço. Ignorado ou fechado, volta como "default"; depois de alguns pedidos
// sem resposta o navegador bloqueia o site ("denied") e só a pessoa desfaz.
export const PUSH_HELP = {
  dismissed:
    'Falta o "Permitir": se apareceu só um sininho na barra de endereço, clique nele e escolha Permitir. A gente liga os avisos sozinho em seguida.',
  denied:
    'Os avisos estão bloqueados neste navegador. Pra liberar: clique no ícone à esquerda do endereço do site → Notificações → Permitir, e recarregue a página.',
  failed: 'Não deu pra ligar os avisos agora. Tente de novo em instantes.',
}

const SW_URL = '/push-sw.js'
const ON_KEY = 'compare-ofertas:avisos-aparelho'

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window &&
    window.isSecureContext
  )
}

function keyBytes(base64Url: string) {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((base64Url.length + 3) % 4)
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration('/')
  return registration ? registration.pushManager.getSubscription() : null
}

export async function detectPushStatus(): Promise<PushStatus> {
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission === 'default') return 'default'
  try {
    const subscription = await currentSubscription()
    return subscription && localStorage.getItem(ON_KEY) === '1' ? 'on' : 'off'
  } catch {
    return 'off'
  }
}

async function post<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const res = await fetch(`${NEWSLETTER_WORKER_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    })
    if (res.status === 404 && path === '/push/sync') localStorage.removeItem(ON_KEY)
    return res.ok ? ((await res.json()) as T) : null
  } catch {
    return null
  }
}

/** Liga os avisos. Precisa ser chamado direto no clique (o Safari exige). */
export async function enablePush(items: PushItem[]): Promise<{ status: PushStatus; merge: PushMerge | null }> {
  if (!pushSupported()) return { status: 'unsupported', merge: null }
  // Primeiro o pedido de permissão, ainda dentro do clique; o resto pode esperar.
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (permission === 'denied') return { status: 'denied', merge: null }
  if (permission !== 'granted') return { status: 'default', merge: null }
  try {
    const registration = await navigator.serviceWorker.register(SW_URL, { scope: '/' })
    await navigator.serviceWorker.ready
    const subscription =
      (await registration.pushManager.getSubscription()) ??
      (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }))
    const merge = await post<PushMerge>('/push/subscribe', { subscription: subscription.toJSON(), items })
    if (!merge) return { status: 'off', merge: null }
    localStorage.setItem(ON_KEY, '1')
    return { status: 'on', merge }
  } catch {
    return { status: 'off', merge: null }
  }
}

export async function disablePush(): Promise<PushStatus> {
  localStorage.removeItem(ON_KEY)
  try {
    const subscription = await currentSubscription()
    if (subscription) {
      await post('/push/unsubscribe', { endpoint: subscription.endpoint })
      await subscription.unsubscribe()
    }
  } catch {
    // sem rede: o Worker apaga sozinho quando o serviço de push recusar
  }
  return detectPushStatus()
}

/** Manda a lista atual; devolve o que o Worker já fez (lembretes enviados, idas à loja). */
export async function syncPush(items: PushItem[]): Promise<PushMerge | null> {
  try {
    const subscription = await currentSubscription()
    if (!subscription) return null
    return post<PushMerge>('/push/sync', { endpoint: subscription.endpoint, items })
  } catch {
    return null
  }
}
