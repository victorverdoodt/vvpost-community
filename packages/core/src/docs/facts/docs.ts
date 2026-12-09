import { readdir, readFile, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { citationPattern, DEPENDENCY_FACTS, factKinds, factSources, parseFactCitation, type BackendFact, type FactSource } from '../backend-facts'
import { BUILTIN_FACT_SOURCES } from './index'
import { CONTRACT_JSON, CONTRACT_OBK } from './contract-format'
import type { DriftItem } from '../architecture'
import { codeRoot, repoRoot } from '../codemap'
import { similarVariable } from '../../connectors/template'
import { databaseSchemaSource } from './db-schema'
import { factDetail, loadContract, mergeContract, type ContractFile } from './contract'
import { projectFactSources, type ProjectFactsConfig, type ProjectFactSources } from './project'
import { factKey, readBackendFacts, type RepoFacts } from './read'
import { docText } from '../output-text'
import { accessModel, routesFromFacts, type AccessModel } from './access'
import { integrationsModel, type Integration } from './integrations'
import { messagingModel, schemasFromFacts, type MessageSchema, type MessagingModel } from './channels'
import { codeWhere, snapshotConnector } from './where'

/**
 * Os fatos do backend na documentação: a citação `<tipo>:<nome>` em código inline, que o validate confere contra o
 * código, o `{{> facts <tipo>}}` que monta a lista do código, e os achados do lint (o fato citado que sumiu, o nome
 * do fato copiado à mão em vez de citado).
 */

/** Os tipos que a documentação cita por `<tipo>:<nome>` (rotas e chamadas entram pelos endpoints do catálogo). */
export const CITABLE_KINDS = ['table', 'view', 'column', 'migration', 'config', 'queue', 'publish', 'message', 'webhook', 'job', 'permission', 'role', 'auth', 'database', 'dependency', 'infra', 'error', 'integration', 'schedule', 'operation', 'flag', 'cache', 'rate-limit', 'metric', 'span', 'log-event', 'alert', 'dashboard', 'slo', 'state'] as const
/** Os tipos dos extratores oficiais que não são citáveis por `<tipo>:<nome>` (a rota é citada pelo caminho). */
// route-mount: interno (onde um roteador é montado); a leitura do repositório o usa para somar os prefixos e o tira da lista.
// flag-value: o valor de uma flag num ambiente (`Beta@Production`), que o {{> flags}} junta à flag; rate-limit-ref: a
// política declarada por uma constante de outra classe (`AddPolicy(CepEndpoints.Limite, ...)`), que o {{> limits}} junta.
export const OFFICIAL_KINDS = ['route', 'route-mount', 'call', 'path', 'route-access', 'message-schema', 'flag-value', 'rate-limit-ref'] as const
/** Tipos em que o nome escrito à mão vira o achado `doc-fact-copied` (os outros têm nomes comuns demais). */
const COPY_KINDS = new Set(['table', 'config', 'queue', 'job', 'permission', 'message', 'webhook'])

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const INLINE = /`([^`\n]+)`/g

const projectCache = new Map<string, { mtime: number; size: number; result: ProjectFactSources; base: readonly FactSource[] }>()

/**
 * As fontes de fatos de um workspace: as embutidas e as dos plugins, mais os padrões e as exclusões de `facts` no
 * vvpost.docs.json (facts/project.ts). Sem o arquivo, ou com ele inválido, as fontes de sempre.
 */
export async function workspaceFactSources(dir: string): Promise<ProjectFactSources> {
  const base = factSources()
  const file = join(dir, 'vvpost.docs.json')
  const info = await stat(file).catch(() => null)
  if (!info) return { sources: base, kinds: [], issues: [] }
  const hit = projectCache.get(file)
  if (hit && hit.mtime === info.mtimeMs && hit.size === info.size && hit.base.length === base.length && hit.base.every((s, i) => s === base[i])) return hit.result
  let config: ProjectFactsConfig | undefined
  try {
    config = (JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, '')) as { facts?: ProjectFactsConfig }).facts
  } catch {
    config = undefined
  }
  const result = projectFactSources(config, base)
  projectCache.set(file, { mtime: info.mtimeMs, size: info.size, result, base })
  return result
}

/** Os tipos que um workspace cita por `<tipo>:<nome>`: os embutidos e os que o projeto declara. */
const citableOf = (facts?: Pick<RepoFacts, 'kinds'>): string[] => [...CITABLE_KINDS, ...(facts?.kinds ?? [])]

/**
 * Os arquivos do contrato do backend na pasta do projeto: contrato.obk e backend/*.obk, no Open Backend, o único formato
 * de trabalho. O vvpost.backend.json de antes não é lido: `vvpost backend migrate` o importa. O primeiro da lista é onde
 * o sync põe o que é novo.
 */
export async function contractFiles(dir: string): Promise<{ rel: string; text: string }[]> {
  const extra = (await readdir(join(dir, 'backend')).catch(() => [] as string[])).filter((n) => n.endsWith('.obk')).sort()
  const names = [CONTRACT_OBK, ...extra.map((n) => `backend/${n}`)]
  const out: { rel: string; text: string }[] = []
  for (const rel of names) {
    const text = await readFile(join(dir, rel), 'utf8').catch(() => null)
    if (text !== null) out.push({ rel, text })
  }
  return out
}

/** O contrato em JSON de antes (vvpost.backend.json e backend/*.backend.json), que só o `vvpost backend migrate` lê. */
export async function legacyContractFiles(dir: string): Promise<{ rel: string; text: string }[]> {
  const extra = (await readdir(join(dir, 'backend')).catch(() => [] as string[])).filter((n) => n.endsWith('.backend.json')).sort()
  const out: { rel: string; text: string }[] = []
  for (const rel of [CONTRACT_JSON, ...extra.map((n) => `backend/${n}`)]) {
    const text = await readFile(join(dir, rel), 'utf8').catch(() => null)
    if (text !== null) out.push({ rel, text })
  }
  return out
}

/** Os tipos que as fontes de fatos dos plugins trazem: citáveis sem estar na lista embutida. */
const sourceKinds = (sources: readonly FactSource[]) => {
  const builtin = new Set<FactSource>([...BUILTIN_FACT_SOURCES, DEPENDENCY_FACTS])
  // Os tipos dos extratores oficiais são do VVPost (o núcleo sabe citar, contar e desenhar): não contam como novos.
  const builtinKinds = new Set<string>([...CITABLE_KINDS, ...OFFICIAL_KINDS, ...[...builtin].flatMap((s) => s.kinds)])
  const kinds = new Set<string>()
  const schemas: Record<string, { title?: string; attributes?: Record<string, unknown> }> = {}
  for (const s of sources) {
    if (builtin.has(s)) continue
    for (const k of s.kinds) if (!builtinKinds.has(k)) kinds.add(k)
    for (const [k, def] of Object.entries(s.kindSchemas ?? {})) {
      kinds.add(k)
      schemas[k] = def
    }
  }
  return { kinds: [...kinds], schemas }
}

/**
 * Os fatos do backend de um workspace: os do código do repositório (sem o próprio workspace), com os padrões do
 * projeto, fundidos com o contrato do backend (contrato.obk) no modelo efetivo. Com os conectores, a ligação
 * `connector:x` de um objeto do contrato é conferida.
 */
export async function workspaceFacts(
  ws: { dir: string; root?: string; connectors?: ReadonlyMap<string, unknown> },
  /** `kinds`: tipos lidos além dos citáveis (o `backend init --kind route` pede as rotas, que não se citam por nome). */
  options: { contract?: boolean; kinds?: readonly string[] } = {}
): Promise<RepoFacts & { root: string }> {
  const root = codeRoot(ws.dir, ws.root)
  const inside = resolve(root) === resolve(ws.dir)
  const project = await workspaceFactSources(ws.dir)
  const fromSources = sourceKinds(project.sources)
  const contractRead = options.contract === false ? [] : await contractFiles(ws.dir)
  const prefix = inside ? '' : relative(root, ws.dir).split(sep).join('/')
  const files: ContractFile[] = contractRead.map((f) => ({ file: prefix ? `${prefix}/${f.rel}` : f.rel, text: f.text }))
  const contract = loadContract(files, fromSources.schemas)
  const declared = [...new Set([...project.kinds, ...fromSources.kinds, ...contract.kinds, ...(options.kinds ?? [])])]
  const kinds = citableOf({ kinds: declared })
  const facts = await readBackendFacts(root, { skipDirs: inside ? [] : [ws.dir], kinds, sources: project.sources })
  facts.kinds = project.kinds
  if (project.issues.length) facts.issues = project.issues
  // O schema guardado dos bancos (databases/*.schema.json) fica no workspace, que a leitura do código pula. Com a
  // documentação num repositório separado do código (code.root), o caminho é o do repositório da documentação: relativo
  // à raiz do código ele começaria com "..", que o contrato recusa (e o backend init gravava assim).
  if (!inside) {
    const db = await readBackendFacts(ws.dir, { sources: [databaseSchemaSource] })
    const outside = prefix === '..' || prefix.startsWith('../') || isAbsolute(prefix)
    const dbPrefix = outside ? relative(repoRoot(ws.dir), ws.dir).split(sep).join('/') : prefix
    for (const f of db.facts) {
      const fact = { ...f, file: dbPrefix ? `${dbPrefix}/${f.file}` : f.file }
      const key = factKey(fact)
      if (facts.byName.has(key)) continue
      facts.byName.set(key, fact)
      facts.facts.push(fact)
    }
  }
  const known = (kind: string, name: string) => (kind === 'connector' && ws.connectors ? ws.connectors.has(name) : undefined)
  const reads = (kind: string, file: string) => project.sources.some((s) => s.kinds.includes(kind) && s.matches(file))
  const merged = mergeContract({ ...facts, kinds: [...new Set([...project.kinds, ...fromSources.kinds])] }, contract, known, reads)
  const result = merged.facts
  if (!result.kinds?.length) delete result.kinds
  if (files.length || merged.drift.length) result.contract = { files: contract.files, drift: merged.drift }
  return { ...result, root }
}

/**
 * Uma citação explícita (`table:fila`) num token de código inline, pelos tipos citáveis. Com os fatos do workspace,
 * também os tipos que o projeto declarou (`flag:Atividade`).
 */
export function factCitation(token: string, facts?: Pick<RepoFacts, 'kinds'>): { kind: string; name: string } | null {
  const known = factKinds()
  return parseFactCitation(token.trim(), [...CITABLE_KINDS.filter((k) => known.includes(k)), ...(facts?.kinds ?? [])])
}

/**
 * A linha com cada citação trocada pelo nome (`table:fila` → `fila`) e as que não existem no código. Código inline
 * que não é citação fica como está.
 */
export function renderFactCitations(line: string, facts: RepoFacts): { text: string; missing: string[] } {
  const missing: string[] = []
  const text = line.replace(INLINE, (all, token: string) => {
    const c = factCitation(token, facts)
    if (!c) return all
    if (!facts.byName.has(factKey(c))) missing.push(token.trim())
    return `\`${c.name}\``
  })
  return { text, missing }
}

