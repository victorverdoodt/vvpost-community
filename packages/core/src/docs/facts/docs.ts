import { relative, resolve, sep } from 'node:path'
import { citationPattern, factKinds, parseFactCitation, type BackendFact } from '../backend-facts'
import type { DriftItem } from '../architecture'
import { repoRoot } from '../codemap'
import { similarVariable } from '../../connectors/template'
import { databaseSchemaSource } from './db-schema'
import { factKey, readBackendFacts, type RepoFacts } from './read'

/**
 * Os fatos do backend na documentação: a citação `<tipo>:<nome>` em código inline, que o validate confere contra o
 * código, o `{{> facts <tipo>}}` que monta a lista do código, e os achados do lint (o fato citado que sumiu, o nome
 * do fato copiado à mão em vez de citado).
 */

/** Os tipos que a documentação cita por `<tipo>:<nome>` (rotas e chamadas entram pelos endpoints do catálogo). */
export const CITABLE_KINDS = ['table', 'view', 'column', 'migration', 'config', 'queue', 'job', 'permission', 'database', 'dependency', 'infra'] as const
/** Tipos em que o nome escrito à mão vira o achado `doc-fact-copied` (os outros têm nomes comuns demais). */
const COPY_KINDS = new Set(['table', 'config', 'queue', 'job', 'permission'])

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const INLINE = /`([^`\n]+)`/g

/** Os fatos do código do repositório de um workspace (sem o próprio workspace). */
export async function workspaceFacts(ws: { dir: string; root?: string }): Promise<RepoFacts & { root: string }> {
  const root = repoRoot(ws.root ?? ws.dir)
  const inside = resolve(root) === resolve(ws.dir)
  const facts = await readBackendFacts(root, { skipDirs: inside ? [] : [ws.dir], kinds: [...CITABLE_KINDS] })
  // O schema guardado dos bancos (databases/*.schema.json) fica no workspace, que a leitura do código pula.
  if (!inside) {
    const db = await readBackendFacts(ws.dir, { sources: [databaseSchemaSource] })
    const prefix = relative(root, ws.dir).split(sep).join('/')
    for (const f of db.facts) {
      const fact = { ...f, file: prefix ? `${prefix}/${f.file}` : f.file }
      const key = factKey(fact)
      if (facts.byName.has(key)) continue
      facts.byName.set(key, fact)
      facts.facts.push(fact)
    }
  }
  return { ...facts, root }
}

/** Uma citação explícita (`table:fila`) num token de código inline, pelos tipos citáveis. */
export function factCitation(token: string): { kind: string; name: string } | null {
  return parseFactCitation(token.trim(), CITABLE_KINDS.filter((k) => factKinds().includes(k)))
}

/**
 * A linha com cada citação trocada pelo nome (`table:fila` → `fila`) e as que não existem no código. Código inline
 * que não é citação fica como está.
 */
export function renderFactCitations(line: string, facts: RepoFacts): { text: string; missing: string[] } {
  const missing: string[] = []
  const text = line.replace(INLINE, (all, token: string) => {
    const c = factCitation(token)
    if (!c) return all
    if (!facts.byName.has(factKey(c))) missing.push(token.trim())
    return `\`${c.name}\``
  })
  return { text, missing }
}

/** Texto do achado de um fato citado que não existe. */
export function missingFactMessage(token: string, facts: RepoFacts): { message: string; hint: string } {
  const c = factCitation(token)!
  const near = facts.facts.filter((f) => f.kind === c.kind).map((f) => f.name)
  const close = similarVariable(c.name, near)
  const similar = close ? [close] : near.filter((n) => n.toLowerCase().includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(n.toLowerCase())).slice(0, 3)
  return {
    message: `a página cita ${token}, que não existe mais no código`,
    hint: similar.length
      ? `Troque pela citação certa (${similar.map((s) => `${c.kind}:${s}`).join(', ')}) ou tire a citação.`
      : near.length
        ? `Atualize o texto: o código não tem ${c.kind} "${c.name}" (${near.length} no total; {{> facts ${c.kind}}} lista todos).`
        : `O código não tem nenhum fato do tipo ${c.kind}; tire a citação.`
  }
}

