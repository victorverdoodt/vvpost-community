import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import { t } from '../i18n'
import type { Io } from './index'

/**
 * Os extratores de fatos dos plugins ligados (contributes.extractors) registrados para o comando, como as fontes
 * embutidas, e as pastas de documentação deles (contributes.docFiles, `plugin:<id>/...` no extends, no include, no
 * widget, nos modelos e no ruleset) e os tipos de documento (contributes.docTypes, `type:` na página). Devolve o que encerrar no fim (os processos dos plugins que rodaram). Com VVPOST_NO_PLUGINS=1, nada.
 */
let active = false

export async function usePluginExtractors(io: Io): Promise<() => Promise<void>> {
  // O comando já carregou (main registra para os comandos que leem fatos): não abre os processos de novo.
  if (active || io.env['VVPOST_NO_PLUGINS'] === '1' || !io.appDir) return async () => {}
  active = true
  const [{ PluginManager }, { registerPluginExtractors }, { setPluginDocFolders }, { setPluginDocTypes }] = await Promise.all([
    import('@vvpost/core/plugins'),
    import('@vvpost/core/docs/facts/plugin-extractors'),
    import('@vvpost/core/docs/plugin-folders'),
    import('@vvpost/core/docs/doc-types')
  ])
  const manager = new PluginManager(pluginLocations(io.appDir, defaultUserDataDir(io.env)))
  setPluginDocFolders(() => manager.docFolders(), async dir => manager.securitySnapshot(dir))
  setPluginDocTypes(() => manager.docTypes())
  try {
    for (const issue of registerPluginExtractors(await manager.extractors())) io.stderr(`${t('aviso:')} ${issue}\n`)
  } catch (err) {
    io.stderr(`${t('aviso:')} ${t('os extratores dos plugins não carregaram: {message}', { message: (err as Error).message })}\n`)
  }
  return async () => {
    registerPluginExtractors([])
    setPluginDocFolders(null)
    setPluginDocTypes(null)
    active = false
    await manager.shutdown()
  }
}
