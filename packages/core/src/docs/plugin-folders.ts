// Sem import nenhum: o app registra o fornecedor na subida sem carregar a montagem da documentação.

/**
 * As pastas de documentação dos plugins ligados (contributes.docFiles), por id. Os plugins são do app inteiro (não de
 * um workspace), então quem tem o gerenciador de plugins (o app, a CLI, o MCP) registra uma vez de onde elas vêm; quem
 * não registra (os testes do core, um embutidor) só não lê `plugin:<id>/...` (plugin-files.ts).
 */
type FolderProvider = () => Promise<Record<string, string>>

let provider: FolderProvider | null = null

/** Registra de onde vêm as pastas de documentação dos plugins ligados (id → pasta). `null` desliga. */
export function setPluginDocFolders(fn: FolderProvider | null): void {
  provider = fn
}

/** As pastas de documentação dos plugins ligados, por id (vazio sem quem as forneça ou quando a leitura falha). */
export async function pluginDocFolders(): Promise<Record<string, string>> {
  if (!provider) return {}
  return provider().catch(() => ({}))
}
