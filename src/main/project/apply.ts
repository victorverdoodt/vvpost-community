import { mkdir, readdir, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { replaceFile } from '@vvpost/core/replace-file'
import { recordWrites } from '@vvpost/core/write-ledger'
import {
  REQUIRED_SECRET,
  SchemaId,
  validateConnector,
  validateJsonSchema,
  validateEnvironment,
  validateFlow,
  validateProfilesConfig,
  type Connector,
  type Endpoint,
  type Environment,
  type Flow,
  type ProfilesConfig,
  type QueryParam,
  type ResponseExample
} from '@vvpost/schemas'
import { BodySchemaError, bodyValue, inferBodySchema, normalizeFieldOp, parseFieldPath, setBodyField, type BodyFieldSpec } from '@vvpost/core/connectors/body-schema'
import { literalSecrets } from '@vvpost/core/connectors/edit'
import { checkBody, checkExample } from '@vvpost/core/connectors/registry'
import {
  extractSharedSchemas,
  resolveSchemaRefs,
  rootSchemaName,
  SCHEMA_NAME,
  schemaFile,
  schemaRefs,
  type SharedSchema
} from '@vvpost/core/connectors/shared-schemas'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { scenarioRefIssues } from '@vvpost/core/connectors/scenario-refs'
import { chainBasePath, compileFlows, connectorToFlows, isBaseFlow, requestFlowToEndpoint } from '@vvpost/core/flows/inherit'
import { literalFlowSecrets, loadFlows, FLOW_SUFFIX } from '@vvpost/core/flows/workspace'
import { isObkFile, legacyJsonAllowed, parseProjectFile, projectFileKind, projectFileText, twinFile } from '@vvpost/core/open-backend/files'
import { isProjectDir } from '@vvpost/core/projects'
import { visitMarks } from '@vvpost/core/schema-marks'
import { normalizeName } from '@vvpost/core/secrets'
import { endpointHash } from '../importers/spec-hash'
import { diskText, versionOf } from '../workspace/file-version'
import { describeLeaks, findSecretLeaks } from '../workspace/leak-guard'
import { mergeSecrets, readSecretsStore, renameSecrets, type SecretValue, type SecretsStore } from '../workspace/vault'
import { applyBackendObjectOp, BACKEND_OBJECT_OPS, contractChanges, contractDraft, ContractEditError, type BackendObjectOp, type ContractDraft } from '@vvpost/core/docs/facts/contract-edit'
import { contractFiles } from '@vvpost/core/docs/facts/docs'
import { aiGuard, connectorFingerprints, envSourcedConnectors, reviewOrigins, reviewReasons } from './guard'
import { ProjectOpError, type ProjectApplyResult, type ProjectChange, type ProjectOp, type ProjectOpIssue } from './ops'
import { addReviewMarks, clearReviewMarks, environmentHash, readAiEnvironments, readReviewMarks, recordAiEnvironments } from './review'
import { t } from '../i18n'
import { TEST_TAG, testTags } from '@vvpost/core/scenarios/filter'
import { deleteProfile, PROFILES_FILE, ProfileError, upsertProfile } from '@vvpost/core/scenarios/profiles'
import { loadProfiles } from '../profiles'
import {
  deleteConnectorQueries,
  deleteQueryFile,
  moveQueryFile,
  queryFileChanges,
  queryFileClashes,
  queryFileRefusal,
  renameConnectorQueries,
  upsertQueryFile,
  type QueryEntries
} from './query-files'

export const CONNECTOR_SUFFIX = '.connector.vvpost.json'
export const DOCS_SUFFIX = '.connector.vvpost.md'
const ENV_SUFFIX = '.env.json'
const ENV_OBK = '.env.obk'
/** Um lote não passa disto (uma migração grande cabe; um laço da IA não). */
export const MAX_OPS = 2000

export interface ApplyOptions {
  /** Só calcula as mudanças: nada é gravado. */
  dryRun?: boolean
  /** Quem escreve. 'ai' liga as regras do MCP (sem segredos, revisão de auth e destino). */
  actor?: 'app' | 'ai'
  /**
   * Conferência extra do que o lote acrescenta a cada arquivo (as linhas que não
   * estavam no arquivo antes); devolve o motivo da recusa.
   */
  checkText?: (path: string, added: string) => string | undefined
  /**
   * Concorrência otimista: caminho relativo → versão (versionOf) que quem escreve leu; null exige
   * que o arquivo não exista. Diferente do disco, o lote é recusado com `conflicts`.
   */
  expect?: Record<string, string | null>
}

export { versionOf }

interface Entry<T> {
  file: string
  doc: T
  /** Arquivo de onde veio, se mudou de lugar. */
  from?: string
  dirty: boolean
  /** Última operação que mexeu nele, para apontar o erro de validação. */
  op: number
  /** Conector aberto de um fluxo-base para as operações de conector; volta a fluxos no fim do lote. */
  asFlows?: FlowBacking
}

/** Os fluxos de um fluxo-base aberto como conector, e como ele era, para não regravar o que não mudou. */
interface FlowBacking {
  base: Entry<Flow>
  /** Fluxo de requisição de cada endpoint, pelo id do endpoint. */
  requests: Map<string, Entry<Flow>>
  connector: Connector
  endpoints: Map<string, Endpoint>
}

/** O projeto em memória durante o lote. */
export interface Draft {
  dir: string
  /** Os exemplos que um upsertExample do lote gravou (`conector/endpoint#exemplo`): conferidos com o schema mesmo sem mudança. */
  upsertedExamples?: Set<string>
  /** O projeto já tem arquivos em .obk: os arquivos novos do lote nascem em .obk (open-backend/files.ts). */
  obk?: boolean
  connectors: Map<string, Entry<Connector>>
  environments: Map<string, Entry<Environment>>
  flows: Map<string, Entry<Flow>>
  /** Markdown por caminho; null apaga e moveFrom copia o .md de outro conector. Só os que o lote tocou. */
  docs: Map<string, { text: string | null; moveFrom?: string; op: number }>
  /** Texto original de cada arquivo conhecido (conectores, ambientes, fluxos e docs lidos). */
  originals: Map<string, string>
  /** Arquivos do workspace que existem mas não foram carregados (inválidos ou duplicados). */
  unknownFiles: Set<string>
  /** Ambientes com id legível cujo arquivo não passa no schema: o erro diz o que corrigir. */
  invalidEnvironments: Map<string, string>
  /** Arquivos que o lote apagou. */
  deleted: Map<string, number>
  /** Secretas renomeadas no lote: o valor muda de nome no cofre depois de gravar os arquivos. */
  secretMoves?: { environmentId: string; from: string; to: string }[]
  /** Schemas apagados no lote (nome → op): as citações se conferem no fim, não na ordem das ops. */
  deletedSchemas?: Map<string, number>
  secrets: { value: SecretValue; overwrite: boolean; op: number }[]
  /** Conectores renomeados no lote: id novo → id antigo. */
  renamed: Map<string, string>
  /**
   * Conectores e endpoints que são fluxos (fluxo-base e fluxo de requisição): id ou
   * "<conector>/<endpoint>" → arquivo do fluxo. Ficam de fora das operações de conector;
   * edita-se o fluxo.
   */
  flowSources: Map<string, string>
  /** Conectores dos fluxos-base, só para conferir a herança dos outros. */
  flowBases: Map<string, Connector>
  /**
   * Conectores que este projeto só lê (id → origem): os da organização, os do Compartilhado
   * do workspace e as bases de outros projetos ("<projeto>:<id>"). Entram em flowBases.
   */
  readOnly: Map<string, string>
  /** Schemas compartilhados do projeto (schemas/<Nome>.schema.json), pelo nome. */
  schemas: Map<string, Entry<JsonSchema>>
  /** Os do Compartilhado da raiz, que um projeto cita mas não edita. */
  readOnlySchemas: Map<string, SharedSchema>
  /** Consultas de banco em .sql (query-files.ts): "<conector>/<consulta>" → arquivo e endpoint. */
  queries: QueryEntries
  /** .vvpost/profiles.json como o lote o deixa; `invalid`: o arquivo no disco não passa no schema. */
  profiles: { config: ProfilesConfig | null; dirty: boolean; op: number; invalid?: string }
  /** O contrato do backend, lido na primeira op que mexe nele. */
  contract?: ContractDraft
}

type JsonSchema = Record<string, unknown>

const OpError = ProjectOpError

/**
 * Aplica um lote de operações ao projeto (docs/mcp.md, "Editar o projeto"). As
 * operações rodam em sequência sobre uma cópia em memória; no fim tudo é validado
 * (schemas, herança, credenciais literais, segredos do vault em arquivos
 * versionados) e só então os arquivos são gravados. Com qualquer erro, nada muda.
 */
export async function applyProjectOps(dir: string, ops: ProjectOp[], options: ApplyOptions = {}): Promise<ProjectApplyResult> {
  const result: ProjectApplyResult = {
    ok: false,
    dryRun: !!options.dryRun,
    changes: [],
    errors: [],
    warnings: [],
    secrets: { stored: 0, skipped: 0 },
    review: []
  }
  if (ops.length > MAX_OPS) {
    result.errors.push({ op: -1, message: t('{length} operações no lote; o limite é {MAX_OPS}', { length: ops.length, MAX_OPS }) })
    return result
  }
  if (options.expect) {
    const conflicts: NonNullable<ProjectApplyResult['conflicts']> = []
    for (const [path, expected] of Object.entries(options.expect)) {
      if (isAbsolute(path) || normalize(path).split(/[\\/]/).includes('..')) {
        result.errors.push({ op: -1, message: t('expect: caminho fora do projeto: {path}', { path }) })
        continue
      }
      const actual = versionOf(await diskText(join(dir, path)))
      if (actual !== expected) conflicts.push({ path, expected, actual })
    }
    if (conflicts.length) result.conflicts = conflicts
    if (result.errors.length || conflicts.length) return result
  }
  const draft = await loadDraft(dir)
  if (ops.some((o) => BACKEND_OBJECT_OPS.has(String((o as { op?: unknown })?.op)))) {
    const files = await contractFiles(dir)
    for (const f of files) draft.originals.set(f.rel, f.text)
    draft.contract = contractDraft(files.map((f) => ({ file: f.rel, text: f.text })))
  }
  const original = snapshot(draft)

  ops.forEach((op, i) => {
    try {
      if (options.actor === 'ai') aiGuard.before(op, draft)
      applyOp(draft, op, i, result.warnings)
    } catch (err) {
      // Op sem um campo obrigatório (patchConnector sem id): erro de validação com o formato, não INTERNAL.
      if (err instanceof TypeError) result.errors.push({ op: i, message: t('op incompleta: falta um campo obrigatório') })
      else if (!(err instanceof OpError)) throw err
      else result.errors.push({ op: i, message: err.message })
    }
  })
  closeFlowBases(draft, result.errors)
  if (result.errors.length) return result

  if (options.actor === 'ai') aiGuard.restore(draft, original, result)
  validate(draft, original, result)
  if (options.actor === 'ai') aiGuard.after(draft, original, result)
  if (result.errors.length) return result

  const changes = await planChanges(draft, result)
  if (result.errors.length) return result

  const store = await readSecretsStore(dir).catch((): SecretsStore => ({}))
  const pending: SecretsStore = structuredClone(store)
  const toStore: SecretValue[] = []
  for (const s of draft.secrets) {
    const current = pending[s.value.environmentId]?.[s.value.variable]
    if (current !== undefined && current !== REQUIRED_SECRET && !s.overwrite) {
      result.secrets.skipped++
      continue
    }
    ;(pending[s.value.environmentId] ??= {})[s.value.variable] = s.value.value
    toStore.push(s.value)
  }
  result.secrets.stored = toStore.length
  // Secreta renomeada: o valor acompanha o nome novo no cofre, sem passar pela IA.
  for (const m of draft.secretMoves ?? []) {
    const env = pending[m.environmentId]
    if (!env || env[m.from] === undefined) continue
    env[m.to] = env[m.from]!
    delete env[m.from]
  }

  const leaks = await findSecretLeaks(
    dir,
    changes.map((c) => ({ path: c.path, content: c.after ?? null })),
    pending
  )
  if (leaks.length) result.errors.push({ op: -1, message: describeLeaks(leaks).replace(/^Commit bloqueado/, t('Gravação bloqueada')) })
  if (options.checkText) {
    for (const c of changes) {
      const had = new Set((c.before ?? '').split('\n'))
      const added = c.after?.split('\n').filter((line) => !had.has(line)).join('\n')
      const reason = added ? options.checkText(c.path, added) : undefined
      if (reason) result.errors.push({ op: touchedBy(draft, c.path), message: `${c.path}: ${reason}` })
    }
  }
  let fromEnv = new Set<string>()
  if (options.actor === 'ai') {
    // Tirar a marca x-sensitive (dado pessoal ou credencial) é decisão do usuário: com ela, o valor
    // não chega à IA.
    const marked = (texts: (string | null | undefined)[]) => {
      const fields = new Map<string, string>()
      for (const tt of texts) {
        if (!tt) continue
        try {
          visitMarks(JSON.parse(tt), (name) => fields.set(normalizeName(name), name))
        } catch {
          // não é JSON (página .md): sem schema
        }
      }
      return fields
    }
    const after = marked(changes.map((c) => c.after))
    const lost = [...marked(changes.map((c) => c.before))].filter(([key]) => !after.has(key)).map(([, name]) => name)
    if (lost.length) {
      result.errors.push({
        op: -1,
        message: t('a IA não tira a marca x-sensitive (dado pessoal ou credencial) de {x1}: quem tira é o usuário, no app ou no arquivo', { x1: lost.join(', ') })
      })
    }
  }
  if (result.errors.length) return result

  if (options.actor === 'ai') {
    // Fluxos-base entram como os conectores que eles são: a IA trocar o login, a auth ou o
    // destino de uma base pede a mesma revisão que num conector.
    const withBases = (connectors: Map<string, Connector>, flows: Iterable<Flow>) => {
      const all = new Map(connectors)
      for (const { connector } of compileFlows([...flows].map((flow) => ({ file: '', flow })), connectors).bases) all.set(connector.id, connector)
      return all
    }
    const before = connectorFingerprints(withBases(original.connectors, original.flows.values()), original.environments)
    const after = connectorFingerprints(
      withBases(new Map([...draft.connectors].map(([id, e]) => [id, e.doc])), [...draft.flows.values()].map((e) => e.doc)),
      [...draft.environments.values()].map((e) => e.doc)
    )
    // Destino e credencial que só citam ambientes que a pessoa configurou (que a IA não escreveu, neste
    // lote nem antes) não pedem revisão: a IA não inventa host nem vê o valor (envSourcedConnectors).
    const aiEnvs = await readAiEnvironments(dir)
    const originalEnvs = new Set(original.environments.map((env) => env.id))
    const trusted = new Set(
      [...draft.environments].filter(([id, e]) => !e.dirty && originalEnvs.has(id) && aiEnvs[id] !== environmentHash(draft.originals.get(e.file) ?? '')).map(([id]) => id)
    )
    const draftConnectors = withBases(new Map([...draft.connectors].map(([id, e]) => [id, e.doc])), [...draft.flows.values()].map((e) => e.doc))
    fromEnv = envSourcedConnectors(draftConnectors, [...draft.environments.values()].map((e) => e.doc), trusted)
    for (const [id, fp] of after) {
      const was = before.get(draft.renamed.get(id) ?? id)
      if (fp !== null && fp !== was && !fromEnv.has(id)) result.review.push(id)
    }
  }

  result.changes = changes
  result.ok = true
  if (options.dryRun) return result

  // A validação rodou sobre o que o lote leu; se alguém gravou um destes arquivos nesse meio
  // tempo (a pessoa no app, outro agente), gravar por cima perderia a mudança dela.
  const changed: NonNullable<ProjectApplyResult['conflicts']> = []
  for (const c of changes) {
    const now = await diskText(join(dir, c.path))
    if (now !== (c.before ?? null)) changed.push({ path: c.path, expected: versionOf(c.before), actual: versionOf(now) })
  }
  if (changed.length) {
    result.ok = false
    result.conflicts = changed
    return result
  }

  // Antes de gravar: quem vê o arquivo mudar (o app, o MCP) reconhece a gravação como do VVPost.
  recordWrites(changes.map((c) => ({ path: join(dir, c.path), text: c.after ?? null })))
  for (const c of changes) {
    const path = join(dir, c.path)
    if (c.after === undefined) continue
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${process.pid}.tmp`
    await writeFile(tmp, c.after)
    await replaceFile(tmp, path)
  }
  for (const c of changes) {
    if (c.after !== undefined) continue
    await unlink(join(dir, c.path)).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== 'ENOENT') throw err
    })
  }
  // A pasta de um fluxo-base renomeado (flows/<id>/) fica vazia: sai junto. Só pastas dentro de flows/.
  const emptied = new Set(
    changes
      .filter((c) => c.after === undefined && ((c.path.startsWith('flows/') && dirname(c.path) !== 'flows') || (c.path.startsWith('databases/') && c.path.endsWith('.sql'))))
      .map((c) => dirname(c.path))
  )
  // Da pasta mais funda para cima: databases/db.loja/relatorios/ e depois databases/db.loja/.
  for (const folder of [...emptied].flatMap((f) => (f.startsWith('databases/') ? ancestorsUpTo(f, 'databases') : [f])).sort((a, b) => b.length - a.length)) {
    const left = await readdir(join(dir, folder)).catch(() => null)
    if (left && left.length === 0) await rmdir(join(dir, folder)).catch(() => {})
  }
  if (toStore.length) await mergeSecrets(dir, toStore)
  if (draft.secretMoves?.length) await renameSecrets(dir, draft.secretMoves)
  if (options.actor === 'ai') {
    const written = new Map(changes.map((c) => [c.path, c.after]))
    await recordAiEnvironments(dir, [...draft.environments.values()].filter((e) => e.dirty && typeof written.get(e.file) === 'string').map((e) => ({ id: e.doc.id, text: written.get(e.file)! })))
  }
  if (fromEnv.size) {
    // Uma marca de antes (um host que veio da spec importada, por exemplo) perde o motivo quando o conector
    // passa a tirar destino e credencial só de ambientes da pessoa. Pedido aberto no console fica.
    const marks = await readReviewMarks(dir)
    const stale = [...fromEnv].filter((id) => marks[id] && marks[id].request === undefined && !result.review.includes(id))
    if (stale.length) result.reviewCleared = await clearReviewMarks(dir, stale)
  }
  if (result.review.length) {
    await addReviewMarks(dir, result.review, new Date(), reviewReasons(draft, result.review), reviewOrigins(draft, result.review, changes))
  }
  return result
}

// ---------------------------------------------------------------------------
// Leitura

async function loadDraft(dir: string): Promise<Draft> {
  const ws = await loadWorkspace(dir)
  const draft: Draft = {
    dir,
    connectors: new Map(),
    environments: new Map(),
    flows: new Map(),
    docs: new Map(),
    originals: new Map(),
    unknownFiles: new Set(ws.issues.map((i) => i.file)),
    invalidEnvironments: new Map(),
    deleted: new Map(),
    secrets: [],
    renamed: new Map(),
    flowSources: ws.flowSources ?? new Map(),
    flowBases: new Map(),
    readOnly: new Map(),
    schemas: new Map(),
    readOnlySchemas: new Map(),
    queries: new Map(),
    profiles: { config: null, dirty: false, op: -1 }
  }
  const profilesText = await readFile(join(dir, PROFILES_FILE), 'utf8').catch(() => undefined)
  if (profilesText !== undefined) {
    draft.originals.set(PROFILES_FILE, profilesText)
    try {
      draft.profiles.config = await loadProfiles(dir)
    } catch (err) {
      draft.profiles.invalid = (err as Error).message
    }
  }
  for (const [id, connector] of ws.connectors) {
    const file = ws.connectorFiles.get(id)!
    const from = ws.shared?.get(id)
    if (from) {
      draft.readOnly.set(id, from)
      draft.flowBases.set(id, connector)
      continue
    }
    if (draft.flowSources.has(id)) {
      draft.flowBases.set(id, connector)
      continue
    }
    const text = await readFile(join(dir, file), 'utf8')
    // O documento como está no arquivo: endpoints que vêm de fluxos de requisição não entram nele,
    // e os schemas compartilhados continuam citados.
    const own = validateConnector(parseProjectFile(file, text))
    draft.connectors.set(id, { file, doc: own.ok ? own.value : (ws.unresolved?.get(id) ?? connector), dirty: false, op: -1 })
    draft.originals.set(file, text)
  }
  const envNames = await readdir(join(dir, 'environments')).catch(() => [] as string[])
  for (const name of envNames) {
    // Com os dois formatos do mesmo ambiente, vale o .obk (como no loader).
    if (!(name.endsWith(ENV_SUFFIX) || name.endsWith(ENV_OBK)) || (name.endsWith(ENV_SUFFIX) && envNames.includes(twinFile(name)!))) continue
    const file = `environments/${name}`
    const text = await readFile(join(dir, file), 'utf8').catch(() => undefined)
    if (text === undefined) continue
    let doc: unknown
    try {
      doc = parseProjectFile(file, text)
    } catch {
      draft.unknownFiles.add(file)
      continue
    }
    const r = validateEnvironment(doc)
    if (!r.ok || draft.environments.has(r.value.id)) {
      draft.unknownFiles.add(file)
      const id = (doc as { id?: unknown } | null)?.id
      if (!r.ok && typeof id === 'string') {
        const issues = r.issues.map((x) => `${x.path} ${x.message}`).join('; ')
        draft.invalidEnvironments.set(id, t('{file} não passa no schema ({issues}); corrija o arquivo antes de editar o ambiente', { file, issues }))
      }
      continue
    }
    draft.environments.set(r.value.id, { file, doc: r.value, dirty: false, op: -1 })
    draft.originals.set(file, text)
  }
  for (const [name, s] of ws.schemas ?? []) {
    if (s.shared) {
      draft.readOnlySchemas.set(name, s)
      continue
    }
    draft.schemas.set(name, { file: s.file, doc: s.schema, dirty: false, op: -1 })
    draft.originals.set(s.file, await readFile(join(dir, s.file), 'utf8'))
  }
  for (const [k, file] of ws.querySources ?? []) {
    const cut = k.indexOf('/')
    const endpoint = ws.connectors.get(k.slice(0, cut))?.endpoints?.find((e) => e.id === k.slice(cut + 1))
    if (!endpoint) continue
    draft.queries.set(k, { file, endpoint, dirty: false, op: -1 })
    draft.originals.set(file, await readFile(join(dir, file), 'utf8'))
  }
  const flows = await loadFlows(dir)
  for (const issue of flows.issues) draft.unknownFiles.add(issue.file)
  for (const { file, flow } of flows.flows) {
    draft.flows.set(flow.id, { file, doc: flow, dirty: false, op: -1 })
    draft.originals.set(file, await readFile(join(dir, file), 'utf8'))
  }
  // Fora do modo legado (VVPOST_LEGACY_JSON), o projeto é só .obk: todo arquivo novo nasce em .obk.
  draft.obk = !legacyJsonAllowed() || [...draft.originals.keys()].some(isObkFile)
  return draft
}

export interface DraftSnapshot {
  connectors: Map<string, Connector>
  environments: Environment[]
  flows: Map<string, Flow>
  schemas: Map<string, JsonSchema>
}

function snapshot(draft: Draft): DraftSnapshot {
  return {
    connectors: new Map([...draft.connectors].map(([id, e]) => [id, structuredClone(e.doc)])),
    environments: [...draft.environments.values()].map((e) => structuredClone(e.doc)),
    flows: new Map([...draft.flows].map(([id, e]) => [id, structuredClone(e.doc)])),
    schemas: new Map([...draft.schemas].map(([name, e]) => [name, structuredClone(e.doc)]))
  }
}

const SCHEMA_KEYWORDS = ['type', '$ref', 'properties', 'items', 'oneOf', 'anyOf', 'allOf', 'enum', 'const', '$defs', 'additionalProperties', 'not', 'format', 'required', '$schema']
const SHORT_TYPES: Record<string, string> = { string: 'string', str: 'string', int: 'integer', integer: 'integer', number: 'number', float: 'number', bool: 'boolean', boolean: 'boolean', object: 'object' }

/**
 * O schema do exemplo: JSON Schema como veio, ou a forma curta que o catálogo mostra (`{ pedidos: "Pedido[]", total:
 * "int" }`), convertida. Antes a forma curta era gravada como estava, um objeto sem tipo que vale qualquer JSON, e a
 * resposta perdia a citação do schema sem aviso. O que não é nem um nem outro é recusado.
 */
function exampleSchema(draft: Draft, schema: unknown): unknown {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) throw new OpError(t('example.schema precisa ser um JSON Schema (objeto)'))
  const s = schema as Record<string, unknown>
  if (!Object.keys(s).length || Object.keys(s).some((k) => SCHEMA_KEYWORDS.includes(k))) return schema
  const lookup = schemaLookup(draft)
  const typeOf = (expr: unknown, where: string): Record<string, unknown> => {
    if (expr && typeof expr === 'object' && !Array.isArray(expr)) return objectOf(expr as Record<string, unknown>, where)
    if (typeof expr !== 'string') throw new OpError(t('example.schema.{where}: use um JSON Schema ou a forma curta ("Pedido", "Pedido[]", "string", "int")', { where }))
    const text = expr.trim()
    if (text.endsWith('[]')) return { type: 'array', items: typeOf(text.slice(0, -2), where) }
    const short = SHORT_TYPES[text.toLowerCase()]
    if (short) return { type: short }
    if (text === 'any') return {}
    if (lookup(text) !== undefined) return { $ref: `schema:${text}` }
    throw new OpError(t('example.schema.{where}: "{text}" não é um tipo nem um schema compartilhado', { where, text }))
  }
  const objectOf = (obj: Record<string, unknown>, base: string): Record<string, unknown> => {
    const properties: Record<string, unknown> = {}
    for (const [raw, expr] of Object.entries(obj)) {
      const key = raw.replace(/\?$/, '')
      properties[key] = typeOf(expr, base ? `${base}.${key}` : key)
    }
    return { type: 'object', properties }
  }
  return objectOf(s, '')
}

/** O schema compartilhado pelo nome: o do projeto (como está no lote) ou o do Compartilhado. */
const schemaLookup =
  (draft: Draft, own: ReadonlyMap<string, JsonSchema> = new Map([...draft.schemas].map(([n, e]) => [n, e.doc]))) =>
  (name: string): JsonSchema | undefined =>
    own.get(name) ?? draft.readOnlySchemas.get(name)?.schema

/**
 * Os nomes que os agentes chutam no setSchemaField e no setBodyField, do JSON Schema e de outras ferramentas:
 * `schema: "Pedido"` no lugar de name (com `name` sendo então o campo), e `value` ou `schema: {...}` no lugar de field.
 * Sem isso, cada chute custava uma volta de validação.
 */
function fieldOpAliases(op: Record<string, unknown>, draft?: Draft): void {
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  if (draft && typeof op['schema'] === 'string') {
    const known = (n: unknown) => typeof n === 'string' && (draft.schemas.has(n) || draft.readOnlySchemas.has(n))
    if (op['name'] === undefined || (!known(op['name']) && known(op['schema']))) {
      if (typeof op['name'] === 'string' && (op['path'] === undefined || op['path'] === '')) op['path'] = op['name']
      op['name'] = op['schema']
      delete op['schema']
    }
  }
  if (op['field'] === undefined) {
    for (const k of ['value', 'schema', 'spec', 'set', 'definition']) {
      if (isObj(op[k])) {
        op['field'] = op[k]
        delete op[k]
        break
      }
    }
  }
  // O nome do campo fora do path (`fieldName`, `fieldPath`, `key`), com o path vazio ou ausente: o agente pôs o campo
  // na raiz do schema (benchmark de 14/12, coluna-migration: `path: "", fieldName: "observacao"` voltava recusado).
  if (op['path'] === undefined || op['path'] === '') {
    for (const k of ['fieldName', 'fieldPath', 'key']) {
      if (typeof op[k] === 'string' && op[k]) {
        op['path'] = op[k]
        delete op[k]
        break
      }
    }
  }
  if (op['field'] === undefined) throw new OpError(t('falta field: {x1} (field: null remove o campo)', { x1: '{ "type": "string", "nullable"?: true, "required"?: true, "description"?: "..." }' }))
}

/**
 * Os nomes que os agentes chutam num endpoint, de outros formatos (fluxo, Postman, OpenAPI): `url` (ou `route`, `uri`)
 * no lugar de path, a URL inteira em vez do caminho, e os campos dentro de `request: {...}` como num nó de fluxo.
 * Sem isso, cada chute era uma volta de validação com um erro sobre o fluxo por dentro ("/nodes/0/request").
 */
export function endpointAliases(endpoint: unknown): void {
  if (typeof endpoint !== 'object' || endpoint === null || Array.isArray(endpoint)) return
  const e = endpoint as Record<string, unknown>
  const req = e['request']
  if (typeof req === 'object' && req !== null && !Array.isArray(req)) {
    for (const [k, v] of Object.entries(req)) if (e[k] === undefined) e[k] = v
    delete e['request']
  }
  if (e['path'] === undefined) {
    for (const k of ['url', 'route', 'uri', 'endpoint']) {
      if (typeof e[k] === 'string') {
        e['path'] = e[k]
        delete e[k]
        break
      }
    }
  }
  if (typeof e['method'] === 'string') e['method'] = e['method'].toUpperCase()
  queryAliases(e)
  jsonBodyAlias(e)
  // A URL inteira (https://host/v2/envios) vira o caminho; a base fica no conector.
  if (typeof e['path'] === 'string' && /^https?:\/\//i.test(e['path'])) {
    try {
      const u = new URL(e['path'])
      e['path'] = decodeURI(u.pathname) + u.search
    } catch {
      // fica como veio: a validação diz o que falta
    }
  }
}

const SCHEMA_KEYS = ['type', 'format', 'enum', 'default', 'example', 'minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'items']

/**
 * Um parâmetro de query documentado ({name, description?, required?, schema?}) do jeito que o agente escreve:
 * `type`, `format`, `enum`, `example`... fora de `schema` entram nele; `in: "query"` e o `name` repetido saem.
 */
export function queryParamOf(name: string, spec: unknown): QueryParam {
  const raw = typeof spec === 'object' && spec !== null && !Array.isArray(spec) ? { ...(spec as Record<string, unknown>) } : {}
  const out: QueryParam = { name }
  if (typeof raw['description'] === 'string') out.description = raw['description']
  if (typeof raw['required'] === 'boolean') out.required = raw['required']
  const schema: Record<string, unknown> = typeof raw['schema'] === 'object' && raw['schema'] !== null && !Array.isArray(raw['schema']) ? { ...(raw['schema'] as Record<string, unknown>) } : {}
  for (const k of SCHEMA_KEYS) if (raw[k] !== undefined && schema[k] === undefined) schema[k] = raw[k]
  if (Object.keys(schema).length) out.schema = schema
  return out
}

/**
 * `query` guarda os valores que o pedido manda (texto); o parâmetro que a API aceita e o pedido não manda vai em
 * `queryParams`. O agente que põe a definição em `query` ({ search: { type: "string", description } }) ou escreve
 * `queryParams` como ["search"] ou { search: {...} } tem o parâmetro movido para o lugar, em vez de um erro de
 * validação ("/query/search: deve ser texto ou null") que não diz onde ele vai.
 */
export function queryAliases(request: Record<string, unknown>): void {
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  let params: unknown = request['queryParams']
  if (isObj(params)) params = Object.entries(params).map(([name, spec]) => ({ ...(isObj(spec) ? spec : {}), name }))
  const list: QueryParam[] = Array.isArray(params)
    ? params.flatMap((p) => (typeof p === 'string' ? [{ name: p }] : isObj(p) && typeof p['name'] === 'string' ? [queryParamOf(p['name'], p)] : [p as QueryParam]))
    : []
  const query = request['query']
  if (isObj(query)) {
    for (const [name, value] of Object.entries(query)) {
      if (!isObj(value)) continue
      delete query[name]
      if (!list.some((p) => p?.name === name)) list.push(queryParamOf(name, value))
    }
    if (!Object.keys(query).length) delete request['query']
  }
  if (list.length) request['queryParams'] = list
  else if (params !== undefined && Array.isArray(params) && !params.length) delete request['queryParams']
}

/**
 * O corpo JSON mandado como texto ("{\"itens\": ...}") vira o objeto: gravado como string, ele ia para o .obk como bloco
 * de texto e o pedido saía com outro Content-Type. Só quando o texto é um objeto ou uma lista JSON e o pedido não
 * declara um Content-Type que não seja JSON.
 */
export function jsonBodyAlias(request: Record<string, unknown>): void {
  const body = request['body']
  if (typeof body !== 'string' || !/^\s*[[{]/.test(body)) return
  const headers = request['headers']
  const type = headers && typeof headers === 'object' && !Array.isArray(headers) ? Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] : undefined
  if (typeof type === 'string' && !/json/i.test(type)) return
  try {
    const parsed: unknown = JSON.parse(body)
    if (parsed && typeof parsed === 'object') request['body'] = parsed
  } catch {
    // não é JSON: fica o texto
  }
}

/** O que descreve o pedido e o agente costuma não repetir ao reescrever o endpoint ou o nó inteiro. */
const KEPT_REQUEST_KEYS = ['bodySchema', 'query', 'queryParams'] as const

/**
 * Reescrever o endpoint, o nó de requisição ou o fluxo inteiro sem `bodySchema`, `query` ou `queryParams` mantém o que
 * já estava declarado; `null` tira. No piloto do v2, o agente que mandava o nó de novo só com o corpo apagava em
 * silêncio a ligação com o schema e o filtro documentado. Devolve as chaves mantidas, para o aviso.
 */
export function keepRequestKeys(prev: unknown, next: unknown): string[] {
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  if (!isObj(prev) || !isObj(next)) return []
  const kept: string[] = []
  for (const k of KEPT_REQUEST_KEYS) {
    if (next[k] === null) delete next[k]
    else if (next[k] === undefined && prev[k] !== undefined) {
      next[k] = clone(prev[k])
      kept.push(k)
    }
  }
  return kept
}

/** O schema do projeto que se edita pelo nome; o do Compartilhado diz onde editar. */
function schemaEntry(draft: Draft, name: string): Entry<JsonSchema> {
  const entry = draft.schemas.get(name)
  if (entry) return entry
  const from = draft.readOnlySchemas.get(name)
  if (from) throw new OpError(t('o schema "{name}" é de {shared} ({file}) e aqui é só leitura: edite onde ele está, ou crie um "{name4}" no projeto com upsertSchema', { name, shared: from.shared, file: from.file, name4: name }))
  throw new OpError(t('o schema "{name}" não existe (schemas do projeto: {x2})', { name, x2: [...draft.schemas.keys()].join(', ') || 'nenhum' }))
}

/** Quem cita o schema: "conector <id>", "fluxo <id>" ou "schema <nome>". */
function schemaUsers(draft: Draft, name: string): string[] {
  const out: string[] = []
  for (const [id, e] of draft.connectors) if (schemaRefs(e.doc.endpoints).has(name)) out.push(`conector ${id}`)
  for (const [id, e] of draft.flows) if (schemaRefs(e.doc).has(name)) out.push(`fluxo ${id}`)
  for (const [other, e] of draft.schemas) if (other !== name && schemaRefs(e.doc).has(name)) out.push(`schema ${other}`)
  return out
}

/** A origem de spec de cada endpoint do documento e o hash que os campos dele dão agora. */
function specSources(doc: Connector | Flow): { source: { hash: string }; hash: () => string }[] {
  if ('nodes' in doc) {
    const source = doc.source && 'hash' in doc.source ? (doc.source as { hash: string }) : undefined
    if (!source) return []
    const hash = () => {
      const e = requestFlowToEndpoint(doc)
      return typeof e === 'string' ? '' : endpointHash(e)
    }
    return [{ source, hash }]
  }
  return (doc.endpoints ?? []).flatMap((e) => (e.source ? [{ source: e.source, hash: () => endpointHash(e) }] : []))
}

/** Valor vazio de um tipo, para o campo novo nos exemplos quando o field não traz example. */
const EMPTY_BY_TYPE: Record<string, unknown> = { string: '', integer: 0, number: 0, boolean: false, array: [], object: {} }

/**
 * Leva o campo de um schema compartilhado para os corpos dos exemplos de resposta que o citam: em
 * {"$ref": "schema:<name>"} direto, numa lista (items) ou dentro de outro schema compartilhado. Só
 * caminhos de objeto ("a.b"); o exemplo que já tem o campo fica como está.
 */
function fillSchemaExamples(draft: Draft, name: string, path: string, field: BodyFieldSpec | null, op: number, dry = false): string[] {
  const touched: string[] = []
  if (path.includes('[')) throw new OpError(t('fillExamples vale para caminhos de objeto ("a.b"), não de lista'))
  const keys = path.split('.')
  const value = field && (field.example !== undefined ? field.example : (EMPTY_BY_TYPE[String(field.type)] ?? null))
  const lookup = schemaLookup(draft)
  const apply = (body: Record<string, unknown>): boolean => {
    let at = body
    for (const k of keys.slice(0, -1)) {
      if (!at[k] || typeof at[k] !== 'object' || Array.isArray(at[k])) {
        if (!field) return false
        at[k] = {}
      }
      at = at[k] as Record<string, unknown>
    }
    const last = keys.at(-1)!
    if (!field) return last in at ? (delete at[last], true) : false
    if (last in at) return false
    at[last] = clone(value)
    return true
  }
  const visit = (schema: unknown, body: unknown, seen: Set<string>): boolean => {
    if (!schema || typeof schema !== 'object' || body === null || typeof body !== 'object') return false
    const s = schema as Record<string, unknown>
    const ref = typeof s['$ref'] === 'string' && s['$ref'].startsWith('schema:') ? s['$ref'].slice('schema:'.length) : undefined
    if (ref === name) return !Array.isArray(body) && apply(body as Record<string, unknown>)
    if (ref) return !seen.has(ref) && visit(lookup(ref), body, new Set([...seen, ref]))
    let changed = false
    if (Array.isArray(body)) {
      for (const item of body) changed = visit(s['items'], item, seen) || changed
      return changed
    }
    for (const [k, sub] of Object.entries((s['properties'] as Record<string, unknown> | undefined) ?? {})) {
      if (k in (body as Record<string, unknown>)) changed = visit(sub, (body as Record<string, unknown>)[k], seen) || changed
    }
    return changed
  }
  const fill = (examples: ResponseExample[] | undefined, where: string): boolean => {
    let changed = false
    for (const x of examples ?? []) {
      if (!x.schema || x.body === undefined) continue
      const parsed = typeof x.body === 'string' ? (() => { try { return JSON.parse(x.body as string) } catch { return undefined } })() : dry ? clone(x.body) : x.body
      if (parsed === undefined || !visit(x.schema, parsed, new Set())) continue
      touched.push(`${where} "${x.name}"`)
      if (dry) continue
      x.body = typeof x.body === 'string' ? JSON.stringify(parsed, null, 2) : parsed
      changed = true
    }
    return changed
  }
  for (const e of draft.flows.values()) if (fill((e.doc as Flow & { examples?: ResponseExample[] }).examples, e.doc.id) && !dry) touch(e, op)
  for (const e of draft.connectors.values()) {
    if (e.asFlows) continue
    let changed = false
    for (const endpoint of e.doc.endpoints ?? []) changed = fill(endpoint.examples, `${e.doc.id}.${endpoint.id}`) || changed
    if (changed && !dry) touch(e, op)
  }
  return touched
}

/**
 * Campo novo num schema compartilhado sem fillExamples: os exemplos de resposta que citam o schema seguem válidos (o
 * campo opcional pode faltar), mas mostram a resposta de antes. No piloto do v2, foram as afirmações falsas da série
 * longa: o aviso lista os exemplos e diz como completá-los.
 */
/** Se o campo existia e se era obrigatório, antes da op. */
function fieldState(doc: unknown, path: string): { existed: boolean; required: boolean } {
  let parts: string[]
  try {
    parts = parseFieldPath(path)
  } catch {
    return { existed: false, required: false }
  }
  let node = doc as Record<string, unknown> | undefined
  for (const part of parts.slice(0, -1)) {
    if (!node || typeof node !== 'object') return { existed: false, required: false }
    node = (part === '[]' ? node['items'] : (node['properties'] as Record<string, unknown> | undefined)?.[part]) as Record<string, unknown> | undefined
  }
  const last = parts.at(-1)!
  const props = node?.['properties'] as Record<string, unknown> | undefined
  const existed = !!props && last in props
  return { existed, required: existed && Array.isArray(node?.['required']) && (node!['required'] as unknown[]).includes(last) }
}

/**
 * Renome em duas ops (benchmark, java.alterar-endpoint): o lote tira um campo obrigatório e cria outro no
 * mesmo objeto sem required. O VVPost não adivinha que é um renome; avisa, na ordem que for.
 */
const schemaChanges = new WeakMap<Draft, { removed: Map<string, string[]>; added: Map<string, string[]> }>()

function renameWarning(draft: Draft, schema: string, path: string, was: { existed: boolean; required: boolean }, field: BodyFieldSpec | null): string | undefined {
  const parts = path.split('.')
  const name = parts.pop()!
  const key = `${schema}|${parts.join('.')}`
  const where = (n: string) => (parts.length ? `${parts.join('.')}.${n}` : n)
  let log = schemaChanges.get(draft)
  if (!log) schemaChanges.set(draft, (log = { removed: new Map(), added: new Map() }))
  const message = (removed: string, added: string) =>
    t('o campo obrigatório {removed} saiu de "{schema}" e {added} entrou sem required: se é um renome, mande required: true no setSchemaField de {added}', { removed: where(removed), added: where(added), schema })
  if (field === null && was.required) {
    log.removed.set(key, [...(log.removed.get(key) ?? []), name])
    const added = log.added.get(key)?.[0]
    return added ? message(name, added) : undefined
  }
  if (field && !was.existed && !field.required) {
    log.added.set(key, [...(log.added.get(key) ?? []), name])
    const removed = log.removed.get(key)?.[0]
    return removed ? message(removed, name) : undefined
  }
  return undefined
}

function staleExamplesWarning(draft: Draft, name: string, path: string, field: BodyFieldSpec, op: number): string | undefined {
  if (path.includes('[')) return undefined
  const stale = fillSchemaExamples(draft, name, path, field, op, true)
  if (!stale.length) return undefined
  const shown = stale.slice(0, 5).join(', ') + (stale.length > 5 ? t(' e mais {n}', { n: stale.length - 5 }) : '')
  return t('{n} exemplo(s) de resposta citam schema:{name} e não têm "{path}" ({shown}): setSchemaField {args} os completa; se a API nem sempre devolve o campo, ignore', {
    n: stale.length,
    name,
    path,
    shown,
    args: `{ name: "${name}", path: "${path}", field, fillExamples: true }`
  })
}

/** Os lugares de um conector ou fluxo que guardam JSON Schema de corpo (bodySchema e schema dos exemplos). */
function bodySchemasOf(doc: Connector | Flow): JsonSchema[] {
  const out: JsonSchema[] = []
  const examples = (list: ResponseExample[] | undefined) => {
    for (const x of list ?? []) if (x.schema) out.push(x.schema)
  }
  if ('nodes' in doc) {
    for (const n of doc.nodes) if (n.type === 'request' && n.request.bodySchema) out.push(n.request.bodySchema)
    examples(doc.examples)
  } else {
    for (const e of doc.endpoints ?? []) {
      if (e.bodySchema) out.push(e.bodySchema)
      examples(e.examples)
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Operações

const clone = <T>(v: T): T => structuredClone(v)

function readOnlyRefused(draft: Draft, id: string): void {
  const from = draft.readOnly.get(id)
  if (from) throw new OpError(t('"{id}" é de {from} e aqui é só leitura: edite onde ele está, ou crie outro id com "extends": "{id3}"', { id, from, id3: id }))
}

function flowEntry(draft: Draft, id: string): Entry<Flow> {
  const entry = draft.flows.get(id)
  if (!entry) throw new OpError(t('fluxo "{flowId}" não existe', { flowId: id }))
  return entry
}

function connectorEntry(draft: Draft, id: string): Entry<Connector> {
  readOnlyRefused(draft, id)
  const e = draft.connectors.get(id) ?? openFlowBase(draft, id)
  if (!e) {
    // "loja-api.criarPedido" é o id do fluxo de um endpoint, não de um conector.
    const dot = id.lastIndexOf('.')
    const owner = dot > 0 ? (draft.connectors.get(id.slice(0, dot)) ?? openFlowBase(draft, id.slice(0, dot))) : undefined
    const endpoint = id.slice(dot + 1)
    if (owner?.doc.endpoints?.some((x) => x.id === endpoint)) {
      throw new OpError(
        t('conector "{id}" não existe: é o endpoint "{endpoint}" do conector "{parent}"; mude-o com upsertEndpoint, setBodyField ou setBodySchema {args}', { id, endpoint, parent: id.slice(0, dot), args: `{ connectorId: "${id.slice(0, dot)}", endpointId: "${endpoint}" }` })
      )
    }
    throw new OpError(t('conector "{id}" não existe', { id }))
  }
  return e
}

const catalogOf = (draft: Draft) =>
  new Map<string, Connector>([...draft.flowBases, ...[...draft.connectors].map(([id, e]) => [id, e.doc] as const)])

/**
 * As operações de conector valem num fluxo-base: ele abre aqui como o conector que é (com os
 * endpoints dos fluxos de requisição) e, no fim do lote, closeFlowBases o devolve aos fluxos.
 */
function openFlowBase(draft: Draft, id: string): Entry<Connector> | undefined {
  // Um fluxo-base criado antes no mesmo lote (upsertFlow) ainda não está em flowSources.
  const created = draft.flows.get(id)
  const baseFile = draft.flowSources.get(id) ?? (created && isBaseFlow(created.doc) ? created.file : undefined)
  const base = baseFile ? draft.flows.get(id) : undefined
  if (!base || base.file !== baseFile) return undefined
  const children = [...draft.flows.values()].filter((f) => f.doc.extends === id && !isBaseFlow(f.doc))
  const catalog = catalogOf(draft)
  catalog.delete(id)
  const compiled = compileFlows([base, ...children].map((f) => ({ flow: f.doc, file: f.file })), catalog)
  const connector = compiled.bases[0]?.connector
  if (!connector || compiled.issues.length) {
    throw new OpError(t('"{id}" é um fluxo-base ({baseFile}) com problema ({x3}): corrija o fluxo com upsertFlow', { id, baseFile, x3: compiled.issues.map((x) => x.message).join('; ') }))
  }
  const { endpoints: _, ...own } = connector
  const backing: FlowBacking = { base, requests: new Map(), connector: own, endpoints: new Map() }
  for (const e of compiled.endpoints) {
    backing.requests.set(e.endpoint.id, draft.flows.get(e.flowId)!)
    backing.endpoints.set(e.endpoint.id, e.endpoint)
    draft.flows.delete(e.flowId)
    draft.flowSources.delete(`${id}/${e.endpoint.id}`)
  }
  draft.flows.delete(id)
  draft.flowSources.delete(id)
  draft.flowBases.delete(id)
  const endpoints = [...backing.endpoints.values()]
  const entry: Entry<Connector> = { file: base.file, doc: clone({ ...own, ...(endpoints.length && { endpoints }) }), dirty: false, op: -1, asFlows: backing }
  draft.connectors.set(id, entry)
  return entry
}

/**
 * `next` com as chaves na ordem de `prev` (o arquivo como estava), para a regravação mudar só o
 * que mudou; uma chave nova entra antes da primeira que vem depois dela em `next`.
 */
function inKeyOrder<T extends object>(next: T, prev: object): T {
  const order = Object.keys(prev).filter((k) => k in next)
  const canonical = Object.keys(next)
  for (const [i, key] of canonical.entries()) {
    if (order.includes(key)) continue
    const after = canonical.slice(i + 1).find((k) => order.includes(k))
    order.splice(after === undefined ? order.length : order.indexOf(after), 0, key)
  }
  return Object.fromEntries(order.map((k) => [k, (next as Record<string, unknown>)[k]])) as T
}

/** Devolve aos fluxos os fluxos-base abertos no lote; só regrava a base e os endpoints que mudaram. */
function closeFlowBases(draft: Draft, errors: ProjectOpIssue[]): void {
  for (const [id, entry] of [...draft.connectors]) {
    const backing = entry.asFlows
    if (!backing) continue
    const flows = connectorToFlows(entry.doc, chainBasePath(id, catalogOf(draft)))
    draft.connectors.delete(id)
    const { endpoints = [], ...own } = entry.doc
    if (flows.unsupported.length) {
      errors.push({ op: entry.op, message: t('"{id}" é um fluxo-base e o fluxo ainda não guarda: {x2}', { id, x2: flows.unsupported.join('; ') }) })
      continue
    }
    const { base } = backing
    if (!isDeepStrictEqual(own, backing.connector)) {
      if (isDeepStrictEqual(own.config, backing.connector.config)) {
        // Só o nome, a descrição, a versão, o pai ou a origem: o resto do fluxo fica como estava.
        const doc = base.doc as Flow & Record<string, unknown>
        for (const key of ['name', 'description', 'version', 'extends', 'source'] as const) {
          if (isDeepStrictEqual(own[key], backing.connector[key])) continue
          if (own[key] === undefined) delete doc[key]
          else doc[key] = own[key] as never
        }
      } else base.doc = flows.base
      touch(base, entry.op)
    }
    draft.flows.set(id, base)
    draft.flowSources.set(id, base.file)
    // Uma base na pasta dela (flows/<id>/<id>.flow.vvpost.json) recebe os endpoints novos ao lado.
    const folder = basename(dirname(base.file)) === id ? dirname(base.file) : undefined
    const requests: Entry<Flow>[] = []
    for (const endpoint of endpoints) {
      let request = backing.requests.get(endpoint.id)
      if (!request || !isDeepStrictEqual(endpoint, backing.endpoints.get(endpoint.id))) {
        const flow = flows.requests.find((r) => r.id === `${id}.${endpoint.id}`)!
        delete flow.order
        if (request) {
          flow.id = request.doc.id
          if (request.doc.order !== undefined) flow.order = request.doc.order
          // O nó guarda o id e o nome do arquivo ("req" de quem escreveu à mão): é por eles que um
          // [REDACTED_SECRET] lido volta ao valor de antes (guard.ts) e que o diff fica só no que mudou.
          const node = request.doc.nodes[0]
          if (node) Object.assign(flow.nodes[0]!, { id: node.id, name: node.name })
          request.doc = inKeyOrder(flow, request.doc)
          touch(request, entry.op)
        } else {
          const file = folder ? `${folder}/${endpoint.id}${FLOW_SUFFIX}` : `flows/${flow.id}${FLOW_SUFFIX}`
          request = { file, doc: flow, dirty: true, op: entry.op }
        }
      }
      requests.push(request)
    }
    // Um endpoint novo vai depois dos outros. Se a ordem que os arquivos dão não for a do
    // conector, renumera, gravando só os arquivos cujo order muda.
    const isNew = (i: number) => !backing.requests.has(endpoints[i]!.id)
    if (requests.every((r, i) => isNew(i) || r.doc.order !== undefined)) {
      let next = Math.max(0, ...requests.map((r) => r.doc.order ?? 0))
      requests.forEach((r, i) => {
        if (isNew(i)) r.doc.order = ++next
      })
    }
    const rank = (r: Entry<Flow>) => r.doc.order ?? Number.MAX_SAFE_INTEGER
    const compiledOrder = requests.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.r.file.localeCompare(b.r.file))
    if (compiledOrder.some(({ i }, at) => i !== at)) {
      for (const [index, r] of requests.entries()) {
        if (r.doc.order === index + 1) continue
        r.doc = { ...r.doc, order: index + 1 }
        touch(r, entry.op)
      }
    }
    for (const [index, endpoint] of endpoints.entries()) {
      const request = requests[index]!
      if (draft.flows.has(request.doc.id)) {
        errors.push({ op: entry.op, message: t('o endpoint "{id}" de "{id2}" e o fluxo "{id3}" que já existe teriam o mesmo id', { id: endpoint.id, id2: id, id3: request.doc.id }) })
        continue
      }
      draft.flows.set(request.doc.id, request)
      draft.flowSources.set(`${id}/${endpoint.id}`, request.file)
    }
    for (const [endpointId, request] of backing.requests) {
      if (!endpoints.some((e) => e.id === endpointId)) draft.deleted.set(request.file, entry.op)
    }
    draft.flowBases.set(id, entry.doc)
  }
}

function endpointOf(draft: Draft, entry: Entry<Connector>, endpointId: string): Endpoint {
  const e = entry.doc.endpoints?.find((x) => x.id === endpointId)
  const flow = draft.flowSources.get(`${entry.doc.id}/${endpointId}`)
  if (!e && flow) throw new OpError(t('o endpoint "{endpointId}" de "{id}" é um fluxo de requisição ({flow}): edite o fluxo com upsertFlow', { endpointId, id: entry.doc.id, flow }))
  const sql = e ? undefined : queryFileRefusal(draft.queries, entry.doc.id, endpointId)
  if (sql) throw new OpError(sql)
  if (!e) throw new OpError(t('endpoint "{endpointId}" não existe em "{id}"', { endpointId, id: entry.doc.id }))
  return e
}

/** Um endpoint novo não pode ter o id de um fluxo de requisição do mesmo conector. */
function endpointOfFlowRefused(draft: Draft, connectorId: string, endpointId: string): void {
  const flow = draft.flowSources.get(`${connectorId}/${endpointId}`)
  if (flow) throw new OpError(t('"{connectorId}" já tem o endpoint "{endpointId}" no fluxo de requisição {flow}', { connectorId, endpointId, flow }))
}

/** Fluxos que herdam do conector (extends). */
function flowsExtending(draft: Draft, connectorId: string): string[] {
  return [...draft.flows.values()].filter((f) => f.doc.extends === connectorId).map((f) => f.doc.id)
}

function touch<T>(entry: Entry<T>, op: number): void {
  entry.dirty = true
  entry.op = op
}

function cleanPath(target: string, suffix: string, what: string): string {
  const clean = normalize(target)
  if (isAbsolute(target) || clean.startsWith('..') || clean.split(sep).some((p) => p.startsWith('.') && p !== '.') || !clean.endsWith(suffix)) {
    if (clean.endsWith(twinFile(`x${suffix}`)!.slice(1)) && !(isAbsolute(target) || clean.startsWith('..') || clean.split(sep).some((p) => p.startsWith('.') && p !== '.'))) return clean.split(sep).join('/')
    throw new OpError(t('caminho de {what} inválido: {target} (relativo ao workspace, terminado em {suffix})', { what, target, suffix }))
  }
  return clean.split(sep).join('/')
}

/** O ambiente do lote; um arquivo inválido diz por que não dá para editar, em vez de "não existe". */
function environmentEntry(draft: Draft, id: string): Entry<Environment> {
  const entry = draft.environments.get(id)
  if (entry) return entry
  const inProject = isProjectDir(draft.dir)
  throw new OpError(
    draft.invalidEnvironments.get(id) ??
      t('ambiente "{id}" não existe{x2}', { id, x2: inProject ? t(' neste projeto; para complementar um ambiente do Compartilhado, crie antes upsertEnvironment com o mesmo id (as variáveis do projeto se somam às da raiz)') : '' })
  )
}

function envFile(id: string): string {
  return `environments/${id.replace(/^env\./, '')}${ENV_SUFFIX}`
}

export function docsFileOf(connectorFile: string): string {
  // Em .obk, a documentação continua no mesmo .md: x.connector.obk → x.connector.vvpost.md.
  if (isObkFile(connectorFile)) return docsFileOf(twinFile(connectorFile)!)
  // Um fluxo-base documenta no <nome>.flow.vvpost.md ao lado.
  if (connectorFile.endsWith(FLOW_SUFFIX)) return connectorFile.slice(0, -'.json'.length) + '.md'
  return connectorFile.slice(0, -CONNECTOR_SUFFIX.length) + DOCS_SUFFIX
}

function insertAt<T>(list: T[], item: T, index: number | undefined): void {
  if (index === undefined || index >= list.length) list.push(item)
  else list.splice(Math.max(0, index), 0, item)
}

function applyOp(draft: Draft, op: ProjectOp, i: number, warnings: ProjectOpIssue[]): void {
  if (BACKEND_OBJECT_OPS.has(op.op)) {
    try {
      for (const message of applyBackendObjectOp(draft.contract!, op as BackendObjectOp, i)) warnings.push({ op: i, message })
    } catch (err) {
      if (err instanceof ContractEditError) throw new OpError(err.message)
      throw err
    }
    return
  }
  switch (op.op) {
    case 'upsertConnector': {
      const doc = clone(op.connector)
      if (!doc || typeof doc !== 'object' || typeof doc.id !== 'string') throw new OpError(t('connector precisa de um id'))
      delete doc.$schema
      for (const endpoint of Array.isArray(doc.endpoints) ? doc.endpoints : []) endpointAliases(endpoint)
      readOnlyRefused(draft, doc.id)
      const existing = draft.connectors.get(doc.id) ?? openFlowBase(draft, doc.id)
      // Sem versão: a do conector que existe, ou a primeira (o agente não tem de onde tirar outra).
      if (doc.version === undefined) doc.version = existing?.doc.version ?? '1.0.0'
      if (existing?.asFlows && op.file) throw new OpError(t('"{id}" é um fluxo-base ({file}): o arquivo é o do fluxo', { id: doc.id, file: existing.file }))
      const file = op.file ? cleanPath(op.file, CONNECTOR_SUFFIX, 'conector') : (existing?.file ?? `connectors/${doc.id}${CONNECTOR_SUFFIX}`)
      if (existing) {
        if (file !== existing.file) moveFile(draft, existing, file)
        existing.doc = doc
        touch(existing, i)
      } else {
        draft.connectors.set(doc.id, { file, doc, dirty: true, op: i })
      }
      return
    }
    case 'patchConnector': {
      const entry = connectorEntry(draft, op.id)
      const set = op.set ?? {}
      const doc = entry.doc as Connector & Record<string, unknown>
      for (const key of ['name', 'description', 'version', 'extends', 'config', 'source'] as const) {
        if (!(key in set)) continue
        const value = set[key]
        if (value === null) delete doc[key]
        else if (key === 'config') doc.config = mergeConfig(doc.config, value as Record<string, unknown>, i, warnings) as never
        else doc[key] = clone(value) as never
      }
      touch(entry, i)
      return
    }
    case 'moveConnector': {
      const entry = connectorEntry(draft, op.id)
      if (entry.asFlows && op.file) {
        throw new OpError(t('"{id}" é um fluxo-base ({file}): o arquivo acompanha o id; para outro lugar, mova o fluxo com upsertFlow', { id: op.id, file: entry.file }))
      }
      if (op.extends !== undefined) {
        if (op.extends === null) delete entry.doc.extends
        else entry.doc.extends = op.extends
      }
      if (op.newId && op.newId !== op.id) {
        if (draft.connectors.has(op.newId) || draft.flowSources.has(op.newId) || draft.readOnly.has(op.newId)) throw new OpError(t('já existe um conector "{newId}"', { newId: op.newId }))
        draft.connectors.delete(op.id)
        entry.doc.id = op.newId
        draft.connectors.set(op.newId, entry)
        draft.renamed.set(op.newId, draft.renamed.get(op.id) ?? op.id)
        draft.renamed.delete(op.id)
        for (const child of draft.connectors.values()) {
          if (child.doc.extends === op.id) {
            child.doc.extends = op.newId
            touch(child, i)
          }
        }
        for (const flow of draft.flows.values()) {
          if (renameConnectorInFlow(flow.doc, op.id, op.newId)) touch(flow, i)
        }
        renameConnectorQueries(draft.queries, op.id, op.newId, i)
        if (entry.asFlows) renameFlowBase(draft, entry, op.id, op.newId, i)
        // O arquivo acompanha o id quando seguia a convenção connectors/<id>.connector.vvpost.json.
        else if (!op.file && asJson(entry.file) === `connectors/${op.id}${CONNECTOR_SUFFIX}`) {
          moveFile(draft, entry, like(entry.file, `connectors/${op.newId}${CONNECTOR_SUFFIX}`))
        }
      }
      if (op.file) moveFile(draft, entry, cleanPath(op.file, CONNECTOR_SUFFIX, 'conector'))
      touch(entry, i)
      return
    }
    case 'deleteConnector': {
      const entry = connectorEntry(draft, op.id)
      const children = [...draft.connectors.values()].filter((c) => c.doc.extends === op.id).map((c) => c.doc.id)
      children.push(...flowsExtending(draft, op.id))
      if (children.length) throw new OpError(t('"{id}" tem filhos ({x2}); mova ou apague os filhos antes', { id: op.id, x2: children.join(', ') }))
      draft.connectors.delete(op.id)
      draft.deleted.set(entry.from ?? entry.file, i)
      if (entry.from) draft.deleted.set(entry.file, i)
      for (const request of entry.asFlows?.requests.values() ?? []) draft.deleted.set(request.file, i)
      draft.docs.set(docsFileOf(entry.file), { text: null, op: i })
      deleteConnectorQueries(draft.queries, op.id, i, draft.deleted)
      const users = flowsUsing(draft, op.id)
      if (users.length) warnings.push({ op: i, message: t('os fluxos {x1} usam "{id}"', { x1: users.join(', '), id: op.id }) })
      return
    }
    case 'upsertEndpoint': {
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = clone(op.endpoint)
      endpointAliases(endpoint)
      if (!endpoint || typeof endpoint.id !== 'string') throw new OpError(t('endpoint precisa de um id'))
      endpointOfFlowRefused(draft, op.connectorId, endpoint.id)
      if (upsertQueryFile(draft.queries, entry.doc, endpoint, op, i, warnings, draft.deleted)) return
      const list = (entry.doc.endpoints ??= [])
      const at = list.findIndex((e) => e.id === endpoint.id)
      if (at >= 0) {
        const kept = keepRequestKeys(list[at], endpoint)
        if (kept.length) warnings.push({ op: i, message: t('o endpoint "{endpointId}" de "{connectorId}" manteve {keys}, que a op não trouxe; para tirar, mande null', { endpointId: endpoint.id, connectorId: op.connectorId, keys: kept.join(', ') }) })
        if (endpoint.scenarios === undefined && op.keepScenarios !== false && list[at]!.scenarios) {
          endpoint.scenarios = list[at]!.scenarios
        }
        if (endpoint.examples === undefined && op.keepScenarios !== false && list[at]!.examples) {
          endpoint.examples = list[at]!.examples
        }
        if (op.index !== undefined && op.index !== at) {
          list.splice(at, 1)
          insertAt(list, endpoint, op.index)
        } else list[at] = endpoint
      } else insertAt(list, endpoint, op.index)
      touch(entry, i)
      return
    }
    case 'setQueryParam': {
      if (typeof op.name !== 'string' || !op.name.trim()) throw new OpError(t('setQueryParam precisa de name (o nome do parâmetro de query)'))
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      const list = [...(endpoint.queryParams ?? [])]
      const at = list.findIndex((p) => p.name === op.name)
      // O parâmetro que o pedido manda fica em query (com valor), não em queryParams: tirar com param null tira de lá
      // também, em vez de um erro que mandava o agente procurar outra op (benchmark de 07/12, corrigir-doc).
      const sent = endpoint.query && Object.prototype.hasOwnProperty.call(endpoint.query, op.name)
      if (op.param === null && sent) {
        const query = { ...endpoint.query }
        delete query[op.name]
        if (Object.keys(query).length) endpoint.query = query
        else delete endpoint.query
      }
      if (op.param === null) {
        if (at < 0 && !sent) throw new OpError(t('o endpoint "{endpointId}" não tem o parâmetro de query "{name}"', { endpointId: op.endpointId, name: op.name }))
        if (at >= 0) list.splice(at, 1)
      } else {
        const param = queryParamOf(op.name, op.param)
        if (at >= 0) list[at] = param
        else list.push(param)
      }
      if (list.length) endpoint.queryParams = list
      else delete endpoint.queryParams
      touch(entry, i)
      return
    }
    case 'moveEndpoint': {
      const from = connectorEntry(draft, op.connectorId)
      const to = op.toConnectorId ? connectorEntry(draft, op.toConnectorId) : from
      if (moveQueryFile(draft.queries, from.doc, to.doc, op.endpointId, op.newId ?? op.endpointId, i)) {
        const newId = op.newId ?? op.endpointId
        for (const flow of draft.flows.values()) {
          if (moveEndpointInFlow(flow.doc, from.doc.id, op.endpointId, to.doc.id, newId)) touch(flow, i)
        }
        return
      }
      const endpoint = endpointOf(draft, from, op.endpointId)
      const newId = op.newId ?? endpoint.id
      if (draft.queries.has(`${to.doc.id}/${newId}`)) throw new OpError(t('já existe o endpoint "{newId}" em "{id}"', { newId, id: to.doc.id }))
      if ((to !== from || newId !== endpoint.id) && to.doc.endpoints?.some((e) => e.id === newId)) {
        throw new OpError(t('já existe o endpoint "{newId}" em "{id}"', { newId, id: to.doc.id }))
      }
      endpointOfFlowRefused(draft, to.doc.id, newId)
      from.doc.endpoints = from.doc.endpoints!.filter((e) => e !== endpoint)
      if (!from.doc.endpoints.length) delete from.doc.endpoints
      endpoint.id = newId
      insertAt((to.doc.endpoints ??= []), endpoint, op.index)
      touch(from, i)
      touch(to, i)
      for (const flow of draft.flows.values()) {
        if (moveEndpointInFlow(flow.doc, from.doc.id, op.endpointId, to.doc.id, newId)) touch(flow, i)
      }
      return
    }
    case 'deleteEndpoint': {
      const entry = connectorEntry(draft, op.connectorId)
      if (!deleteQueryFile(draft.queries, op.connectorId, op.endpointId, i, draft.deleted)) {
        const endpoint = endpointOf(draft, entry, op.endpointId)
        entry.doc.endpoints = entry.doc.endpoints!.filter((e) => e !== endpoint)
        if (!entry.doc.endpoints.length) delete entry.doc.endpoints
        touch(entry, i)
      }
      const users = flowsUsing(draft, op.connectorId, op.endpointId)
      if (users.length) warnings.push({ op: i, message: t('os fluxos {x1} usam o endpoint "{endpointId}"', { x1: users.join(', '), endpointId: op.endpointId }) })
      return
    }
    case 'upsertScenario': {
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      const scenario = clone(op.scenario)
      if (!scenario || typeof scenario.id !== 'string') throw new OpError(t('scenario precisa de um id'))
      const list = (endpoint.scenarios ??= [])
      const at = list.findIndex((s) => s.id === scenario.id)
      if (at >= 0) list[at] = scenario
      else list.push(scenario)
      touch(entry, i)
      return
    }
    case 'deleteScenario': {
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      const before = endpoint.scenarios?.length ?? 0
      endpoint.scenarios = (endpoint.scenarios ?? []).filter((s) => s.id !== op.scenarioId)
      if (endpoint.scenarios.length === before) throw new OpError(t('cenário "{scenarioId}" não existe em "{endpointId}"', { scenarioId: op.scenarioId, endpointId: op.endpointId }))
      if (!endpoint.scenarios.length) delete endpoint.scenarios
      touch(entry, i)
      return
    }
    case 'setBodySchema': {
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      let schema = op.schema ?? undefined
      if (op.fromBody) {
        const body = bodyValue(endpoint.body)
        if (body === undefined) throw new OpError(t('o endpoint "{endpointId}" não tem corpo padrão em JSON para gerar o schema', { endpointId: op.endpointId }))
        schema = inferBodySchema(body)
      }
      if (schema !== undefined && (typeof schema !== 'object' || Array.isArray(schema))) throw new OpError(t('schema precisa ser um objeto JSON Schema'))
      if (schema) endpoint.bodySchema = clone(schema)
      else delete endpoint.bodySchema
      touch(entry, i)
      return
    }
    case 'setBodyField': {
      fieldOpAliases(op as unknown as Record<string, unknown>)
      Object.assign(op, normalizeFieldOp(op.path, op.field))
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      // O corpo é um schema compartilhado: o campo muda nele, para todos os endpoints que o citam.
      const shared = rootSchemaName(endpoint.bodySchema)
      if (shared !== undefined) {
        applyOp(draft, { op: 'setSchemaField', name: shared, path: op.path, field: op.field }, i, warnings)
        const users = schemaUsers(draft, shared)
        warnings.push({ op: i, message: t('o corpo de "{connectorId}/{endpointId}" é o schema compartilhado "{shared}": o campo mudou em {x4}, que vale para {x5}', { connectorId: op.connectorId, endpointId: op.endpointId, shared, x4: schemaFile(shared), x5: users.join(', ') }) })
        return
      }
      try {
        const next = setBodyField(endpoint.bodySchema, op.path, op.field)
        if (next) endpoint.bodySchema = next
        else delete endpoint.bodySchema
      } catch (err) {
        if (err instanceof BodySchemaError) throw new OpError(err.message)
        throw err
      }
      touch(entry, i)
      return
    }
    case 'upsertSchema': {
      if (typeof op.name !== 'string' || !SCHEMA_NAME.test(op.name)) {
        throw new OpError(t('nome de schema inválido: "{x1}" (letras, números, _, . e -, começando por letra ou _)', { x1: String(op.name) }))
      }
      if (!op.schema || typeof op.schema !== 'object' || Array.isArray(op.schema)) throw new OpError(t('schema precisa ser um objeto JSON Schema'))
      const doc = clone(op.schema)
      if (rootSchemaName(doc) === op.name) {
        throw new OpError(t('o schema "{name}" não pode ser só a citação dele mesmo; mande o schema inteiro ou mude um campo com setSchemaField', { name: op.name }))
      }
      const existing = draft.schemas.get(op.name)
      if (existing) {
        const before = Object.keys((existing.doc as { properties?: Record<string, unknown> }).properties ?? {})
        existing.doc = doc
        touch(existing, i)
        for (const [key, sub] of Object.entries((doc as { properties?: Record<string, unknown> }).properties ?? {})) {
          if (before.includes(key) || !sub || typeof sub !== 'object') continue
          const stale = staleExamplesWarning(draft, op.name, key, sub as BodyFieldSpec, i)
          if (stale) warnings.push({ op: i, message: stale })
        }
        return
      }
      const root = draft.readOnlySchemas.get(op.name)
      if (root) warnings.push({ op: i, message: t('o schema "{name}" do projeto passa a valer aqui no lugar do de {shared}', { name: op.name, shared: root.shared }) })
      draft.deleted.delete(schemaFile(op.name))
      draft.schemas.set(op.name, { file: schemaFile(op.name), doc, dirty: true, op: i })
      return
    }
    case 'deleteSchema': {
      const entry = schemaEntry(draft, op.name)
      draft.schemas.delete(op.name)
      ;(draft.deletedSchemas ??= new Map()).set(op.name, i)
      draft.deleted.set(entry.file, i)
      return
    }
    case 'setSchemaField': {
      fieldOpAliases(op as unknown as Record<string, unknown>, draft)
      Object.assign(op, normalizeFieldOp(op.path, op.field))
      const entry = schemaEntry(draft, op.name)
      const was = fieldState(entry.doc, op.path)
      try {
        entry.doc = setBodyField(entry.doc, op.path, op.field) ?? { type: 'object' }
      } catch (err) {
        if (err instanceof BodySchemaError) throw new OpError(err.message)
        throw err
      }
      touch(entry, i)
      const renamed = renameWarning(draft, op.name, op.path, was, op.field)
      if (renamed) warnings.push({ op: i, message: renamed })
      if (op.fillExamples) fillSchemaExamples(draft, op.name, op.path, op.field, i)
      // O campo que saiu do schema sai também dos exemplos que o citam: antes ficava neles, e só o campo novo avisava.
      else if (!op.field && op.fillExamples !== false && !op.path.includes('[')) {
        const cleaned = fillSchemaExamples(draft, op.name, op.path, null, i)
        if (cleaned.length) warnings.push({ op: i, message: t('{field} saiu também de {n} exemplo(s) que citam {name}: {list}', { field: op.path, n: cleaned.length, name: op.name, list: cleaned.slice(0, 5).join(', ') }) })
      }
      // Obrigatório, o exemplo sem ele sai do schema e o aviso de exemplo fora do schema já diz o mesmo.
      else if (op.field && op.fillExamples !== false && !op.field.required) {
        const stale = staleExamplesWarning(draft, op.name, op.path, op.field, i)
        if (stale) warnings.push({ op: i, message: stale })
      }
      return
    }
    case 'extractSchemas': {
      const minUses = op.minUses ?? 2
      if (!Number.isInteger(minUses) || minUses < 1) throw new OpError(t('minUses precisa ser um inteiro a partir de 1'))
      const docs: (Entry<Connector> | Entry<Flow>)[] = [...draft.connectors.values(), ...draft.flows.values()]
      const before = docs.map((e) => JSON.stringify(e.doc))
      // Endpoints de spec ainda como vieram dela: o hash acompanha, para a reimportação não ver edição.
      const fromSpec = docs.flatMap((e) => specSources(e.doc).filter((x) => x.source.hash === x.hash()))
      const existing = new Map<string, JsonSchema>([...[...draft.readOnlySchemas].map(([n, s]) => [n, s.schema] as const), ...[...draft.schemas].map(([n, e]) => [n, e.doc] as const)])
      const found = extractSharedSchemas(docs.flatMap((e) => bodySchemasOf(e.doc)), existing, minUses)
      for (const x of fromSpec) x.source.hash = x.hash()
      docs.forEach((e, at) => {
        if (JSON.stringify(e.doc) !== before[at]) touch(e as Entry<unknown>, i)
      })
      for (const [name, schema] of found.schemas) {
        draft.deleted.delete(schemaFile(name))
        draft.schemas.set(name, { file: schemaFile(name), doc: schema, dirty: true, op: i })
      }
      const summary = [...found.uses].map(([name, n]) => `${name} (${n})`).join(', ')
      warnings.push({ op: i, message: summary ? t('schemas compartilhados citados no lugar das cópias: {summary}', { summary }) : t('nenhum schema repetido para compartilhar') })
      return
    }
    case 'upsertExample': {
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      const example = clone(op.example)
      if (!example || typeof example.id !== 'string') throw new OpError(t('example precisa de um id'))
      const list = (endpoint.examples ??= [])
      const at = list.findIndex((e) => e.id === example.id)
      if (example.schema === null) delete example.schema
      else if (example.schema !== undefined) example.schema = exampleSchema(draft, example.schema) as typeof example.schema
      // O exemplo trocado sem schema fica com o de antes: o schema não sai sem querer, e a resposta diz que ficou.
      else if (at >= 0 && list[at]!.schema !== undefined) {
        example.schema = list[at]!.schema
        const kept = rootSchemaName(example.schema as never) ?? JSON.stringify(example.schema).slice(0, 80)
        warnings.push({ op: i, message: t('exemplo "{id}": manteve o schema de antes ({kept}); para trocar, mande schema; para tirar, schema: null', { id: example.id, kept }) })
      }
      ;(draft.upsertedExamples ??= new Set()).add(`${op.connectorId}/${op.endpointId}#${example.id}`)
      if (at >= 0) list[at] = example
      else list.push(example)
      touch(entry, i)
      return
    }
    case 'deleteExample': {
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      const before = endpoint.examples?.length ?? 0
      endpoint.examples = (endpoint.examples ?? []).filter((e) => e.id !== op.exampleId)
      if (endpoint.examples.length === before) throw new OpError(t('exemplo "{exampleId}" não existe em "{endpointId}"', { exampleId: op.exampleId, endpointId: op.endpointId }))
      if (!endpoint.examples.length) delete endpoint.examples
      touch(entry, i)
      return
    }
    case 'upsertEnvironment': {
      const incoming = clone(op.environment)
      if (!incoming || typeof incoming.id !== 'string') throw new OpError(t('environment precisa de um id'))
      const existing = draft.environments.get(incoming.id)
      if (!existing && draft.invalidEnvironments.has(incoming.id)) throw new OpError(draft.invalidEnvironments.get(incoming.id)!)
      if (!existing) {
        const doc: Environment = {
          id: incoming.id,
          name: incoming.name,
          ...(incoming.description !== undefined && { description: incoming.description }),
          ...(typeof incoming.protected === 'boolean' && { protected: incoming.protected }),
          ...(incoming.database && { database: incoming.database }),
          variables: incoming.variables ?? {}
        }
        draft.environments.set(incoming.id, { file: envFile(incoming.id), doc, dirty: true, op: i })
        return
      }
      const doc = existing.doc
      if (incoming.name !== undefined) doc.name = incoming.name
      if (incoming.description !== undefined) doc.description = incoming.description
      if (incoming.protected === null) delete doc.protected
      else if (typeof incoming.protected === 'boolean') doc.protected = incoming.protected
      if (incoming.database === null || (incoming.database && Object.keys(incoming.database).length === 0)) delete doc.database
      else if (incoming.database) doc.database = incoming.database
      for (const [name, variable] of Object.entries(incoming.variables ?? {})) {
        const current = doc.variables[name]
        if (current && !op.overwriteValues) {
          // Valor, tipo e isSecret ficam os do projeto; descrição e placeholder vêm do novo.
          const { isSecret: _isSecret, ...rest } = variable
          const merged = { ...rest, type: current.type, value: current.value, ...(current.isSecret && { isSecret: true }) }
          // Igual ao que já está: mantém o objeto (e a ordem das chaves), para não regravar o arquivo à toa.
          doc.variables[name] = (isDeepStrictEqual(merged, current) ? current : merged) as never
        } else {
          doc.variables[name] = variable
        }
      }
      touch(existing, i)
      return
    }
    case 'deleteEnvironment': {
      const entry = environmentEntry(draft, op.id)
      draft.environments.delete(op.id)
      draft.deleted.set(entry.file, i)
      return
    }
    case 'setVariable': {
      const entry = environmentEntry(draft, op.environmentId)
      const vars = entry.doc.variables
      const current = vars[op.name]
      const secret = op.secret ?? current?.isSecret ?? false
      const keepValue = current !== undefined && !op.overwrite && !(secret && !current.isSecret)
      let next: Environment['variables'][string]
      if (secret) {
        next = { type: 'string', value: REQUIRED_SECRET, isSecret: true }
      } else {
        const value = keepValue ? current!.value : (op.value ?? current?.value ?? '')
        if (value === REQUIRED_SECRET) throw new OpError(t('{name}: {REQUIRED_SECRET} só vale para variáveis secretas', { name: op.name, REQUIRED_SECRET }))
        next = { type: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string', value } as never
      }
      const description = op.description ?? current?.description
      const placeholder = op.placeholder ?? current?.placeholder
      vars[op.name] = { ...next, ...(description !== undefined && { description }), ...(placeholder !== undefined && { placeholder }) }
      if (secret && op.value !== undefined) {
        // O valor vai para o vault, nunca para o arquivo versionado.
        draft.secrets.push({
          value: { environmentId: op.environmentId, variable: op.name, value: String(op.value) },
          overwrite: !!op.overwrite,
          op: i
        })
      }
      touch(entry, i)
      return
    }
    case 'deprecateEndpoint': {
      const entry = connectorEntry(draft, op.connectorId)
      // O endpoint guardado como fluxo de requisição leva os mesmos campos no arquivo do fluxo.
      const flowFile = entry.doc.endpoints?.some((x) => x.id === op.endpointId) ? undefined : draft.flowSources.get(`${op.connectorId}/${op.endpointId}`)
      const flowOf = flowFile ? [...draft.flows.values()].find((f) => f.file === flowFile) : undefined
      const endpoint = (flowOf?.doc ?? endpointOf(draft, entry, op.endpointId)) as Pick<Endpoint, 'deprecated' | 'sunset' | 'successor' | 'description' | 'examples'>
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(op.sunset ?? '')
      const day = m && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59))
      if (!m || !day || day.getUTCDate() !== Number(m[3])) throw new OpError(t('sunset é a data em que o endpoint sai do ar, AAAA-MM-DD'))
      if (op.successor !== undefined && (typeof op.successor !== 'string' || !op.successor.trim())) throw new OpError(t('successor é o endpoint ou a URL que substitui este'))
      // O dia e o substituto ficam em campos: a documentação, o {{> deprecations}}, o {{> changes}} e a OpenAPI leem de lá.
      endpoint.deprecated = true
      endpoint.sunset = op.sunset
      if (op.successor) endpoint.successor = op.successor.trim()
      else delete endpoint.successor
      // A nota que a versão antiga desta op punha na descrição sai: o endpoint já mostra o mesmo.
      if (endpoint.description) {
        const kept = endpoint.description.split('\n\n').filter((p) => p && !p.startsWith(t('Obsoleto: sai do ar em')))
        if (kept.length) endpoint.description = kept.join('\n\n')
        else delete endpoint.description
      }
      const headers: Record<string, string> = {
        Deprecation: 'true',
        Sunset: day.toUTCString(),
        ...(op.successor && /^https?:\/\//.test(op.successor) && { Link: `<${op.successor}>; rel="successor-version"` })
      }
      const success = (endpoint.examples ?? []).filter((e) => e.status >= 200 && e.status < 300)
      for (const example of success) example.headers = { ...example.headers, ...headers }
      if (!success.length) warnings.push({ op: i, message: t('"{endpointId}" não tem exemplo de sucesso: os headers de obsoleto não foram descritos', { endpointId: op.endpointId }) })
      if (flowOf) touch(flowOf, i)
      else touch(entry, i)
      return
    }
    case 'renameVariable': {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(op.to ?? '')) throw new OpError(t('nome de variável inválido: "{name}"', { name: String(op.to) }))
      if (op.from === op.to) throw new OpError(t('from e to são o mesmo nome'))
      const entries = op.environmentId ? [environmentEntry(draft, op.environmentId)] : [...draft.environments.values()]
      const having = entries.filter((e) => op.from in e.doc.variables)
      if (!having.length && op.environmentId) throw new OpError(t('variável "{name}" não existe em "{environmentId}"', { name: op.from, environmentId: op.environmentId }))
      if (!having.length) throw new OpError(t('variável "{name}" não existe em nenhum ambiente', { name: op.from }))
      for (const entry of having) {
        if (op.to in entry.doc.variables) throw new OpError(t('"{environmentId}" já tem a variável "{name}"', { environmentId: entry.doc.id, name: op.to }))
        const vars = entry.doc.variables
        entry.doc.variables = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k === op.from ? op.to : k, v])) as typeof vars
        if (vars[op.from]?.isSecret) (draft.secretMoves ??= []).push({ environmentId: entry.doc.id, from: op.from, to: op.to })
        touch(entry, i)
      }
      return
    }
    case 'deleteVariable': {
      const entry = environmentEntry(draft, op.environmentId)
      if (!(op.name in entry.doc.variables)) throw new OpError(t('variável "{name}" não existe em "{environmentId}"', { name: op.name, environmentId: op.environmentId }))
      delete entry.doc.variables[op.name]
      touch(entry, i)
      return
    }
    case 'upsertFlow': {
      const doc = clone(op.flow)
      if (!doc || typeof doc.id !== 'string') throw new OpError(t('flow precisa de um id'))
      delete doc.$schema
      // Uma base com o id de um conector só de leitura trocaria, aqui, o que é de outro lugar.
      if (doc.defaults || doc.nodes?.some((n) => n.type === 'request' && n.cache)) readOnlyRefused(draft, doc.id)
      if (draft.connectors.get(doc.id)?.asFlows) throw new OpError(t('"{id}" foi editado como conector neste lote; mande o fluxo em outro lote', { id: doc.id }))
      const existing = draft.flows.get(doc.id)
      const file = op.file ? cleanPath(op.file, FLOW_SUFFIX, 'fluxo') : (existing?.file ?? `flows/${doc.id}${FLOW_SUFFIX}`)
      if (existing) {
        if (file !== existing.file) moveFile(draft, existing, file)
        for (const node of doc.nodes ?? []) {
          const prev = existing.doc.nodes.find((n) => n.id === node.id)
          if (prev?.type !== 'request' || node.type !== 'request') continue
          const kept = keepRequestKeys(prev.request, node.request)
          if (kept.length) warnings.push({ op: i, message: t('o nó "{nodeId}" de "{flowId}" manteve {keys}, que a op não trouxe; para tirar, mande null', { nodeId: node.id, flowId: doc.id, keys: kept.join(', ') }) })
        }
        existing.doc = doc
        touch(existing, i)
      } else draft.flows.set(doc.id, { file, doc, dirty: true, op: i })
      return
    }
    case 'upsertFlowCase':
    case 'deleteFlowCase': {
      const entry = draft.flows.get(op.flowId)
      if (!entry) throw new OpError(t('fluxo "{flowId}" não existe', { flowId: op.flowId }))
      const cases = [...(entry.doc.cases ?? [])]
      if (op.op === 'deleteFlowCase') {
        const at = cases.findIndex((c) => c.id === op.caseId)
        if (at < 0) throw new OpError(t('caso "{caseId}" não existe em "{flowId}"', { caseId: op.caseId, flowId: op.flowId }))
        cases.splice(at, 1)
      } else {
        const c = clone(op.case)
        if (!c || typeof c.id !== 'string') throw new OpError(t('case precisa de um id'))
        const at = cases.findIndex((x) => x.id === c.id)
        if (at >= 0) cases[at] = c
        else cases.splice(op.index ?? cases.length, 0, c)
      }
      entry.doc = { ...entry.doc, cases }
      if (cases.length === 0) delete entry.doc.cases
      touch(entry, i)
      return
    }
    case 'setFlowDependsOn': {
      const entry = draft.flows.get(op.flowId)
      if (!entry) throw new OpError(t('fluxo "{flowId}" não existe', { flowId: op.flowId }))
      const refs = op.dependsOn ?? []
      if (!Array.isArray(refs) || refs.some((r) => typeof r !== 'string')) throw new OpError(t('dependsOn precisa ser uma lista de "<fluxo>", "<fluxo>#<caso>" ou "#<caso>"'))
      if (op.caseId === undefined) {
        const { dependsOn: _old, ...rest } = entry.doc
        entry.doc = refs.length ? { ...rest, dependsOn: [...new Set(refs)] } : rest
      } else {
        const cases = [...(entry.doc.cases ?? [])]
        const at = cases.findIndex((c) => c.id === op.caseId)
        if (at < 0) throw new OpError(t('caso "{caseId}" não existe em "{flowId}"', { caseId: op.caseId, flowId: op.flowId }))
        const { dependsOn: _old, ...rest } = cases[at]!
        cases[at] = refs.length ? { ...rest, dependsOn: [...new Set(refs)] } : rest
        entry.doc = { ...entry.doc, cases }
      }
      touch(entry, i)
      return
    }
    case 'setTestTags': {
      const raw = op.tags ?? []
      if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string' || !TEST_TAG.test(x))) {
        throw new OpError(t('tags precisa ser uma lista de tags com letras, números e . _ : - (ex.: ["smoke", "pagamentos"])'))
      }
      const tags = testTags(raw)
      const withTags = <T extends { tags?: string[] }>(item: T): T => {
        const { tags: _old, ...rest } = item
        return (tags.length ? { ...rest, tags } : rest) as T
      }
      if (op.flowId !== undefined) {
        const entry = draft.flows.get(op.flowId)
        if (!entry) throw new OpError(t('fluxo "{flowId}" não existe', { flowId: op.flowId }))
        if (op.caseId === undefined) entry.doc = withTags(entry.doc)
        else {
          const cases = [...(entry.doc.cases ?? [])]
          const at = cases.findIndex((c) => c.id === op.caseId)
          if (at < 0) throw new OpError(t('caso "{caseId}" não existe em "{flowId}"', { caseId: op.caseId, flowId: op.flowId }))
          cases[at] = withTags(cases[at]!)
          entry.doc = { ...entry.doc, cases }
        }
        touch(entry, i)
        return
      }
      if (op.connectorId === undefined || op.endpointId === undefined || op.scenarioId === undefined) {
        throw new OpError(t('setTestTags precisa de flowId (e caseId) ou de connectorId, endpointId e scenarioId'))
      }
      const entry = connectorEntry(draft, op.connectorId)
      const endpoint = endpointOf(draft, entry, op.endpointId)
      const at = (endpoint.scenarios ?? []).findIndex((s) => s.id === op.scenarioId)
      if (at < 0) throw new OpError(t('cenário "{scenarioId}" não existe em "{endpointId}"', { scenarioId: op.scenarioId, endpointId: op.endpointId }))
      endpoint.scenarios![at] = withTags(endpoint.scenarios![at]!)
      touch(entry, i)
      return
    }
    case 'patchFlow': {
      // O fluxo-base de um conector ("loja-api") é o conector: nome, descrição e versão vão pelo patchConnector.
      if (!draft.flows.has(op.id) && (draft.connectors.has(op.id) || openFlowBase(draft, op.id))) {
        const set = (op.set ?? {}) as Record<string, unknown>
        const unknown = Object.keys(set).filter((k) => !['name', 'description', 'version'].includes(k))
        if (unknown.length) throw new OpError(t('"{id}" é um conector: {fields} vão pelo patchConnector', { id: op.id, fields: unknown.join(', ') }))
        return applyOp(draft, { op: 'patchConnector', id: op.id, set } as ProjectOp, i, warnings)
      }
      const entry = flowEntry(draft, op.id)
      const set = (op.set ?? {}) as Record<string, unknown>
      const allowed = ['name', 'description', 'version', 'extends', 'order', 'defaults', 'hints', 'requiresAuth', 'deprecated', 'sunset', 'successor', 'tags']
      const unknown = Object.keys(set).filter((k) => !allowed.includes(k))
      if (unknown.length) throw new OpError(t('patchFlow não muda {fields}: os nós vão por upsertFlowNode, as arestas por setFlowEdges e os casos por upsertFlowCase', { fields: unknown.join(', ') }))
      if (set['name'] === null) throw new OpError(t('o fluxo precisa de um name'))
      if (set['defaults']) readOnlyRefused(draft, op.id)
      const doc = { ...entry.doc } as Record<string, unknown>
      for (const [k, v] of Object.entries(set)) {
        if (v === null) delete doc[k]
        else if (v !== undefined) doc[k] = clone(v)
      }
      entry.doc = doc as unknown as Flow
      touch(entry, i)
      return
    }
    case 'upsertFlowNode': {
      const entry = flowEntry(draft, op.flowId)
      const node = clone(op.node)
      if (!node || typeof node.id !== 'string') throw new OpError(t('node precisa de um id'))
      if (node.type === 'request' && typeof node.request === 'object' && node.request !== null) {
        queryAliases(node.request as unknown as Record<string, unknown>)
        jsonBodyAlias(node.request as unknown as Record<string, unknown>)
      }
      if (node.type === 'request' && node.cache) readOnlyRefused(draft, op.flowId)
      const nodes = [...entry.doc.nodes]
      const at = nodes.findIndex((n) => n.id === node.id)
      const prev = at >= 0 ? nodes[at] : undefined
      if (prev?.type === 'request' && node.type === 'request') {
        const kept = keepRequestKeys(prev.request, node.request)
        if (kept.length) warnings.push({ op: i, message: t('o nó "{nodeId}" de "{flowId}" manteve {keys}, que a op não trouxe; para tirar, mande null', { nodeId: node.id, flowId: op.flowId, keys: kept.join(', ') }) })
      }
      if (at >= 0) nodes[at] = node
      else {
        if (op.after !== undefined && !nodes.some((n) => n.id === op.after)) throw new OpError(t('nó "{nodeId}" não existe em "{flowId}"', { nodeId: op.after, flowId: op.flowId }))
        nodes.splice(op.index ?? nodes.length, 0, node)
      }
      let edges = entry.doc.edges
      if (op.after !== undefined && !(edges ?? []).some((e) => e.from === op.after && e.to === node.id)) edges = [...(edges ?? []), { from: op.after, to: node.id }]
      entry.doc = { ...entry.doc, nodes, ...(edges && { edges }) }
      touch(entry, i)
      return
    }
    case 'deleteFlowNode': {
      const entry = flowEntry(draft, op.flowId)
      if (!entry.doc.nodes.some((n) => n.id === op.nodeId)) throw new OpError(t('nó "{nodeId}" não existe em "{flowId}"', { nodeId: op.nodeId, flowId: op.flowId }))
      const nodes = entry.doc.nodes.filter((n) => n.id !== op.nodeId)
      const edges = (entry.doc.edges ?? []).filter((e) => e.from !== op.nodeId && e.to !== op.nodeId)
      const { edges: _old, ...rest } = entry.doc
      entry.doc = { ...rest, nodes, ...(edges.length && { edges }) }
      touch(entry, i)
      return
    }
    case 'setFlowEdges': {
      const entry = flowEntry(draft, op.flowId)
      if (!Array.isArray(op.edges)) throw new OpError(t('edges precisa ser uma lista de arestas (from, to e branch)'))
      const ids = new Set(entry.doc.nodes.map((n) => n.id))
      for (const e of op.edges) {
        for (const end of [e?.from, e?.to]) if (!ids.has(end)) throw new OpError(t('nó "{nodeId}" não existe em "{flowId}"', { nodeId: String(end), flowId: op.flowId }))
      }
      const { edges: _old, ...rest } = entry.doc
      entry.doc = { ...rest, ...(op.edges.length && { edges: clone(op.edges) }) }
      touch(entry, i)
      return
    }
    case 'migrateConnector': {
      if (draft.flowSources.has(op.id) || draft.connectors.get(op.id)?.asFlows) throw new OpError(t('"{id}" já é um fluxo-base', { id: op.id }))
      const entry = connectorEntry(draft, op.id)
      const catalog = catalogOf(draft)
      const { base, requests, unsupported } = connectorToFlows(entry.doc, chainBasePath(op.id, catalog))
      if (unsupported.length) throw new OpError(t('"{id}" ainda não cabe no formato de fluxos: {x2}', { id: op.id, x2: unsupported.join('; ') }))
      catalog.delete(op.id)
      const folder = `flows/${op.id}`
      const files = new Map<Flow, string>([[base, `${folder}/${op.id}${FLOW_SUFFIX}`]])
      for (const r of requests) files.set(r, `${folder}/${r.id.slice(op.id.length + 1)}${FLOW_SUFFIX}`)
      // Os fluxos de requisição que já herdavam do conector continuam endpoints dele.
      const children = [...draft.flows.values()]
        .filter((f) => f.doc.extends === op.id && !isBaseFlow(f.doc))
        .map((f) => ({ flow: f.doc, file: f.file }))
      const compiled = compileFlows([...[...files].map(([flow, file]) => ({ flow, file })), ...children], catalog)
      if (compiled.issues.length || !compiled.bases[0]) {
        throw new OpError(t('"{id}" não converte: {x2}', { id: op.id, x2: compiled.issues.map((x) => x.message).join('; ') || t('a base não compila') }))
      }
      for (const [flow] of files) {
        const taken = draft.flows.get(flow.id)
        if (taken) throw new OpError(t('já existe o fluxo "{id}" ({file})', { id: flow.id, file: taken.file }))
      }
      draft.connectors.delete(op.id)
      draft.deleted.set(entry.from ?? entry.file, i)
      if (entry.from) draft.deleted.set(entry.file, i)
      for (const [flow, file] of files) draft.flows.set(flow.id, { file, doc: flow, dirty: true, op: i })
      // A documentação vai para o .flow.vvpost.md da base; sem .md, nada é criado (planChanges).
      const oldDocs = docsFileOf(entry.file)
      const moved = draft.docs.get(oldDocs)
      draft.docs.set(oldDocs, { text: null, op: i })
      draft.docs.set(docsFileOf(files.get(base)!), moved?.text != null ? { ...moved, op: i } : { text: null, moveFrom: oldDocs, op: i })
      // Daqui em diante no lote (e na validação do fim), o conector é o da base.
      const connector = compiled.bases[0].connector
      draft.flowBases.set(op.id, { ...connector, endpoints: compiled.endpoints.map((e) => e.endpoint) })
      draft.flowSources.set(op.id, files.get(base)!)
      for (const e of compiled.endpoints) draft.flowSources.set(`${op.id}/${e.endpoint.id}`, e.file)
      return
    }
    case 'deleteFlow': {
      // flowId, como nas outras ops de fluxo, também vale.
      const id = op.id ?? (op as { flowId?: string }).flowId
      if (typeof id !== 'string') throw new OpError(t('deleteFlow pede id (o id do fluxo)'))
      const entry = draft.flows.get(id)
      if (!entry) throw new OpError(t('fluxo "{id}" não existe', { id }))
      draft.flows.delete(id)
      draft.deleted.set(entry.file, i)
      return
    }
    case 'writeDoc': {
      const entry = connectorEntry(draft, op.connectorId)
      if (typeof op.markdown !== 'string') throw new OpError(t('markdown precisa ser texto'))
      draft.docs.set(docsFileOf(entry.file), { text: op.markdown === '' ? null : op.markdown, op: i })
      return
    }
    case 'upsertProfile':
    case 'deleteProfile': {
      if (draft.profiles.invalid) throw new OpError(t('{message}; corrija o arquivo antes de editar os perfis', { message: draft.profiles.invalid }))
      try {
        if (op.op === 'deleteProfile') draft.profiles.config = deleteProfile(draft.profiles.config, op.id)
        else {
          if (!op.profile || typeof op.profile !== 'object' || typeof op.profile.id !== 'string') throw new OpError(t('profile precisa de um id'))
          draft.profiles.config = upsertProfile(draft.profiles.config, clone(op.profile))
        }
      } catch (err) {
        if (err instanceof ProfileError) throw new OpError(err.message)
        throw err
      }
      draft.profiles.dirty = true
      draft.profiles.op = i
      return
    }
    case 'storeSecret': {
      const env = environmentEntry(draft, op.environmentId)
      if (!env.doc.variables[op.variable]?.isSecret) {
        throw new OpError(t('"{variable}" não é uma variável secreta de "{environmentId}"; crie com setVariable secret: true', { variable: op.variable, environmentId: op.environmentId }))
      }
      draft.secrets.push({
        value: { environmentId: op.environmentId, variable: op.variable, value: op.value },
        overwrite: !!op.overwrite,
        op: i
      })
      return
    }
    default:
      throw new OpError(t('operação desconhecida: {x1}', { x1: String((op as { op?: unknown }).op) }))
  }
}

