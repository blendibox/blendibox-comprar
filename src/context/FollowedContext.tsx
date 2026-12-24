import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { fetchProduct } from '../lib/api'
import {
  detectPushStatus,
  disablePush as turnPushOff,
  enablePush as turnPushOn,
  syncPush,
  type PushItem,
  type PushMerge,
  type PushStatus,
} from '../lib/push'
import { useFavorites } from './FavoritesContext'

// Lista "Acompanhando": todo produto aberto entra aqui sozinho (como no app de
// TV, tv-app/src/favorites.js). Tudo fica no próprio aparelho (localStorage):
// nada vai pro servidor.
//
// Regras combinadas com a dona do site (10/12/2026):
// - separada dos Favoritos (que alimentam a lista de presentes e o comparador);
//   produto favoritado sai daqui;
// - lembrete como carrinho abandonado: 1 h, 1, 2, 7, 15 e 30 dias depois da
//   visita ("Estamos acompanhando este produto pra você. Deseja comprar
//   agora?"). "Não" ou fechar NÃO encerra: vem o próximo da sequência;
// - se o preço cair 5% ou mais abaixo do que a pessoa viu, o lembrete vem na
//   hora, mostrando a queda (e de novo a cada nova queda de 5%);
// - encerra ao clicar em "ver na loja" (qualquer link rel="sponsored" do
//   produto) ou remover; abrir o produto de novo põe de volta na lista e
//   recomeça a contagem a partir dessa visita.

export interface FollowedItem {
  merchantSlug: string
  slug: string
  productName: string
  merchantDisplayName: string
  awImageUrl: string
  currency: string
  /** link da loja, pra reconhecer o clique em qualquer parte do site */
  link: string
  /** preço na primeira visita */
  viewedPrice: number
  /** preço na visita mais recente; base pra dizer que baixou */
  seenPrice: number
  /** preço mais recente conferido */
  price: number
  firstSeenAt: number
  lastSeenAt: number
  checkedAt: number
  /** índice em REMINDER_OFFSETS_MS do próximo lembrete da sequência */
  step: number
  /** quando o próximo lembrete fica pendente; null = sequência acabou */
  nextAt: number | null
  /** preço da última queda já lembrada (pra não repetir a mesma queda na hora) */
  dropAlertPrice?: number
}

interface ProductLike {
  merchantSlug: string
  slug: string
  productName: string
  merchantDisplayName: string
  awImageUrl: string
  currency: string
  awDeepLink: string
  searchPrice: number | null
}

interface FollowedContextValue {
  items: FollowedItem[]
  ready: boolean
  /** lembretes pendentes agora, o mais importante primeiro (queda, depois o mais recente) */
  due: FollowedItem[]
  remember: (product: ProductLike) => void
  remove: (merchantSlug: string, slug: string) => void
  clear: () => void
  /** "não" / fechar: passa pro próximo lembrete da sequência */
  snooze: (merchantSlug: string, slug: string) => void
  /** confere os preços agora se a última conferência for mais velha que maxAgeMs */
  refresh: (maxAgeMs: number) => void
  /** notificações no aparelho com o site fechado (ver src/lib/push.ts) */
  pushStatus: PushStatus
  /** já descobriu o pushStatus de verdade (antes disso é sempre 'unsupported') */
  pushChecked: boolean
  /** liga as notificações; chamar direto no clique (pede permissão ao navegador) */
  enablePush: () => Promise<PushStatus>
  disablePush: () => Promise<PushStatus>
  /** orientação com flecha pro "Permitir" do navegador (PushPermissionGuide) */
  pushGuide: PushGuideKind | null
  /** abre a orientação e fica de olho na permissão (liga sozinho quando permitir) */
  openPushGuide: (kind: PushGuideKind) => void
  closePushGuide: () => void
}

function toPushItem(i: FollowedItem): PushItem {
  return {
    k: keyOf(i.merchantSlug, i.slug),
    name: i.productName,
    image: i.awImageUrl,
    link: i.link,
    store: i.merchantDisplayName,
    currency: i.currency,
    seenPrice: i.seenPrice,
    price: i.price,
    lastSeenAt: i.lastSeenAt,
    step: i.step,
    nextAt: i.nextAt,
    dropAlertPrice: i.dropAlertPrice,
    checkedAt: i.checkedAt,
  }
}

