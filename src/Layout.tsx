import { Outlet, useLocation, useMatch } from 'react-router-dom'
import { Header } from './components/Header'
import { Footer } from './components/Footer'
import { ComparatorTray } from './components/ComparatorTray'
import { TopBar } from './components/TopBar'
import { SeasonalBanner } from './components/SeasonalBanner'
import { getSeasonalEvent } from './lib/seasonalEvents'
import { useSeasonalTheme } from './lib/useSeasonalTheme'
import { CouponWheelButton } from './components/CouponWheel'
import { ScrollToTop } from './components/ScrollToTop'
import { ComparatorProvider } from './context/ComparatorContext'
import { FavoritesProvider } from './context/FavoritesContext'
import { FollowedProvider } from './context/FollowedContext'
import { FollowedReminder } from './components/FollowedReminder'
import { PushPermissionGuide } from './components/PushPermissionGuide'
import { usePinterestOutboundClicks } from './hooks/usePinterestEvent'

export function Layout() {
  usePinterestOutboundClicks()
  // Nas telas de lista de presentes o FAB da roleta de cupons compete
  // visualmente com o tema (presente) — esconde nessas rotas.
  const { pathname } = useLocation()
  // Esconde o FAB da roleta de cupons nas telas de lista de presentes e no
  // walkthrough (competem com o tema). Na barra fixa de "avise-me quando baixar
  // de preço" o próprio componente esconde o FAB via classe no body enquanto
  // estiver visível (some a barra, o FAB volta) — ver PriceDropWatchForm.
  const onRegistry = pathname.startsWith('/lista') || pathname === '/como-funciona'
  // Página de produto tem seu próprio exit-intent (o cupom real daquela
  // loja, em ProductExitIntentCoupon) — suprime o da roleta sitewide aqui
  // pra não empilhar os dois popups na mesma saída (ver CouponWheel.tsx).
  const onProductPage = Boolean(useMatch(':merchant/:slug'))
  // Halo suave da época no topo do conteúdo (mesma paleta do banner). Só
  // pintura, definido após montar como o banner — não mexe no layout.
  const season = getSeasonalEvent(useSeasonalTheme())

  return (
    <ComparatorProvider>
      <FavoritesProvider>
        <FollowedProvider>
        <ScrollToTop />
        <SeasonalBanner />
        <TopBar />
        <Header />
        <main
          className={
            season
              ? `seasonal-halo seasonal-theme--${season.palette}${season.soft ? ' seasonal-halo--soft' : ''}`
              : undefined
          }
        >
          <Outlet />
        </main>
        <Footer />
        <ComparatorTray />
        {!onRegistry && <CouponWheelButton suppressExitIntent={onProductPage} />}
        {/* na página de Favoritos a lista já aparece inteira */}
        {!pathname.startsWith('/favoritos') && <FollowedReminder />}
        <PushPermissionGuide />
        </FollowedProvider>
      </FavoritesProvider>
    </ComparatorProvider>
  )
}
