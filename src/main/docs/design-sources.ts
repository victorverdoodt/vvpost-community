import { join } from 'node:path'
import type { DesignSources } from '@vvpost/core/docs'
import type { PluginManager } from '@vvpost/core/plugins/manager'

/**
 * De onde o design do documento lê além do workspace: as pastas de documentação dos plugins ligados
 * (contributes.docFiles, `plugin:<id>/...`) e os renderers de figura (contributes.renderers, `figuras:` no cabeçalho),
 * com o cache das figuras em <dados do app>/figuras. O mesmo no app e na CLI.
 */
export async function designSources(manager: PluginManager, workspaceDir: string, userData: string): Promise<DesignSources> {
  const [plugins, renderers] = await Promise.all([manager.docFolders().catch(() => ({})), manager.renderers().catch(() => [])])
  return {
    plugins,
    figures: {
      versions: Object.fromEntries(renderers.map((r) => [r.name, r.version])),
      render: (name, request) => manager.invokeRenderer(name, request, workspaceDir),
      cacheDir: join(userData, 'figuras')
    }
  }
}
