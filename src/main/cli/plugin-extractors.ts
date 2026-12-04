import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import { t } from '../i18n'
import type { Io } from './index'

/**
 * Os extratores de fatos dos plugins ligados (contributes.extractors) registrados para o comando, como as fontes
 * embutidas. Devolve o que encerrar no fim (os processos dos plugins que rodaram). Com VVPOST_NO_PLUGINS=1, nada.
 */
export async function usePluginExtractors(io: Io): Promise<() => Promise<void>> {
  if (io.env['VVPOST_NO_PLUGINS'] === '1' || !io.appDir) return async () => {}
  const [{ PluginManager }, { registerPluginExtractors }] = await Promise.all([import('@vvpost/core/plugins'), import('@vvpost/core/docs/facts/plugin-extractors')])
  const manager = new PluginManager(pluginLocations(io.appDir, defaultUserDataDir(io.env)))
  try {
    for (const issue of registerPluginExtractors(await manager.extractors())) io.stderr(`${t('aviso:')} ${issue}\n`)
  } catch (err) {
    io.stderr(`${t('aviso:')} ${t('os extratores dos plugins não carregaram: {message}', { message: (err as Error).message })}\n`)
  }
  return async () => {
    registerPluginExtractors([])
    await manager.shutdown()
  }
}
