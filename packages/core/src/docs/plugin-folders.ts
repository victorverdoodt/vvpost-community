// Sem import nenhum: o app registra o fornecedor na subida sem carregar a montagem da documentação.

/**
 * As pastas de documentação dos plugins ligados (contributes.docFiles), por id. Os plugins são do app inteiro (não de
 * um workspace), então quem tem o gerenciador de plugins (o app, a CLI, o MCP) registra uma vez de onde elas vêm; quem
 * não registra (os testes do core, um embutidor) só não lê `plugin:<id>/...` (plugin-files.ts).
 */
type FolderProvider = () => Promise<Record<string, string>>

type ReportProvider = (dir: string) => Promise<unknown>
let report: ReportProvider | null = null
export const securityReport = async (dir: string) => report?.(dir)
let provider: FolderProvider | null = null

/** Registra de onde vêm as pastas de documentação dos plugins ligados (id → pasta). `null` desliga. */
export function setPluginDocFolders(fn: FolderProvider | null, readReport: ReportProvider | null = null): void {
  report = readReport
  provider = fn
}

/** As pastas de documentação dos plugins ligados, por id (vazio sem quem as forneça ou quando a leitura falha). */
export async function pluginDocFolders(): Promise<Record<string, string>> {
  if (!provider) return {}
  return provider().catch(() => ({}))
}
