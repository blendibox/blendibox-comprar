import { useEffect, useRef, useState } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import { usePinterestEvent } from '../hooks/usePinterestEvent'
import { pinterestProductParams } from '../lib/pinterest'
import { Link } from '../components/Link'
import { BadgeCheck, Check, Clock, Heart, MessageCircle, Plus, Ticket } from '../components/Icon'
import { fetchCoupons, fetchMerchants, fetchMeta, fetchProduct } from '../lib/api'
import { priceFreshnessText } from '../lib/priceFreshness'
import { clearInitialData, peekInitialData } from '../lib/initialData'
import { getGalleryImages } from '../lib/images'
import { useBrokenPhotos } from '../hooks/useBrokenPhotos'
import type { CouponEntry, Product, ProductIndexEntry } from '../types/product'
import {
  DiscountBadge,
  LowestPriceBadge,
  OriginalPrice,
  PriceDropBadge,
  ProductCard,
  RatingBadge,
  formatPrice,
} from '../components/ProductCard'
import { CouponCard } from '../components/CouponCard'
import { CouponCodeButton } from '../components/CouponCodeButton'
import { SeasonalTag } from '../components/SeasonalTag'
import { ProductExitIntentCoupon } from '../components/ProductExitIntentCoupon'
import { PriceHistoryChart } from '../components/PriceHistoryChart'
import { PriceTargetForm } from '../components/PriceTargetForm'
import { Carousel } from '../components/Carousel'
import { ShareBar } from '../components/ShareBar'
import { ProductNotFound } from '../components/ProductNotFound'
import { FaqBlock } from '../components/FaqBlock'
import { buildProductFaq } from '../lib/priceInsights'
import { useComparator } from '../context/ComparatorContext'
import { useFavorites } from '../context/FavoritesContext'
import { useFollowed } from '../context/FollowedContext'
import { PushBell } from '../components/PushBell'
import { formatSimpleDateBr, isoDateMs, parseBrDate } from '../lib/date'
import { SITE_URL } from '../config/site'

type LoadState = 'loading' | 'ready' | 'error'

// Cupons ficam num carrossel (não quebra linha), mas ainda vale limitar o
// total exibido — acima disso, o último item vira um link "ver mais" em
// vez de mais um cupom, pra não deixar um carrossel enorme de rolar.
const MAX_COUPONS_SHOWN = 5


