import type { BackendFact } from '../backend-facts'
import { codeWhere } from './where'

// Os extratores (os fatos error e state) ficam nos plugins oficiais: packages/extractors/src/errors.ts e states.ts.
// Aqui, os códigos de erro e os estados do domínio ligados às respostas do catálogo, o {{> errors}} e o {{> states}}.

/** O que o modelo lê de um conector do catálogo: os endpoints com os exemplos de resposta e o schema. */
export interface DomainConnector {
  id: string
  endpoints?: readonly { id: string; method?: string; path?: string; examples?: readonly { status?: number; body?: unknown; schema?: unknown }[]; responseSchema?: unknown }[]
}

const wordIn = (text: string, word: string): boolean => {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) if (!/\w/.test(text[at - 1] ?? ' ') && !/\w/.test(text[at + word.length] ?? ' ')) return true
  return false
}

export interface DomainRow {
  name: string
  detail?: string
  file: string
  line: number
  /** As respostas do catálogo que trazem o código ou todos os valores do estado: `conector/endpoint 409`. */
  responses: string[]
}

/** As respostas de um endpoint, com o status, em texto (o exemplo e o schema), para procurar o código ou os valores. */
function responses(connectors: readonly DomainConnector[]): { label: string; text: string }[] {
  const out: { label: string; text: string }[] = []
  for (const c of connectors) {
    for (const e of c.endpoints ?? []) {
      for (const x of e.examples ?? []) out.push({ label: `${c.id}/${e.id} ${x.status ?? 200}`, text: JSON.stringify([x.body, x.schema]) })
      if (e.responseSchema) out.push({ label: `${c.id}/${e.id}`, text: JSON.stringify(e.responseSchema) })
    }
  }
  return out
}

/** Os códigos de erro do código, cada um com as respostas do catálogo que o mostram. */
export function errorsModel(facts: readonly Pick<BackendFact, 'kind' | 'name' | 'detail' | 'file' | 'line'>[], connectors: readonly DomainConnector[]): DomainRow[] {
  const all = responses(connectors)
  return facts
    .filter((f) => f.kind === 'error')
    .map((f) => ({ name: f.name, ...(f.detail && { detail: f.detail }), file: f.file, line: f.line, responses: [...new Set(all.filter((r) => wordIn(r.text, f.name)).map((r) => r.label))] }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Os valores de um estado, do attributes ou do detalhe. */
export const stateValues = (f: Pick<BackendFact, 'detail' | 'attributes'>): string[] => {
  const v = f.attributes?.['values']
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : (f.detail ?? '').split(', ').filter((x) => x && x !== '...')
}

/** Os estados do domínio, cada um com as respostas do catálogo que trazem todos os valores (o enum do schema). */
export function statesModel(facts: readonly Pick<BackendFact, 'kind' | 'name' | 'detail' | 'file' | 'line' | 'attributes'>[], connectors: readonly DomainConnector[]): (DomainRow & { values: string[] })[] {
  const all = responses(connectors)
  return facts
    .filter((f) => f.kind === 'state')
    .map((f) => {
      const values = stateValues(f)
      // O catálogo escreve o valor como o JSON da API (camelCase do .NET, minúsculas do Java): compara sem caixa.
      const hits = all.filter((r) => values.length > 0 && values.every((v) => wordIn(r.text.toLowerCase(), v.toLowerCase())))
      return { name: f.name, values, file: f.file, line: f.line, responses: [...new Set(hits.map((r) => r.label.replace(/ \d+$/, '')))] }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** O estado que o catálogo descreve: todos os valores aparecem numa resposta (a cobertura conta como citado). */
export function stateInCatalog(f: Pick<BackendFact, 'detail' | 'attributes'>, catalogText: string): boolean {
  const values = stateValues(f)
  const text = catalogText.toLowerCase()
  return values.length > 1 && values.every((v) => wordIn(text, v.toLowerCase()))
}

const cell = (s: string) => s.replace(/\|/g, '\\|')
const list = (xs: readonly string[], max = 6) => (xs.length ? xs.slice(0, max).map((x) => `\`${cell(x)}\``).join(', ') + (xs.length > max ? ` e mais ${xs.length - max}` : '') : '—')

/** `{{> errors [prefixo]}}`: os códigos de erro, de onde saem e as respostas do catálogo que os mostram. */
export function renderErrorsMarkdown(rows: readonly DomainRow[], prefix = ''): string {
  const shown = rows.filter((r) => !prefix || r.name.startsWith(prefix))
  if (!shown.length) return ''
  return [
    '| Código | Lançado por | Respostas do catálogo | Onde |',
    '| --- | --- | --- | --- |',
    ...shown.map((r) => `| \`${cell(r.name)}\` | ${cell(r.detail ?? '—')} | ${list(r.responses)} | ${codeWhere(r.file, r.line) ?? '—'} |`)
  ].join('\n')
}

/** `{{> states [prefixo]}}`: os enums de estado com os valores e as respostas do catálogo que os trazem. */
export function renderStatesMarkdown(rows: readonly (DomainRow & { values: string[] })[], prefix = ''): string {
  const shown = rows.filter((r) => !prefix || r.name.startsWith(prefix))
  if (!shown.length) return ''
  return [
    '| Estado | Valores | Respostas do catálogo | Onde |',
    '| --- | --- | --- | --- |',
    ...shown.map((r) => `| \`${cell(r.name)}\` | ${r.values.map((v) => `\`${cell(v)}\``).join(', ')} | ${list(r.responses)} | ${codeWhere(r.file, r.line) ?? '—'} |`)
  ].join('\n')
}