/**
 * config do patchConnector por chave, não inteiro: mudar a baseUrl ou um header não exige reenviar
 * a auth (nem a apaga sem querer). null numa chave a remove; headers mesclam pelo nome, e a lista
 * [{name, value}] que o agente costuma mandar vira o objeto do formato.
 */
function mergeConfig(current: unknown, patch: Record<string, unknown>, op: number, warnings: { op: number; message: string }[]): Record<string, unknown> {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new OpError(t('config precisa ser um objeto (as chaves mandadas trocam as de agora; null remove)'))
  const out: Record<string, unknown> = { ...((current as Record<string, unknown> | undefined) ?? {}) }
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) {
      delete out[key]
      continue
    }
    // tls mescla por campo, como headers: {"tls": {"insecure": true}} não apaga o certificado (null remove um campo).
    if (key === 'tls' && typeof value === 'object' && !Array.isArray(value)) {
      const merged: Record<string, unknown> = { ...((out['tls'] as Record<string, unknown> | undefined) ?? {}) }
      for (const [field, v] of Object.entries(value as Record<string, unknown>)) {
        if (v === null) delete merged[field]
        else merged[field] = clone(v)
      }
      if (Object.keys(merged).length) out['tls'] = merged
      else delete out['tls']
      continue
    }
    if (key !== 'headers') {
      out[key] = clone(value)
      continue
    }
    let headers = value as unknown
    if (Array.isArray(headers)) {
      if (!headers.every((h) => h && typeof h === 'object' && typeof h.name === 'string')) {
        throw new OpError(t('config.headers é um objeto {"Nome": "valor"} (null remove um header), não uma lista'))
      }
      headers = Object.fromEntries(headers.map((h: { name: string; value?: unknown }) => [h.name, h.value ?? null]))
      warnings.push({ op, message: t('config.headers veio como lista [{name, value}] e foi gravado no formato {"Nome": "valor"}') })
    }
    if (!headers || typeof headers !== 'object') throw new OpError(t('config.headers é um objeto {"Nome": "valor"} (null remove um header)'))
    const merged: Record<string, unknown> = { ...((out['headers'] as Record<string, unknown> | undefined) ?? {}) }
    for (const [name, v] of Object.entries(headers)) {
      if (v === null) delete merged[name]
      else if (typeof v !== 'string') throw new OpError(t('config.headers.{name} precisa ser texto (um valor ou {{VAR}})', { name }))
      else merged[name] = v
    }
    if (Object.keys(merged).length) out['headers'] = merged
    else delete out['headers']
  }
  return out
}

