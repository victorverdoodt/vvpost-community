import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { setupLocale } from './i18n/setup'
import { lockDocumentScroll } from './lib/lock-document-scroll'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('#root não encontrado') // i18n-ignore: antes do idioma
// A janela nunca rola (lib/lock-document-scroll.ts): só os painéis por dentro.
lockDocumentScroll(document, () => [document.scrollingElement as HTMLElement | null, document.documentElement, document.body, root], () => {
  if (window.scrollX || window.scrollY) window.scrollTo(0, 0)
})

// O idioma vem antes do app: os textos montados no topo dos módulos (rótulos dos painéis, mapas de
// status) já saem traduzidos. Em português não há catálogo a carregar.
void setupLocale()
  .then(() => import('./app/App'))
  .then(({ App }) => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>
    )
    // Dois frames garantem que o primeiro layout já foi pintado.
    requestAnimationFrame(() => requestAnimationFrame(() => window.vvpost.reportFirstPaint()))
  })
