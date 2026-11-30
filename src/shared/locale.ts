/**
 * Idiomas da interface. O português é o texto do próprio código (a chave do `t()`); o inglês vem
 * do catálogo em src/renderer/src/i18n/en. Ordem da escolha: a das Configurações, depois
 * VVPOST_LOCALE, depois o idioma do sistema. `pt*` vira pt-BR; qualquer outro idioma vira inglês.
 */
import type { Locale } from '@vvpost/core/i18n'
export type { Locale }
/** O que a pessoa escolheu nas Configurações: um idioma ou seguir o sistema. */
export type LocalePreference = 'system' | Locale

export const LOCALES: readonly Locale[] = ['pt-BR', 'en']
/** Argumento que o main passa ao renderer (webPreferences.additionalArguments) e o preload lê. */
export const LOCALE_ARG = '--vvpost-locale='

/** `pt`, `pt-BR`, `pt_PT` → pt-BR; `en-US`, `es`, `fr`… → en; vazio → null. */
export function localeOf(tag: string | undefined | null): Locale | null {
  const t = tag?.trim().toLowerCase()
  if (!t) return null
  return t === 'pt' || t.startsWith('pt-') || t.startsWith('pt_') ? 'pt-BR' : 'en'
}

export function isLocalePreference(v: unknown): v is LocalePreference {
  return v === 'system' || v === 'pt-BR' || v === 'en'
}

/**
 * O inglês ainda não cobre todos os módulos (a localização entra por etapas): até a última, o
 * idioma do sistema não leva ao inglês, para ninguém abrir o app meio traduzido. Escolher English
 * nas Configurações ou VVPOST_LOCALE=en já mostra o que está pronto.
 */
export const ENGLISH_FROM_SYSTEM = false

/** Resolve o idioma: escolha gravada → variável de ambiente → idiomas do sistema (em ordem) → inglês. */
export function resolveLocale(
  pref: LocalePreference | undefined,
  env: string | undefined,
  system: readonly string[],
  fromSystem = ENGLISH_FROM_SYSTEM
): Locale {
  if (pref && pref !== 'system') return pref
  const fromEnv = localeOf(env)
  if (fromEnv) return fromEnv
  if (!fromSystem) return 'pt-BR'
  return localeOf(system[0]) ?? 'en'
}