// Junta o que o Worker devolveu (lembrete mandado com o site fechado, preço
// conferido, ida à loja pela notificação) com a lista do aparelho. Só mexe na
// mesma visita (lastSeenAt igual); devolve a mesma lista se nada mudou.
function applyMerge(current: FollowedItem[], merge: PushMerge): FollowedItem[] {
  const removed = new Set(merge.removed)
  const byKey = new Map(merge.items.map((m) => [m.k, m]))
  let changed = false
  const next = current.flatMap((i) => {
    const key = keyOf(i.merchantSlug, i.slug)
    if (removed.has(key)) {
      changed = true
      return []
    }
    const m = byKey.get(key)
    if (!m || m.lastSeenAt !== i.lastSeenAt) return [i]
    const dropAlertPrice = m.dropAlertPrice ?? undefined
    if (m.step === i.step && m.nextAt === i.nextAt && m.price === i.price && m.checkedAt === i.checkedAt && dropAlertPrice === i.dropAlertPrice) {
      return [i]
    }
    changed = true
    return [{ ...i, step: m.step, nextAt: m.nextAt, price: m.price, checkedAt: m.checkedAt, dropAlertPrice }]
  })
  return changed ? next : current
}

const ITEMS_KEY = 'compare-ofertas:acompanhando'
const LAST_CHECK_KEY = 'compare-ofertas:acompanhando-conferido'
const MAX_ITEMS = 60
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
export const REMINDER_OFFSETS_MS = [HOUR_MS, DAY_MS, 2 * DAY_MS, 7 * DAY_MS, 15 * DAY_MS, 30 * DAY_MS]
const KEEP_MS = 30 * DAY_MS
/** quem volta depois dos 30 dias ainda vê o último lembrete, até 35 dias */
const LAST_REMINDER_GRACE_MS = 35 * DAY_MS
const CHECK_EVERY_MS = 12 * HOUR_MS
const DROP_RATIO = 0.95
const CHECK_CONCURRENCY = 4
const TICK_MS = 5 * 60 * 1000

const keyOf = (merchantSlug: string, slug: string) => `${merchantSlug}/${slug}`

export const isFollowedDrop = (item: FollowedItem) => item.price <= item.seenPrice * DROP_RATIO

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // localStorage indisponível (modo privado etc): segue sem guardar.
  }
}

function saveDataOn() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  return connection?.saveData === true
}

function stillKept(item: FollowedItem, now: number) {
  const age = now - item.lastSeenAt
  return age < KEEP_MS || (item.nextAt != null && age < LAST_REMINDER_GRACE_MS)
}

/** próximo lembrete da sequência que ainda está no futuro */
export function nextReminder(item: FollowedItem, now: number): { step: number; nextAt: number | null } {
  for (let i = item.step; i < REMINDER_OFFSETS_MS.length; i++) {
    const at = item.lastSeenAt + REMINDER_OFFSETS_MS[i]
    if (at > now) return { step: i, nextAt: at }
  }
  return { step: REMINDER_OFFSETS_MS.length, nextAt: null }
}

/** asking: o navegador está pedindo (ou o pedido virou o sininho da barra); blocked: já bloqueado */
export type PushGuideKind = 'asking' | 'blocked'

const FollowedContext = createContext<FollowedContextValue | null>(null)