/**
 * Os achados de uma página: `doc-fact-missing` para a citação `<tipo>:<nome>` sem o fato no código, e
 * `doc-fact-copied` para o nome de um fato escrito à mão em código inline (a citação ficaria conferida). Blocos de
 * código e diretivas ficam de fora.
 */
export function factsDrift(file: string, text: string, facts: RepoFacts): DriftItem[] {
  const items: DriftItem[] = []
  const copyable = new Map<string, BackendFact[]>()
  for (const f of facts.facts) if (COPY_KINDS.has(f.kind)) copyable.set(f.name, [...(copyable.get(f.name) ?? []), f])
  let fence: string | null = null
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const f = FENCE.exec(lines[i]!)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) {
      fence = f[1]!
      continue
    }
    const line = lines[i]!.replace(/\{\{>[^}]*\}\}/g, '')
    for (const m of line.matchAll(INLINE)) {
      const token = m[1]!.trim()
      const c = factCitation(token)
      if (c) {
        if (!facts.byName.has(factKey(c))) items.push({ code: 'doc-fact-missing', ...missingFactMessage(token, facts), file, line: i + 1, label: token })
        continue
      }
      const same = copyable.get(token) ?? copyable.get(token.replace(/__/g, ':'))
      if (!same || same.length !== 1) continue
      const fact = same[0]!
      items.push({
        code: 'doc-fact-copied',
        message: `${token} é ${KIND_WORD[fact.kind] ?? fact.kind} do código (${fact.file}:${fact.line}) escrito à mão`,
        hint: `Cite \`${fact.kind}:${fact.name}\`: o texto sai igual, e o validate avisa quando o código mudar.`,
        file,
        line: i + 1,
        label: token
      })
    }
  }
  return items
}

const KIND_WORD: Record<string, string> = {
  table: 'uma tabela',
  view: 'uma visão do banco',
  column: 'uma coluna do banco',
  migration: 'uma migration',
  config: 'uma chave de configuração',
  queue: 'uma fila',
  job: 'um job',
  permission: 'uma permissão',
  database: 'um banco',
  dependency: 'uma dependência',
  infra: 'um recurso de infraestrutura'
}

export const KIND_TITLE: Record<string, string> = {
  table: 'Tabela',
  view: 'Visão',
  column: 'Coluna',
  migration: 'Migration',
  config: 'Chave',
  queue: 'Fila',
  job: 'Job',
  permission: 'Permissão',
  database: 'Banco',
  dependency: 'Pacote',
  infra: 'Recurso'
}

/**
 * `{{> facts <tipo> [prefixo]}}`: a tabela dos fatos de um tipo, do código, com o detalhe e o arquivo. O prefixo
 * filtra pelo começo do nome (`{{> facts config Funcionalidades}}`). null quando o tipo não existe.
 */
export function renderFactsMarkdown(facts: RepoFacts, arg: string): string | null {
  const [kind, prefix] = arg.trim().split(/\s+/, 2) as [string, string?]
  if (!CITABLE_KINDS.includes(kind as (typeof CITABLE_KINDS)[number])) return null
  const list = facts.facts.filter((f) => f.kind === kind && (!prefix || f.name.startsWith(prefix))).sort((a, b) => a.name.localeCompare(b.name))
  if (!list.length) return ''
  const cell = (s: string) => s.replace(/\|/g, '\\|')
  return [
    `| ${KIND_TITLE[kind] ?? kind} | Detalhe | Onde |`,
    '| --- | --- | --- |',
    ...list.map((f) => `| \`${cell(f.name)}\` | ${cell(f.detail ?? '')} | \`${cell(f.file)}:${f.line}\` |`)
  ].join('\n')
}

/** Onde cada página menciona um fato (a citação ou o nome), para o sync e o find_references. */
export function factMentions(text: string, fact: Pick<BackendFact, 'kind' | 'name'>): number[] {
  const re = citationPattern(fact)
  return text
    .split('\n')
    .map((l, i) => (re.test(l) ? i + 1 : 0))
    .filter(Boolean)
}
