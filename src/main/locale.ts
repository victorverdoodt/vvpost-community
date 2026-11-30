import { readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app } from 'electron'
import { isLocalePreference, resolveLocale, type Locale, type LocalePreference } from '@shared/locale'

/**
 * Idioma da interface (plano de localização no vvpost-enterprise). A escolha das Configurações fica
 * em userData/ui-settings.json, fora do workspace (cada pessoa no seu idioma, no mesmo projeto).
 * Ordem: escolha gravada → VVPOST_LOCALE → idiomas do sistema.
 */
const file = () => join(app.getPath('userData'), 'ui-settings.json')

export function readLocalePreference(): LocalePreference {
  try {
    const v = (JSON.parse(readFileSync(file(), 'utf8')) as { locale?: unknown }).locale
    return isLocalePreference(v) ? v : 'system'
  } catch {
    return 'system'
  }
}

export async function writeLocalePreference(pref: LocalePreference): Promise<void> {
  const tmp = `${file()}.tmp`
  await writeFile(tmp, `${JSON.stringify({ locale: pref }, null, 2)}\n`)
  await rename(tmp, file())
}

/** O idioma da janela que vai abrir; depois do app.whenReady (idiomas do sistema). */
export function currentLocale(): Locale {
  return resolveLocale(readLocalePreference(), process.env['VVPOST_LOCALE'], app.getPreferredSystemLanguages())
}
