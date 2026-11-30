import { localeOf } from '@shared/locale'
import { setLocale } from '.'

/**
 * Idioma desta janela: o main resolve (Configurações → VVPOST_LOCALE → sistema) e passa pelo
 * preload. O catálogo inglês é um chunk à parte, então quem usa em português não o carrega.
 */
export async function setupLocale(): Promise<void> {
  const next = localeOf(window.vvpost.locale) ?? 'pt-BR'
  setLocale(next, next === 'en' ? (await import('./en')).default : null)
}
