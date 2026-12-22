// A proxy de imagem images2.productserve.com (usada por vários lojistas —
// Mizuno, Nike, Centauro etc.) serve o tamanho pedido nos parâmetros w/h da
// própria URL, geralmente 200x200 — pequeno demais pro Google Merchant
// (exige ≥500x500px) e mais baixa resolução do que precisa no site. Trocar
// só esses dois parâmetros pega a mesma imagem em resolução maior, sem
// depender de o lojista ter uma coluna de imagem grande separada no feed.
export function upsizeProductServeImage(url, size = 500) {
  if (!url || !url.includes('images2.productserve.com')) return url
  return url.replace(/([?&]w=)\d+/, `$1${size}`).replace(/([?&]h=)\d+/, `$1${size}`)
}

// Aviso "Foto indisponível" (public/foto-indisponivel.png), usado no lugar de uma
// foto que a proxy não consegue entregar (ver flagUnavailablePhotos). PNG e URL
// completa de propósito: também aparece nos e-mails do Worker, onde SVG e caminho
// relativo não funcionam.
export const UNAVAILABLE_PHOTO_URL = 'https://comprar.blendibox.com.br/foto-indisponivel.png'

// Alguns lojistas da Awin mandam um GIF placeholder (ex:
// images2.productserve.com/noimage.gif) em vez de deixar o campo vazio
// quando não têm foto real do produto — pior que vazio, porque passa
// despercebido nas checagens de "campo ausente". O nosso aviso também NÃO conta
// como foto: fica fora de feed, destaque, JSON-LD, Telegram e vídeo.
const NO_IMAGE_PATTERN = /noimage|foto-indisponivel/i

export function isRealImageUrl(url) {
  return Boolean(url) && !NO_IMAGE_PATTERN.test(url)
}

// Ordem de preferência ao escolher a imagem principal: campos "primários"
// primeiro, depois as alternativas do feed, deixando large_image por último
// (ela existe principalmente pro Google Merchant, mas serve como fallback
// aqui também). Retorna a primeira URL real encontrada, ou null se todas as
// opções forem vazias/placeholder.
const IMAGE_FALLBACK_FIELDS = [
  'awImageUrl',
  'merchantImageUrl',
  'alternateImage',
  'alternateImageTwo',
  'alternateImageThree',
  'alternateImageFour',
  'awThumbUrl',
  'largeImage',
]

// A proxy da Awin embute a URL original do lojista no parâmetro `url`
// (ex.: ?url=ssl%3Awww.dufrio.com.br%2Fmedia%2F...jpg). Quando a proxy quebra
// (redireciona pra noimage.gif) mas o arquivo no lojista continua lá — caso real
// da Dufrio e da Jo Malone, com 100% das fotos "No image available" no site —,
// essa URL original ainda serve. Devolve null se não for uma URL da proxy.
export function productServeOriginUrl(url) {
  if (!url || !url.includes('images2.productserve.com')) return null
  try {
    const raw = new URL(url).searchParams.get('url')
    if (!raw) return null
    return `https://${raw.replace(/^ssl:/, '')}`
  } catch {
    return null
  }
}

// Mesma ordem de fallback, mas retorna a lista inteira de candidatos válidos
// por string (não só o primeiro) — usado quando é preciso testar mais de um
// ao vivo (ver verifyImageUrl) em vez de confiar no primeiro.
export function getRealImageCandidates(product) {
  const candidates = []
  for (const url of IMAGE_FALLBACK_FIELDS.map((field) => product[field]).filter(isRealImageUrl)) {
    // A proxy images2.productserve.com NÃO consegue servir uma origem em GIF: responde
    // 200 e redireciona pra noimage.gif (achado real em 2026-10-30: oBoticário
    // "Estojo Mini Batons Six Mini Lips" — 6 dos 7 produtos do catálogo com origem
    // .gif, 4 do oBoticário e 2 da Eudora, saíam com o placeholder no site, no feed e
    // no Telegram). Nesses casos a URL ORIGINAL do lojista, que serve a foto
    // normalmente, entra no lugar da proxy.
    const replacement = isProxyWithGifOrigin(url) ? productServeOriginUrl(url) : url
    if (replacement && !candidates.includes(replacement)) candidates.push(replacement)
  }
  return candidates
}

