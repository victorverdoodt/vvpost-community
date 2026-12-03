import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { docText } from './output-text'

/**
 * {{> changes <ref>}}: as mudanças de contrato desde uma versão do Git (uma tag, um commit), tiradas
 * dos conectores do catálogo nos dois momentos. A nota de versão deixa de ser texto escrito à mão
 * que esquece uma quebra: endpoint que saiu, caminho ou método que mudou, campo obrigatório novo no
 * corpo, campo que sumiu da resposta, auth que passou a ser exigida, endpoint que ficou obsoleto.
 */

export interface ContractChange {
  breaking: boolean
  connector: string
  /** `MÉTODO /caminho` do endpoint (o de agora, ou o de antes quando saiu). */
  endpoint?: string
  /** O texto em português (chave do docText) e as partes que entram nele. */
  detail: string
  vars?: Record<string, string | number>
}

export class ChangesError extends Error {}

interface RawEndpoint {
  id: string
  name?: string
  method?: string
  path?: string
  requiresAuth?: boolean
  deprecated?: boolean
  sunset?: string
  successor?: string
  bodySchema?: Record<string, unknown>
  examples?: { status?: number; body?: unknown; schema?: Record<string, unknown>; headers?: Record<string, string> }[]
}
interface RawConnector {
  id: string
  name?: string
  config?: { baseUrl?: string }
  endpoints?: RawEndpoint[]
}

const SUFFIX = '.connector.vvpost.json'
const git = promisify(execFile)

/** Os conectores do workspace no disco, como estão nos arquivos. */
export async function connectorsOnDisk(dir: string): Promise<RawConnector[]> {
  const out: RawConnector[] = []
  const walk = async (d: string, depth: number): Promise<void> => {
    if (depth > 6) return
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const p = join(d, e.name)
      if (e.isDirectory()) await walk(p, depth + 1)
      else if (e.name.endsWith(SUFFIX)) {
        const c = parse(await readFile(p, 'utf8').catch(() => ''))
        if (c) out.push(c)
      }
    }
  }
  await walk(dir, 0)
  return out
}

/** Os conectores do workspace numa versão do Git. */
export async function connectorsAtRef(repo: string, dir: string, ref: string): Promise<RawConnector[]> {
  if (!/^[\w./@^~-]+$/.test(ref) || ref.startsWith('-')) throw new ChangesError(`"${ref}" não é uma referência do Git (use uma tag, um branch ou um commit)`)
  const rel = relative(repo, dir).split(sep).join('/')
  const listed = await git('git', ['ls-tree', '-r', '--name-only', ref, '--', rel || '.'], { cwd: repo, maxBuffer: 16 * 1024 * 1024 }).catch(() => null)
  if (!listed) throw new ChangesError(`a referência "${ref}" não existe no Git deste repositório`)
  const files = listed.stdout.split('\n').filter((f) => f.endsWith(SUFFIX) && !f.split('/').some((p) => p.startsWith('.') || p === 'node_modules'))
  const out: RawConnector[] = []
  for (const f of files) {
    const shown = await git('git', ['show', `${ref}:${f}`], { cwd: repo, maxBuffer: 16 * 1024 * 1024 }).catch(() => null)
    const c = shown && parse(shown.stdout)
    if (c) out.push(c)
  }
  return out
}

function parse(text: string): RawConnector | null {
  try {
    const c = JSON.parse(text) as RawConnector
    return c && typeof c.id === 'string' ? c : null
  } catch {
    return null
  }
}

const label = (e: RawEndpoint) => `${e.method ?? 'GET'} ${e.path ?? ''}`.trim()

type Shape = Map<string, string>