/** Muda o arquivo de um conector ou fluxo; a documentação do conector vai junto. */
function moveFile(draft: Draft, entry: Entry<Connector> | Entry<Flow>, file: string): void {
  if (file === entry.file) return
  const isConnector = projectFileKind(entry.file)?.kind === 'connector'
  entry.from ??= entry.file
  if (isConnector) {
    const oldDocs = docsFileOf(entry.file)
    const moved = draft.docs.get(oldDocs)
    draft.docs.set(oldDocs, { text: null, op: entry.op })
    // Sem um texto novo no lote, o .md antigo é lido em planChanges.
    draft.docs.set(docsFileOf(file), moved ?? { text: null, moveFrom: oldDocs, op: entry.op })
  }
  entry.file = file
}

/**
 * Renomeia um fluxo-base aberto como conector: o id da base, o prefixo e o extends dos fluxos de
 * requisição e os arquivos que seguiam a convenção (flows/<id>/<id>.flow.vvpost.json e a pasta, ou
 * flows/<id>.flow.vvpost.json e flows/<id>.<endpoint>.flow.vvpost.json), com o .md da base junto.
 */
function renameFlowBase(draft: Draft, entry: Entry<Connector>, from: string, to: string, op: number): void {
  const backing = entry.asFlows!
  const { base } = backing
  base.doc = { ...base.doc, id: to }
  backing.connector = { ...backing.connector, id: to }
  touch(base, op)
  const inFolder = asJson(base.file) === `flows/${from}/${from}${FLOW_SUFFIX}`
  const flat = asJson(base.file) === `flows/${from}${FLOW_SUFFIX}`
  // As regras valem sobre o nome em JSON; o arquivo continua no formato em que estava.
  const target = (file: string): string => like(file, jsonTarget(asJson(file)))
  const jsonTarget = (file: string): string => {
    if (inFolder && file.startsWith(`flows/${from}/`)) {
      const name = file.slice(`flows/${from}/`.length)
      const renamed = name === `${from}${FLOW_SUFFIX}` ? `${to}${FLOW_SUFFIX}` : name
      return ['flows', to, renamed].join('/')
    }
    if (flat && (file === `flows/${from}${FLOW_SUFFIX}` || file.startsWith(`flows/${from}.`))) return `flows/${to}${file.slice(`flows/${from}`.length)}`
    return file
  }
  if (inFolder || flat) {
    const oldDocs = docsFileOf(base.file)
    moveFile(draft, base, target(base.file))
    const moved = draft.docs.get(oldDocs)
    draft.docs.set(oldDocs, { text: null, op })
    draft.docs.set(docsFileOf(base.file), moved ?? { text: null, moveFrom: oldDocs, op })
    entry.file = base.file
  }
  for (const [endpointId, request] of backing.requests) {
    const doc = { ...request.doc, extends: to }
    if (doc.id === `${from}.${endpointId}`) doc.id = `${to}.${endpointId}`
    request.doc = doc
    touch(request, op)
    moveFile(draft, request, target(request.file))
  }
  // Um fluxo de requisição que já apontava para o id novo antes do rename (um replaceReferences
  // "transnorte" → "nortelog" no mesmo lote troca o extends) não está entre os requests: vai junto igual.
  const handled = new Set<Entry<Flow>>(backing.requests.values())
  for (const [id, flow] of [...draft.flows]) {
    if (handled.has(flow) || flow.doc.extends !== to || isBaseFlow(flow.doc)) continue
    const renamed = id.startsWith(`${from}.`) ? `${to}.${id.slice(from.length + 1)}` : id
    if (renamed !== id && draft.flows.has(renamed)) continue
    if (renamed !== id) {
      flow.doc = { ...flow.doc, id: renamed }
      draft.flows.delete(id)
      draft.flows.set(renamed, flow)
    }
    const file = target(flow.file)
    if (renamed === id && file === flow.file) continue
    touch(flow, op)
    moveFile(draft, flow, file)
  }
}