/** Texto do achado de um fato citado que não existe. */
export function missingFactMessage(token: string, facts: RepoFacts): { message: string; hint: string } {
  const c = factCitation(token, facts)!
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
      const c = factCitation(token, facts)
      if (c) {
        if (!facts.byName.has(factKey(c))) items.push({ code: 'doc-fact-missing', ...missingFactMessage(token, facts), file, line: i + 1, label: token })
        continue
      }
      const same = copyable.get(token) ?? copyable.get(token.replace(/__/g, ':'))
      if (!same || same.length !== 1) continue
      const fact = same[0]!
      items.push({
        code: 'doc-fact-copied',
        message: `${token} é ${KIND_WORD[fact.kind] ?? `um fato ${fact.kind}`} ${snapshotConnector(fact.file) ? `do snapshot do banco ${snapshotConnector(fact.file)}` : `do código (${fact.file}:${fact.line})`} escrito à mão`,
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
  publish: 'um destino de publicação',
  message: 'um tipo de mensagem',
  webhook: 'um webhook emitido',
  role: 'um papel',
  auth: 'um esquema de autenticação',
  job: 'um job',
  permission: 'uma permissão',
  database: 'um banco',
  dependency: 'uma dependência',
  infra: 'um recurso de infraestrutura',
  error: 'um código de erro'
}

export const KIND_TITLE: Record<string, string> = {
  table: 'Tabela',
  view: 'Visão',
  column: 'Coluna',
  migration: 'Migration',
  config: 'Chave',
  queue: 'Fila',
  publish: 'Publica em',
  message: 'Mensagem',
  webhook: 'Webhook',
  role: 'Papel',
  auth: 'Autenticação',
  job: 'Job',
  permission: 'Permissão',
  database: 'Banco',
  dependency: 'Pacote',
  infra: 'Recurso',
  error: 'Código de erro',
  route: 'Rota'
}

/**
 * `{{> facts <tipo> [prefixo]}}`: a tabela dos fatos de um tipo, do código, com o detalhe e o arquivo. O prefixo
 * filtra pelo começo do nome (`{{> facts config Funcionalidades}}`). null quando o tipo não existe.
 */
export function renderFactsMarkdown(facts: RepoFacts, arg: string, lang?: string): string | null {
  const T = docText(lang)
  const [kind, prefix] = arg.trim().split(/\s+/, 2) as [string, string?]
  if (!citableOf(facts).includes(kind)) return null
  const list = facts.facts.filter((f) => f.kind === kind && (!prefix || f.name.startsWith(prefix))).sort((a, b) => a.name.localeCompare(b.name))
  if (!list.length) return ''
  const cell = (s: string) => s.replace(/\|/g, '\\|')
  return [
    `| ${facts.titles?.[kind] ?? (KIND_TITLE[kind] ? T(KIND_TITLE[kind]) : kind)} | ${T('Detalhe')} | ${T('Onde')} |`,
    '| --- | --- | --- |',
    ...list.map((f) => `| \`${cell(f.name)}\` | ${cell([f.summary, factDetail(f)].filter(Boolean).join(' · '))} | ${codeWhere(f.file, f.line, T) ?? '—'} |`)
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

/**
 * Os canais de mensagem do repositório (facts/channels.ts) e a declaração de cada tipo de mensagem que passa por
 * eles, para o `{{> events}}` e o `vvpost docs asyncapi`.
 */
export async function workspaceMessaging(ws: { dir: string; root?: string }, facts?: RepoFacts & { root: string }): Promise<{ model: MessagingModel; schemas: Map<string, MessageSchema>; root: string }> {
  const read = facts ?? (await workspaceFacts(ws))
  const model = messagingModel(read.facts)
  const names = [...new Set(model.channels.flatMap((c) => c.messages))]
  if (!names.length) return { model, schemas: new Map(), root: read.root }
  const inside = resolve(read.root) === resolve(ws.dir)
  const found = await readBackendFacts(read.root, { skipDirs: inside ? [] : [ws.dir], kinds: ['message-schema'], config: { messages: names } })
  // O payload declarado no contrato (o import de AsyncAPI) vale quando o código não declara o tipo.
  return { model, schemas: schemasFromFacts([...found.facts, ...read.facts.filter((f) => f.kind === 'message-schema')]), root: read.root }
}

/**
 * O acesso por rota do repositório (facts/access.ts): cada rota com o que exige (com os marcadores de `facts.access`),
 * os papéis (fatos `role` e `facts.roles`) e os esquemas de autenticação, para o `{{> access}}` e o lint.
 */
export async function workspaceAccess(ws: { dir: string; root?: string }, facts?: RepoFacts & { root: string }): Promise<AccessModel & { root: string }> {
  const read = facts ?? (await workspaceFacts(ws))
  const project = await workspaceFactSources(ws.dir)
  const inside = resolve(read.root) === resolve(ws.dir)
  const found = await readBackendFacts(read.root, { skipDirs: inside ? [] : [ws.dir], kinds: ['route-access'], config: { access: project.access ?? [] } })
  return { ...accessModel(routesFromFacts(found.facts), read.facts, project.roles), root: read.root }
}

/**
 * As integrações externas do repositório (facts/integrations.ts) ligadas aos conectores do catálogo, para o
 * `{{> integrations}}`, o C4 de contêineres e o lint.
 */
export async function workspaceIntegrations(
  ws: { dir: string; root?: string; connectors: ReadonlyMap<string, { id: string; name: string; baseUrl?: string }>; shared?: { has(id: string): boolean } },
  facts?: RepoFacts & { root: string }
): Promise<{ model: Integration[]; root: string }> {
  const read = facts ?? (await workspaceFacts(ws))
  const connectors = [...ws.connectors.values()].filter((c) => !ws.shared?.has(c.id)).map((c) => ({ id: c.id, name: c.name, ...(c.baseUrl && { baseUrl: c.baseUrl }) }))
  return { model: integrationsModel(read.facts, connectors), root: read.root }
}