function isProxyWithGifOrigin(url) {
  const origin = productServeOriginUrl(url)
  return Boolean(origin) && /\.gif(\?|$)/i.test(origin)
}

// Os candidatos de cima + a URL original embutida em cada URL da proxy, por
// ÚLTIMO (só é tentada se nenhum campo do feed funcionou). Usada só na
// verificação ao vivo dos merchants com verifyImages (fetch-feeds.mjs) — NÃO
// no JSON-LD do prerender, que usa getRealImageCandidates.
// Merchant cujo site devolve 403 pra qualquer requisição automática (curl, o CI
// do GitHub, o proxy images2.productserve.com da Awin — que por isso entrega o
// "No image available"), mas serve a imagem normalmente pro navegador do
// cliente, inclusive a partir do nosso domínio (Jo Malone, testado em
// 13/10/2026). Verificar ao vivo nunca passa, então usa só a URL ORIGINAL, sem
// proxy e sem checagem (flag "originImages" em merchants.config.json).
export function getOriginImageCandidates(product) {
  const origins = []
  for (const url of getRealImageCandidates(product)) {
    const origin = productServeOriginUrl(url) || (url.includes('images2.productserve.com') ? null : url)
    if (origin && isRealImageUrl(origin) && !origins.includes(origin)) origins.push(origin)
  }
  return origins
}

export function getVerifiableImageCandidates(product) {
  const candidates = getRealImageCandidates(product)
  for (const url of [...candidates]) {
    const origin = productServeOriginUrl(url)
    if (origin && !candidates.includes(origin)) candidates.push(origin)
  }
  return candidates
}

export function pickRealImage(product) {
  return getRealImageCandidates(product)[0] ?? null
}

// A checagem por string (isRealImageUrl) não pega todo caso: a proxy
// images2.productserve.com responde HTTP 200 mesmo quando a imagem de
// origem está quebrada — ela redireciona (302) pra /noimage.gif, então a URL
// requisitada continua "normal" na CSV, só o destino final do redirect
// revela o problema. Campos que não passam pela proxy também podem estar
// quebrados (link morto, 404) — mesma checagem serve pros dois casos, só o
// critério de "quebrado" muda (redirect pra noimage.gif vs. status de erro).
// Só dá pra descobrir isso fazendo a requisição de verdade — caro demais pra
// rodar no catálogo inteiro, então é usado só nos merchants marcados com
// "verifyImages" em merchants.config.json.
const VERIFY_TIMEOUT_MS = 6000

async function fetchImageStatus(url, timeoutMs) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), timeoutMs)
  try {
    // Sem User-Agent, alguns CDNs/WAFs jogam a requisição num caminho mais
    // lento (rate limit/challenge) em vez de responder rápido como fazem pra
    // tráfego de navegador de verdade — imita um browser real pra evitar isso.
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      },
    })
    if (!res.ok) return { ok: false, reason: 'http-error' }
    return res.url.includes('noimage.gif') ? { ok: false, reason: 'broken' } : { ok: true, reason: 'real' }
  } catch (err) {
    return { ok: false, reason: err?.name === 'AbortError' ? 'timeout' : 'error' }
  } finally {
    clearTimeout(timeout)
  }
}

// Retorna um motivo (não só true/false) pra dar visibilidade real do que
// aconteceu. Testado contra dados reais (AMOBELEZA): tratar timeout como
// "assume real" mascarava imagem de verdade quebrada — o servidor de origem
// de uma foto quebrada às vezes demora pra responder o redirect em vez de
// falhar rápido, então timeout correlaciona com quebrado, não com sorte de
// rede. Por isso timeout/erro conta como falha (tenta o próximo candidato,
// ou descarta o produto se for o último) — só dá uma segunda chance com o
// dobro do tempo antes de desistir, pra não derrubar um produto bom só por
// uma lentidão pontual da nossa própria conexão.
export async function verifyImageUrl(url, timeoutMs = VERIFY_TIMEOUT_MS) {
  if (!url) return { ok: false, reason: 'empty' }
  const first = await fetchImageStatus(url, timeoutMs)
  if (first.reason !== 'timeout' && first.reason !== 'error') return first
  return fetchImageStatus(url, timeoutMs * 2)
}

