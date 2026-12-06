import type { JsonSchema } from './types'

/**
 * O modelo do Open Backend: o contrato técnico do backend num formato só. Endpoint, schema e ambiente têm forma
 * própria (são os mais frequentes); todo o resto é um objeto genérico `tipo:nome` com atributos, ligações com nome,
 * fonte e resumo, e um tipo novo se declara em `kinds` com o JSON Schema dos atributos.
 */
export interface OpenBackend {
  name: string
  /** Opções do documento, na primeira linha (`openbackend 0 nome strict=true`). */
  attrs?: ObAttrs
  connectors: ObConnector[]
  /** Schemas citados por nome (`{"$ref": "schema:<nome>"}`). */
  schemas: Record<string, JsonSchema>
  environments: ObEnvironment[]
  kinds: ObKind[]
  objects: ObObject[]
}

/** Atributos de texto curto ou JSON (número, booleano, lista, objeto). */
export type ObAttrs = Record<string, unknown>

export interface ObLink {
  rel: string
  /** A citação do outro lado: `tipo:nome`. */
  to: string
}

export interface ObConnector {
  id: string
  name?: string
  attrs: ObAttrs
  endpoints: ObEndpoint[]
}

export interface ObEndpoint {
  id: string
  method: string
  path: string
  name?: string
  attrs: ObAttrs
  links: ObLink[]
  /** Parâmetros do caminho, quando têm tipo além de texto. */
  params?: JsonSchema
  query?: JsonSchema
  headers?: JsonSchema
  body?: JsonSchema
  responses: ObResponse[]
}

export interface ObResponse {
  /** "200", "4XX" ou "default". */
  status: string
  type?: JsonSchema
}

export interface ObEnvironment {
  id: string
  variables: { name: string; secret: boolean }[]
}

export interface ObKind {
  name: string
  title?: string
  attributes?: JsonSchema
}

export interface ObObject {
  kind: string
  name: string
  summary?: string
  attrs: ObAttrs
  links: ObLink[]
  source: { file: string; line?: number }[]
  description?: string
}

export const emptyOpenBackend = (name: string): OpenBackend => ({
  name,
  connectors: [],
  schemas: {},
  environments: [],
  kinds: [],
  objects: []
})