function renameConnectorInFlow(flow: Flow, from: string, to: string): boolean {
  let changed = false
  if (flow.extends === from) {
    flow.extends = to
    changed = true
  }
  for (const node of flow.nodes) {
    const target = node.type === 'request' ? node.request : node.type === 'plugin' ? node.plugin : undefined
    if (target && 'connector' in target && target.connector === from) {
      target.connector = to
      changed = true
    }
  }
  return changed
}

function moveEndpointInFlow(flow: Flow, fromConnector: string, fromEndpoint: string, toConnector: string, toEndpoint: string): boolean {
  let changed = false
  for (const node of flow.nodes) {
    if (node.type === 'request' && node.request.connector === fromConnector && node.request.endpoint === fromEndpoint) {
      node.request.connector = toConnector
      node.request.endpoint = toEndpoint
      changed = true
    }
    // O nó Consulta que usa a consulta salva (plugin.query) acompanha o id e o banco dela.
    if (node.type === 'plugin' && node.plugin.connector === fromConnector && node.plugin.query === fromEndpoint) {
      node.plugin.connector = toConnector
      node.plugin.query = toEndpoint
      changed = true
    }
  }
  return changed
}

/**
 * Os perfis que o lote mudou: o schema, nenhuma variável secreta em vars (o arquivo vai para o Git) e,
 * como aviso, ambiente ou fluxo que não existe no projeto.
 */
