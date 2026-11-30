import { localeOf } from '@shared/locale'
import { setLocale } from '.'

/**
 * Idioma desta janela: o main resolve (Configurações → VVPOST_LOCALE → sistema) e passa pelo
 * preload. O catálogo inglês é um chunk à parte, então quem usa em português não o carrega.
 */
export async function setupLocale(): Promise<void> {
  const next = localeOf(window.vvpost.locale) ?? 'pt-BR'
  if (next !== 'en') return setLocale(next, null)
  // O motor (@vvpost/core) também fala com a interface: cenários de acesso, erros do corpo...
  const [core, ui] = await Promise.all([import('@vvpost/core/i18n-en'), import('./en')])
  setLocale(next, { ...core.default, ...ui.default })
}