const OTHER_PHOTO_FIELDS = [
  'merchantImageUrl',
  'largeImage',
  'alternateImage',
  'alternateImageTwo',
  'alternateImageThree',
  'alternateImageFour',
  'awThumbUrl',
]

// Merchants com "flagBrokenPhotos" (merchants.config.json): diferente de
// verifyImages, o produto NÃO sai do catálogo (a página e o link continuam). Se a
// proxy devolver o "No image available", ele recebe o nosso aviso e
// photoUnavailable=true. Como cada build parte do feed e testa de novo, a foto
// volta sozinha quando a proxy voltar a entregá-la. Caso real, 29/11/2026: o
// Cloudflare da Gigantec passou a desafiar o servidor de imagens da Awin.
//
// Só o redirect pro noimage.gif marca: erro HTTP, timeout ou rede (queda geral da
// proxy, como em 23/11) deixam a foto como está. budgetMs limita o tempo total,
// pra uma proxy lenta não segurar o deploy; o que não deu tempo fica como está.
//
// "storeFallback" ("storePhotoFallback" em merchants.config.json): em vez do aviso,
// a página usa a foto direto da loja. Caso real, 22/12/2026: o Cloudflare da
// Gigantec recusa a proxy da Awin e robôs (403), mas um navegador comum abre o
// arquivo. O produto segue com photoUnavailable=true, porque tudo o que busca a
// foto a partir de um servidor (Google/Pinterest, destaques, resumo, banners)
// continua sem poder usá-la; photoFromStore=true diz que o visitante a vê. Se
// não carregar no navegador, o site troca pelo aviso (src/lib/images.ts).
export async function flagUnavailablePhotos(products, { verify = verifyImageUrl, concurrency = 20, budgetMs = 8 * 60 * 1000, now = Date.now, storeFallback = false } = {}) {
  const startedAt = now()
  const reasons = {}
  let flagged = 0
  let unchecked = 0
  let fromStore = 0
  const kept = [] // proxy entregou daqui, ou não deu tempo de testar

  const markBroken = (product) => {
    product.photoUnavailable = true
    if (storeFallback && isStorePhoto(product.merchantImageUrl)) {
      fromStore++
      product.photoFromStore = true
      product.awImageUrl = product.merchantImageUrl
      for (const field of OTHER_PHOTO_FIELDS) if (product[field] && !isStorePhoto(product[field])) product[field] = ''
      return
    }
    product.awImageUrl = UNAVAILABLE_PHOTO_URL
    for (const field of OTHER_PHOTO_FIELDS) if (product[field]) product[field] = ''
  }

  await mapWithConcurrency(products, concurrency, async (product) => {
    if (now() - startedAt > budgetMs) {
      unchecked++
      kept.push(product)
      return
    }
    const { reason } = await verify(product.awImageUrl)
    reasons[reason] = (reasons[reason] || 0) + 1
    if (reason !== 'broken') {
      if (reason === 'real') kept.push(product)
      return
    }
    flagged++
    markBroken(product)
  })
  // Proxy quase toda bloqueada: o pouco que ela ainda entrega aqui é cópia em
  // cache no servidor do build, e quem visita de outro lugar já vê "No image".
  if (storeFallback && flagged && flagged / (flagged + (reasons.real || 0)) >= 0.9) {
    for (const product of kept) if (isStorePhoto(product.merchantImageUrl)) markBroken(product)
  }
  return { flagged, fromStore, unchecked, reasons, seconds: Math.round((now() - startedAt) / 1000) }
}

// Foto hospedada na própria loja (não é a proxy da Awin nem um "sem foto").
function isStorePhoto(url) {
  return isRealImageUrl(url) && /^https:\/\//i.test(url) && !url.includes('images2.productserve.com')
}

// Roda `fn` sobre `items` com no máximo `limit` chamadas em paralelo — usado
// pra verificação ao vivo de imagens sem abrir milhares de conexões de uma vez.
export async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  async function worker() {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