export function FollowedProvider({ children }: { children: ReactNode }) {
  const { items: favorites, ready: favoritesReady } = useFavorites()
  // Mesmo padrão do FavoritesContext: começa vazio igual ao HTML do servidor e
  // só lê o localStorage depois de montado (senão a hidratação diverge, #418).
  const [items, setItems] = useState<FollowedItem[]>([])
  const [ready, setReady] = useState(false)
  // Relógio pra um lembrete que vence com a página aberta aparecer sozinho.
  const [now, setNow] = useState(0)
  const checkingRef = useRef(false)
  const itemsRef = useRef<FollowedItem[]>([])
  itemsRef.current = items

  useEffect(() => {
    const at = Date.now()
    const stored = readJson<FollowedItem[]>(ITEMS_KEY, [])
    setItems(Array.isArray(stored) ? stored.filter((i) => typeof i.seenPrice === 'number' && stillKept(i, at)) : [])
    setNow(at)
    setReady(true)
    const timer = window.setInterval(() => setNow(Date.now()), TICK_MS)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (ready) writeJson(ITEMS_KEY, items)
  }, [items, ready])

  // Notificações no aparelho: descobre o estado depois de montar (o servidor
  // não sabe) e, ligadas, manda a lista ao Worker quando ela muda (2 s de
  // folga pra juntar mudanças) e aplica o que ele devolver.
  const [pushStatus, setPushStatus] = useState<PushStatus>('unsupported')
  // Lembretes no site esperam saber se há notificações ligadas e, se houver, a
  // primeira sincronização: senão o lembrete que já chegou como notificação
  // apareceria de novo ao abrir o site.
  const [pushChecked, setPushChecked] = useState(false)
  const [pushSynced, setPushSynced] = useState(false)
  const lastSyncedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!ready) return
    let cancelled = false
    detectPushStatus().then((status) => {
      if (cancelled) return
      setPushStatus(status)
      setPushChecked(true)
    })
    return () => {
      cancelled = true
    }
  }, [ready])

  useEffect(() => {
    if (!ready || pushStatus !== 'on') return
    const payload = items.map(toPushItem)
    const signature = JSON.stringify(payload)
    if (signature === lastSyncedRef.current) return
    const first = lastSyncedRef.current === null
    const timer = window.setTimeout(async () => {
      lastSyncedRef.current = signature
      const merge = await syncPush(payload)
      if (merge) setItems((current) => applyMerge(current, merge))
      else detectPushStatus().then(setPushStatus)
      setPushSynced(true)
    }, first ? 0 : 2000)
    return () => window.clearTimeout(timer)
  }, [items, ready, pushStatus])

  const finishEnable = useCallback(async () => {
    const { status, merge } = await turnPushOn(itemsRef.current.map(toPushItem))
    if (merge) {
      lastSyncedRef.current = null
      setItems((current) => applyMerge(current, merge))
    }
    setPushStatus(status)
    return status
  }, [])

  // "Clique automático": com as mensagens mais discretas do Chrome (e no Edge)
  // o pedido vira um sininho na barra de endereço e a resposta chega DEPOIS que
  // o requestPermission já voltou "default". Então, depois de um pedido sem
  // resposta, fica de olho na permissão por 3 min: virou "Permitir", termina a
  // inscrição sozinho (com permissão dada, inscrever não precisa de clique).
  // Vale também pra quem já estava bloqueado: liga a chave "Notificações" no
  // ícone ao lado do endereço e o site termina sozinho.
  const [pushGuide, setPushGuide] = useState<PushGuideKind | null>(null)
  const watchingRef = useRef(false)
  const watchPermission = useCallback(() => {
    if (watchingRef.current || !navigator.permissions?.query) return
    watchingRef.current = true
    navigator.permissions
      .query({ name: 'notifications' as PermissionName })
      .then((permission) => {
        const stop = () => {
          permission.onchange = null
          window.clearTimeout(timer)
          watchingRef.current = false
        }
        const timer = window.setTimeout(stop, 3 * 60 * 1000)
        permission.onchange = () => {
          // "Redefinir permissão": volta a poder perguntar; o sininho reaparece
          if (permission.state === 'prompt') return setPushStatus('default')
          stop()
          if (permission.state === 'granted') {
            void finishEnable().then((status) => {
              if (status === 'on') setPushGuide(null)
            })
          } else {
            setPushStatus('denied')
            setPushGuide('blocked')
          }
        }
      })
      .catch(() => {
        watchingRef.current = false
      })
  }, [finishEnable])

  const openPushGuide = useCallback(
    (kind: PushGuideKind) => {
      setPushGuide(kind)
      watchPermission()
    },
    [watchPermission]
  )
  const closePushGuide = useCallback(() => setPushGuide(null), [])

  const enablePush = useCallback(async () => {
    // Orientação aberta já no clique: a janela (ou o sininho) do navegador
    // aparece junto. O pedido de permissão em si sai dentro de finishEnable,
    // ainda no mesmo clique.
    setPushGuide('asking')
    const status = await finishEnable()
    if (status === 'on') setPushGuide(null)
    else if (status === 'default') watchPermission()
    else if (status === 'denied') openPushGuide('blocked')
    else setPushGuide(null)
    return status
  }, [finishEnable, watchPermission, openPushGuide])

  const disablePush = useCallback(async () => {
    const status = await turnPushOff()
    lastSyncedRef.current = null
    setPushStatus(status)
    return status
  }, [])

  // Produto que virou favorito sai daqui (passa a valer a regra dos Favoritos).
  useEffect(() => {
    if (!ready || !favoritesReady || favorites.length === 0) return
    const favoriteKeys = new Set(favorites.map((f) => keyOf(f.merchantSlug, f.slug)))
    setItems((current) => {
      const next = current.filter((i) => !favoriteKeys.has(keyOf(i.merchantSlug, i.slug)))
      return next.length === current.length ? current : next
    })
  }, [favorites, favoritesReady, ready])

  const remove = useCallback((merchantSlug: string, slug: string) => {
    const key = keyOf(merchantSlug, slug)
    setItems((current) => current.filter((i) => keyOf(i.merchantSlug, i.slug) !== key))
  }, [])

  // Clique em "ver na loja" em qualquer lugar do site (inclusive no próprio
  // lembrete) encerra o acompanhamento daquele produto. Captura, igual ao
  // usePinterestOutboundClicks: dispara mesmo se algum componente parar o clique.
  useEffect(() => {
    if (!ready) return
    const onClick = (event: MouseEvent) => {
      if (event.type === 'auxclick' && event.button !== 1) return
      const target = event.target
      const anchor = target instanceof Element ? target.closest('a[rel~="sponsored"]') : null
      const href = anchor?.getAttribute('href')
      if (!href) return
      const hit = itemsRef.current.find((i) => i.link === href)
      // Só depois que o navegador seguir o link: este ouvinte roda ANTES disso, e
      // mexer na lista aqui redesenhava o lembrete a tempo de o clique abrir o
      // link do PRÓXIMO produto (achado real, 23/12/2026).
      if (hit) window.setTimeout(() => remove(hit.merchantSlug, hit.slug), 0)
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('auxclick', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('auxclick', onClick, true)
    }
  }, [ready, remove])

  const remember = useCallback(
    (product: ProductLike) => {
      if (!ready || !favoritesReady || product.searchPrice == null || !product.awDeepLink) return
      const key = keyOf(product.merchantSlug, product.slug)
      if (favorites.some((f) => keyOf(f.merchantSlug, f.slug) === key)) return
      const price = product.searchPrice
      const at = Date.now()
      setItems((current) => {
        const existing = current.find((i) => keyOf(i.merchantSlug, i.slug) === key)
        const item: FollowedItem = {
          merchantSlug: product.merchantSlug,
          slug: product.slug,
          productName: product.productName,
          merchantDisplayName: product.merchantDisplayName,
          awImageUrl: product.awImageUrl,
          currency: product.currency,
          link: product.awDeepLink,
          viewedPrice: existing?.viewedPrice ?? price,
          seenPrice: price,
          price,
          firstSeenAt: existing?.firstSeenAt ?? at,
          lastSeenAt: at,
          checkedAt: at,
          // visitou de novo: a sequência de lembretes recomeça desta visita
          step: 0,
          nextAt: at + REMINDER_OFFSETS_MS[0],
        }
        const others = current.filter((i) => keyOf(i.merchantSlug, i.slug) !== key)
        return [item, ...others].slice(0, MAX_ITEMS)
      })
    },
    [ready, favoritesReady, favorites]
  )

  const clear = useCallback(() => setItems([]), [])

  const snooze = useCallback((merchantSlug: string, slug: string) => {
    const key = keyOf(merchantSlug, slug)
    const at = Date.now()
    setItems((current) =>
      current.flatMap((i) => {
        if (keyOf(i.merchantSlug, i.slug) !== key) return [i]
        const next = nextReminder(i, at)
        const updated = { ...i, ...next, dropAlertPrice: isFollowedDrop(i) ? i.price : i.dropAlertPrice }
        // último lembrete (30 dias) já visto: sai da lista
        return next.nextAt == null && at - i.lastSeenAt >= KEEP_MS ? [] : [updated]
      })
    )
  }, [])

  // Confere o preço atual de cada item no JSON do produto (o mesmo que a página
  // usa). No máximo a cada 12 h, em segundo plano, 4 por vez; com "Economia de
  // dados" ligada só confere quando a pessoa abre a página de Favoritos.
  const check = useCallback(async () => {
    if (checkingRef.current) return
    const list = itemsRef.current
    if (list.length === 0) return
    checkingRef.current = true
    writeJson(LAST_CHECK_KEY, Date.now())
    const results = new Map<string, number | null>()
    let cursor = 0
    const worker = async () => {
      while (cursor < list.length) {
        const item = list[cursor++]
        try {
          const product = await fetchProduct(item.merchantSlug, item.slug)
          results.set(keyOf(item.merchantSlug, item.slug), product.searchPrice ?? null)
        } catch (error) {
          // 404: saiu do catálogo, some da lista. Falha de rede: tenta depois.
          if (/HTTP 404/.test(String((error as Error)?.message))) results.set(keyOf(item.merchantSlug, item.slug), null)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CHECK_CONCURRENCY, list.length) }, worker))
    checkingRef.current = false
    const at = Date.now()
    setItems((current) =>
      current.flatMap((i) => {
        const key = keyOf(i.merchantSlug, i.slug)
        if (!results.has(key)) return [i]
        const price = results.get(key)
        if (price == null) return []
        const updated: FollowedItem = { ...i, price, checkedAt: at }
        // Queda nova (5% abaixo do que viu e da última queda já lembrada): o
        // lembrete fica pendente agora, sem mexer no resto da sequência.
        const newDrop =
          isFollowedDrop(updated) && (i.dropAlertPrice == null || price <= i.dropAlertPrice * DROP_RATIO)
        if (newDrop) updated.nextAt = at
        return [updated]
      })
    )
    setNow(at)
  }, [])

  const refresh = useCallback(
    (maxAgeMs: number) => {
      if (!ready) return
      const last = readJson<number>(LAST_CHECK_KEY, 0)
      if (Date.now() - last >= maxAgeMs) void check()
    },
    [ready, check]
  )

  // Conferência em segundo plano, depois que a página carregou e o navegador
  // está ocioso.
  useEffect(() => {
    if (!ready || itemsRef.current.length === 0 || saveDataOn()) return
    const run = () => refresh(CHECK_EVERY_MS)
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
      .requestIdleCallback
    if (idle) {
      const handle = idle(run, { timeout: 10000 })
      return () => (window as Window & { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback?.(handle)
    }
    const timer = window.setTimeout(run, 4000)
    return () => window.clearTimeout(timer)
  }, [ready, refresh])

  const due =
    ready && pushChecked && (pushStatus !== 'on' || pushSynced)
      ? items
        .filter((i) => i.nextAt != null && i.nextAt <= now)
        .sort((a, b) => Number(isFollowedDrop(b)) - Number(isFollowedDrop(a)) || b.lastSeenAt - a.lastSeenAt)
    : []

  return (
    <FollowedContext.Provider
      value={{ items, ready, due, remember, remove, clear, snooze, refresh, pushStatus, pushChecked, enablePush, disablePush, pushGuide, openPushGuide, closePushGuide }}
    >
      {children}
    </FollowedContext.Provider>
  )
}

export function useFollowed() {
  const ctx = useContext(FollowedContext)
  if (!ctx) throw new Error('useFollowed precisa estar dentro de <FollowedProvider>')
  return ctx
}
