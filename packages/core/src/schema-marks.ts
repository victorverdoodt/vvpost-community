import type { LoadedWorkspace } from './connectors/workspace'
import { normalizeName as normalize } from './secrets'

/**
 * A marca `x-sensitive` dos JSON Schemas do projeto, comum às duas proteções do que uma resposta
 * devolve (docs/security-model.md): `"x-sensitive": "secret"` é credencial (o Secret Sanitizer
 * mascara o campo como `[REDACTED_SECRET]`, como faz com `token` e `password`), e qualquer outro
 * valor é dado pessoal (pii.ts, `[REDACTED_PII:<tipo>]`). Sem dependências pesadas: o sanitizer,
 * que sobe com o MCP e o CLI, lê daqui sem carregar o mascaramento de dados pessoais.
 */

/** Palavra do JSON Schema que marca um campo como sensível. */
export const SENSITIVE_KEYWORD = 'x-sensitive'
/** O valor de `x-sensitive` que marca uma credencial, não um dado pessoal. */
export const SECRET_MARK = 'secret'

const MAX_DEPTH = 64
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** `x-sensitive: "secret"` (sem diferença de maiúsculas). */
export const isSecretMark = (value: unknown): boolean => typeof value === 'string' && value.trim().toLowerCase() === SECRET_MARK

/** Um valor de `x-sensitive` que marca alguma coisa: true ou um texto não vazio. */
export const isMark = (value: unknown): boolean => value === true || (typeof value === 'string' && value.trim() !== '')

/**
 * Cada propriedade marcada de um JSON Schema, em qualquer profundidade, na ordem em que aparece:
 * o nome (como está no schema) e o valor de `x-sensitive`. A marca vale na propriedade ou nos
 * itens dela (uma lista de e-mails).
 */
export function visitMarks(schema: unknown, visit: (name: string, mark: unknown) => void, depth = 0): void {
  if (depth > MAX_DEPTH) return
  if (Array.isArray(schema)) {
    for (const s of schema) visitMarks(s, visit, depth + 1)
    return
  }
  if (!isObject(schema)) return
  const properties = schema['properties']
  if (isObject(properties)) {
    for (const [name, sub] of Object.entries(properties)) {
      if (!isObject(sub)) continue
      const own = sub[SENSITIVE_KEYWORD]
      const items = isObject(sub['items']) ? sub['items'][SENSITIVE_KEYWORD] : undefined
      const mark = isMark(own) ? own : isMark(items) ? items : undefined
      if (mark !== undefined) visit(name, mark)
    }
  }
  for (const [k, v] of Object.entries(schema)) if (k !== SENSITIVE_KEYWORD && typeof v === 'object') visitMarks(v, visit, depth + 1)
}

/** Os campos marcados como credencial (`x-sensitive: "secret"`), pelo nome normalizado. */
export function secretFields(schema: unknown, out = new Set<string>()): Set<string> {
  visitMarks(schema, (name, mark) => {
    if (isSecretMark(mark)) out.add(normalize(name))
  })
  return out
}

/** Onde um schema do workspace está: um schema compartilhado, o corpo de um endpoint ou um exemplo de resposta. */
export type SchemaPlace =
  | { kind: 'shared'; file: string; name: string }
  | { kind: 'body'; connector: string; endpoint: string }
  | { kind: 'example'; connector: string; endpoint: string; example: string; status: number }

/** Todo schema do workspace: compartilhados, `bodySchema` e schemas dos exemplos de resposta. */
export function* workspaceSchemas(ws: LoadedWorkspace): Generator<{ schema: unknown; place: SchemaPlace }> {
  for (const s of ws.schemas?.values() ?? []) yield { schema: s.schema, place: { kind: 'shared', file: s.file, name: s.name } }
  for (const c of ws.connectors.values()) {
    for (const e of c.endpoints ?? []) {
      if (e.bodySchema) yield { schema: e.bodySchema, place: { kind: 'body', connector: c.name, endpoint: e.name } }
      for (const x of e.examples ?? []) {
        if (x.schema) yield { schema: x.schema, place: { kind: 'example', connector: c.name, endpoint: e.name, example: x.name, status: x.status } }
      }
    }
  }
}