/** Campos do primeiro nível de um JSON Schema ou de um corpo de exemplo, com o tipo. */
function shape(schema: Record<string, unknown> | undefined, body?: unknown): Shape | null {
  const props = schema && typeof schema['properties'] === 'object' ? (schema['properties'] as Record<string, Record<string, unknown>>) : null
  if (props) return new Map(Object.entries(props).map(([k, v]) => [k, String(v?.['type'] ?? '')]))
  let value = body
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return new Map(Object.entries(value).map(([k, v]) => [k, v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? 'number' : typeof v]))
}

const required = (schema: Record<string, unknown> | undefined) => new Set(Array.isArray(schema?.['required']) ? (schema!['required'] as string[]) : [])

/** O primeiro exemplo de cada status. */
function byStatus(e: RawEndpoint): Map<number, NonNullable<RawEndpoint['examples']>[number]> {
  const out = new Map<number, NonNullable<RawEndpoint['examples']>[number]>()
  for (const x of e.examples ?? []) if (typeof x.status === 'number' && !out.has(x.status)) out.set(x.status, x)
  return out
}

const contentType = (h: Record<string, string> | undefined) => Object.entries(h ?? {}).find(([k]) => k.toLowerCase() === 'content-type')?.[1]

export function contractChanges(before: readonly RawConnector[], after: readonly RawConnector[]): ContractChange[] {
  const changes: ContractChange[] = []
  const old = new Map(before.map((c) => [c.id, c]))
  const now = new Map(after.map((c) => [c.id, c]))
  for (const c of after) {
    const name = c.name ?? c.id
    const was = old.get(c.id)
    if (!was) {
      changes.push({ breaking: false, connector: name, detail: 'conector novo ({n} endpoint(s))', vars: { n: c.endpoints?.length ?? 0 } })
      continue
    }
    if ((was.name ?? was.id) !== name) changes.push({ breaking: false, connector: name, detail: 'o conector {from} passou a se chamar {to}', vars: { from: was.name ?? was.id, to: name } })
    if (was.config?.baseUrl && c.config?.baseUrl && was.config.baseUrl !== c.config.baseUrl) {
      changes.push({ breaking: true, connector: name, detail: 'a URL base mudou de {from} para {to}', vars: { from: was.config.baseUrl, to: c.config.baseUrl } })
    }
    const prev = new Map((was.endpoints ?? []).map((e) => [e.id, e]))
    const prevByRoute = new Map((was.endpoints ?? []).map((e) => [label(e), e]))
    const seen = new Set<string>()
    for (const e of c.endpoints ?? []) {
      const p = prev.get(e.id) ?? prevByRoute.get(label(e))
      if (!p) {
        changes.push({ breaking: false, connector: name, endpoint: label(e), detail: 'endpoint novo: {name}', vars: { name: e.name ?? e.id } })
        continue
      }
      seen.add(p.id)
      endpointChanges(p, e, name, changes)
    }
    for (const p of was.endpoints ?? []) {
      if (!seen.has(p.id)) changes.push({ breaking: true, connector: name, endpoint: label(p), detail: 'o endpoint saiu ({name})', vars: { name: p.name ?? p.id } })
    }
  }
  for (const c of before) {
    if (!now.has(c.id)) changes.push({ breaking: true, connector: c.name ?? c.id, detail: 'o conector saiu do catálogo ({n} endpoint(s))', vars: { n: c.endpoints?.length ?? 0 } })
  }
  return changes
}

