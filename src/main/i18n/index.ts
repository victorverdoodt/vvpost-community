import { AsyncLocalStorage } from 'node:async_hooks'
import { setLocale, setScopedLocale, type Catalog } from '@shared/i18n'
import type { Locale } from '@shared/locale'
import coreEn from '@vvpost/core/i18n-en'
import mainEn from './en'

/** O inglês do motor (@vvpost/core) com o do main por cima. */
const en: Catalog = { ...coreEn, ...mainEn }

/**
 * Idioma do processo main: menus, diálogos de arquivo, avisos e erros que chegam à interface pelo
 * IPC usam o `t()` de src/shared/i18n.ts com o catálogo de ./en.ts e o do motor (packages/core/src/i18n-en.ts). O MCP fica em português
 * (decisão do plano de localização): cada chamada dele roda dentro de `withLocale('pt-BR', …)`.
 */
export { locale, t } from '@shared/i18n'

const context = new AsyncLocalStorage<Locale>()
setScopedLocale(() => context.getStore())
// O catálogo fica carregado mesmo em português: o CLI escolhe o idioma por contexto (withLocale).
setLocale('pt-BR', en)

/** Liga o idioma da interface no main (no início e quando a pessoa troca nas Configurações). */
export function setMainLocale(next: Locale): void {
  setLocale(next, en)
}

/** Roda `fn` (e o que ela esperar) num idioma, sem mexer no da interface. */
export function withLocale<T>(next: Locale, fn: () => T): T {
  return context.run(next, fn)
}