function validateProfiles(draft: Draft, result: ProjectApplyResult, fmt: (issues: { path: string; message: string }[]) => string): void {
  const { config, dirty, op } = draft.profiles
  if (!dirty || !config) return
  const r = validateProfilesConfig({ $schema: SchemaId.Profiles, ...config })
  if (!r.ok) {
    result.errors.push({ op, message: t('{file} inválido: {issues}', { file: PROFILES_FILE, issues: fmt(r.issues) }) })
    return
  }
  const environments = [...draft.environments.values()].map((e) => e.doc)
  for (const p of config.profiles) {
    const secret = Object.keys(p.vars ?? {}).filter((name) => environments.some((env) => env.variables[name]?.isSecret))
    if (secret.length) result.errors.push({ op, message: t('perfil "{id}": vars não aceita variável secreta ({names}); o arquivo vai para o Git', { id: p.id, names: secret.join(', ') }) })
    for (const id of p.environments ?? []) {
      if (id !== 'all' && !draft.environments.has(id)) result.warnings.push({ op, message: t('perfil "{profile}": ambiente "{id}" não existe no projeto', { profile: p.id, id }) })
    }
    for (const id of p.select?.flows ?? []) {
      if (!draft.flows.has(id)) result.warnings.push({ op, message: t('perfil "{profile}": fluxo "{id}" não existe no projeto', { profile: p.id, id }) })
    }
  }
}

