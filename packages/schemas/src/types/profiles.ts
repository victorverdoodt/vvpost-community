/* Arquivo gerado por scripts/generate-types.mjs. Não edite à mão: altere o schema e rode npm run generate. */

/**
 * Perfis de execução em .vvpost/profiles.json, versionado com o projeto: um nome para um conjunto de ambientes, seleção de testes, concorrência e massa de dados, o mesmo no app (tela de Testes), no vvpost run --profile e no MCP (profile). Nunca guarda valor de segredo: vars só aceita variável não secreta.
 */
export interface ProfilesConfig {
  /**
   * URL do schema, usada por editores para autocomplete.
   */
  $schema?: string
  profiles: ExecutionProfile[]
}
export interface ExecutionProfile {
  /**
   * Identificador estável, usado em vvpost run --profile <id> e no profile do MCP, ex.: smoke-hml.
   */
  id: string
  /**
   * Nome para pessoas, ex.: Smoke em homologação.
   */
  name: string
  description?: string
  /**
   * Ambientes em que roda (ids de environments/), como --env; "all" roda em todos. Vazio ou ausente: sem ambiente.
   */
  environments?: string[]
  select?: ProfileSelection
  /**
   * Fluxos (cada um em cada ambiente) rodando ao mesmo tempo, como --concurrency.
   */
  concurrency?: number
  /**
   * Massa de dados (CSV com cabeçalho ou JSON), relativa à pasta do projeto, como --data: os cenários rodam uma vez por linha.
   */
  data?: string
  /**
   * Troca o valor de variáveis não secretas em todo ambiente que as declara, como --var. Variável marcada isSecret é recusada pelo vvpost validate.
   */
  vars?: {
    [k: string]: string
  }
  /**
   * Grava a execução do vvpost run no histórico do app, como --history.
   */
  history?: 'off' | 'metadata' | 'headers' | 'full'
  /**
   * Limites da comparação com a execução de referência (vvpost run --baseline, Comparar com… do Histórico, baseline do MCP).
   */
  compare?: {
    /**
     * Mais lento: duração acima disto vezes a da referência (padrão 1.5).
     */
    slowerRatio?: number
    /**
     * ... e ao menos isto em ms a mais (padrão 200).
     */
    slowerMinMs?: number
  }
  /**
   * Relatórios que o vvpost run grava, relativos à pasta atual, como --junit, --json, --html e --markdown.
   */
  reports?: {
    junit?: string
    json?: string
    /**
     * Relatório HTML num arquivo só, como --html.
     */
    html?: string
    /**
     * Resumo em Markdown para o job do CI e o comentário do PR, como --markdown.
     */
    markdown?: string
  }
}
/**
 * Os testes que o perfil escolhe, com os mesmos filtros do vvpost run. Ausente: todos.
 */
export interface ProfileSelection {
  /**
   * Só os cenários destes conectores, como --connector.
   */
  connectors?: string[]
  /**
   * Só "<endpoint>" ou "<endpoint>/<cenário>", como --scenario.
   */
  scenarios?: string[]
  /**
   * Só estes fluxos (id), como --flow. Sem connectors nem flows: os cenários e os fluxos do projeto.
   */
  flows?: string[]
  /**
   * Só os testes com alguma destas tags, como --tag.
   */
  tags?: string[]
  /**
   * Testes com estas tags não rodam, nem quem depende deles, como --exclude-tag.
   */
  excludeTags?: string[]
  /**
   * Testes que não rodam, nem quem depende deles, como --skip.
   */
  skip?: string[]
  /**
   * Expressão como a do --filter: tag=smoke & !(tag=lento | id~pagamento).
   */
  filter?: string
}
