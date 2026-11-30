import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { setupLocale } from './i18n/setup'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('#root não encontrado') // i18n-ignore: antes do idioma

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