function flowsUsing(draft: Draft, connectorId: string, endpointId?: string): string[] {
  return [...draft.flows.values()]
    .filter((f) =>
      f.doc.nodes.some((n) =>
        n.type === 'request'
          ? n.request.connector === connectorId && (endpointId === undefined || n.request.endpoint === endpointId)
          : n.type === 'plugin' && n.plugin.connector === connectorId && (endpointId === undefined || n.plugin.query === endpointId)
      )
    )
    .map((f) => f.doc.id)
}

// ---------------------------------------------------------------------------
// Validação

/**
 * As bases que vêm de fora dos fluxos compilados. Uma base que está entre eles compila de novo
 * a partir do arquivo; passada também como conector, o compileFlows a ignora como id repetido e
 * os endpoints dela somem da validação (o corpo e os exemplos deixavam de ser conferidos).
 */
function basesOutside(draft: Draft, flows: Iterable<Flow>): Map<string, Connector> {
  const own = new Set([...flows].filter(isBaseFlow).map((f) => f.id))
  return new Map([...draft.flowBases].filter(([id]) => !own.has(id)))
}

/** Os conectores com os endpoints dos fluxos de requisição, como o catálogo os lê. */
function withEndpoints(connectors: Map<string, Connector>, compiled: ReturnType<typeof compileFlows>): Map<string, Connector> {
  const out = new Map(connectors)
  for (const { connector } of compiled.bases) if (!out.has(connector.id)) out.set(connector.id, { ...connector, endpoints: [] })
  for (const { connectorId, endpoint } of compiled.endpoints) {
    const parent = out.get(connectorId)
    if (parent) out.set(connectorId, { ...parent, endpoints: [...(parent.endpoints ?? []), endpoint] })
  }
  return out
}