function endpointChanges(p: RawEndpoint, e: RawEndpoint, connector: string, out: ContractChange[]) {
  const at = label(e)
  const push = (breaking: boolean, detail: string, vars?: Record<string, string | number>) => out.push({ breaking, connector, endpoint: at, detail, ...(vars && { vars }) })
  if (label(p) !== at) push(true, 'era {route}', { route: label(p) })
  if (p.requiresAuth !== true && e.requiresAuth === true) push(true, 'passou a exigir autenticação')
  if (p.requiresAuth === true && e.requiresAuth === false) push(false, 'deixou de exigir autenticação')
  if (!p.deprecated && e.deprecated) {
    if (e.sunset && e.successor) push(false, 'ficou obsoleto, sai do ar em {date}; migre para {to}', { date: e.sunset, to: e.successor })
    else if (e.sunset) push(false, 'ficou obsoleto, sai do ar em {date}', { date: e.sunset })
    else if (e.successor) push(false, 'ficou obsoleto; migre para {to}', { to: e.successor })
    else push(false, 'ficou obsoleto')
  }
  // Corpo da requisição: campo obrigatório novo quebra quem já chama.
  const reqBefore = required(p.bodySchema)
  const reqNew = [...required(e.bodySchema)].filter((f) => !reqBefore.has(f))
  if (reqNew.length) push(true, 'campo obrigatório novo no corpo: {fields}', { fields: reqNew.join(', ') })
  const bodyBefore = shape(p.bodySchema)
  const bodyNow = shape(e.bodySchema)
  if (bodyBefore && bodyNow) {
    const gone = [...bodyBefore.keys()].filter((k) => !bodyNow.has(k))
    if (gone.length) push(true, 'o corpo não aceita mais: {fields}', { fields: gone.join(', ') })
  }
  // Respostas, por status: campo que sumiu ou mudou de tipo quebra quem lê; campo novo não.
  const before = byStatus(p)
  const now = byStatus(e)
  for (const [status, x] of now) {
    const y = before.get(status)
    if (!y) continue
    const a = shape(y.schema, y.body)
    const b = shape(x.schema, x.body)
    if (a && b) {
      const gone = [...a.keys()].filter((k) => !b.has(k))
      const retyped = [...a.keys()].filter((k) => b.has(k) && a.get(k) && b.get(k) && a.get(k) !== b.get(k))
      const added = [...b.keys()].filter((k) => !a.has(k))
      if (gone.length) push(true, 'a resposta {status} não traz mais: {fields}', { status, fields: gone.join(', ') })
      if (retyped.length) push(true, 'na resposta {status}, mudou o tipo de: {fields}', { status, fields: retyped.map((k) => `${k} (${a.get(k)} → ${b.get(k)})`).join(', ') })
      if (added.length) push(false, 'a resposta {status} traz também: {fields}', { status, fields: added.join(', ') })
    }
    const ctA = contentType(y.headers)
    const ctB = contentType(x.headers)
    if (ctA && ctB && ctA !== ctB) push(true, 'a resposta {status} passou de {from} para {to}', { status, from: ctA, to: ctB })
  }
  for (const status of before.keys()) if (!now.has(status)) push(false, 'a resposta {status} saiu dos exemplos', { status })
}

/** As mudanças em Markdown: as quebras primeiro, depois o resto, numa tabela cada. */
export function renderChangesMarkdown(changes: readonly ContractChange[], ref: string, lang?: string): string {
  const T = docText(lang)
  if (!changes.length) return T('Nenhuma mudança de contrato desde {ref}.', { ref: `\`${ref}\`` })
  const cell = (s: string) => s.replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;')).replace(/\|/g, '\\|')
  const table = (rows: readonly ContractChange[]) => [
    `| ${T('Conector')} | ${T('Endpoint')} | ${T('O que muda')} |`,
    '| --- | --- | --- |',
    ...rows.map((r) => `| ${cell(r.connector)} | ${r.endpoint ? `\`${r.endpoint}\`` : '—'} | ${cell(T(r.detail, r.vars))} |`)
  ]
  const breaking = changes.filter((c) => c.breaking)
  const other = changes.filter((c) => !c.breaking)
  const out = [T('Mudanças de contrato desde {ref}, tiradas do catálogo.', { ref: `\`${ref}\`` }), '']
  if (breaking.length) out.push(`**${T('Quebras de contrato ({n})', { n: breaking.length })}**`, '', ...table(breaking), '')
  if (other.length) out.push(`**${T('Outras mudanças ({n})', { n: other.length })}**`, '', ...table(other), '')
  return out.join('\n').trim()
}