export function ProductPage() {
  const { merchant = '', slug = '' } = useParams()
  const path = `/${merchant}/${slug}/`

  const [initialProduct] = useState<Product | null>(() => peekInitialData<Product>(path))
  const [product, setProduct] = useState<Product | null>(initialProduct)
  const [state, setState] = useState<LoadState>(initialProduct ? 'ready' : 'loading')
  // Rastreia pra qual path o initialProduct já foi "consumido" (usado). Assim,
  // se o usuário navegar (client-side) pra outro produto sem desmontar este
  // componente, o efeito abaixo detecta a mudança de path e busca de novo.
  const consumedPathRef = useRef<string | null>(initialProduct ? path : null)
  const [coupons, setCoupons] = useState<CouponEntry[]>([])
  const [similarProducts, setSimilarProducts] = useState<ProductIndexEntry[]>([])
  const [activeImage, setActiveImage] = useState<string | null>(null)
  // Quando o produto não é encontrado, verifica se a LOJA ainda existe entre
  // as parceiras: se existir, a intenção original do visitante era ver algo
  // daquela loja — manda pra página dela em vez do recuperável genérico. Só
  // cai no genérico se a loja também não existir mais.
  const [merchantCheck, setMerchantCheck] = useState<'idle' | 'checking' | 'exists' | 'not-exists'>('idle')

  // Visita à página do produto pra API de Conversões da Pinterest. O id é o
  // mesmo `g:id` do feed do Google Merchant (loja-idDoProduto), que é o catálogo
  // que a Pinterest lê — assim o evento casa com o item do catálogo. Só dispara
  // com o produto de ESTA rota carregado (path igual) pra não mandar o preço
  // do produto anterior numa navegação client-side.
  const productReady = state === 'ready' && product !== null && product.merchantSlug === merchant && product.slug === slug
  usePinterestEvent('page_visit', productReady ? path : null, product ? pinterestProductParams(product) : undefined)

  useEffect(() => {
    clearInitialData(path)
    if (consumedPathRef.current === path) {
      consumedPathRef.current = null
      return
    }
    setState('loading')
    setActiveImage(null)
    setMerchantCheck('idle')
    fetchProduct(merchant, slug)
      .then((data) => {
        setProduct(data)
        setState('ready')
      })
      .catch(() => setState('error'))
  }, [path, merchant, slug])

  useEffect(() => {
    if (state !== 'error') return
    setMerchantCheck('checking')
    fetchMerchants()
      .then((list) => setMerchantCheck(list.some((m) => m.slug === merchant) ? 'exists' : 'not-exists'))
      .catch(() => setMerchantCheck('not-exists'))
  }, [state, merchant])

  useEffect(() => {
    fetchCoupons().then(setCoupons).catch(() => setCoupons([]))
  }, [])

  // Horário da coleta do preço: vem junto no HTML pré-renderizado; numa navegação
  // dentro do site o JSON do produto não traz, então sai do meta.json.
  const [metaCollectedAt, setMetaCollectedAt] = useState<string | null>(null)
  const needsCollectedAt = product !== null && !product.collectedAt
  useEffect(() => {
    if (!needsCollectedAt) return
    fetchMeta()
      .then((meta) => setMetaCollectedAt(meta.generatedAt ?? null))
      .catch(() => setMetaCollectedAt(null))
  }, [needsCollectedAt])

  // product.similar no JSON gravado só tem {slug, merchantSlug} (ver
  // scripts/fetch-feeds.mjs — o snapshot completo duplicado 6x por produto
  // era ~70% do tamanho do JSON individual). No SSR, scripts/prerender.mjs já
  // resolve isso pro produto completo antes de injetar no HTML/hidratação
  // (initialData) — por isso `similarFromData` é calculado direto no corpo
  // do componente (não num useEffect: efeito não roda no SSR, então o HTML
  // do servidor saía sem a seção e a hidratação no cliente batia diferente
  // do que o servidor mandou). Só entra num fetch (via useEffect mesmo, aí
  // sim sem risco de descompasso porque é client-only) quando o dado que
  // chegou aqui é mesmo só o stub — o caso de navegar client-side pra outro
  // produto sem passar pelo SSR daquela página específica.
  const similarFromData = product ? (product.similar as unknown as Partial<ProductIndexEntry>[]) : []
  const similarAlreadyEnriched = similarFromData.length > 0 && similarFromData.every((s) => typeof s.productName === 'string')

  useEffect(() => {
    if (!product || product.similar.length === 0 || similarAlreadyEnriched) {
      setSimilarProducts([])
      return
    }
    let cancelled = false
    Promise.allSettled(product.similar.map((s) => fetchProduct(s.merchantSlug, s.slug))).then((results) => {
      if (cancelled) return
      setSimilarProducts(
        results.filter((r): r is PromiseFulfilledResult<Product> => r.status === 'fulfilled').map((r) => r.value)
      )
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product])

  const resolvedSimilar = similarAlreadyEnriched ? (similarFromData as ProductIndexEntry[]) : similarProducts

  const { isSelected, toggle, isFull } = useComparator()
  const { isFavorite, toggle: toggleFavorite } = useFavorites()
  // Lista "Acompanhando" (ver FollowedContext): abrir o produto já guarda, com o
  // preço visto agora. O próprio contexto ignora favorito, produto sem preço e
  // o que a pessoa já levou pra loja ou removeu.
  const { remember: rememberFollowed } = useFollowed()
  useEffect(() => {
    if (productReady && product) rememberFollowed(product)
  }, [productReady, product, rememberFollowed])
  // Fotos adicionais que não abrem pra este visitante saem da galeria. A primeira
  // (principal) nunca é escondida.
  const brokenPhotos = useBrokenPhotos(product ? getGalleryImages(product).slice(1) : [])

  if (state === 'loading') return <p className="status">Carregando produto...</p>
  if (state === 'error' || !product) {
    if (merchantCheck === 'exists') return <Navigate to={`/${merchant}/`} replace />
    if (merchantCheck !== 'not-exists') return <p className="status">Carregando...</p>
    return <ProductNotFound />
  }

  const isWhatsappReseller = product.awDeepLink?.startsWith('https://wa.me/')
  const hasPrice = product.searchPrice != null
  const selected = isSelected(product.merchantSlug, product.slug)
  const favorited = isFavorite(product.merchantSlug, product.slug)
  const galleryImages = getGalleryImages(product).filter((url, index) => index === 0 || !brokenPhotos.has(url))
  const mainImage = (activeImage && galleryImages.includes(activeImage) ? activeImage : galleryImages[0]) || product.awImageUrl
  // Menor preço nos últimos 90 dias (janela padrão de referência pra "menor
  // preço" no e-commerce brasileiro) — texto visível e renderizado no
  // servidor (sem depender do useEffect/"agora" do gráfico), pra ter
  // conteúdo indexável de verdade sobre o histórico, não só o gráfico SVG
  // (que só aparece depois de hidratar no cliente).
  //
  // A âncora de "hoje" nunca é Date.now()/new Date() — cliente e servidor
  // sempre concordam nesse valor porque vem do próprio prop, evitando o erro
  // de hidratação #418 já visto antes neste projeto quando o cálculo
  // dependia do relógio de quem renderiza. product.lastUpdated seria o dado
  // ideal, mas vem vazio em parte do feed (ex: LG) — por isso usa o mais
  // recente entre ele e a última data do próprio priceHistory (gravado por
  // scripts/update-price-history.mjs, que sempre existe aqui) como fallback.
  const lowestPricePoint = (() => {
    if (!product.priceHistory?.length) return null
    const historyLastIso = product.priceHistory[product.priceHistory.length - 1].date
    const lastUpdatedIso = product.lastUpdated?.slice(0, 10)
    const todayIso = lastUpdatedIso && lastUpdatedIso > historyLastIso ? lastUpdatedIso : historyLastIso
    const windowStart = isoDateMs(todayIso) - 90 * 24 * 60 * 60 * 1000
    const candidates = product.priceHistory.filter((p) => isoDateMs(p.date) >= windowStart)
    // O preço vigente conta como válido "hoje" mesmo sem registro novo no
    // histórico (só gravamos quando o preço MUDA) — sem isso, um produto
    // parado há meses no mesmo preço ficaria de fora da comparação.
    if (product.searchPrice != null) candidates.push({ date: todayIso, price: product.searchPrice })
    return { ...candidates.reduce((min, p) => (p.price < min.price ? p : min)), todayIso }
  })()

  const now = new Date()
  const merchantCoupons = coupons.filter((c) => {
    if (c.merchantSlug !== product.merchantSlug) return false
    const ends = parseBrDate(c.ends)
    return !ends || ends >= now
  })
  const hasMoreCoupons = merchantCoupons.length > MAX_COUPONS_SHOWN
  const visibleCoupons = hasMoreCoupons
    ? merchantCoupons.slice(0, MAX_COUPONS_SHOWN - 1)
    : merchantCoupons.slice(0, MAX_COUPONS_SHOWN)
  // O cupom em destaque (perto do CTA e no popup de exit-intent) prioriza um
  // com código de verdade pra copiar — sem isso, cai no primeiro cupom válido
  // mesmo sem código (ainda vale mostrar a promoção, só não tem o que copiar).
  const highlightCoupon = merchantCoupons.find((c) => c.isVoucher && c.code) ?? merchantCoupons[0] ?? null

  return (
    <div className="page product-page">
      <nav className="breadcrumbs">
        <Link to="/">Início</Link>
        {' › '}
        <Link to={`/${product.vertical}/`}>{product.vertical}</Link>
        {' › '}
        <Link to={`/${product.merchantSlug}/`}>{product.merchantDisplayName}</Link>
      </nav>

      <div className="product-detail">
        <div className="product-detail__gallery">
          <div className="product-detail__image-wrap">
            <a href={product.awDeepLink} target="_blank" rel="noopener noreferrer sponsored">
              <img
                className="product-detail__image"
                src={mainImage}
                alt={product.productName}
                // React 18 só reconhece fetchPriority em camelCase a partir do
                // 19 — minúsculo é o jeito que o próprio React recomenda pra
                // ele passar direto como atributo customizado do DOM.
                // @ts-expect-error -- ver comentário acima
                fetchpriority="high"
              />
            </a>
            {/* Selo da loja e favoritar/comparar dividem uma faixa flex sobre a foto:
                cada um absoluto se sobrepunha com nome de loja comprido ou letra grande. */}
            <div className="product-detail__image-top">
              <span className="product-detail__merchant-badge">
                <BadgeCheck size={15} className="product-detail__merchant-badge-check" aria-hidden="true" />
                {product.merchantDisplayName}
              </span>
              <div className="product-detail__image-actions">
                <button
                  type="button"
                  className={`product-detail__favorite-icon${favorited ? ' product-detail__favorite-icon--active' : ''}`}
                  aria-label={favorited ? `Remover ${product.productName} dos favoritos` : `Favoritar ${product.productName}`}
                  aria-pressed={favorited}
                  onClick={() =>
                    toggleFavorite({
                      merchantSlug: product.merchantSlug,
                      slug: product.slug,
                      productName: product.productName,
                      merchantDisplayName: product.merchantDisplayName,
                      awImageUrl: product.awImageUrl,
                      searchPrice: product.searchPrice,
                      currency: product.currency,
                    })
                  }
                >
                  <Heart size={20} fill={favorited ? 'currentColor' : 'none'} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className={`product-detail__compare-icon${selected ? ' product-detail__compare-icon--active' : ''}`}
                  disabled={!selected && isFull}
                  onClick={() =>
                    toggle({
                      merchantSlug: product.merchantSlug,
                      slug: product.slug,
                      productName: product.productName,
                      merchantDisplayName: product.merchantDisplayName,
                      awImageUrl: product.awImageUrl,
                      searchPrice: product.searchPrice,
                      currency: product.currency,
                    })
                  }
                >
                  {selected ? (
                    <>
                      <Check size={16} strokeWidth={2.5} aria-hidden="true" /> Comparando
                    </>
                  ) : (
                    <>
                      <Plus size={16} strokeWidth={2.5} aria-hidden="true" /> Comparar
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
          {galleryImages.length > 1 && (
            <div className="product-detail__thumbs">
              {galleryImages.map((url) => (
                <button
                  key={url}
                  type="button"
                  className={`product-detail__thumb${url === mainImage ? ' product-detail__thumb--active' : ''}`}
                  onClick={() => setActiveImage(url)}
                  aria-label={`Ver esta imagem de ${product.productName}`}
                  aria-pressed={url === mainImage}
                >
                  <img src={url} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="product-detail__body">
          <div className="product-card__merchant-row">
            <span className="product-card__merchant">{product.merchantDisplayName}</span>
            <RatingBadge rating={product.rating ?? product.averageRating} />
          </div>
          <h1>
            <a
              href={product.awDeepLink}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="product-detail__title-link"
            >
              {product.productName}
            </a>
          </h1>
          <SeasonalTag eligible={product.priceDropVerified === true || highlightCoupon != null} vertical={product.vertical} />
          {/* sem preço (ex.: livros do catálogo manual) não há valor nem data pra mostrar:
              o botão abaixo vira "Ver preço na <loja>" */}
          {(hasPrice || merchantCoupons.length > 0) && (
            <div className="product-detail__price">
              {hasPrice && (
                <>
                  <OriginalPrice storePrice={product.storePrice} searchPrice={product.searchPrice} currency={product.currency} />
                  {formatPrice(product.searchPrice, product.currency)}
                  <DiscountBadge
                    storePrice={product.storePrice}
                    searchPrice={product.searchPrice}
                    discountPercentage={product.discountPercentage}
                  />
                  <PriceDropBadge priceDropPercent={product.priceDropPercent} href={product.awDeepLink} />
                  {product.priceDropVerified === true && <LowestPriceBadge days={product.lowestPriceDays} />}
                </>
              )}
              {merchantCoupons.length > 0 && (
                <Link to={`/cupons/${product.merchantSlug}`} className="product-detail__coupon-badge">
                  <Ticket size={14} aria-hidden="true" /> Cupom {product.merchantDisplayName}
                </Link>
              )}
            </div>
          )}
          {hasPrice && (
            <div className="freshness-badge">
              <Clock size={14} strokeWidth={2.5} aria-hidden="true" />
              <span>{priceFreshnessText(product, product.collectedAt ?? metaCollectedAt)}</span>
            </div>
          )}
          {highlightCoupon && (
            <div className="product-detail__coupon-highlight">
              <Ticket size={18} aria-hidden="true" />
              <div className="product-detail__coupon-highlight-body">
                <strong>{highlightCoupon.title}</strong>
                {highlightCoupon.code && <CouponCodeButton code={highlightCoupon.code} />}
              </div>
            </div>
          )}
          <div className="product-detail__actions">
            <a
              className="cta-button"
              href={product.awDeepLink}
              target="_blank"
              rel="noopener noreferrer sponsored"
            >
              {isWhatsappReseller ? 'Comprar pelo WhatsApp' : hasPrice ? 'Ver produto na ' : 'Ver preço na '}
              {!isWhatsappReseller && product.merchantDisplayName}
            </a>
          </div>
          {/* lembretes da lista "Acompanhando" com o site fechado (Web Push); some onde não funciona */}
          {hasPrice && <PushBell />}
          {isWhatsappReseller && (
            <p className="reseller-notice">
              <MessageCircle size={15} aria-hidden="true" />
              {' A compra é feita direto com uma representante de vendas autorizada '}
              {product.merchantDisplayName}
              {', via WhatsApp. Ao clicar em "Comprar", vai abrir uma conversa já com esse produto e o valor '}
              {'preenchidos — é só confirmar o pedido por lá.'}
            </p>
          )}
          <ShareBar
            url={`${SITE_URL}/${product.merchantSlug}/${product.slug}/`}
            title={`${product.productName}${hasPrice ? ` por ${formatPrice(product.searchPrice, product.currency)}` : ''} na ${product.merchantDisplayName}`}
          />

          {product.priceHistory && product.priceHistory.length > 1 && (
            <PriceHistoryChart
              points={product.priceHistory}
              currency={product.currency}
              currentPrice={product.searchPrice}
              habitualPrice={product.previousPrice}
              dropPercent={product.priceDropPercent}
              referenceDate={lowestPricePoint?.todayIso}
            />
          )}
          {lowestPricePoint && (
            <p className="product-detail__lowest-price">
              Menor preço nos últimos 90 dias: <strong>{formatPrice(lowestPricePoint.price, product.currency)}</strong>{' '}
              {lowestPricePoint.date === lowestPricePoint.todayIso
                ? '(preço atual)'
                : `em ${formatSimpleDateBr(lowestPricePoint.date)}`}
            </p>
          )}
          <PriceTargetForm
            product={{
              merchantSlug: product.merchantSlug,
              slug: product.slug,
              productName: product.productName,
              merchantDisplayName: product.merchantDisplayName,
              awImageUrl: product.awImageUrl,
              searchPrice: product.searchPrice,
              currency: product.currency,
            }}
          />

          {product.description && (
            <div className="product-detail__description">
              <h2>Descrição do fabricante</h2>
              <p>{`“${product.description}”`}</p>
            </div>
          )}
        </div>
      </div>

      {/* FAQ gerado do histórico de preço — só em produto com queda (ver
          buildProductFaq); o mesmo texto vai no JSON-LD FAQPage do prerender. */}
      <FaqBlock title="Perguntas frequentes sobre o preço" items={buildProductFaq(product)} />

      {product.crossChannel && (
        <section className="cross-channel-section">
          <h2>Esse mesmo produto em outro canal</h2>
          <Link
            className="cross-channel-card"
            to={`/${product.crossChannel.merchantSlug}/${product.crossChannel.slug}/`}
          >
            <img
              className="cross-channel-card__image"
              src={product.crossChannel.awImageUrl}
              alt={product.crossChannel.productName}
              loading="lazy"
            />
            <div className="cross-channel-card__body">
              <span className="product-card__merchant">{product.crossChannel.merchantDisplayName}</span>
              <h3 className="product-card__name">{product.crossChannel.productName}</h3>
              <div className="product-card__prices">
                <span className="product-card__price">
                  {formatPrice(product.crossChannel.searchPrice, product.crossChannel.currency)}
                </span>
                {product.crossChannel.searchPrice != null &&
                  product.searchPrice != null &&
                  product.crossChannel.searchPrice < product.searchPrice && (
                    <span className="cross-channel-card__cheaper">
                      <Check size={13} strokeWidth={2.5} aria-hidden="true" /> Mais barato
                    </span>
                  )}
              </div>
            </div>
          </Link>
        </section>
      )}

      {resolvedSimilar.length > 0 && (
        <section className="similar-section">
          <h2>Produtos similares</h2>
          <Carousel>
            {resolvedSimilar.map((s) => (
              <ProductCard key={`${s.merchantSlug}-${s.slug}`} product={s} />
            ))}
          </Carousel>
        </section>
      )}

      {merchantCoupons.length > 0 && (
        <section className="product-coupons-section">
          <h2>Cupons {product.merchantDisplayName}</h2>
          <Carousel>
            {visibleCoupons.map((coupon) => (
              <CouponCard key={coupon.id} coupon={coupon} />
            ))}
            {hasMoreCoupons && (
              <Link to={`/cupons?loja=${product.merchantSlug}`} className="coupon-card coupon-card--more">
                <span className="coupon-card__more-count">{`+${merchantCoupons.length - visibleCoupons.length}`}</span>
                <span>Ver mais cupons {product.merchantDisplayName}</span>
              </Link>
            )}
          </Carousel>
        </section>
      )}

      {highlightCoupon && (
        <ProductExitIntentCoupon
          coupon={highlightCoupon}
          merchantDisplayName={product.merchantDisplayName}
          dealHref={product.awDeepLink}
        />
      )}
    </div>
  )
}