function validate(draft: Draft, original: DraftSnapshot, result: ProjectApplyResult): void {
  const fmt = (issues: { path: string; message: string }[]) =>
    issues.slice(0, 5).map((x) => `${x.path || '/'}: ${x.message}${/\/query\/[^/]+$/.test(x.path) ? t(' (query leva o valor que o pedido manda; para documentar um parâmetro que a API aceita, use a op setQueryParam {connectorId, endpointId, name, param: {description?, required?, type?}})') : ''}`).join('; ')
  validateProfiles(draft, result, fmt)
  result.errors.push(...queryFileClashes(draft.queries, draft.connectors))
  for (const [id, e] of draft.connectors) {
    if (!e.dirty) continue
    const r = validateConnector(e.doc)
    if (!r.ok) {
      result.errors.push({ op: e.op, message: `conector "${id}" inválido: ${fmt(r.issues)}` })
      continue
    }
    const literals = literalSecrets(r.value)
    if (literals.length) {
      result.errors.push({
        op: e.op,
        message: t('credencial escrita direto no conector "{id}" ({literals}); use uma variável {{NOME}} de um ambiente, marcada como segredo', { id, literals: literals.join(', ') })
      })
    }
  }
  const final = new Map<string, Connector>([...draft.flowBases, ...[...draft.connectors].map(([id, e]) => [id, e.doc] as const)])
  for (const [id, e] of draft.connectors) {
    // Herança quebrada que já existia antes do lote não é culpa dele.
    const wasOk = original.connectors.has(draft.renamed.get(id) ?? id) ? chainOk(draft.renamed.get(id) ?? id, original.connectors) : true
    if (wasOk && !chainOk(id, final)) {
      result.errors.push({ op: e.op, message: chainError(id, final) })
    }
  }
  for (const [id, e] of draft.environments) {
    if (!e.dirty) continue
    const r = validateEnvironment(e.doc)
    if (!r.ok) result.errors.push({ op: e.op, message: `ambiente "${id}" inválido: ${fmt(r.issues)}` })
  }
  // Os fluxos como o catálogo os lê: bases criadas no lote contam para os nós, e um fluxo de
  // requisição do lote que não vira endpoint diz por quê (antes, só o catálogo mostrava, depois).
  const compiled = compileFlows(
    [...draft.flows.values()].map((e) => ({ flow: e.doc, file: e.file })),
    basesOutside(draft, [...draft.flows.values()].map((e) => e.doc))
  )
  const withFlowBases = new Map(final)
  for (const { connector } of compiled.bases) {
    if (withFlowBases.has(connector.id)) continue
    const endpoints = compiled.endpoints.filter((x) => x.connectorId === connector.id).map((x) => x.endpoint)
    withFlowBases.set(connector.id, { ...connector, endpoints })
  }
  // Referências entre cenários que o run só acharia rodando (dependsOn sem alvo, capture lida como
  // variável): só as que o lote criou viram erro.
  const refsBefore = withEndpoints(original.connectors, compileFlows([...original.flows.values()].map((flow) => ({ flow, file: '' })), basesOutside(draft, original.flows.values())))
  const known = new Set(scenarioRefIssues(refsBefore.values(), original.environments).map((i) => i.message))
  for (const issue of scenarioRefIssues(withFlowBases.values(), [...draft.environments.values()].map((e) => e.doc))) {
    if (known.has(issue.message)) continue
    const flow = draft.flows.get(`${issue.connectorId}.${issue.endpointId}`)
    result.errors.push({ op: flow?.dirty ? flow.op : (draft.connectors.get(issue.connectorId)?.op ?? draft.flows.get(issue.connectorId)?.op ?? -1), message: issue.message })
  }
  const dirtyByFile = new Map([...draft.flows.values()].filter((e) => e.dirty).map((e) => [e.file, e] as const))
  for (const issue of compiled.issues) {
    const e = dirtyByFile.get(issue.file)
    const doc = e?.doc as (Flow & { scenarios?: unknown[]; examples?: unknown[] }) | undefined
    // Só o nó que não cabe num endpoint (pathParams, followRedirects...): com cenários ou exemplos,
    // eles seriam ignorados em silêncio. O resto das issues o catálogo já mostra.
    if (!e || !doc?.extends || !issue.message.includes(t('o nó de "{id}"', { id: doc.id }))) continue
    if (doc.scenarios?.length || doc.examples?.length) {
      result.errors.push({ op: e.op, message: t('fluxo "{id}" não vira endpoint de "{extends}" (os cenários e exemplos seriam ignorados): {message}', { id: doc.id, extends: doc.extends, message: issue.message }) })
    } else result.warnings.push({ op: e.op, message: t('fluxo "{id}" não vira endpoint de "{extends}": {message}', { id: doc.id, extends: doc.extends, message: issue.message }) })
  }
  for (const [id, e] of draft.flows) {
    if (!e.dirty) continue
    const r = validateFlow(e.doc)
    if (!r.ok) {
      result.errors.push({ op: e.op, message: `fluxo "${id}" inválido: ${fmt(r.issues)}` })
      continue
    }
    const literals = literalFlowSecrets(r.value)
    if (literals.length) {
      result.errors.push({
        op: e.op,
        message: t('credencial escrita direto no fluxo "{id}" ({literals}); use uma variável {{NOME}} de um ambiente, marcada como segredo', { id, literals: literals.join(', ') })
      })
    }
    for (const node of e.doc.nodes) {
      const ref = node.type === 'request' ? node.request : node.type === 'plugin' ? node.plugin : undefined
      const connectorId = ref?.connector
      if (!connectorId) continue
      const connector = withFlowBases.get(connectorId)
      if (!connector) {
        result.warnings.push({ op: e.op, message: t('fluxo "{id}", nó "{name}": conector "{connectorId}" não existe', { id, name: node.name, connectorId }) })
      } else if (node.type === 'request' && node.request.endpoint && !connector.endpoints?.some((x) => x.id === node.request.endpoint)) {
        result.warnings.push({ op: e.op, message: t('fluxo "{id}", nó "{name}": endpoint "{endpoint}" não existe em "{connectorId}"', { id, name: node.name, endpoint: node.request.endpoint, connectorId }) })
      }
    }
  }
  // Schemas compartilhados: o que o lote gravou precisa compilar, e toda citação nova, existir.
  const lookup = schemaLookup(draft)
  const lookupBefore = schemaLookup(draft, original.schemas)
  for (const [name, e] of draft.schemas) {
    if (!e.dirty) continue
    const r = validateJsonSchema(resolveSchemaRefs(e.doc, lookup), null)
    const broken = !r.ok && r.issues.find((x) => x.path === '' && x.message.startsWith(t('schema inválido')))
    const why = broken && (/Maximum call stack/.test(broken.message) ? t('as citações de schema fecham um ciclo sem conteúdo') : broken.message.replace(/^schema inválido: /, ''))
    if (broken) result.errors.push({ op: e.op, message: `schema "${name}" inválido: ${why}` })
  }
  // Um schema apagado não pode ficar citado por nada do projeto, nem pelo que o lote não tocou; a ordem
  // das ops não importa (apagar antes de trocar a citação, no mesmo lote, vale).
  const stillCited = new Set<string>()
  for (const [name, op] of draft.deletedSchemas ?? []) {
    if (draft.schemas.has(name)) continue
    const users = schemaUsers(draft, name)
    if (users.length) {
      stillCited.add(name)
      result.errors.push({ op, message: t('o schema "{name}" é citado por {x2}; troque as citações antes de apagar', { name, x2: users.join(', ') }) })
    }
  }
  const cites = (what: string, refs: Set<string>, op: number) => {
    for (const name of refs) {
      if (!lookup(name) && !stillCited.has(name)) result.errors.push({ op, message: t('{what} cita o schema "{name}", que não existe (crie com upsertSchema)', { what, name }) })
    }
  }
  for (const [id, e] of draft.connectors) if (e.dirty) cites(`o conector "${id}"`, schemaRefs(e.doc.endpoints), e.op)
  for (const [id, e] of draft.flows) if (e.dirty) cites(`o fluxo "${id}"`, schemaRefs(e.doc), e.op)
  for (const [name, e] of draft.schemas) if (e.dirty) cites(`o schema "${name}"`, schemaRefs(e.doc), e.op)

  // Corpo padrão fora do bodySchema: o vvpost validate do CI reprova. Só o que o lote mudou
  // (num schema compartilhado mudado, todos os endpoints que o citam).
  const before = defaultBodies(
    original.connectors,
    compileFlows(
      [...original.flows.values()].map((flow) => ({ flow, file: '' })),
      basesOutside(draft, original.flows.values())
    ),
    lookupBefore
  )
  const after = defaultBodies(new Map([...draft.connectors].map(([id, e]) => [id, e.doc] as const)), compiled, lookup)
  const flowOps = new Map([...draft.flows.values()].map((e) => [e.file, e.op] as const))
  for (const [key, now] of after) {
    const [connectorId] = key.split('/') as [string]
    const was = before.get(`${draft.renamed.get(connectorId) ?? connectorId}${key.slice(connectorId.length)}`)
    if (was && isDeepStrictEqual(was.value, now.value)) continue
    const issues = checkBody(now.value.schema, now.value.body)
    if (!issues.length) continue
    const op = now.file ? (flowOps.get(now.file) ?? -1) : (draft.connectors.get(connectorId)?.op ?? -1)
    result.warnings.push({ op, message: t('endpoint "{key}": corpo padrão fora do bodySchema ({x2}); o vvpost validate do CI reprova', { key, x2: fmt(issues) }) })
  }
  // Resposta de exemplo fora do schema dela: idem, só os exemplos que o lote mudou.
  const examplesBefore = responseExamples(
    original.connectors,
    compileFlows(
      [...original.flows.values()].map((flow) => ({ flow, file: '' })),
      basesOutside(draft, original.flows.values())
    ),
    lookupBefore
  )
  for (const [key, now] of responseExamples(new Map([...draft.connectors].map(([id, e]) => [id, e.doc] as const)), compiled, lookup)) {
    const [connectorId] = key.split('/') as [string]
    const was = examplesBefore.get(`${draft.renamed.get(connectorId) ?? connectorId}${key.slice(connectorId.length)}`)
    // O exemplo que o lote gravou de novo, igual, também confere: o agente o reenviou achando que corrigia.
    if (was && isDeepStrictEqual(was.value, now.value) && !draft.upsertedExamples?.has(key)) continue
    const issues = checkExample(now.value)
    if (!issues.length) continue
    const op = now.file ? (flowOps.get(now.file) ?? -1) : (draft.connectors.get(connectorId)?.op ?? -1)
    const endpoint = key.slice(0, key.lastIndexOf('#'))
    result.warnings.push({
      op,
      message: t('endpoint "{endpoint}": exemplo de resposta "{name}" fora do schema dele ({x3}); o vvpost validate do CI reprova{x4}', { endpoint, name: now.value.name, x3: fmt(issues), x4: /obrigatório ausente/.test(fmt(issues)) && draft.schemas.size ? t(' (um campo novo de schema compartilhado entra nos exemplos com setSchemaField { fillExamples: true })') : '' })
    })
  }

  const files = new Map<string, string>()
  const claim = (file: string, what: string, op: number) => {
    const other = files.get(file)
    if (other) result.errors.push({ op, message: t('{what} e {other} usariam o mesmo arquivo {file}', { what, other, file }) })
    else files.set(file, what)
  }
  for (const [id, e] of draft.connectors) claim(e.file, `o conector "${id}"`, e.op)
  for (const [id, e] of draft.environments) claim(e.file, `o ambiente "${id}"`, e.op)
  for (const [id, e] of draft.flows) claim(e.file, `o fluxo "${id}"`, e.op)
  for (const [name, e] of draft.schemas) claim(e.file, `o schema "${name}"`, e.op)
}

