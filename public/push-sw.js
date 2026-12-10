// Service worker SÓ das notificações no aparelho (lista "Acompanhando").
// Não intercepta nenhuma requisição (sem 'fetch'): o site continua carregando
// direto da rede, sem cache nosso no meio. O conteúdo vem do Worker
// (worker/push-worker.js): { title, body, image, url, storeUrl, keys, actions }.
const WORKER_URL = 'https://blendibox-newsletter.blendibox.workers.dev'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { title: 'Compare Ofertas', body: event.data ? event.data.text() : '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Compare Ofertas', {
      body: data.body || '',
      icon: '/notification-icon.png',
      badge: '/notification-icon.png',
      image: data.image,
      // uma notificação de lembrete por vez: a nova substitui a anterior
      tag: 'acompanhando',
      renotify: true,
      lang: 'pt-BR',
      actions: Array.isArray(data.actions) ? data.actions.slice(0, 2) : [],
      data: { url: data.url, storeUrl: data.storeUrl, keys: data.keys || [] },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification
  const data = notification.data || {}
  notification.close()
  // "Lembrar em…": o Worker já marcou o próximo lembrete ao mandar este.
  if (event.action === 'later') return

  const goingToStore = event.action === 'store' && data.storeUrl
  const target = goingToStore ? data.storeUrl : data.url || '/'
  event.waitUntil(
    (async () => {
      if (goingToStore && data.keys && data.keys.length) {
        // foi à loja: encerra o acompanhamento desse produto (no site e aqui)
        try {
          const subscription = await self.registration.pushManager.getSubscription()
          if (subscription) {
            await fetch(`${WORKER_URL}/push/clicked`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ endpoint: subscription.endpoint, keys: data.keys }),
            })
          }
        } catch {
          // sem rede: o site tira da lista quando a pessoa clicar na loja de novo
        }
      }
      return self.clients.openWindow(target)
    })()
  )
})

// O navegador trocou a inscrição sozinho (raro): avisa o site na próxima vez
// que ele abrir, que inscreve de novo (ver src/lib/push.ts).
self.addEventListener('pushsubscriptionchange', () => {
  // nada a fazer aqui sem a lista; o site confere a inscrição a cada visita
})
