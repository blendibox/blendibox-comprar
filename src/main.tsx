import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AppRoutes } from './router'
import { installProxyImageFallback } from './lib/images'
import '@fontsource-variable/inter/wght.css'
import './index.css'
// Layout alternativo para navegadores sem CSS Grid (TVs antigas) — gerado no build
import './legacy.generated.css'

// Se a proxy de imagens da Awin falhar, cai pra imagem original do lojista.
installProxyImageFallback()

const rootEl = document.getElementById('root')!
const app = (
  <StrictMode>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </StrictMode>
)

// Páginas geradas pelo scripts/prerender.mjs já vêm com o HTML e os dados
// iniciais embutidos (window.__INITIAL_DATA__) — nesse caso hidratamos em vez
// de recriar do zero, senão a página piscaria em branco antes do JS rodar.
if (rootEl.hasChildNodes()) {
  hydrateRoot(rootEl, app)
} else {
  createRoot(rootEl).render(app)
}