/**
 * Corpo padrão e bodySchema (com os schemas compartilhados resolvidos) de cada endpoint que tem os
 * dois: "<conector>/<endpoint>" → valores e arquivo do fluxo de requisição.
 */
function defaultBodies(connectors: ReadonlyMap<string, Connector>, flows: ReturnType<typeof compileFlows>, lookup: (name: string) => JsonSchema | undefined) {
  const out = new Map<string, { value: { body: unknown; schema: Record<string, unknown> }; file?: string }>()
  const add = (connectorId: string, e: Endpoint, file?: string) => {
    if (e.bodySchema && e.body !== undefined) {
      out.set(`${connectorId}/${e.id}`, { value: { body: e.body, schema: resolveSchemaRefs(e.bodySchema, lookup) }, ...(file && { file }) })
    }
  }
  for (const [id, c] of connectors) for (const e of c.endpoints ?? []) add(id, e)
  for (const x of flows.endpoints) add(x.connectorId, x.endpoint, x.file)
  return out
}

/** Os exemplos de resposta com schema (resolvido), por conector/endpoint#exemplo. */
function responseExamples(connectors: ReadonlyMap<string, Connector>, flows: ReturnType<typeof compileFlows>, lookup: (name: string) => JsonSchema | undefined) {
  const out = new Map<string, { value: ResponseExample; file?: string }>()
  const add = (connectorId: string, e: Endpoint, file?: string) => {
    for (const x of e.examples ?? []) {
      if (x.schema) out.set(`${connectorId}/${e.id}#${x.id}`, { value: { ...x, schema: resolveSchemaRefs(x.schema, lookup) }, ...(file && { file }) })
    }
  }
  for (const [id, c] of connectors) for (const e of c.endpoints ?? []) add(id, e)
  for (const x of flows.endpoints) add(x.connectorId, x.endpoint, x.file)
  return out
}

function chainOk(id: string, catalog: ReadonlyMap<string, Connector>): boolean {
  const seen = new Set<string>()
  for (let current: string | undefined = id; current; current = catalog.get(current)?.extends) {
    if (seen.has(current) || !catalog.has(current)) return false
    seen.add(current)
  }
  return true
}

function chainError(id: string, catalog: ReadonlyMap<string, Connector>): string {
  const seen: string[] = []
  for (let current: string | undefined = id; current; current = catalog.get(current)?.extends) {
    if (seen.includes(current)) return t('herança circular: {x1}', { x1: [...seen, current].join(' → ') })
    if (!catalog.has(current)) return t('"{x1}" herda de "{current}", que não existe no projeto', { x1: seen.at(-1), current })
    seen.push(current)
  }
  return t('herança inválida em "{id}"', { id })
}

// ---------------------------------------------------------------------------
// Arquivos

const json = (schema: string, doc: object) => {
  const { $schema: _, ...rest } = doc as Record<string, unknown>
  return `${JSON.stringify({ $schema: schema, ...rest }, null, 2)}\n`
}

/** O texto no formato do arquivo: no .obk sem o $schema (o tipo do arquivo já diz o que ele é). */
const fileText = (file: string, schema: string | undefined, doc: object) => {
  if (!isObkFile(file)) return schema ? json(schema, doc) : `${JSON.stringify(doc, null, 2)}\n`
  const { $schema: _, ...rest } = doc as Record<string, unknown>
  return projectFileText(file, schema ? rest : doc)
}

/** O nome em JSON de um arquivo do projeto (as convenções de nome são escritas assim). */
const asJson = (file: string): string => (isObkFile(file) ? (twinFile(file) ?? file) : file)
/** `path` no formato de `ref`: o par .obk quando `ref` é .obk. */
const like = (ref: string, path: string): string => (isObkFile(ref) && !isObkFile(path) ? (twinFile(path) ?? path) : path)

/**
 * Num projeto que já está em .obk, o arquivo novo (que o lote nomeou pela convenção em JSON) nasce em .obk. Um arquivo
 * que já existe fica no formato em que está.
 */
function placeNew(draft: Draft, file: string): string {
  if (!draft.obk || isObkFile(file) || draft.originals.has(file) || !projectFileKind(file)) return file
  return twinFile(file)!
}

async function planChanges(draft: Draft, result: ProjectApplyResult): Promise<ProjectChange[]> {
  const next = new Map<string, { content: string | null; op: number }>()
  for (const [file, op] of draft.deleted) next.set(file, { content: null, op })
  const put = (e: Entry<object>, schema: string) => {
    if (!e.dirty) return
    if (e.from && e.from !== e.file && !next.has(e.from)) next.set(e.from, { content: null, op: e.op })
    if (!draft.originals.has(e.file)) e.file = placeNew(draft, e.file)
    next.set(e.file, { content: fileText(e.file, schema, e.doc), op: e.op })
  }
  for (const e of draft.connectors.values()) put(e, SchemaId.Connector)
  for (const e of draft.environments.values()) put(e, SchemaId.Environment)
  for (const e of draft.flows.values()) put(e, SchemaId.Flow)
  for (const q of queryFileChanges(draft.queries)) {
    if (q.from && !next.has(q.from)) next.set(q.from, { content: null, op: q.op })
    next.set(q.file, { content: q.content, op: q.op })
  }
  if (draft.contract) {
    const c = contractChanges(draft.contract)
    result.errors.push(...c.errors)
    for (const f of c.changes) next.set(f.file, { content: f.text, op: f.op })
  }
  if (draft.profiles.dirty && draft.profiles.config) next.set(PROFILES_FILE, { content: json(SchemaId.Profiles, draft.profiles.config), op: draft.profiles.op })
  // Um schema compartilhado é um JSON Schema comum: grava como veio, com o $schema que ele tiver.
  for (const e of draft.schemas.values()) {
    if (!e.dirty) continue
    if (!draft.originals.has(e.file)) e.file = placeNew(draft, e.file)
    next.set(e.file, { content: fileText(e.file, undefined, e.doc), op: e.op })
  }
  for (const [file, d] of draft.docs) {
    let text = d.text
    if (d.moveFrom) {
      text = await readText(draft, d.moveFrom)
      if (text === null) continue
    }
    if (text === null && next.get(file)?.content) continue
    next.set(file, { content: text, op: d.op })
  }

  const changes: ProjectChange[] = []
  for (const [path, { content, op }] of [...next].sort(([a], [b]) => a.localeCompare(b))) {
    const known = draft.originals.has(path)
    const before = known ? draft.originals.get(path)! : await readText(draft, path)
    if (content === null) {
      if (before !== null) changes.push({ path, action: 'delete', before })
      continue
    }
    if (before === content || (before !== null && !path.endsWith(DOCS_SUFFIX) && sameDocument(path, before, content))) continue
    if (before !== null && !known && !path.endsWith(DOCS_SUFFIX) && !path.endsWith('.sql')) {
      result.errors.push({ op, message: t('{path} já existe no workspace (arquivo inválido ou de outro tipo); escolha outro file', { path }) })
      continue
    }
    // i18n-ignore-next-line
    changes.push({ path, action: before === null ? 'create' : 'update', ...(before !== null && { before }), after: content })
  }
  return changes
}

/**
 * O arquivo já diz o mesmo, só com outra formatação, ordem de chaves no topo ou sem o
 * $schema (escrito à mão): não regrava, para um import ou lote sem efeito não sujar o Git.
 */
function sameDocument(path: string, before: string, after: string): boolean {
  try {
    const { $schema: _a, ...a } = parseProjectFile(path, before) as Record<string, unknown>
    const { $schema: _b, ...b } = parseProjectFile(path, after) as Record<string, unknown>
    return isDeepStrictEqual(a, b)
  } catch {
    return false
  }
}

async function readText(draft: Draft, path: string): Promise<string | null> {
  if (draft.originals.has(path)) return draft.originals.get(path)!
  try {
    const text = await readFile(join(draft.dir, path), 'utf8')
    draft.originals.set(path, text)
    return text
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT' || (err as NodeJS.ErrnoException).code === 'EISDIR') return null
    throw err
  }
}

/** A pasta e as de cima, até (sem incluir) `stop`. */
function ancestorsUpTo(folder: string, stop: string): string[] {
  const out: string[] = []
  for (let f = folder; f !== stop && f !== '.' && f.includes('/'); f = dirname(f)) out.push(f)
  return out
}

function touchedBy(draft: Draft, path: string): number {
  for (const map of [draft.connectors, draft.environments, draft.flows, draft.schemas] as Map<string, Entry<unknown>>[]) {
    for (const e of map.values()) if (e.file === path) return e.op
  }
  for (const q of draft.queries.values()) if (q.file === path) return q.op
  if (path === PROFILES_FILE && draft.profiles.dirty) return draft.profiles.op
  const contract = draft.contract?.files.find((f) => f.file === path && f.dirty)
  if (contract) return contract.op
  return draft.docs.get(path)?.op ?? draft.deleted.get(path) ?? -1
}
