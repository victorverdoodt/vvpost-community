/* Arquivo gerado por scripts/generate-types.mjs. Não edite à mão: altere o schema e rode npm run generate. */

/**
 * O índice publicado de uma fonte do catálogo de plugins (index.json), gerado das entradas plugins/<id>.json do repositório do índice e assinado pela curadoria (index.sig.json).
 */
export interface PluginIndex {
  $schema?: string
  /**
   * 2: índice de fontes Git. O 1 é o vvpost-registry.json de pacotes prontos.
   */
  version: 2
  name: string
  /**
   * Instante da publicação (ISO 8601).
   */
  generatedAt: string
  /**
   * Commit do repositório do índice que gerou este arquivo.
   */
  commit?: string
  plugins: import('./plugin-index-entry').PluginIndexEntry[]
  /**
   * Versões revogadas por segurança: o app desliga a versão instalada e mostra o motivo.
   */
  revoked?: PluginIndexRevocation[]
}
export interface PluginIndexRevocation {
  id: string
  /**
   * A versão, ou * para todas.
   */
  version: string
  reason: string
  date?: string
}
