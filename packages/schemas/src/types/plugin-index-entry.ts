/* Arquivo gerado por scripts/generate-types.mjs. Não edite à mão: altere o schema e rode npm run generate. */

/**
 * Um plugin num índice do catálogo de plugins (plugins/<id>.json no repositório do índice). Cada versão aponta para um commit do repositório do autor; o VVPost clona esse commit, monta o plugin pela receita do manifesto e só instala se o pacote gerado tiver o artifactSha256 da versão.
 */
export interface PluginIndexEntry {
  /**
   * URL do schema, usada por editores para autocomplete.
   */
  $schema?: string
  /**
   * O id do manifesto do plugin.
   */
  id: string
  name: string
  /**
   * Uma linha para o cartão do catálogo.
   */
  summary: string
  author: PluginIndexAuthor
  /**
   * Repositório Git do plugin, por HTTPS (um índice privado também aceita git@host:dono/repo.git). file:// só vale num índice em pasta, para desenvolvimento.
   */
  repository: string
  homepage?: string
  /**
   * Identificador SPDX (Apache-2.0, MIT...) ou o nome da licença.
   */
  license: string
  /**
   * @maxItems 5
   */
  categories?:
    | []
    | ['protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro']
    | [
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro'
      ]
    | [
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro'
      ]
    | [
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro'
      ]
    | [
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro',
        'protocolo' | 'no' | 'documentacao' | 'diagramas' | 'banco-de-dados' | 'outro'
      ]
  /**
   * Chave pública Ed25519 do autor (base64, de vvpost plugin keygen). Com ela, toda versão precisa estar assinada por essa chave.
   */
  publicKey?: string
  /**
   * Chave pública ML-DSA-65 do autor (base64, 1952 bytes, de vvpost plugin keygen), ao lado da publicKey. Com ela, toda versão precisa trazer também a assinatura pós-quântica dessa chave.
   */
  publicKeyPq?: string
  /**
   * O repositório foi arquivado ou o autor deixou o plugin: sai da busca padrão, mas continua instalável.
   */
  unmaintained?: boolean
  /**
   * @minItems 1
   */
  versions: [PluginIndexVersion, ...PluginIndexVersion[]]
}
export interface PluginIndexAuthor {
  name: string
  /**
   * Login do GitHub.
   */
  github?: string
  url?: string
}
export interface PluginIndexVersion {
  version: string
  /**
   * Rótulo da versão no repositório. Quem manda é o commit.
   */
  tag?: string
  /**
   * SHA-1 completo do commit do repositório do autor.
   */
  commit: string
  /**
   * Pasta do plugin dentro do repositório (monorepo). Padrão: a raiz.
   */
  path?: string
  /**
   * A receita de montagem, cópia da que o manifesto declara (ou da padrão).
   */
  build?: 'none' | 'npm' | 'bundle'
  apiVersion: number
  /**
   * engines.vvpost do manifesto.
   */
  vvpost?: string
  /**
   * SHA-256 do pacote canônico que a montagem gera (vvpost plugin build).
   */
  artifactSha256: string
  permissions?: import('./plugin').PluginPermissions
  contributes?: PluginIndexContributes
  /**
   * Motivo da retirada: a versão some para instalações novas, quem tem continua usando.
   */
  yanked?: string
  /**
   * Login de quem aprovou a versão.
   */
  approvedBy?: string
  approvedAt?: string
}
/**
 * Resumo do que a versão contribui, para a busca e para comparar versões.
 */
export interface PluginIndexContributes {
  nodes?: string[]
  adapters?: string[]
  exporters?: string[]
  publishers?: string[]
  extractors?: string[]
  iconPacks?: string[]
  pages?: string[]
}
