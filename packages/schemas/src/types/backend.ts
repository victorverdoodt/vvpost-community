/* Arquivo gerado por scripts/generate-types.mjs. Não edite à mão: altere o schema e rode npm run generate. */

/**
 * Contrato do backend, em vvpost.backend.json (e backend/*.backend.json) na pasta do projeto: os objetos que a documentação cita como `<tipo>:<nome>` (integrações, agendas, filas, jobs, configuração, tabelas...). Os extratores pré-preenchem o que acham no código; uma pessoa ou um agente escreve o resto. O escrito aqui vence o extraído.
 */
export interface BackendContract {
  /**
   * URL do schema, usada por editores para autocomplete.
   */
  $schema?: string
  /**
   * Com true, o objeto que o código tem e o contrato não declara vira o aviso backend-undeclared.
   */
  strict?: boolean
  /**
   * Tipos que o projeto declara além dos embutidos, citáveis como `<tipo>:<nome>`.
   */
  kinds?: {
    [k: string]: BackendKind
  }
  /**
   * Os objetos por tipo e nome: `objects.integration.ViaCep` é citado como `integration:ViaCep`.
   */
  objects?: {
    [k: string]: {
      [k: string]: BackendObject
    }
  }
}
export interface BackendKind {
  /**
   * Nome do tipo nas tabelas (Feature flag).
   */
  title?: string
  description?: string
  /**
   * JSON Schema dos attributes dos objetos deste tipo.
   */
  attributes?: {
    [k: string]: unknown
  }
}
export interface BackendObject {
  /**
   * Uma linha sobre o objeto, nas tabelas da documentação.
   */
  summary?: string
  /**
   * Descrição em Markdown.
   */
  description?: string
  /**
   * O que é do tipo: technology e base da integração; expression, timezone e target da agenda.
   */
  attributes?: {
    [k: string]: unknown
  }
  /**
   * @maxItems 50
   */
  links?: BackendLink[]
  /**
   * Onde o objeto está no código, relativo à raiz do repositório.
   *
   * @maxItems 50
   */
  source?: BackendSource[]
  status?: 'active' | 'planned' | 'deprecated'
  owner?: string
  /**
   * @maxItems 30
   */
  tags?: string[]
  /**
   * extracted: gravado pelo VVPost a partir do código, que o sync atualiza. declared: escrito por uma pessoa ou um agente, que o sync não reescreve.
   */
  origin?: 'extracted' | 'declared'
  /**
   * Tira o objeto da documentação, mesmo que o código o tenha.
   */
  ignore?: boolean
}
export interface BackendLink {
  /**
   * A relação: connector, job, infra, channel, uses...
   */
  rel: string
  /**
   * O outro lado, como citação: connector:viacep, job:RelatorioDiario.
   */
  to: string
}
export interface BackendSource {
  file: string
  line?: number
}
