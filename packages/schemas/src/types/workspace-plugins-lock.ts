/* Arquivo gerado por scripts/generate-types.mjs. Não edite à mão: altere o schema e rode npm run generate. */

/**
 * vvpost.plugins.lock.json, ao lado do vvpost.plugins.json: o que a equipe testou, gerado por vvpost plugin lock. Para cada plugin, a versão exata e, quando veio do catálogo, a fonte, o repositório, o commit montado e o SHA-256 do pacote canônico. vvpost plugin install --from-lock instala exatamente isso, e o vvpost validate acusa o instalado que difere.
 */
export interface WorkspacePluginsLock {
  $schema?: string
  lockVersion: 1
  plugins: {
    [k: string]: {
      version: string
      /**
       * De onde o plugin veio. Só os do catálogo são instaláveis pelo lock; os outros ficam registrados para o validate conferir a versão.
       */
      origin: 'official' | 'catalog' | 'registry' | 'folder' | 'archive'
      /**
       * Nome da fonte do catálogo.
       */
      source?: string
      /**
       * URL do índice da fonte.
       */
      sourceUrl?: string
      repository?: string
      commit?: string
      artifactSha256?: string
    }
  }
}
