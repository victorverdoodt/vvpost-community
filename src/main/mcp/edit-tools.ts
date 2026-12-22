import { projectSkillFile } from '@shared/project-skill'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import connectorSchema from '@vvpost/schemas/schemas/connector.json' with { type: 'json' }
import environmentSchema from '@vvpost/schemas/schemas/environment.json' with { type: 'json' }
import flowSchema from '@vvpost/schemas/schemas/flow.json' with { type: 'json' }
import bundleSchema from '@vvpost/schemas/schemas/bundle.json' with { type: 'json' }
import docsSchema from '@vvpost/schemas/schemas/docs.json' with { type: 'json' }
import profilesSchema from '@vvpost/schemas/schemas/profiles.json' with { type: 'json' }
import type { Connector } from '@vvpost/schemas'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { buildRegistry } from '@vvpost/core/connectors/registry'
import type { DocScope, ImportConflictMode, ImportPlanInput } from '@shared/ipc'
import type { PdfPagesRequest, PdfPagesResult } from '@shared/pdf-pages'
import { exportAs, ExportError, type ExportSelection } from '../bundle/export'
import { isForeignImport, loadProject, prepareSources, type PreparedImport } from '../importers'
import { isBundle } from '../importers/bundle'
import { isOpenApi } from '../importers/openapi'
import { planImport } from '../importers/plan'
import { revertedBySync, syncSpecSources } from '../importers/spec-sync'
import { convertPostman, type PostmanSource } from '../importers/postman'
import { fetchImportUrl, isUrl, parseImportText, readImportFile, readSourceLocation } from '../importers/source'
import { applyProjectOps, OP_NAMES, readReviewMarks, type ProjectApplyResult, type ProjectOp } from '../project'
import { docsFileOf } from '../project/apply'
import { contractFiles } from '@vvpost/core/docs/facts/docs'
import { opsInWorkspaceFormat } from '../project/save-connector'
import { carryLintRenames, expectCodeRenames, lintAfterWrite, lintBaseline } from './lint-tools'
import { pdfViewRequest, withPdfView } from './pdf-view'
import { sliceText } from './budget'
import { deriveScenarios } from './derive'
import { expandRenames, replaceInCode } from './rename'
import { reviewAfterBatch } from './review'
import { load, ToolError, type McpTool, type ToolContext } from './tools'
import { searchDocs } from './search-tools'
import { expectSchema, fileVersions, safeRel, versionConflicts, versionOf, type Expected } from './versions'

/** Coleção do Postman colada pela IA. */
const MAX_IMPORT_CHARS = 20 * 1024 * 1024
/** Páginas de documentação numa chamada de write_docs_page. */
const MAX_DOC_PAGES = 50

/** Ops do edit_project que não são do catálogo: o MCP as resolve antes do lote (planReplace e as páginas). */
const PAGE_OPS = ['replaceReferences', 'writePage', 'rename'] as const

// Vai na descrição do edit_project: só as assinaturas. Os formatos inteiros ficam no get_schema.
const OPS_HELP = `Ops (campo op; ? = opcional). As de conector, endpoint e cenário valem num fluxo-base (gravam nos fluxos dele).
- upsertConnector {connector: {id, name, description?, version?, config?: {baseUrl, auth?, headers?}, endpoints?: [endpoint]}, file?} · patchConnector {id, set: {name?, description?, version?, extends?, config?}} (null remove; config mescla por chave e headers por nome: {"Nome": "valor"})
- moveConnector {id, newId?, extends?, file?} (filhos, fluxos, arquivos e páginas acompanham; extends null: raiz) · deleteConnector {id}
- upsertEndpoint {connectorId, endpoint: {id, name, method, path (sem host), description?, query?, headers?, body?, bodySchema?, requiresAuth? (false: sem auth), deprecated?, examples?}, keepScenarios?=true, index?, folder? (consulta de banco nova, só nome/descrição/SQL/params, vira databases/<banco>/<folder>/<id>.sql; id em kebab-case)} · moveEndpoint {connectorId, endpointId, toConnectorId?, newId?, index?} · deleteEndpoint {connectorId, endpointId}
- deprecateEndpoint {connectorId, endpointId, sunset: AAAA-MM-DD, successor?}: deprecated, nota e headers Deprecation/Sunset/Link nos exemplos 2xx
- upsertScenario {connectorId, endpointId, scenario: {id, name, tags?, overrides?: {body?, headers?, query?, pathParams?, rawPathParams?}, assertions: [{target, operator, expected?}]}} · deleteScenario {connectorId, endpointId, scenarioId}
  target: status | responseTimeMs | body | body.<caminho> | headers.<nome>; operator: equals, notEquals, lessThan(OrEqual), greaterThan(OrEqual), contains, matches, exists, notExists, matchesSchema, matchesExample (body: o schema do exemplo do mesmo status)
- setQueryParam {connectorId, endpointId, name, param: {description?, required?, type?, enum?, example?} | null}: acrescenta, troca ou remove (null) um parâmetro de query documentado, sem mandar o endpoint inteiro
- setBodyField {connectorId, endpointId, path ("a.b", "itens[].sku"), field: {type, nullable?, required?, description?, enum?, format?, items?, default?, example?, minimum?, maximum?, minLength?, maxLength?, pattern?} | null}
- upsertSchema {name, schema} · setSchemaField {name, path, field, fillExamples? (põe o campo nos exemplos que citam o schema)}, field como no setBodyField: { op: "setSchemaField", name: "Pedido", path: "codigoRastreio", field: { type: "string", nullable: true, description: "..." } } · deleteSchema {name} · extractSchemas {minUses?=2} (migração: $defs repetidos viram schemas)
  Schema compartilhado (schemas/<name>.schema.obk): cite com {"$ref": "schema:<name>"} no bodySchema, num exemplo, no expected do matchesSchema ou em outro schema. setBodyField num corpo que é {"$ref": "schema:X"} edita o X.
- setBodySchema {connectorId, endpointId, schema? (null remove), fromBody?} · upsertExample {connectorId, endpointId, example: {id, name, status, headers?, body?, delayMs?, schema? (JSON Schema do corpo)}} · deleteExample {connectorId, endpointId, exampleId}
- upsertEnvironment {environment: {id, name, description?, variables?}, overwriteValues?} · deleteEnvironment {id}
- setVariable {environmentId, name, value?, secret? (grava __REQUIRED_SECRET__), description?, placeholder?, overwrite?} · deleteVariable {environmentId, name} · renameVariable {from, to, environmentId?} (secreta: o valor vai junto no cofre)
- upsertFlow {flow, file?}: um teste de ponta a ponta, cada passo usando a resposta do anterior, por exemplo
  {id: "loja.ciclo", name: "Ciclo", extends: "<conector>" (herda baseUrl e auth), nodes: [{id: "criar", name: "Criar", type: "request", request: {method: "POST", url: "/pedidos", body: {...}}}, {id: "obter", name: "Obter", type: "request", request: {method: "GET", url: "/pedidos/{{ $nodes.Criar.data.id }}"}}], edges: [{from: "criar", to: "obter"}],
  cases: [{id: "ok", name: "Ciclo", assertions: [{target: "$nodes.Obter.data.total", operator: "equals", expected: "{{ $nodes.Criar.data.total }}"}, {target: "$nodes.Listar.data.itens", operator: "contains", expected: {id: "{{ $nodes.Criar.data.id }}"}}]}]}
  $nodes.<name>.data é o corpo da resposta (também .status e .headers). Status 4xx/5xx falha o nó; o passo que espera o erro leva request.expectStatus: 409. Roda com execute_flow; cada caso é um teste do vvpost run. Nó python pede revisão da pessoa antes de rodar: prefira assertions.
- deleteFlow {id} · patchFlow {id, set} (topo do fluxo; null remove) · migrateConnector {id} (conector vira fluxos)
- upsertFlowNode {flowId, node, after?} · deleteFlowNode {flowId, nodeId} · setFlowEdges {flowId, edges} · upsertFlowCase {flowId, case} · deleteFlowCase {flowId, caseId} · setFlowDependsOn {flowId, caseId?, dependsOn}
- setTestTags {tags, connectorId+endpointId+scenarioId | flowId+caseId?}
- upsertProfile {profile} · deleteProfile {id} (perfil de execução, .vvpost/profiles.json; get_schema profiles)
- writeDoc {connectorId, markdown} (seção: título com {#endpointId}; "" apaga)
- upsertBackend {kind, name, summary?, description?, attributes? (mescla; null tira), links? (troca) | addLinks? | removeLinks? ([{rel, to: "tipo:nome"}]), source? ([{file, line}]), origin?, status?, owner?, tags?, ignore?, file?, create? (true: cria mesmo com nome de outro tipo)} · renameBackend {kind, name, newName} (as ligações acompanham) · deleteBackend {kind, name}: o contrato do backend (contrato.obk, backend/*.obk), um objeto por op; null tira o campo
- rename {from, to, in?}: renomeia uma integração (conector, variáveis, todas as caixas do nome) e diz onde ele está no código
- replaceReferences {from, to, in?, code?} (como replace_references, antes das outras ops; code: true|[pastas]: e no código) · writePage {file, edits: [{find, replace}] | markdown} (página em docs/, como write_docs_page)
Formato de uma peça: get_schema { name: "connector", part: "scenario" } (ou endpoint, responseExample, hint: dica de erro em endpoint.hints/flow.hints; no flow, requestNode).`

/** As ops do OPS_HELP por nome: a linha de cada uma, com as linhas de continuação que vêm logo abaixo. */
const OP_FORMATS: Record<string, string> = (() => {
  const out: Record<string, string> = {}
  let last: string[] = []
  for (const line of OPS_HELP.split('\n').slice(1)) {
    if (line.startsWith('- ')) {
      last = []
      for (const seg of line.slice(2).split(' · ')) {
        const name = /^(\w+)/.exec(seg)?.[1]
        if (name) (out[name] = seg.trim()), last.push(name)
      }
    } else if (line.startsWith('  ')) for (const n of last) out[n] += `\n${line.trim()}`
  }
  return out
})()

/**
 * A op que o agente quis dizer com um nome que não existe: addEndpoint, createFlow, updateExample, removeScenario...
 * (benchmark de 07/12: help com esses nomes em boa parte das rodadas, e a resposta só listava as ops, outra ida e volta).
 */
export function opNamed(name: string): string | undefined {
  if (OP_FORMATS[name]) return name
  const lower = name.toLowerCase()
  const exact = Object.keys(OP_FORMATS).find((n) => n.toLowerCase() === lower)
  if (exact) return exact
  const m = /^(add|create|new|insert|update|put|edit|modify|change|remove|drop|del|set|patch|upsert|delete)(.+)$/i.exec(name)
  if (!m) return undefined
  const verb = m[1]!.toLowerCase()
  const rest = m[2]!
  const tries = /^(remove|drop|del|delete)$/.test(verb) ? ['delete'] : verb === 'set' ? ['set', 'upsert', 'patch'] : verb === 'patch' ? ['patch', 'upsert', 'set'] : ['upsert', 'patch', 'set']
  for (const prefix of tries) {
    const hit = Object.keys(OP_FORMATS).find((n) => n.toLowerCase() === `${prefix}${rest}`.toLowerCase())
    if (hit) return hit
  }
  return undefined
}

// Benchmark de 07/12 (limpa3, E-grandes): para ligar dois objetos do contrato.obk ou dar resumo a um, o agente pedia
// help de link, upsertLink, upsertRelation... e desistia com a lista de nomes, sem achar o upsertBackend.
const BACKEND_WORDS = /link|liga|rel(ation|acao|ação)?s?$|summar|resum|backend|obk|contrat/i
const BACKEND_HINT = 'Objeto do contrato.obk (rota, tabela, fila; ligações e resumo): upsertBackend { kind, name, summary?, addLinks? }.'

/** O formato das ops pedidas; nome parecido com uma op (addEndpoint) traz o da op certa, desconhecido a lista de nomes. */
export function opFormats(names: unknown[]): Record<string, string> {
  return Object.fromEntries(
    names
      .filter((n): n is string => typeof n === 'string')
      .map((n) => {
        const op = opNamed(n) ?? (BACKEND_WORDS.test(n) ? 'upsertBackend' : undefined)
        if (!op) return [n, `op desconhecida; as ops: ${Object.keys(OP_FORMATS).join(', ')}. ${BACKEND_HINT}`]
        return [n, op === n ? OP_FORMATS[n]! : `a op é ${op}: ${OP_FORMATS[op]!}`]
      })
  )
}

/**
 * A descrição do edit_project: os termos de busca e o uso na primeira frase, os nomes das ops, e o formato de cada uma
 * sob pedido (help) ou no erro. Com o OPS_HELP inteiro passava de 4.096 caracteres, o corte do Claude Code para a
 * descrição carregada de início, e o fim (writePage, rename) se perdia.
 */
const COMMON_OPS = ['patchConnector', 'upsertEndpoint', 'upsertScenario', 'upsertExample', 'writePage', 'rename']
const EDIT_PROJECT_DESCRIPTION =
  'Edita o contrato da API e a documentação num lote atômico: conector, endpoint, schema, cenário (teste), exemplo, ambiente, variável, fluxo, página de docs e objeto do backend. Valida antes de gravar; com erro nada muda. ' +
  'Nunca edite o arquivo à mão; faltou uma op, diga à pessoa. Grava sem dryRun e devolve o catálogo conferido. Credencial só como {{VAR}} secreta; auth ou destino novo a pessoa revisa.\n' +
  'Formato: { ops: [{ op, ... }] }. As comuns abaixo vêm completas; os campos das outras: { help: ["setSchemaField"] } (não grava) ou o erro de validação. Comuns:\n' +
  COMMON_OPS.map((n) => `- ${OP_FORMATS[n]!.replace('\n', '\n  ')}`).join('\n') +
  '\nAs outras: ' +
  Object.keys(OP_FORMATS)
    .filter((n) => !COMMON_OPS.includes(n))
    .join(', ') +
  '.'

/** Vai na resposta da gravação: o catálogo já vem conferido nela. */
// Campo de contrato mudado só no catálogo, num endpoint que segue uma spec: o próximo sync volta a edição. No benchmark
// (RealWorld, 07/12) o agente editava o catálogo, recebia ok, e o sync do fim da sessão apagava a edição em silêncio.
const CONTRACT_OPS = new Set(['upsertEndpoint', 'setQueryParam', 'setBodySchema', 'setBodyField'])
// Num catálogo em fluxos, o endpoint é o fluxo "<conector>.<endpoint>".
const FLOW_OPS = new Set(['upsertFlowNode', 'patchFlow', 'upsertFlow'])
const flowKey = (id: string): string | undefined => (id.includes('.') ? `${id.slice(0, id.lastIndexOf('.'))}/${id.slice(id.lastIndexOf('.') + 1)}` : undefined)
async function specWarning(ctx: ToolContext, ops: ProjectOp[]): Promise<{ specWarning?: string }> {
  const keys = [...new Set(ops.flatMap((o) => {
    if (FLOW_OPS.has(o.op)) {
      const f = o as { flowId?: string; id?: string; flow?: { id: string } }
      const key = flowKey(f.flowId ?? f.id ?? f.flow?.id ?? '')
      return key ? [key] : []
    }
    if (!CONTRACT_OPS.has(o.op)) return []
    const r = o as { connectorId: string; endpointId?: string; endpoint?: { id: string } }
    const id = r.endpointId ?? r.endpoint?.id
    return id ? [`${r.connectorId}/${id}`] : []
  }))]
  let hits: Awaited<ReturnType<typeof revertedBySync>> = []
  try {
    hits = await revertedBySync(ctx.workspaceDir, keys)
  } catch {
    return {}
  }
  if (!hits.length) return {}
  const where = [...new Set(hits.map((h) => h.location))].join(', ')
  return { specWarning: `${hits.map((h) => h.key).join(', ')} segue ${where}: o sync volta esta edição. Mude a spec também (e o código), ou sync_openapi { apply: true, keepEdits: true } fica com a edição` }
}

const WROTE_NOTE = 'gravado e conferido (catalog): não reconsulte'

const getSchema: McpTool = {
  name: 'get_schema',
  title: 'JSON Schema dos arquivos do VVPost',
  description:
    'O JSON Schema v1 de connector, environment, flow, bundle, docs (vvpost.docs.json) ou profiles, para montar documentos do edit_project. Vem compacto, sem as descrições; full: true traz tudo.',
  inputSchema: {
    type: 'object',
    required: ['name'],
    additionalProperties: false,
    properties: {
      name: { enum: ['connector', 'environment', 'flow', 'bundle', 'docs', 'profiles'] },
      part: { type: 'string', description: 'Só uma definição e as que ela usa (ex.: scenario, endpoint, responseExample, requestNode).' },
      full: { type: 'boolean' }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args) {
    const schema = { connector: connectorSchema, environment: environmentSchema, flow: flowSchema, bundle: bundleSchema, docs: docsSchema, profiles: profilesSchema }[
      args['name'] as 'connector'
    ] as Record<string, unknown>
    const part = typeof args['part'] === 'string' ? args['part'] : undefined
    const picked = part ? schemaPart(schema, part) : schema
    return args['full'] === true ? picked : withoutProse(picked)
  }
}

/** Uma definição ($defs) do schema e as que ela referencia, para ler só o formato que vai escrever. */
function schemaPart(schema: Record<string, unknown>, part: string): unknown {
  const defs = (schema['$defs'] ?? {}) as Record<string, unknown>
  if (!(part in defs)) {
    throw new ToolError(`"${part}" não é uma definição deste schema`, { code: 'NOT_FOUND', hint: `partes: ${Object.keys(defs).join(', ')}` })
  }
  const used = new Map<string, unknown>()
  const visit = (name: string) => {
    if (used.has(name) || !(name in defs)) return
    used.set(name, defs[name])
    for (const m of JSON.stringify(defs[name]).matchAll(/"#\/\$defs\/([^"]+)"/g)) visit(m[1]!)
  }
  visit(part)
  return { $ref: `#/$defs/${part}`, $defs: Object.fromEntries(used) }
}

/** O schema sem o texto para pessoas (descrições, títulos, exemplos): a forma inteira, com metade dos tokens. */
function withoutProse(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutProse)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value)
      // Uma propriedade chamada description ou examples (um objeto de schema) fica; o texto e a lista de exemplos saem.
      .filter(([k, v]) => !(['description', 'title', 'examples', '$comment', 'markdownDescription'].includes(k) && (typeof v !== 'object' || Array.isArray(v))))
      .map(([k, v]) => [k, withoutProse(v)])
  )
}

const getSource: McpTool = {
  name: 'get_source',
  title: 'Arquivo do projeto como está no disco',
  description:
    'Fonte sem herança: connector, environment, flow, doc (Markdown do conector) ou page (docs/artifacts/<id>.html, .md ou docs/x.md#âncora). ' +
    'Um conector guardado como fluxo-base vem com os arquivos dos fluxos (flows); um fluxo que é base ou endpoint vem com is. ' +
    'Schemas compartilhados vêm citados ({"$ref": "schema:<nome>"}); kind schema traz um deles e quem o usa. ' +
    'Sem id, lista os fluxos ou os schemas (connector e environment estão em get_api_catalog). Segredos aparecem como __REQUIRED_SECRET__ ou [REDACTED_SECRET].',
  inputSchema: {
    type: 'object',
    required: ['kind'],
    additionalProperties: false,
    properties: {
      kind: { enum: ['connector', 'environment', 'flow', 'doc', 'schema', 'page'] },
      id: { type: 'string', description: 'Id do conector (connector e doc), do ambiente, do fluxo ou nome do schema compartilhado.' },
      endpoint: { type: 'string', description: 'Com connector: só este endpoint inteiro (os outros vêm só pelo id).' },
      ids: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20, description: 'Vários do mesmo kind numa chamada, no lugar de id.' },
      offset: { type: 'integer', minimum: 0, description: 'Com doc ou page: de que caractere continuar o Markdown longo (o truncated.next.offset da resposta anterior).' }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args, ctx) {
    // Vários de uma vez: uma chamada em vez de uma por conector (cada item traz o próprio erro, se houver).
    if (Array.isArray(args['ids'])) {
      const items: unknown[] = []
      for (const one of args['ids'] as string[]) {
        try {
          items.push({ id: one, ...((await getSource.call({ kind: args['kind'], id: one }, ctx)) as object) })
        } catch (err) {
          if (!(err instanceof ToolError)) throw err
          items.push({ id: one, error: err.message, ...err.details })
        }
      }
      return { items }
    }
    const kind = args['kind'] as 'connector' | 'environment' | 'flow' | 'doc' | 'schema' | 'page'
    const id = typeof args['id'] === 'string' ? args['id'] : undefined
    // load antes de tudo: ele põe os segredos do workspace no sanitizer, que mascara a página lida.
    const ws = await load(ctx)
    if (kind === 'page') {
      const page = await readPage(ctx, id, Number(args['offset'] ?? 0))
      const certified = await certifiedOf(ws, [page.file])
      return certified ? { ...page, certified: certified[page.file] } : page
    }
    if (kind === 'schema') {
      const usesOf = (name: string) => ws.schemaUses?.get(name) ?? []
      if (!id) {
        return {
          schemas: [...(ws.schemas?.values() ?? [])].map((s) => ({ name: s.name, file: s.file, uses: usesOf(s.name).length, ...(s.shared && { shared: s.shared }) }))
        }
      }
      const s = ws.schemas?.get(id)
      if (!s) throw new ToolError(`schema "${id}" não existe`, { code: 'NOT_FOUND', hint: 'get_source { kind: "schema" } sem id lista os schemas compartilhados' })
      return { file: s.file, ...(await versionsOf(ctx, [s.file])), schema: s.schema, uses: usesOf(id), ...(s.shared && { shared: s.shared }) }
    }
    if (kind === 'flow') {
      const flows = await loadFlows(ctx.workspaceDir)
      // O que cada fluxo é no catálogo: a base de um conector ou o endpoint dele.
      const roles = new Map<string, { connector: string; endpoint?: string }>()
      for (const [key, file] of ws.flowSources ?? []) {
        const [connector, endpoint] = key.split('/') as [string, string?]
        roles.set(file, { connector, ...(endpoint && { endpoint }) })
      }
      if (!id) {
        return {
          flows: flows.flows.map(({ file, flow }) => ({
            id: flow.id,
            name: flow.name,
            file,
            nodes: flow.nodes.length,
            ...(roles.has(file) && { is: roles.get(file) })
          })),
          ...(flows.issues.length && { issues: flows.issues })
        }
      }
      const found = flows.flows.find((f) => f.flow.id === id)
      if (!found) throw new ToolError(`fluxo "${id}" não existe`, { code: 'NOT_FOUND', hint: 'get_source { kind: "flow" } sem id lista os fluxos' })
      return {
        file: found.file,
        ...(await versionsOf(ctx, [found.file])),
        flow: found.flow,
        ...(roles.has(found.file) && { is: roles.get(found.file) })
      }
    }
    if (!id) throw new ToolError(`informe o id do ${kind}`)
    if (kind === 'environment') {
      const env = ws.environments.get(id)
      if (!env) throw new ToolError(`ambiente "${id}" não existe`)
      return { environment: env }
    }
    const file = ws.connectorFiles.get(id)
    if (!file) throw new ToolError(`conector "${id}" não existe`, { code: 'NOT_FOUND', hint: 'get_api_catalog lista os conectores' })
    if (kind === 'connector') {
      const marks = await readReviewMarks(ctx.workspaceDir)
      // Como está nos arquivos: os schemas compartilhados citados, não copiados (gravar de volta não duplica).
      const whole = ws.unresolved?.get(id) ?? ws.connectors.get(id)!
      const only = typeof args['endpoint'] === 'string' ? args['endpoint'] : undefined
      if (only && !whole.endpoints?.some((e) => e.id === only)) {
        throw new ToolError(`endpoint "${only}" não existe em "${id}"`, { code: 'NOT_FOUND', hint: `get_source { kind: "connector", id: "${id}" } lista os endpoints` })
      }
      // Com endpoint, só ele vem inteiro: ler um conector de 20 endpoints para mexer em um custa caro.
      const connector = only
        ? { ...whole, endpoints: whole.endpoints!.filter((e) => e.id === only), otherEndpoints: whole.endpoints!.filter((e) => e.id !== only).map((e) => e.id) }
        : whole
      const shown = only ? [only] : (whole.endpoints ?? []).map((e) => e.id)
      const endpointFiles = Object.fromEntries(shown.map((e) => [e, ws.flowSources?.get(`${id}/${e}`)]))
      const flows = ws.flowSources?.get(id) === file && { flows: { base: file, endpoints: endpointFiles } }
      const files = [file, ...(flows ? Object.values(endpointFiles).filter((f): f is string => !!f) : [])]
      const certified = await certifiedOf(ws, shown.flatMap((e) => [`${id}/${e}`, ...((whole.endpoints!.find((x) => x.id === e)?.scenarios ?? []).map((s) => `${id}/${e}/${s.id}`))]))
      return { file, ...(await versionsOf(ctx, files)), connector, ...flows, ...(marks[id] && { review: reviewNote }), ...(certified && { certified }) }
    }
    const docs = docsFileOf(file)
    const text = await readFile(join(ctx.workspaceDir, docs), 'utf8').catch(() => undefined)
    return {
      file: docs,
      version: versionOf(text),
      ...(text === undefined
        ? { exists: false, markdown: '' }
        : (({ text: markdown, truncated }) => ({ markdown, ...(truncated && { truncated }) }))(sliceText(text, Number(args['offset'] ?? 0))))
    }
  }
}

/**
 * Quem certificou cada item (vvpost certify) e se ele mudou depois: o agente sabe o que uma pessoa já revisou, e que
 * mexer ali tira a certificação até ela revisar de novo. Só vem quando algum item está certificado.
 */
async function certifiedOf(ws: LoadedWorkspace, ids: readonly string[]): Promise<Record<string, { by: string; at: string; changed?: true }> | undefined> {
  const m = await import('@vvpost/core/docs/certified')
  const loaded = await m.loadCertified(ws.dir)
  if (!Object.keys(loaded.items).length) return undefined
  const out: Record<string, { by: string; at: string; changed?: true }> = {}
  for (const id of ids) {
    const ref = m.parseCertifiedRef(id)
    const s = ref && (await m.certifiedStatus(ws, ref, loaded))
    if (s) out[id] = { by: s.certification.by, at: s.certification.at, ...(s.state !== 'certified' && { changed: true as const }) }
  }
  return Object.keys(out).length ? out : undefined
}

/**
 * Uma página .md do workspace, inteira ou só uma seção (`docs/x.md#âncora`, o id do search_docs): a seção vem com as
 * subseções, a linha em que começa e a versão do arquivo, para editar com write_docs_page { edits, expect }.
 */
async function readPage(ctx: ToolContext, id: string | undefined, offset: number) {
  if (!id) throw new ToolError('informe o id da página: "docs/x.md" ou "docs/x.md#âncora" (o search_docs devolve)', { code: 'INVALID_ARGS' })
  const docs = await import('@vvpost/core/docs')
  const [given, anchor] = id.split('#', 2) as [string, string?]
  // "eventos" e "docs/eventos" são a página docs/eventos.md: o agente manda o nome que leu no texto.
  const named = /\.[a-z0-9]+$/i.test(given) ? given : `${given}.md`
  const file = named.includes('/') ? named : `docs/${named}`
  // O bloco vivo (docs/widgets/x.html) também: o agente lê antes de editar com write_docs_page.
  if (!/\.md$/i.test(file) && !(docs.WIDGET_FILE.test(docs.normalizeRel(file)) && !anchor)) throw new ToolError(`"${file}" não é uma página .md nem um HTML de docs/widgets/ ou docs/artifacts/`, { code: 'INVALID_ARGS' })
  let text: string
  try {
    text = await readFile(await docs.resolveWorkspaceFile(ctx.workspaceDir, docs.normalizeRel(file)), 'utf8')
  } catch (err) {
    throw new ToolError(err instanceof docs.DocsError ? err.message : `"${file}" não existe no workspace`, { code: 'NOT_FOUND' })
  }
  const version = versionOf(text)
  if (!anchor) return { file, version, ...(({ text: markdown, truncated }) => ({ markdown, ...(truncated && { truncated }) }))(sliceText(text, offset)) }
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const section = docs.sectionRanges(text).find((s) => s.id === anchor || s.id === anchor.toLowerCase())
  if (!section) {
    throw new ToolError(`a seção "#${anchor}" não existe em ${file}`, {
      code: 'NOT_FOUND',
      sections: docs.sectionRanges(text).map((s) => s.id).slice(0, 60)
    })
  }
  const markdown = lines.slice(section.start, section.end).join('\n').trim()
  return { file, section: anchor, line: section.start + 1, version, ...(({ text: md, truncated }) => ({ markdown: md, ...(truncated && { truncated }) }))(sliceText(markdown, offset)) }
}

/**
 * Versões dos arquivos lidos, para a IA mandar em expect na escrita (concorrência otimista).
 * Arquivos de fora do projeto (Compartilhado, outro projeto) são só leitura e ficam de fora.
 */
async function versionsOf(ctx: ToolContext, files: string[]) {
  const own = files.filter((f) => !f.startsWith('project:') && !f.startsWith('..') && !isAbsolute(f))
  if (!own.length) return {}
  const versions = await fileVersions(ctx.workspaceDir, own)
  return own.length === 1 ? { version: versions[own[0]!] } : { versions }
}

const reviewNote =
  'auth, destino ou credenciais alterados pela IA: até o usuário revisar no app (salvar o conector no editor do Catálogo), execute_dry_run só monta as requisições (plan)'

function writesBlocked(ctx: ToolContext): void {
  if (ctx.readOnly) throw new ToolError('servidor MCP em modo somente leitura: nada é gravado no projeto', { code: 'BLOCKED' })
  if (ctx.reference) {
    throw new ToolError(`o projeto "${ctx.reference.project}" é uma referência só para leitura (${ctx.reference.source} ${ctx.reference.location}): a mudança vai no repositório de origem`, { code: 'BLOCKED' })
  }
  if (ctx.noWrite) throw new ToolError('a edição do projeto está desligada neste servidor MCP (--no-write)', { code: 'BLOCKED' })
}

async function withPageVersions<T extends { file: string }>(ctx: ToolContext, files: T[]): Promise<(T & { version?: string | null })[]> {
  const pages = files.filter((f) => f.file.startsWith('docs/')).map((f) => f.file)
  const versions = await fileVersions(ctx.workspaceDir, pages)
  return files.map((f) => (f.file in versions ? { ...f, version: versions[f.file] } : f))
}

/** expect da IA conferido com o disco antes de gravar: diferente, nada é gravado. */
async function assertExpected(ctx: ToolContext, expect: unknown): Promise<void> {
  if (expect === undefined) return
  const conflicts = await versionConflicts(ctx.workspaceDir, expect as Expected).catch((err: Error) => {
    throw new ToolError(err.message, { code: 'INVALID_ARGS' })
  })
  if (conflicts.length) {
    throw new ToolError('nada foi gravado: arquivos mudaram no disco depois da leitura', {
      code: 'CONFLICT',
      conflicts,
      hint: 'releia (get_docs_project ou get_source devolvem a versão atual), refaça a mudança sobre o conteúdo novo e mande com expect atualizado'
    })
  }
}

/** Resultado do lote para a IA: os textos dos arquivos ficam de fora (ela já sabe o que mandou). */
function report(result: ProjectApplyResult, ops: ProjectOp[]) {
  const where = (i: number) => (i >= 0 ? `ops[${i}] (${ops[i]?.op})` : 'lote')
  if (result.conflicts?.length) {
    // Outra pessoa (ou agente) gravou no meio: o lote não vale mais sobre esses arquivos.
    throw new ToolError('nada foi gravado: arquivos mudaram no disco depois da leitura', {
      code: 'CONFLICT',
      conflicts: result.conflicts,
      hint: 'releia os arquivos (get_source devolve a versão atual), refaça o lote sobre o conteúdo novo e mande com expect atualizado'
    })
  }
  const written = !result.dryRun && result.ok && result.changes.length > 0
  return {
    ok: result.ok,
    ...(result.dryRun && { dryRun: true, note: 'nada foi gravado; mande de novo sem dryRun para aplicar' }),
    ...(!result.ok && { code: 'VALIDATION', note: 'nada foi gravado: corrija os erros e mande o lote inteiro de novo' }),
    ...(result.ok && !result.changes.length && { unchanged: true, note: 'o projeto já estava assim: nada a gravar' }),
    // Gravado, cada mudança traz a versão nova do arquivo: o próximo lote manda em expect sem reler. Muitas (um renomear
    // mexe em dezenas de arquivos): a contagem por pasta e ação, e a versão de um arquivo vem no get_source.
    ...(result.changes.length > MAX_CHANGES_LISTED
      ? { changes: changesByFolder(result.changes), changedFiles: result.changes.length }
      : { changes: result.changes.map((c) => ({ path: c.path, action: c.action, ...(written && c.after !== undefined && { version: versionOf(c.after) }) })) }),
    ...(result.errors.length && { errors: result.errors.map((e) => ({ at: where(e.op), message: e.message })) }),
    ...(result.errors.length && { formats: opFormats([...new Set(result.errors.filter((e) => e.op >= 0).map((e) => ops[e.op]?.op))]) }),
    ...(result.warnings.length && { warnings: result.warnings.map((e) => ({ at: where(e.op), message: e.message })) }),
    ...(result.review.length && { review: reviewReport(result.review) }),
    ...(result.reviewCleared?.length && {
      reviewCleared: result.reviewCleared,
      reviewClearedNote: 'destino e credencial agora vêm só de ambientes que a pessoa configurou: esses conectores já rodam sem revisão'
    })
  }
}

function changesByFolder(changes: ProjectApplyResult['changes']): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {}
  for (const c of changes) {
    const folder = c.path.includes('/') ? c.path.slice(0, c.path.lastIndexOf('/')) : '.'
    const at = (out[folder] ??= {})
    at[c.action] = (at[c.action] ?? 0) + 1
  }
  return out
}

function reviewReport(keys: string[]) {
  const flows = keys.filter((k) => k.startsWith('flow:')).map((k) => k.slice('flow:'.length))
  const connectors = keys.filter((k) => !k.startsWith('flow:'))
  return {
    ...(connectors.length && { connectors, note: reviewNote }),
    ...(flows.length && { flows, flowNote: flowReviewNote })
  }
}

const flowReviewNote =
  'nós de código (Python, plugin) escritos pela IA: até o usuário revisar (salvar o fluxo no Flow Studio do app), execute_flow só mostra o plano'

const editProject: McpTool = {
  name: 'edit_project',
  // Benchmark de 07/12 (H2): sempre carregada, o ToolSearch caiu de 1,19 para 0,35 por rodada e o custo 9%. Quase toda
  // tarefa de manutenção grava; a chamada da API (execute_dry_run) é a que fica adiada.
  alwaysLoad: true,
  title: 'Editar o projeto do VVPost',
  description: EDIT_PROJECT_DESCRIPTION,
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ops: {
        type: 'array',
        minItems: 1,
        items: { type: 'object', properties: { op: { enum: [...OP_NAMES.filter((o) => o !== 'storeSecret'), ...PAGE_OPS, 'help'] } } }
      },
      help: { type: 'array', items: { type: 'string' }, description: 'Nomes de ops: devolve os campos de cada uma, sem gravar.' },
      dryRun: { type: 'boolean', description: 'Só se pedirem para ver antes; sem ele já valida.' },
      planId: {
        type: 'string',
        description: 'Aplica o lote de um dryRun ou recusado sem reenviar ops.'
      },
      fix: {
        type: 'array',
        description: 'Com planId: [{ at, op }] troca a op do índice (null tira).',
        items: { type: 'object', required: ['at'], properties: { at: { type: 'integer', minimum: 0 }, op: { type: ['object', 'null'] } } }
      },
      expect: expectSchema
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    await lintBaseline(ctx)
    const help = helpAsked(args)
    if (help) {
      const real = Array.isArray(args['ops']) && (args['ops'] as Record<string, unknown>[]).some((o) => o?.['op'] !== 'help' && o?.['op'] !== undefined && Object.keys(o).some((k) => k !== 'op' && k !== 'help'))
      return {
        formats: opFormats(help),
        ...(!help.length && { ops: Object.keys(OP_FORMATS), note: 'diga de quais ops quer o formato: { help: ["writePage", "setSchemaField"] }' }),
        ...(real && { note: 'nada foi gravado: mande as ops de novo, sem o pedido de ajuda' })
      }
    }
    const missing = Array.isArray(args['ops']) ? (args['ops'] as Record<string, unknown>[]).findIndex((o) => typeof o?.['op'] !== 'string') : -1
    if (missing >= 0) throw new ToolError(`ops[${missing}]: falta op (o nome da operação)`, { code: 'INVALID_ARGS', hint: `ops: ${Object.keys(OP_FORMATS).join(', ')}; formato de uma: { help: ["<op>"] }` })
    writesBlocked(ctx)
    await load(ctx)
    let ops = args['ops'] as ProjectOp[] | undefined
    let expect = args['expect'] as Expected | undefined
    const planId = typeof args['planId'] === 'string' ? args['planId'] : undefined
    let pagesPlan = false
    if (planId) {
      const plan = dryRunPlans.get(planId)
      if (!plan || plan.dir !== ctx.workspaceDir) {
        throw new ToolError(`planId "${planId}" não existe neste projeto`, {
          code: 'NOT_FOUND',
          hint: 'os planos valem só nesta sessão do servidor e no mesmo projeto: rode o dryRun de novo'
        })
      }
      if (ops) throw new ToolError('mande ops ou planId, não os dois', { code: 'INVALID_ARGS' })
      ops = applyFix(plan.ops, args['fix'])
      expect = { ...plan.expect, ...expect }
      pagesPlan = plan.pages === true
      // As páginas que o dryRun leu: conferidas antes de escrever, fora do expect do catálogo (que a escrita das
      // páginas, antes dele, já mudaria).
      await assertExpected(ctx, plan.pageExpect)
    } else if (args['fix'] !== undefined) {
      throw new ToolError('fix vai com o planId do lote a corrigir', { code: 'INVALID_ARGS' })
    }
    if (!ops) throw new ToolError('mande ops (ou o planId de um dryRun)', { code: 'INVALID_ARGS' })
    const options = {
      actor: 'ai' as const,
      ...(expect && { expect }),
      checkText: (_path: string, content: string) =>
        ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real; use uma variável {{NOME}} marcada como segredo' : undefined
    }
    // Renomear um conector também passa pelas páginas: as diretivas que o citam vão junto.
    const renamesConnector = ops.some((o) => o.op === 'moveConnector' && !!o.newId && o.newId !== o.id)
    // O lote com páginas também vira plano: o fix troca a op do índice que o agente mandou (antes era reenviar tudo).
    if (pagesPlan || ops.some((o) => (PAGE_OPS as readonly string[]).includes(o.op)) || (renamesConnector && !planId)) {
      return pagesBatch(ctx, ops as unknown as Record<string, unknown>[], args['dryRun'] === true, expect, options, planId)
    }
    // Conector novo num workspace em fluxos nasce como fluxo-base, como no app e no import. Se a
    // conversão não passa nas regras da IA (um {{SEGREDO}} num header do endpoint, por exemplo),
    // o lote grava como veio, no formato antigo.
    if (!planId || args['fix'] !== undefined) {
      const inFormat = await opsInWorkspaceFormat(ctx.workspaceDir, ops)
      if (inFormat !== ops && (await applyProjectOps(ctx.workspaceDir, inFormat, { ...options, dryRun: true })).ok) ops = inFormat
    }
    const before = await load(ctx)
    const bumps = versionBumps(before, ops)
    const result = await applyProjectOps(ctx.workspaceDir, ops, { ...options, dryRun: args['dryRun'] === true })
    if (result.ok && !result.dryRun) ctx.auth.clear()
    const docsVersion = result.ok && !result.dryRun ? await followVersion(ctx.workspaceDir, bumps) : undefined
    if (planId && !result.dryRun && result.ok) dryRunPlans.delete(planId)
    const out = report(result, ops)
    // Recusado: o lote fica guardado, e o agente manda só o conserto das ops erradas em vez de repetir tudo.
    if (!result.ok) {
      const id = savePlan(ctx.workspaceDir, ops, expect ?? {})
      if (planId && id !== planId) dryRunPlans.delete(planId)
      return { ...out, planId: id, note: 'nada foi gravado; corrija só as ops dos erros com edit_project { planId, fix: [{ at, op }] }' }
    }
    // Gravado: o catálogo já conferido vai junto, e o agente não precisa de outro get_api_catalog.
    // A nota curta: no benchmark de 07/12, o agente reconsultava (get_source, get_api_catalog) o que acabara de gravar
    // em 24 de 40 rodadas.
    if (!result.dryRun && result.ok && result.changes.length) return { ...out, ...(docsVersion && { docsVersion }), ...(await reviewOf(ctx, before, ops)), catalog: await catalogCheck(ctx), ...(await afterWrite(ctx)), ...(await specWarning(ctx, ops)), ...(!('note' in out) && { note: WROTE_NOTE }) }
    if (!result.dryRun || !result.ok || !result.changes.length) return out
    // O lote validado fica guardado: aplicar é mandar só o planId, sobre os mesmos arquivos.
    const id = savePlan(ctx.workspaceDir, ops, { ...expect, ...Object.fromEntries(result.changes.map((c) => [c.path, versionOf(c.before)])) })
    return { ...out, planId: id, note: 'nada foi gravado; para aplicar, mande edit_project { planId } (sem repetir ops)' }
  }
}


type PageEdit = { find: string; replace: string }

const FIX_NOTE = 'nada foi gravado; corrija só as ops dos erros com edit_project { planId, fix: [{ at, op }] }'
const APPLY_NOTE = 'nada foi gravado; para aplicar, mande edit_project { planId } (sem repetir ops)'
/** As versões dos arquivos que o dryRun do lote com páginas leu: aplicar pelo planId recusa se mudaram no meio. */
const PLAN_EXPECT = Symbol('vvpost.planExpect')

/**
 * O lote com páginas (writePage, replaceReferences, rename) guardado como plano, como o lote só de catálogo: o dryRun
 * devolve planId, e a recusa que aponta uma op (ops[i]) também, para o agente mandar só o fix daquela op. O plano
 * guarda as ops como o agente mandou, então o at do fix é o mesmo índice do erro.
 */
async function pagesBatch(
  ctx: ToolContext,
  given: Record<string, unknown>[],
  dryRun: boolean,
  expect: Expected | undefined,
  options: Parameters<typeof applyProjectOps>[2],
  planId: string | undefined
) {
  const keep = (versions: { pages?: Expected; catalog?: Expected } = {}) => {
    const id = savePlan(ctx.workspaceDir, given as unknown as ProjectOp[], { ...expect, ...versions.catalog }, versions.pages ?? {})
    if (planId && id !== planId) dryRunPlans.delete(planId)
    return id
  }
  let out: Record<string | symbol, unknown>
  try {
    out = await editWithPages(ctx, given, dryRun, expect, options)
  } catch (err) {
    // Só a recusa de uma op tem conserto pelo fix; conflito e credencial na página pedem o lote refeito.
    if (err instanceof ToolError && /^ops\[\d+\]/.test(err.message) && (err.details.code === 'VALIDATION' || err.details.code === 'INVALID_ARGS')) {
      throw new ToolError(err.message, { ...err.details, planId: keep(), note: FIX_NOTE })
    }
    throw err
  }
  if (out['ok'] === false) return { ...out, planId: keep(), note: FIX_NOTE }
  if (out['dryRun'] === true) {
    const versions = (out[PLAN_EXPECT] ?? {}) as { pages: Expected; catalog: Expected }
    delete out[PLAN_EXPECT]
    return { ...out, planId: keep(versions), note: APPLY_NOTE }
  }
  if (planId) dryRunPlans.delete(planId)
  return out
}

/**
 * A página de um writePage como os agentes a escrevem: "frete.md" é docs/frete.md, e o caminho que o sync_code cita
 * (a partir da raiz do repositório, "api/docs/frete.md") perde a pasta do workspace.
 */
function pageFile(ctx: ToolContext, given: unknown): unknown {
  if (typeof given !== 'string') return given
  let file = given.replace(/\\/g, '/').replace(/^\.\//, '')
  const ws = ctx.codeRepo ? relative(ctx.codeRepo, ctx.workspaceDir).split(sep).join('/') : ''
  if (ws && !ws.startsWith('..') && file.startsWith(`${ws}/`)) file = file.slice(ws.length + 1)
  return file.includes('/') ? file : `docs/${file}`
}

/**
 * O pedido de ajuda nas formas que os agentes mandam além de { help: [...] }: uma op "help", uma op sem op e com help,
 * uma op só com o nome (e help ao lado). Devolve os nomes pedidos, ou undefined quando o lote é para gravar.
 */
export function helpAsked(args: Record<string, unknown>): string[] | undefined {
  const top = Array.isArray(args['help']) ? args['help'] : typeof args['help'] === 'string' ? [args['help']] : undefined
  const ops = Array.isArray(args['ops']) ? (args['ops'] as unknown[]).filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null) : undefined
  if (args['planId'] !== undefined) return undefined
  if (!ops) return top?.map(String)
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? [v] : [])
  const names: string[] = []
  let asked = false
  for (const o of ops) {
    const keys = Object.keys(o).filter((k) => k !== 'op')
    if (o['op'] === 'help' || o['op'] === undefined) {
      if (o['op'] === undefined && !('help' in o)) return undefined
      asked = true
      names.push(...list(o['help']), ...list(o['ops']), ...list(o['name']))
    } else if ('help' in o && keys.length === 1) {
      asked = true
      names.push(String(o['op']), ...list(o['help']))
    } else if (top && !keys.length) {
      // { help: [...], ops: [{ op: "patchConnector" }] }: a op vazia só diz de qual o agente quer o formato.
      asked = true
      names.push(String(o['op']))
    }
  }
  if (!asked) return undefined
  return [...new Set([...(top?.map(String) ?? []), ...names])].filter((n) => n !== 'help')
}

/** "cep" com as aspas da chave JSON vira cep: a troca é por palavra, não pelo trecho do arquivo. */
const unquote = (v: unknown) => (typeof v === 'string' && /^(["'`]).+\1$/.test(v) ? v.slice(1, -1) : v)

const REPLACE_SCOPE_HINT =
  'from é o nome sem aspas, com a mesma caixa; in aceita o id de um conector, schema:<Nome>, um arquivo ou uma pasta (flows/loja-api, schemas, docs/); sem in, o projeto inteiro'

/**
 * Lote do edit_project com trocas de nome e páginas: a mudança de API inteira (renomear um campo,
 * acrescentar outro e contar nas páginas) numa chamada, tudo ou nada. As trocas vêm primeiro e
 * partem do projeto como está; as páginas são gravadas antes do catálogo e voltam se ele falhar.
 */
async function editWithPages(
  ctx: ToolContext,
  given: Record<string, unknown>[],
  dryRun: boolean,
  expect: Expected | undefined,
  options: Parameters<typeof applyProjectOps>[2]
) {
  await assertExpected(ctx, expect)
  // rename vira as ops comuns do lote; os erros apontam a op que o agente mandou.
  const { ops: raw, from: sentAs, receipts } = await expandRenames(ctx, given)
  const sent = (i: number) => (i >= 0 ? (sentAs[i] ?? i) : i)
  const docs = await import('@vvpost/core/docs')
  const scan: ReplaceScan = { count: 0, changes: [], nearMisses: [], skipped: [] }
  const replaced = new Map<string, ProjectOp>()
  let rest: ProjectOp[] = []
  const pages = new Map<string, { before: string | null; after: string }>()
  const renames: { from: string; to: string }[] = []
  // replaceReferences { code: true }: os arquivos do repositório com o termo, caminho relativo à raiz.
  const code = new Map<string, { before: string; after: string }>()
  const text = async (file: string) => pages.get(file)?.after ?? (await readFile(join(ctx.workspaceDir, file), 'utf8').catch(() => null))
  const fail = (i: number, message: string, code = 'INVALID_ARGS', hint?: string) => {
    const name = String(given[sent(i)]!['op'])
    throw new ToolError(`ops[${sent(i)}] (${name}): ${message}; nada foi gravado`, { code, ...(hint && { hint }), format: opFormats([name])[name] })
  }
  // De que op do agente veio cada op do lote, para os erros apontarem ops[i] do que ele mandou.
  const origin = new Map<string, number>()
  const restOrigin: number[] = []
  // As trocas rodam primeiro, sobre o que está gravado, em qualquer posição que venham no lote; as
  // páginas e as ops do catálogo vêm depois (um find copiado de antes da troca ainda acha o trecho).
  const order = [...raw.keys()].sort((a, b) => Number(raw[b]!['op'] === 'replaceReferences') - Number(raw[a]!['op'] === 'replaceReferences'))
  for (const i of order) {
    const op = raw[i]!
    if (op['op'] === 'replaceReferences') {
      const from = unquote(op['from'])
      const to = unquote(op['to'])
      if (typeof from !== 'string' || from.length < 2 || typeof to !== 'string' || from === to) fail(i, 'mande from (2 letras ou mais) e to, diferentes')
      const scope = Array.isArray(op['in']) ? (op['in'] as string[]) : undefined
      const count = scan.count
      const plan = await planReplace(ctx, from as string, to as string, scope, scan, text, replaced)
      let inCode = 0
      const codeScope = op['code']
      if (codeScope === true || Array.isArray(codeScope)) {
        if (!ctx.codeRepo) fail(i, 'code precisa do repositório do código (o projeto do VVPost dentro de um repositório Git)')
        inCode = await replaceInCode(ctx.codeRepo!, ctx.workspaceDir, wordPattern(from as string), to as string, code, Array.isArray(codeScope) ? codeScope.map(String) : undefined)
      }
      if (scan.count === count && !inCode) {
        if (op['optional'] === true) continue
        const objects = await contractObjects(ctx.workspaceDir, from as string, to as string)
        if (objects.length) fail(i, `"${String(from)}" é um objeto do contrato do backend (${objects[0]!.file}:${objects[0]!.line}): troque com { op: "renameBackend", kind: "${objects[0]!.op.kind}", name: "${String(from)}", newName: "${String(to)}" }`, 'VALIDATION')
        fail(i, `"${String(from)}" não aparece como palavra inteira${scope ? ` em ${scope.join(', ')}` : ''}`, 'VALIDATION', REPLACE_SCOPE_HINT)
      }
      for (const o of plan.ops) {
        replaced.set(replaceKey(o), o)
        origin.set(replaceKey(o), i)
      }
      for (const p of plan.pages) pages.set(p.file, { before: pages.has(p.file) ? pages.get(p.file)!.before : p.before, after: p.after })
      renames.push({ from: from as string, to: to as string })
    } else if (op['op'] === 'writePage') {
      // "frete.md" é docs/frete.md, e content é o markdown: os nomes que outros agentes mandam.
      // path no lugar de file, e o caminho a partir da raiz do repositório (api/docs/x.md, como o sync_code cita).
      const file = pageFile(ctx, op['file'] ?? op['path'] ?? op['page'])
      const edits = op['edits'] as PageEdit[] | undefined
      const markdown = op['markdown'] ?? (edits ? undefined : op['content'])
      if (typeof file !== 'string' || !docs.normalizeRel(file).startsWith('docs/')) fail(i, 'file é uma página em docs/')
      if ((typeof markdown === 'string') === Array.isArray(edits)) fail(i, 'mande markdown (o texto inteiro) ou edits, um dos dois')
      const current = await text(file as string)
      let after = markdown as string
      if (edits) {
        try {
          after = applyEdits(file as string, current, edits)
        } catch (err) {
          if (!(err instanceof EditMismatch)) throw err
          // O find copiado da página de antes da troca: procura com os nomes já trocados.
          const renamed = (t: string) => renames.reduce((acc, r) => acc.replace(wordPattern(r.from), () => r.to), t)
          try {
            after = applyEdits(file as string, current, edits.map((e) => ({ find: renamed(e.find), replace: e.replace })))
          } catch {
            fail(i, err.message, 'VALIDATION', 'find precisa aparecer exatamente uma vez no texto atual da página')
          }
        }
      }
      pages.set(file as string, { before: pages.has(file as string) ? pages.get(file as string)!.before : current, after })
    } else {
      rest.push(op as unknown as ProjectOp)
      restOrigin.push(i)
    }
  }
  // Renomear um conector leva junto as diretivas das páginas que o citam ({{> connector id}},
  // {{> endpoint id/x}}), para o documento não ficar com a referência quebrada.
  const moved = rest.filter((o): o is Extract<ProjectOp, { op: 'moveConnector' }> => o.op === 'moveConnector' && !!o.newId && o.newId !== o.id)
  if (moved.length) {
    const listed = await docs.listDocsFiles(ctx.workspaceDir)
    for (const { file } of listed.markdown) {
      if (!file.startsWith('docs/') || file.startsWith('docs/export/')) continue
      const current = await text(file)
      if (current === null) continue
      let after = current
      for (const m of moved) {
        const id = m.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        after = after.replace(new RegExp(`(\\{\\{>\\s*(?!include\\b)[a-z-]+\\s+)${id}(?=[\\s/}])`, 'g'), (_all, head: string) => `${head}${m.newId}`)
      }
      if (after !== current) pages.set(file, { before: pages.has(file) ? pages.get(file)!.before : current, after })
    }
  }
  // Conector novo num workspace em fluxos nasce como fluxo-base também no lote com páginas, como no lote sem elas:
  // o migrateConnector do fim conta como a op do upsertConnector que o criou. Se a conversão não passa, grava como veio.
  const converted = await opsInWorkspaceFormat(ctx.workspaceDir, rest)
  if (converted !== rest && (await applyProjectOps(ctx.workspaceDir, [...replaced.values(), ...converted], { ...options, dryRun: true })).ok) {
    for (const op of converted.slice(rest.length)) {
      const at = rest.findIndex((o) => o.op === 'upsertConnector' && o.connector?.id === (op as { id?: string }).id)
      restOrigin.push(restOrigin[at] ?? restOrigin[restOrigin.length - 1] ?? 0)
    }
    rest = converted
  }
  // A troca de texto já pôs o nome novo no extends dos fluxos do conector renomeado, antes do moveConnector do lote:
  // o fluxo deixaria de ser endpoint do conector até ele mudar de nome, e as ops seguintes ("deleteEndpoint" no id
  // novo) não o achariam. O extends volta ao id de antes, e o moveConnector o leva junto com o resto.
  const newIds = new Map(moved.map((m) => [m.newId!, m.id]))
  for (const o of replaced.values()) {
    const flow = o.op === 'upsertFlow' ? (o.flow as { extends?: unknown }) : undefined
    if (flow && typeof flow.extends === 'string' && newIds.has(flow.extends)) flow.extends = newIds.get(flow.extends)
  }
  const ops = [...replaced.values(), ...rest]
  const from = [...[...replaced.keys()].map((k) => origin.get(k)!), ...restOrigin]
  const batchReport = (result: ProjectApplyResult) =>
    report(
      { ...result, errors: result.errors.map((e) => ({ ...e, op: sent(from[e.op] ?? e.op) })), warnings: result.warnings.map((e) => ({ ...e, op: sent(from[e.op] ?? e.op) })) },
      given as unknown as ProjectOp[]
    )
  const changed = [...pages].filter(([, p]) => p.before !== p.after)
  const leak = changed.find(([, p]) => ctx.sanitizer.leaks(p.after))
  if (leak) throw new ToolError(`${leak[0]} ficaria com o valor de uma credencial; nada foi gravado`, { code: 'VALIDATION' })
  // Um parecido que outra troca do lote já levou (o "transnorte" na troca de "TransNorte") não é parecido.
  const afterAll = (t: string) => [...renames].sort((a, b) => b.from.length - a.from.length).reduce((acc, r) => acc.replace(wordPattern(r.from), () => r.to), t)
  const near = new Set<string>()
  scan.nearMisses = scan.nearMisses.filter((m) => {
    const key = `${m.file}\0${m.line ?? m.field}`
    if (near.has(key) || !renames.some((r) => foldText(afterAll(m.text)).includes(foldText(r.from)))) return false
    near.add(key)
    return true
  })
  // Com rename, o recibo é curto: o id já muda pelo moveConnector, e três parecidos bastam para conferir.
  const skipped = receipts.length ? scan.skipped.filter((x) => !x.reason.startsWith('id não muda')) : scan.skipped
  const nearShown = receipts.length ? 3 : MAX_REPLACE_SHOWN
  const shown = {
    ...(receipts.length && { renamed: receipts }),
    ...(scan.count && { replaced: scan.count }),
    ...(scan.nearMisses.length && { nearMisses: scan.nearMisses.slice(0, nearShown), ...(scan.nearMisses.length > nearShown && { moreNearMisses: scan.nearMisses.length - nearShown }) }),
    ...(skipped.length && { skipped: skipped.slice(0, MAX_REPLACE_SHOWN) })
  }
  const pageList = changed.map(([file, p]) => ({ file, ...(p.after === '' && { deleted: true }) }))
  const codeChanged = [...code].filter(([, f]) => f.before !== f.after)
  const codeLeak = codeChanged.find(([, f]) => ctx.sanitizer.leaks(f.after))
  if (codeLeak) throw new ToolError(`${codeLeak[0]} ficaria com o valor de uma credencial; nada foi gravado`, { code: 'VALIDATION' })
  if (codeChanged.length) Object.assign(shown, { code: codeChanged.map(([file]) => file) })
  const checked = ops.length ? await applyProjectOps(ctx.workspaceDir, ops, { ...options, dryRun: true }) : undefined
  if (checked && !checked.ok) return { ...batchReport(checked), ...shown }
  if (dryRun) {
    // Os avisos vêm no dryRun também: o agente que só via o aviso ao gravar não usava o fillExamples (F-série, 09-cupom).
    const preview = checked && batchReport(checked)
    // Páginas e arquivos do catálogo que o lote mudaria, com a versão de agora: o planId recusa se mudarem no meio.
    const versions = {
      pages: Object.fromEntries(changed.map(([file, p]) => [docs.normalizeRel(file), versionOf(p.before)])) as Expected,
      catalog: Object.fromEntries((checked?.changes ?? []).map((c) => [c.path, versionOf(c.before)])) as Expected
    }
    return { ok: true, dryRun: true, ...(preview && { changes: preview.changes, ...(preview.warnings && { warnings: preview.warnings }) }), pages: pageList, ...shown, note: 'nada foi gravado; mande o lote de novo sem dryRun', [PLAN_EXPECT]: versions }
  }
  const ws = await load(ctx)
  const written: { path: string; before: string | null }[] = []
  const undo = async () => {
    for (const { path, before } of written.reverse()) await (before === null ? rm(path, { force: true }) : writeFile(path, before)).catch(() => {})
  }
  try {
    for (const [file, p] of changed) {
      await docs.writeDocsPage(ws, file, p.after)
      written.push({ path: join(ctx.workspaceDir, docs.normalizeRel(file)), before: p.before })
    }
    for (const [file, f] of codeChanged) {
      const path = join(ctx.codeRepo!, file)
      await writeFile(path, f.after)
      written.push({ path, before: f.before })
    }
  } catch (err) {
    await undo()
    if (err instanceof docs.DocsError) throw new ToolError(`${err.message}; nada foi gravado`, { code: 'VALIDATION' })
    throw err
  }
  const versions = versionBumps(ws, ops)
  const applied = ops.length ? await applyProjectOps(ctx.workspaceDir, ops, options) : undefined
  if (applied && (!applied.ok || applied.conflicts?.length)) {
    await undo()
    return { ...batchReport(applied), ...shown }
  }
  if (applied) ctx.auth.clear()
  carryLintRenames(ctx.workspaceDir, [...renames, ...receipts.flatMap((r) => (r.connector ? [r.connector] : []))])
  // O código ainda tem os nomes de antes até rodar o codeCommand: o sync pelo diff os acusa, e isso não é novo do rename.
  expectCodeRenames(ctx.workspaceDir, receipts.flatMap((r) => [...(r.variables ?? []).map((v) => v.from), ...(r.connector ? [r.connector.from] : [])]))
  if (receipts.length) {
    // O destino depois da troca, para o agente não abrir o conector só para conferir o host.
    const after = await load(ctx)
    for (const r of receipts) {
      const baseUrl = r.connector && (after.connectors.get(r.connector.to) as { config?: { baseUrl?: unknown } } | undefined)?.config?.baseUrl
      if (r.connector && typeof baseUrl === 'string') r.connector.baseUrl = ctx.sanitizer.text(baseUrl)
    }
    if (!scan.nearMisses.length) Object.assign(shown, { note: `o nome antigo não aparece mais no projeto do VVPost${receipts.some((r) => r.codeCommand) ? '; no código, rode o codeCommand' : ''}` })
  }
  const docsVersion = applied ? await followVersion(ctx.workspaceDir, versions) : undefined
  return {
    ...(applied ? batchReport(applied) : { ok: true }),
    pages: pageList,
    ...shown,
    ...(docsVersion && { docsVersion }),
    ...(applied && (await reviewOf(ctx, ws, ops))),
    catalog: await catalogCheck(ctx),
    ...(await afterWrite(ctx))
  }
}

/** O conector apagado que ainda aparece e as páginas a rever por um endpoint novo (review.ts). */
async function reviewOf(ctx: ToolContext, before: { connectors: Map<string, Connector> }, ops: readonly unknown[]) {
  const review = await reviewAfterBatch(ctx, before, ops as Record<string, unknown>[]).catch(() => ({}))
  if (!Object.keys(review).length) return {}
  return { review: { ...review, hint: 'leitura: confira estes trechos e atualize no mesmo trabalho (páginas: write_docs_page com edits; catálogo: edit_project, como upsertEndpoint com a descrição nova; código: edite os arquivos)' } }
}

/** A versão do documento que era a da API acompanha a nova (sem um save_docs_project à parte). */
function versionBumps(ws: { connectors: Map<string, { version?: string }> }, ops: readonly unknown[]): { from: string; to: string }[] {
  return ops.flatMap((o) => {
    const op = o as { op: string; id?: string; set?: { version?: unknown } }
    const before = op.id ? ws.connectors.get(op.id)?.version : undefined
    return (op.op === 'patchConnector' || op.op === 'patchFlow') && typeof op.set?.version === 'string' && before ? [{ from: before, to: op.set.version }] : []
  })
}

async function followVersion(dir: string, bumps: { from: string; to: string }[]): Promise<{ from: string; to: string } | undefined> {
  if (bumps.length !== 1) return undefined
  const v = bumps[0]!
  const file = join(dir, 'vvpost.docs.json')
  const text = await readFile(file, 'utf8').catch(() => null)
  if (!text) return undefined
  const config = JSON.parse(text) as Record<string, unknown>
  if (config['version'] !== v.from) return undefined
  await writeFile(file, `${JSON.stringify({ ...config, version: v.to }, null, 2)}\n`)
  return v
}

/** As contagens e os avisos do catálogo depois de uma escrita (o que o get_api_catalog { view: "issues" } diria). */
async function catalogCheck(ctx: ToolContext) {
  const ws = await load(ctx)
  const [registry, flows] = await Promise.all([buildRegistry(ws), loadFlows(ctx.workspaceDir)])
  const issues = [...registry.issues, ...flows.issues]
  return {
    connectors: registry.connectors.length,
    endpoints: registry.connectors.reduce((n, c) => n + c.endpoints.length, 0),
    scenarios: registry.connectors.reduce((n, c) => n + c.endpoints.reduce((m, e) => m + e.scenarios.length, 0), 0),
    issues: issues.length,
    ...(issues.length && { firstIssues: issues.slice(0, 5) })
  }
}

/**
 * O que uma escrita deixou para trás e o agente não veria sozinho: diretivas do documento do
 * projeto que agora apontam para o que não existe (um conector apagado, por exemplo) e PDFs em
 * docs/export mais velhos que a mudança. E os achados novos do lint (lint-tools.ts).
 */
async function afterWrite(ctx: ToolContext, checkDocs = true) {
  const docs = await import('@vvpost/core/docs')
  const project = await docs.loadDocsProject(ctx.workspaceDir)
  const out: { documentErrors?: unknown[]; stalePdf?: string[]; hint?: string } = {}
  if (checkDocs && project.source !== null) {
    const compiled = await compileProjectDocs(ctx, project.config, project.source).catch(() => null)
    const errors = compiled?.composed.diagnostics.filter((d) => d.severity === 'error') ?? []
    if (errors.length) out.documentErrors = errors.slice(0, 5)
  }
  const exportDir = join(ctx.workspaceDir, 'docs', 'export')
  const pdfs = (await readdir(exportDir).catch(() => [] as string[])).filter((f) => f.toLowerCase().endsWith('.pdf'))
  if (pdfs.length) out.stalePdf = pdfs.map((f) => `docs/export/${f}`)
  const hints = [
    ...(out.documentErrors ? ['o documento do projeto tem diretivas quebradas por esta mudança: corrija com write_docs_page (edits)'] : []),
    ...(out.stalePdf ? ['o PDF ficou mais velho que o projeto: export_docs gera de novo'] : [])
  ]
  if (hints.length) out.hint = hints.join('; ')
  return { ...out, ...(await lintAfterWrite(ctx)), ...(await syncLeft(ctx)) }
}

/** Lotes validados por dryRun, para aplicar pelo planId sem a IA reenviar as operações. */
/** pageExpect: no lote com páginas, as versões das páginas que ele muda (com ele, o plano volta pelo editWithPages). */
const dryRunPlans = new Map<string, { dir: string; ops: ProjectOp[]; expect: Expected; pages?: boolean; pageExpect?: Expected }>()

function savePlan(dir: string, ops: ProjectOp[], expect: Expected, pageExpect?: Expected): string {
  const pages = pageExpect !== undefined
  const id = createHash('sha256').update(`${dir}\0${pages ? 'p' : ''}${JSON.stringify(ops)}`).digest('base64url').slice(0, 12)
  dryRunPlans.delete(id)
  dryRunPlans.set(id, { dir, ops, expect, ...(pages && { pages, pageExpect }) })
  while (dryRunPlans.size > MAX_DRY_RUN_PLANS) dryRunPlans.delete(dryRunPlans.keys().next().value!)
  return id
}

/** Troca (ou tira, com op null) as ops apontadas pelo índice do lote guardado; o resto fica como estava. */
function applyFix(ops: ProjectOp[], fix: unknown): ProjectOp[] {
  if (fix === undefined) return ops
  if (!Array.isArray(fix) || !fix.length) throw new ToolError('fix é uma lista de { at, op }', { code: 'INVALID_ARGS' })
  const out: (ProjectOp | null)[] = [...ops]
  for (const f of fix as { at?: unknown; op?: unknown }[]) {
    const at = f?.at
    if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at >= ops.length) {
      throw new ToolError(`fix: at ${String(at)} fora do lote (0 a ${ops.length - 1})`, { code: 'INVALID_ARGS' })
    }
    if (f.op !== null && (typeof f.op !== 'object' || typeof (f.op as { op?: unknown }).op !== 'string')) {
      throw new ToolError(`fix[at ${at}]: op é a op inteira ({ op: "...", ... }) ou null para tirar`, { code: 'INVALID_ARGS' })
    }
    out[at] = f.op as ProjectOp | null
  }
  const left = out.filter((o): o is ProjectOp => o !== null)
  if (!left.length) throw new ToolError('fix tirou todas as ops do lote', { code: 'INVALID_ARGS' })
  return left
}
const MAX_DRY_RUN_PLANS = 20

const importPostman: McpTool = {
  name: 'import_postman',
  title: 'Converter uma coleção do Postman',
  description:
    'Converte uma coleção do Postman (v2.0/v2.1) e ambientes (conector por pasta, endpoints, ambientes); sem apply devolve as operações do edit_project, com apply: true grava (onConflict para o que já existe). Segredos viram __REQUIRED_SECRET__.',
  inputSchema: {
    type: 'object',
    required: ['collection'],
    additionalProperties: false,
    properties: {
      collection: { description: 'Caminho, objeto ou texto da coleção.' },
      environments: { type: 'array', items: {}, description: 'Ambientes exportados do Postman (objetos ou textos).' },
      apply: { type: 'boolean', description: 'Grava (com dryRun, só valida).' },
      dryRun: { type: 'boolean' },
      derive: { type: 'string', description: 'Como no import_openapi.' },
      onConflict: {
        enum: ['error', 'merge', 'replace'],
        description:
          'Com apply, para conectores e ambientes que já existem. error (padrão): recusa; merge: acrescenta endpoints e variáveis sem tocar no resto (endpoints de mesmo id são substituídos mantendo os cenários); replace: substitui os documentos.'
      }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    const parse = async (v: unknown, what: string): Promise<unknown> => {
      if (typeof v !== 'string') return v
      if (v.length > MAX_IMPORT_CHARS) throw new ToolError(`${what} maior que ${MAX_IMPORT_CHARS / 1024 / 1024} MB`)
      // Um caminho (ou URL), em vez do texto: o agente não cola a coleção na chamada.
      const text = v.trim()
      if (text && !/^[{[]/.test(text)) {
        try {
          return isUrl(text) ? await fetchImportUrl(text) : await readImportFile(importPath(ctx, text, what))
        } catch (err) {
          if (err instanceof ToolError) throw err
          throw new ToolError(`${what}: ${(err as Error).message}`)
        }
      }
      try {
        return JSON.parse(v)
      } catch (err) {
        throw new ToolError(`${what}: JSON inválido (${(err as Error).message})`)
      }
    }
    const sources: PostmanSource[] = [{ file: 'collection.json', data: await parse(args['collection'], 'collection') }]
    for (const [i, e] of ((args['environments'] as unknown[] | undefined) ?? []).entries()) {
      sources.push({ file: `environment-${i + 1}.json`, data: await parse(e, `environments[${i}]`) })
    }
    const converted = convertPostman(sources)
    // Os valores tirados da coleção não voltam para a IA nem em mensagens de erro.
    for (const s of converted.secrets) ctx.sanitizer.add(s.value)
    const ws = await load(ctx)
    const adopted = adoptEnvironmentVariables(converted.connectors, ws.environments.values())
    const onConflict = (args['onConflict'] as 'error' | 'merge' | 'replace' | undefined) ?? 'error'
    const ops: ProjectOp[] = []
    const conflicts: string[] = []
    for (const c of converted.connectors) {
      if (ws.connectors.has(c.id) && onConflict !== 'replace') {
        if (onConflict === 'error') conflicts.push(`conector "${c.id}"`)
        else for (const endpoint of c.endpoints ?? []) ops.push({ op: 'upsertEndpoint', connectorId: c.id, endpoint })
      } else ops.push({ op: 'upsertConnector', connector: c })
    }
    for (const env of converted.environments) {
      if (ws.environments.has(env.id) && onConflict === 'error') conflicts.push(`ambiente "${env.id}"`)
      ops.push({ op: 'upsertEnvironment', environment: env, ...(onConflict === 'replace' && { overwriteValues: true }) })
    }
    const summary = {
      sources: converted.sources,
      connectors: converted.connectors.map((c) => ({
        id: c.id,
        name: c.name,
        ...(c.extends && { extends: c.extends }),
        endpoints: c.endpoints?.length ?? 0
      })),
      environments: converted.environments.map((e) => e.id),
      ...(converted.secrets.length && {
        pendingSecrets: {
          variables: converted.secrets.map((s) => `${s.environmentId}/${s.variable}`),
          note: 'valores não gravados pela IA: o usuário preenche no app (Git › pendências) ou importa o ambiente do Postman pelo app'
        }
      }),
      ...(converted.warnings.length && { warnings: converted.warnings }),
      ...(adopted.credentials.length && { credentialsFromEnvironment: adopted.credentials }),
      ...(adopted.baseUrls.length && { baseUrlFromEnvironment: adopted.baseUrls }),
      ...(converted.errors.length && { errors: converted.errors })
    }
    if (args['apply'] !== true) {
      return {
        ...summary,
        ...(conflicts.length && { conflicts, note: 'já existem no projeto: ajuste os ids ou use apply com onConflict merge/replace' }),
        ops
      }
    }
    writesBlocked(ctx)
    if (conflicts.length) {
      throw new ToolError(`já existem no projeto: ${conflicts.join(', ')}; use onConflict merge ou replace, ou rode sem apply e ajuste os ids`)
    }
    if (!ops.length) throw new ToolError('nada para importar')
    const result = await applyProjectOps(ctx.workspaceDir, ops, {
      actor: 'ai',
      dryRun: args['dryRun'] === true,
      checkText: (_path, content) => (ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real' : undefined)
    })
    if (result.ok && !result.dryRun) ctx.auth.clear()
    const fresh = result.ok && !result.dryRun
    const derived =
      fresh && typeof args['derive'] === 'string'
        ? await deriveScenarios(ctx, converted.connectors.map((c) => ({ id: c.id, newEndpoints: (c.endpoints ?? []).map((e) => e.id) })), args['derive'])
        : undefined
    return { ...summary, ...report(result, ops), ...(derived && { derived }) }
  }
}

const exportProject: McpTool = {
  name: 'export_project',
  title: 'Exportar o projeto (pacote do VVPost, Postman, OpenAPI ou .vvpost.zip)',
  description:
    'Exporta o projeto ou uma seleção (connectors, endpoints "conector/endpoint", environments, flows). format: vvpost (pacote para import_bundle, padrão), postman (v2.1) ou openapi (3.1). Pais e conectores dos fluxos vão junto. ' +
    'format: "zip" grava a pasta do projeto como está (com documento, diagramas, schemas e dados de teste) num .vvpost.zip dentro do projeto (out, padrão dist/<pasta>.vvpost.zip); scope: "workspace" leva o workspace inteiro. Nenhum segredo sai: a auth vai como {{VAR}}, e a exportação é recusada se algum vazaria.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      format: { type: 'string', enum: ['vvpost', 'postman', 'openapi', 'zip'], description: 'Padrão: vvpost.' },
      scope: { enum: ['project', 'workspace'], description: 'zip: a pasta do projeto (padrão) ou o workspace inteiro.' },
      out: { type: 'string', description: 'zip: caminho do arquivo dentro do projeto, terminado em .vvpost.zip.' },
      connectors: { type: 'array', items: { type: 'string' }, description: 'Ids de conectores (com todos os endpoints).' },
      endpoints: { type: 'array', items: { type: 'string' }, description: '"<conector>/<endpoint>": só estes endpoints do conector.' },
      environments: { type: 'array', items: { type: 'string' } },
      flows: { type: 'array', items: { type: 'string' } },
      scenarios: { type: 'boolean', description: 'false tira os cenários de teste. Padrão: true.' },
      docs: { type: 'boolean', description: 'false não leva a documentação Markdown. Padrão: true.' },
      name: { type: 'string' },
      description: { type: 'string' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  async call(args, ctx) {
    if (args['format'] === 'zip') return exportZip(args, ctx)
    await load(ctx)
    const selection = Object.fromEntries(
      (['format', 'connectors', 'endpoints', 'environments', 'flows', 'scenarios', 'docs'] as const)
        .filter((k) => args[k] !== undefined)
        .map((k) => [k, args[k]])
    ) as ExportSelection
    if (selection.format !== undefined && !['vvpost', 'postman', 'openapi'].includes(selection.format)) {
      throw new ToolError('format: use vvpost, postman, openapi ou zip')
    }
    try {
      const result = await exportAs(ctx.workspaceDir, selection, {
        ...(typeof args['name'] === 'string' && { name: args['name'] }),
        ...(typeof args['description'] === 'string' && { description: args['description'] }),
        generator: 'VVPost MCP'
      })
      const [main, ...extra] = result.files
      const payload =
        result.format === 'vvpost'
          ? { bundle: main.data }
          : result.format === 'postman'
            ? { collection: main.data, environments: extra.map((f) => f.data) }
            : { spec: main.data }
      return { format: result.format, summary: result.summary, ...(result.warnings.length && { warnings: result.warnings }), ...payload }
    } catch (err) {
      if (err instanceof ExportError) throw new ToolError(err.message)
      throw err
    }
  }
}

/** export_project { format: "zip" }: a pasta como está, como o vvpost export --format zip. */
async function exportZip(args: Record<string, unknown>, ctx: ToolContext) {
  writesBlocked(ctx)
  const filter = ['connectors', 'endpoints', 'environments', 'flows', 'scenarios', 'docs', 'description'].find((k) => args[k] !== undefined)
  if (filter) throw new ToolError(`format: "zip" leva a pasta inteira; ${filter} vale só para o pacote, o Postman e o OpenAPI`, { code: 'INVALID_ARGS' })
  const { exportArchive, ArchiveExportError, ARCHIVE_SUFFIX } = await import('../bundle/archive')
  let result
  try {
    result = await exportArchive(ctx.workspaceDir, args['scope'] === 'workspace' ? 'workspace' : 'project', {
      ...(typeof args['name'] === 'string' && args['name'].trim() && { name: args['name'].trim() }),
      generator: 'VVPost MCP'
    })
  } catch (err) {
    if (err instanceof ArchiveExportError) throw new ToolError(err.message, { code: err.leak ? 'BLOCKED' : 'VALIDATION' })
    throw err
  }
  const out = typeof args['out'] === 'string' && args['out'] ? args['out'] : `dist/${basename(result.folder)}${ARCHIVE_SUFFIX}`
  if (!out.toLowerCase().endsWith(ARCHIVE_SUFFIX)) throw new ToolError(`out precisa terminar em ${ARCHIVE_SUFFIX}`, { code: 'INVALID_ARGS' })
  let rel: string
  try {
    rel = safeRel(out)
  } catch (err) {
    throw new ToolError((err as Error).message, { code: 'INVALID_ARGS' })
  }
  const path = join(ctx.workspaceDir, rel)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, result.data)
  return {
    ok: true,
    format: 'zip',
    file: rel.split(sep).join('/'),
    bytes: result.data.length,
    kind: result.manifest.kind,
    summary: result.summary,
    ...(result.warnings.length && { warnings: result.warnings })
  }
}

const LANG_SCHEMA = {
  type: 'string',
  description: 'Idioma das traduções (en, pt-BR).'
}

/** O `lang` do agente, conferido; undefined quando não veio. */
async function langOf(args: Record<string, unknown>): Promise<string | undefined> {
  const raw = args['lang']
  if (raw === undefined || raw === null || raw === '') return undefined
  const lang = typeof raw === 'string' ? (await import('@vvpost/core/docs')).normalizeLanguage(raw) : null
  if (!lang) throw new ToolError(`lang "${String(raw)}" não é um código de idioma (use en, pt-BR, es...)`, { code: 'INVALID_ARGS' })
  return lang
}

/** O `lang` pedido quando não é o idioma nativo do projeto (o nativo não tem sufixo). */
async function foreignLang(args: Record<string, unknown>, ctx: ToolContext): Promise<string | undefined> {
  const lang = await langOf(args)
  if (!lang) return undefined
  const docs = await import('@vvpost/core/docs')
  const native = (await docs.loadDocsProject(ctx.workspaceDir)).config.language ?? docs.DEFAULT_DOCS_LANGUAGE
  return docs.sameLanguage(lang, native) ? undefined : lang
}

const generateDocs: McpTool = {
  name: 'generate_docs',
  title: 'Gerar a documentação rica',
  description:
    'A documentação rica em Markdown de um nível: sem argumentos o projeto (o documento do projeto montado, com diagnósticos; generated: true traz a referência gerada), com connector, endpoint e scenario o nível pedido. outline: true devolve só os títulos, quantos diagramas e o tamanho. Segredos só pelo nome.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      generated: { type: 'boolean', description: 'No projeto: a referência gerada, mesmo com o documento do projeto.' },
      connector: { type: 'string', description: 'Id do conector.' },
      endpoint: { type: 'string', description: 'Id do endpoint (precisa de connector).' },
      scenario: { type: 'string', description: 'Id do cenário (precisa de connector e endpoint).' },
      lang: LANG_SCHEMA,
      outline: {
        type: 'boolean',
        description: 'Só a estrutura (títulos, diagramas, tamanho e diagnósticos), sem o Markdown: para conferir o documento sem gastar contexto.'
      }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args, ctx) {
    const shape = (markdown: string) => (args['outline'] === true ? outlineOf(markdown) : { markdown })
    const text = (k: string) => (typeof args[k] === 'string' && args[k] ? (args[k] as string) : undefined)
    const [connector, endpoint, scenario] = [text('connector'), text('endpoint'), text('scenario')]
    if ((endpoint && !connector) || (scenario && !endpoint)) {
      throw new ToolError('endpoint precisa de connector, e scenario precisa de connector e endpoint')
    }
    const scope: DocScope = scenario
      ? { kind: 'request', connectorId: connector!, endpointId: endpoint!, scenarioId: scenario }
      : endpoint
        ? { kind: 'endpoint', connectorId: connector!, endpointId: endpoint }
        : connector
          ? { kind: 'connector', connectorId: connector }
          : { kind: 'project' }
    const ws = await load(ctx)
    const docs = await import('@vvpost/core/docs')
    const lang = await foreignLang(args, ctx)
    try {
      const flows = await loadFlows(ctx.workspaceDir)
      const options = { projectName: basename(ctx.workspaceDir), generator: 'VVPost MCP', ...(lang && { lang }) }
      if (scope.kind === 'project' && args['generated'] !== true) {
        const project = await docs.loadDocsProject(ctx.workspaceDir)
        if (project.source !== null) {
          const composed = await docs.composeDocumentation(ws, flows, {
            ...options,
            source: project.source,
            sourceFile: project.sourceFile,
            config: project.config
          })
          return {
            title: composed.title,
            scope: 'Documento do projeto',
            source: project.sourceFile,
            lang: composed.lang,
            ...(composed.untranslated.length && { untranslated: composed.untranslated }),
            ...shape(composed.markdown),
            ...(composed.diagnostics.length && { diagnostics: composed.diagnostics }),
            ...(project.configIssues.length && { configIssues: project.configIssues })
          }
        }
      }
      const { document, markdown } = await docs.generateDocumentation(ws, flows, scope, options)
      return { title: document.title, scope: document.scopeLabel, ...shape(markdown) }
    } catch (err) {
      if (err instanceof docs.DocsError) throw new ToolError(err.message)
      throw err
    }
  }
}

/** A estrutura de um Markdown (títulos até o nível 4 e quantos diagramas), sem o texto. */
function outlineOf(markdown: string) {
  const headings: string[] = []
  let fenced = false
  let diagrams = 0
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) {
      if (!fenced && /^\s*```mermaid/.test(line)) diagrams++
      fenced = !fenced
      continue
    }
    const m = !fenced && /^(#{1,4})\s+(.+?)\s*$/.exec(line)
    if (m) headings.push(`${'  '.repeat(m[1]!.length - 1)}${m[2]}`)
  }
  return { outline: headings, diagrams, chars: markdown.length }
}

/** Ocorrências devolvidas por find_references (o agente refina os termos se passar disto). */
const MAX_REFERENCES = 100
/** Destas, as que vêm com o trecho; as outras vêm só com o arquivo e a linha (ou o campo). */
const REFERENCES_WITH_TEXT = 20
/** Mudanças listadas uma a uma, com a versão; passou disto, o resumo por pasta. */
const MAX_CHANGES_LISTED = 12

const findReferences: McpTool = {
  name: 'find_references',
  title: 'Onde um nome aparece no projeto',
  description:
    'Procura termos (um conector, um sistema, uma regra que saiu do código) em todo o projeto de uma vez: páginas e diagramas da documentação, documento do projeto, docs dos conectores e os campos dos fluxos e conectores (ids, nomes, descrições, URLs). ' +
    'Devolve arquivo, linha (ou caminho do campo) e o trecho, para corrigir com write_docs_page (edits) ou edit_project. Use antes de apagar ou renomear algo, e depois para conferir que nada ficou para trás. Não diferencia maiúsculas nem acentos. ' +
    'Só o projeto do VVPost (no código, grep). exact diz, por termo, em que arquivos o replaceReferences trocaria (palavra inteira, mesma caixa): escolha o in por ele e grave direto, sem dryRun.',
  inputSchema: {
    type: 'object',
    required: ['terms'],
    additionalProperties: false,
    properties: { terms: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'string', minLength: 2 } } }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args, ctx) {
    const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    const terms = (args['terms'] as string[]).map(fold)
    const hit = (s: string) => terms.some((t) => fold(s).includes(t))
    const clip = (s: string) => {
      const folded = fold(s)
      const at = Math.max(0, Math.min(...terms.map((t) => folded.indexOf(t)).filter((i) => i >= 0)) - 60)
      return `${at ? '…' : ''}${s.slice(at, at + 160).trim()}${s.length > at + 160 ? '…' : ''}`
    }
    const matches: { file: string; line?: number; field?: string; text: string }[] = []
    const docs = await import('@vvpost/core/docs')
    const files = await docs.listDocsFiles(ctx.workspaceDir)
    const texts = [...files.markdown.map((f) => f.file), ...files.diagrams].filter((f) => !f.startsWith('docs/export/'))
    for (const file of texts) {
      const text = await readFile(join(ctx.workspaceDir, file), 'utf8').catch(() => '')
      text.split(/\r?\n/).forEach((line, i) => {
        if (hit(line)) matches.push({ file, line: i + 1, text: clip(line) })
      })
    }
    for (const { rel, text } of await contractFiles(ctx.workspaceDir).catch(() => [])) {
      text.split(/\r?\n/).forEach((line, i) => {
        if (hit(line)) matches.push({ file: rel, line: i + 1, text: clip(line) })
      })
    }
    // Nos fluxos e conectores, os textos de cada campo, com o caminho do campo.
    const ws = await load(ctx)
    const walk = (file: string, value: unknown, path: string) => {
      if (typeof value === 'string') {
        if (hit(value)) matches.push({ file, field: path || '/', text: clip(value) })
      } else if (Array.isArray(value)) value.forEach((v, i) => walk(file, v, `${path}[${i}]`))
      else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(file, v, path ? `${path}.${k}` : k)
    }
    for (const { file, flow } of (await loadFlows(ctx.workspaceDir)).flows) walk(file, flow, '')
    for (const shared of ws.schemas?.values() ?? []) if (!shared.shared) walk(shared.file, shared.schema, '')
    for (const [id, file] of ws.connectorFiles) {
      if (ws.flowSources?.get(id) === file || file.startsWith('project:') || file.startsWith('..')) continue
      walk(file, ws.connectors.get(id), '')
    }
    // O que replaceReferences trocaria, termo a termo: com isso o agente escolhe o in sem um dryRun.
    const exact: Record<string, { count: number; files: { file: string; count: number }[] }> = {}
    for (const term of args['terms'] as string[]) {
      const scan: ReplaceScan = { count: 0, changes: [], nearMisses: [], skipped: [] }
      await planReplace(ctx, term, `${term}\u0000`, undefined, scan)
      if (!scan.count) continue
      const perFile = new Map<string, number>()
      for (const c of scan.changes) perFile.set(c.file, (perFile.get(c.file) ?? 0) + 1)
      exact[term] = { count: scan.count, files: [...perFile].map(([file, count]) => ({ file, count })) }
    }
    // Um objeto do contrato com o nome exato: a troca é a op renameBackend, não o replaceReferences.
    const contract = (await Promise.all((args['terms'] as string[]).map((term) => contractObjects(ctx.workspaceDir, term)))).flat()
    // Muitas ocorrências: o trecho só das primeiras; das outras, o arquivo e onde (a linha ou o campo).
    const shown = matches.slice(0, MAX_REFERENCES)
    const rest = shown.slice(REFERENCES_WITH_TEXT)
    const byFile = new Map<string, (number | string)[]>()
    for (const m of rest) byFile.set(m.file, [...(byFile.get(m.file) ?? []), m.line ?? m.field!])
    return {
      count: matches.length,
      ...(matches.length > MAX_REFERENCES && { note: `mostrando ${MAX_REFERENCES} de ${matches.length}: use termos mais específicos` }),
      ...(Object.keys(exact).length && { exact }),
      ...(contract.length && { contract: { objects: contract.map(({ file, line, op }) => ({ file, line, rename: op })), note: CONTRACT_RENAME_NOTE } }),
      matches: shown.slice(0, REFERENCES_WITH_TEXT),
      ...(byFile.size && { more: [...byFile].map(([file, at]) => ({ file, at })) })
    }
  }
}

const CONTRACT_RENAME_NOTE = 'objetos do contrato do backend: renomeie com edit_project e a op rename (renameBackend), que leva as ligações; a troca de texto não mexe no contrato'

/** Trocas mostradas no dryRun de replace_references e quase-acertos devolvidos (o resto só conta). */
const MAX_REPLACE_SHOWN = 30

/** O termo como palavra inteira, com a mesma caixa: "cep" não pega "cepDestino" nem "CEP". */
function wordPattern(term: string): RegExp {
  const word = '[\\p{L}\\p{N}_]'
  return new RegExp(`(?<!${word})${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!${word})`, 'gu')
}

const foldText = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

interface ReplaceScan {
  count: number
  /** Onde trocou: linha de uma página ou caminho de um campo, com o texto novo. */
  changes: { file: string; line?: number; field?: string; text: string }[]
  /** Onde o termo aparece com outra caixa, acento ou dentro de outra palavra, e ficou como estava. */
  nearMisses: { file: string; line?: number; field?: string; text: string }[]
  /** O que o termo alcança e a troca não muda (ids, arquivos fora do alcance). */
  skipped: { file: string; field?: string; reason: string }[]
}

/**
 * O documento com o termo trocado: chaves iguais ao termo (o campo de um schema, de um exemplo)
 * e o termo como palavra em cada texto. O id de um conector, endpoint ou fluxo não muda: renomear
 * um id é moveConnector ou moveEndpoint, que levam junto quem aponta para ele.
 */
function replaceInJson(file: string, value: unknown, path: string, from: string, to: string, scan: ReplaceScan): unknown {
  const re = wordPattern(from)
  const folded = foldText(from)
  const visit = (v: unknown, p: string): unknown => {
    if (typeof v === 'string') {
      const n = v.match(re)?.length ?? 0
      if (!n) {
        if (foldText(v).includes(folded)) scan.nearMisses.push({ file, field: p || '/', text: v.slice(0, 160) })
        return v
      }
      if (/^(?:(?:nodes|endpoints)\[\d+\]\.)?id$/.test(p)) {
        scan.skipped.push({ file, field: p, reason: 'id não muda por troca de texto: use moveConnector ou moveEndpoint no edit_project' })
        return v
      }
      const next = v.replace(re, () => to)
      scan.count += n
      scan.changes.push({ file, field: p || '/', text: next.slice(0, 160) })
      return next
    }
    if (Array.isArray(v)) return v.map((x, i) => visit(x, `${p}[${i}]`))
    if (!v || typeof v !== 'object') return v
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) {
      const renamed = k === from && !(to in (v as Record<string, unknown>))
      if (renamed) {
        scan.count++
        scan.changes.push({ file, field: p ? `${p}.${to}` : to, text: `chave ${from} → ${to}` })
      } else if (k === from) scan.skipped.push({ file, field: p ? `${p}.${k}` : k, reason: `já existe a chave ${to} ao lado` })
      out[renamed ? to : k] = visit(x, p ? `${p}.${renamed ? to : k}` : renamed ? to : k)
    }
    return out
  }
  return visit(value, path)
}

/** O texto com o termo trocado, linha a linha. */
function replaceInText(file: string, text: string, from: string, to: string, scan: ReplaceScan): string {
  const re = wordPattern(from)
  const folded = foldText(from)
  return text
    .split('\n')
    .map((line, i) => {
      const n = line.match(re)?.length ?? 0
      if (!n) {
        if (foldText(line).includes(folded)) scan.nearMisses.push({ file, line: i + 1, text: line.trim().slice(0, 160) })
        return line
      }
      const next = line.replace(re, () => to)
      scan.count += n
      scan.changes.push({ file, line: i + 1, text: next.trim().slice(0, 160) })
      return next
    })
    .join('\n')
}

/**
 * As trocas de replace_references, sem gravar: as ops do catálogo (fluxos, schemas, conectores,
 * docs de conector) e as páginas de docs/ com o texto novo. pageText dá o texto atual de uma
 * página quando um lote já a mudou antes.
 */
/**
 * Os objetos do contrato do backend (contrato.obk, backend/*.obk) com esse nome, e a troca pronta: o contrato não entra
 * na troca de texto (as ligações e o extrator dependem do nome), e o find_references e o replace_references diziam que o
 * nome não existia (rodada cheia do v2, saleor renomear).
 */
async function contractObjects(dir: string, name: string, newName = '<novo nome>') {
  const out: { file: string; line: number; text: string; op: { op: 'renameBackend'; kind: string; name: string; newName: string } }[] = []
  for (const { rel, text } of await contractFiles(dir).catch(() => [])) {
    text.split(/\r?\n/).forEach((line, i) => {
      const m = /^([a-z][\w-]*) (\S+)/.exec(line)
      if (m && m[1] !== 'openbackend' && m[2] === name) out.push({ file: rel, line: i + 1, text: line.slice(0, 160), op: { op: 'renameBackend', kind: m[1]!, name, newName } })
    })
  }
  return out
}

async function planReplace(
  ctx: ToolContext,
  from: string,
  to: string,
  scope: string[] | undefined,
  scan: ReplaceScan,
  pageText: (file: string) => Promise<string | null> = (file) => readFile(join(ctx.workspaceDir, file), 'utf8').catch(() => null),
  prior?: Map<string, ProjectOp>
) {
  const ws = await load(ctx)
  const roles = new Map<string, string>()
  for (const [key, file] of ws.flowSources ?? []) roles.set(file, key.split('/')[0]!)
  const inScope = (file: string, connector?: string) =>
    !scope || scope.some((s) => s === connector || s === file || file.startsWith(s.endsWith('/') ? s : `${s}/`))
  // Num lote com várias trocas, cada uma parte do que a anterior já trocou.
  const earlier = <T>(op: ProjectOp | undefined, pick: (op: never) => T, value: T): T => (op ? pick(op as never) : value)

  const ops: ProjectOp[] = []
  for (const { file, flow: onDisk } of (await loadFlows(ctx.workspaceDir)).flows) {
    if (!inScope(file, roles.get(file) ?? onDisk.id)) continue
    const flow = earlier(prior?.get(replaceKey({ op: 'upsertFlow', flow: onDisk, file })), (op: { flow: typeof onDisk }) => op.flow, onDisk)
    const before = scan.count
    const next = replaceInJson(file, flow, '', from, to, scan) as typeof flow
    if (scan.count > before) ops.push({ op: 'upsertFlow', flow: next, file })
  }
  // Os schemas compartilhados (schemas/<Nome>.schema.obk): o campo citado por vários endpoints mora
  // aqui. Com in, entram os que um conector do alcance cita, direto ou por outro schema.
  const cited = new Set<string>()
  const cite = (doc: unknown) => {
    for (const m of JSON.stringify(doc ?? null).matchAll(/"schema:([^"#]+)"/g)) {
      if (cited.has(m[1]!)) continue
      cited.add(m[1]!)
      cite(ws.schemas?.get(m[1]!)?.schema)
    }
  }
  if (scope) {
    for (const { file, flow } of (await loadFlows(ctx.workspaceDir)).flows) if (inScope(file, roles.get(file) ?? flow.id)) cite(flow)
    for (const [id, file] of ws.connectorFiles) if (inScope(file, id)) cite(ws.connectors.get(id))
  }
  for (const shared of ws.schemas?.values() ?? []) {
    if (shared.shared || !(inScope(shared.file, `schema:${shared.name}`) || cited.has(shared.name))) continue
    const schema = earlier(prior?.get(`schema:${shared.name}`), (op: { schema: Record<string, unknown> }) => op.schema, shared.schema)
    const before = scan.count
    const next = replaceInJson(shared.file, schema, '', from, to, scan) as Record<string, unknown>
    if (scan.count > before) ops.push({ op: 'upsertSchema', name: shared.name, schema: next })
  }
  const docsOf = new Map<string, string>()
  for (const [id, file] of ws.connectorFiles) {
    if (file.startsWith('project:') || file.startsWith('..') || isAbsolute(file)) continue
    docsOf.set(docsFileOf(file), id)
    if (ws.flowSources?.get(id) === file || !inScope(file, id)) continue
    const connector = earlier(prior?.get(`connector:${id}`), (op: { connector: Connector }) => op.connector, ws.connectors.get(id))
    const before = scan.count
    const next = replaceInJson(file, connector, '', from, to, scan) as Connector
    if (scan.count > before) ops.push({ op: 'upsertConnector', connector: next, file })
  }
  const docs = await import('@vvpost/core/docs')
  const listed = await docs.listDocsFiles(ctx.workspaceDir)
  const pages: { file: string; before: string; after: string }[] = []
  for (const file of [...listed.markdown.map((f) => f.file), ...listed.diagrams]) {
    if (file.startsWith('docs/export/')) continue
    const connector = docsOf.get(file)
    if (!inScope(file, connector)) continue
    const before = connector
      ? earlier(prior?.get(`doc:${connector}`), (op: { markdown: string }) => op.markdown, await pageText(file))
      : await pageText(file)
    if (before === null) continue
    const count = scan.count
    const after = replaceInText(file, before, from, to, scan)
    if (scan.count === count) continue
    if (connector) ops.push({ op: 'writeDoc', connectorId: connector, markdown: after })
    else if (file.startsWith('docs/')) pages.push({ file, before, after })
    else {
      scan.count = count
      scan.changes = scan.changes.filter((c) => c.file !== file)
      scan.skipped.push({ file, reason: 'fora de docs/ e sem conector: o VVPost não grava este arquivo' })
    }
  }
  return { ops, pages }
}

/** O alvo de uma op de planReplace: a troca seguinte no mesmo lote substitui a op do mesmo alvo. */
function replaceKey(op: ProjectOp): string {
  switch (op.op) {
    case 'upsertFlow':
      return `flow:${op.file ?? op.flow.id}`
    case 'upsertSchema':
      return `schema:${op.name}`
    case 'upsertConnector':
      return `connector:${op.connector.id}`
    case 'writeDoc':
      return `doc:${op.connectorId}`
    default:
      return `${op.op}:${JSON.stringify(op)}`
  }
}

const replaceReferences: McpTool = {
  name: 'replace_references',
  title: 'Trocar um nome em todo o projeto',
  description:
    'Troca um nome (um campo renomeado) em todo o projeto, tudo ou nada: chaves e textos dos fluxos, conectores e schemas, páginas em docs/ e docs dos conectores. Integração que muda de nome: op rename do edit_project. ' +
    'Palavra inteira e mesma caixa ("cep" não pega "cepDestino" nem "CEP"); o parecido volta em nearMisses. Ids não mudam (moveConnector, moveEndpoint). ' +
    'in limita a conectores (id), schemas (schema:<Nome>) ou arquivos (caminho ou pasta). dryRun mostra as trocas sem gravar.',
  inputSchema: {
    type: 'object',
    required: ['from', 'to'],
    additionalProperties: false,
    properties: {
      from: { type: 'string', minLength: 2 },
      to: { type: 'string' },
      in: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string' }, description: 'Só nestes conectores (id), schemas (schema:<Nome>) ou arquivos e pastas.' },
      dryRun: { type: 'boolean' },
      expect: expectSchema
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    await lintBaseline(ctx)
    writesBlocked(ctx)
    const from = String(unquote(args['from']))
    const to = String(unquote(args['to']))
    if (from === to) throw new ToolError('from e to são iguais', { code: 'INVALID_ARGS' })
    await assertExpected(ctx, args['expect'])
    const scope = Array.isArray(args['in']) ? (args['in'] as string[]) : undefined
    const ws = await load(ctx)
    const scan: ReplaceScan = { count: 0, changes: [], nearMisses: [], skipped: [] }
    const { ops, pages } = await planReplace(ctx, from, to, scope, scan)
    const docs = await import('@vvpost/core/docs')
    const shown = {
      ...(scan.nearMisses.length && { nearMisses: scan.nearMisses.slice(0, MAX_REPLACE_SHOWN) }),
      ...(scan.skipped.length && { skipped: scan.skipped.slice(0, MAX_REPLACE_SHOWN) })
    }
    const files = [...new Set(scan.changes.map((c) => c.file))].map((file) => ({ file, count: scan.changes.filter((c) => c.file === file).length }))
    const contract = await contractObjects(ctx.workspaceDir, from, to)
    const inContract = contract.length ? { contract: { objects: contract.map(({ file, line, op }) => ({ file, line, rename: op })), note: CONTRACT_RENAME_NOTE } } : {}
    if (!scan.count) {
      return contract.length
        ? { ok: true, replaced: 0, note: `"${from}" é um objeto do contrato do backend, que o replace_references não troca: use a op renameBackend de contract.objects no edit_project`, ...inContract, ...shown }
        : { ok: true, replaced: 0, note: `"${from}" não aparece como palavra inteira no alcance`, hint: REPLACE_SCOPE_HINT, ...shown }
    }

    const leak = pages.find((p) => ctx.sanitizer.leaks(p.after))
    if (leak) throw new ToolError(`${leak.file} ficaria com o valor de uma credencial; nada foi gravado`, { code: 'VALIDATION' })
    const options = {
      actor: 'ai' as const,
      checkText: (_path: string, content: string) =>
        ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real; use uma variável {{NOME}} marcada como segredo' : undefined
    }
    const checked = ops.length ? await applyProjectOps(ctx.workspaceDir, ops, { ...options, dryRun: true }) : undefined
    if (checked && !checked.ok) return { ...report(checked, ops), ...shown }
    if (args['dryRun'] === true) {
      return { ok: true, dryRun: true, replaced: scan.count, files, changes: scan.changes.slice(0, MAX_REPLACE_SHOWN), ...shown, note: 'nada foi gravado; mande sem dryRun para aplicar' }
    }

    // Páginas primeiro, guardando o texto de antes; se o lote do catálogo falhar, elas voltam.
    const written: { file: string; before: string }[] = []
    const undo = async () => {
      for (const p of written.reverse()) await writeFile(join(ctx.workspaceDir, p.file), p.before).catch(() => {})
    }
    try {
      for (const p of pages) {
        await docs.writeDocsPage(ws, p.file, p.after)
        written.push(p)
      }
    } catch (err) {
      await undo()
      if (err instanceof docs.DocsError) throw new ToolError(`${err.message}; nada foi gravado`, { code: 'VALIDATION' })
      throw err
    }
    let applied: ProjectApplyResult | undefined
    if (ops.length) {
      applied = await applyProjectOps(ctx.workspaceDir, ops, options)
      if (!applied.ok || applied.conflicts?.length) {
        await undo()
        return { ...report(applied, ops), ...shown }
      }
      ctx.auth.clear()
    }
    return {
      ok: true,
      replaced: scan.count,
      files,
      ...shown,
      ...(applied?.review.length && { review: reviewReport(applied.review) }),
      catalog: await catalogCheck(ctx),
      ...(await afterWrite(ctx))
    }
  }
}

const exportDocs: McpTool = {
  name: 'export_docs',
  title: 'Exportar a documentação em PDF, Markdown ou site HTML',
  description:
    'Grava a documentação num arquivo, como o "Exportar PDF" do app: o documento do projeto (capa, logo, cores, cabeçalho e rodapé do vvpost.docs.json, diagramas desenhados) ou a referência gerada (generated: true). ' +
    'Para conferir o PDF use pages, nunca o navegador: cada página volta como imagem no tamanho real, texto ou HTML com a posição das linhas. ' +
    'format "site": o site HTML estático (destino html do vvpost.publish.json ou dist/site) com a página Mudanças; label nomeia a versão. ' +
    'Sem segredos; padrão docs/export/<projeto>.pdf.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      format: { enum: ['pdf', 'md', 'site'], description: 'pdf (padrão), md ou site.' },
      out: { type: 'string', description: 'Caminho do arquivo dentro do projeto, terminado em .pdf ou .md; com site, a pasta.' },
      generated: { type: 'boolean', description: 'A referência gerada em vez do documento do projeto (pdf e md).' },
      target: { type: 'string', description: 'site: o id do destino no vvpost.publish.json, quando há mais de um.' },
      label: { type: 'string', maxLength: 80, description: 'site: nome desta versão na página Mudanças (ex.: v2.3.0).' },
      force: { type: 'boolean', description: 'site: sobrescreve páginas editadas à mão na pasta desde a última exportação; só se a pessoa pediu.' },
      pages: { type: 'string', description: 'pdf: "1-3,7", "5-" ou título de seção.' },
      as: { type: 'array', items: { enum: ['png', 'text', 'html'] }, description: 'Com pages (padrão png).' },
      dpi: { type: 'integer', minimum: 36, maximum: 200, description: 'png (padrão 96).' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    writesBlocked(ctx)
    const view = pdfViewRequest(args)
    if (args['format'] === 'site') return exportSite(args, ctx)
    const native = { ...(await exportFile(args, ctx, undefined, view)), ...(await pageDefects(ctx)) }
    // Com traduções (pagina.<idioma>.md), um arquivo por idioma: docs.pdf, docs.en.pdf...
    const docs = await import('@vvpost/core/docs')
    const project = await docs.loadDocsProject(ctx.workspaceDir)
    const nativeLang = docs.normalizeLanguage(project.config.language ?? '') ?? docs.DEFAULT_DOCS_LANGUAGE
    const listed = await docs.listDocsFiles(ctx.workspaceDir)
    const langs = docs.translatedLanguages([...listed.markdown.map((f) => f.file), ...listed.diagrams], nativeLang)
    if (!langs.length) return native
    const translations = []
    for (const lang of langs) translations.push(await exportFile(args, ctx, lang))
    return { ...native, lang: nativeLang, translations }
  }
}

/**
 * O que o lint acha nas páginas e sai errado no documento (imagem que não existe, relação do C4 sem
 * fechar, elemento que o diagrama não declara): vem junto do export, para o agente não precisar
 * olhar página por página como imagem para achar o que o VVPost já sabe.
 */
async function pageDefects(ctx: ToolContext): Promise<Record<string, unknown>> {
  let findings
  try {
    findings = (await (await import('../lint')).lintWorkspace(ctx.workspaceDir)).findings
  } catch {
    return {}
  }
  const defects = findings.filter((f) => (f.severity === 'error' || f.severity === 'warn') && /^(c4|doc)-/.test(f.code) && /\.(md|mmd)$/.test(f.file))
  if (!defects.length) return {}
  return {
    defects: defects.slice(0, 8).map((f) => ({ code: f.code, file: f.file, ...(f.line !== undefined && { line: f.line }), message: ctx.sanitizer.text(f.message), ...(f.hint && { hint: f.hint }) })),
    ...(defects.length > 8 && { moreDefects: defects.length - 8 }),
    defectsHint: 'defeitos que o lint acha nas páginas e que saem no documento: corrija nas páginas (edit_project writePage), exporte de novo e confira com pages só as páginas que mudaram'
  }
}

/** Um arquivo do export_docs (pdf ou md), no idioma nativo ou numa tradução; com view, as páginas pedidas do PDF. */
async function exportFile(args: Record<string, unknown>, ctx: ToolContext, lang?: string, view?: PdfPagesRequest) {
    const format = args['format'] === 'md' ? 'md' : 'pdf'
    const name = basename(ctx.workspaceDir)
    const given = typeof args['out'] === 'string' && args['out'] ? args['out'] : `docs/export/${name}.${format}`
    // Cada tradução ao lado da nativa, com o idioma antes da extensão (docs.en.pdf).
    const out = lang ? given.replace(/(\.[^./]+)$/, `.${lang}$1`) : given
    if (!out.toLowerCase().endsWith(`.${format}`)) throw new ToolError(`out precisa terminar em .${format}`, { code: 'INVALID_ARGS' })
    let rel: string
    try {
      rel = safeRel(out)
    } catch (err) {
      throw new ToolError((err as Error).message, { code: 'INVALID_ARGS' })
    }
    const ws = await load(ctx)
    const docs = await import('@vvpost/core/docs')
    const flows = await loadFlows(ctx.workspaceDir)
    const project = await docs.loadDocsProject(ctx.workspaceDir)
    const options = { projectName: name, generator: 'VVPost MCP', ...(lang && { lang }) }
    const useProject = project.source !== null && args['generated'] !== true
    let untranslated: string[] = []
    let title: string
    let markdown: string
    let printMarkdown: string
    let diagnostics: unknown[] = []
    // O formato da saída: o do tipo da página (contributes.docTypes[].output) por baixo do vvpost.docs.json.
    let config = project.config
    let outputType: string | undefined
    try {
      if (useProject) {
        const composed = await docs.composeDocumentation(ws, flows, { ...options, source: project.source!, sourceFile: project.sourceFile, config: project.config })
        ;({ title, markdown, printMarkdown, untranslated } = composed)
        diagnostics = composed.diagnostics
        if (composed.output) ({ config, type: outputType } = composed.output)
      } else {
        const generated = await docs.generateDocumentation(ws, flows, { kind: 'project' }, options)
        title = generated.document.title
        markdown = printMarkdown = generated.markdown
      }
    } catch (err) {
      if (err instanceof docs.DocsError) throw new ToolError(err.message, { code: 'VALIDATION' })
      throw err
    }
    if (ctx.sanitizer.leaks(markdown) || ctx.sanitizer.leaks(printMarkdown)) {
      throw new ToolError('o documento teria o valor de uma credencial; nada foi gravado', { code: 'BLOCKED' })
    }
    const path = join(ctx.workspaceDir, rel)
    await mkdir(dirname(path), { recursive: true })
    let logo = false
    let pagesView: PdfPagesResult | undefined
    if (format === 'md') await writeFile(path, markdown)
    else {
      const { printDate, printLayout } = await import('@vvpost/core/docs/theme')
      let logoUrl: string | undefined
      if (config.logo) logoUrl = await docs.readDocsLogo(ctx.workspaceDir, config.logo).catch(() => undefined)
      logo = !!logoUrl
      // theme.tokens: as cores e as fontes do PDF vêm dos tokens da marca.
      const brand = config.theme?.tokens
        ? ((await (await import('@vvpost/core/brand')).loadDocsBrand(ctx.workspaceDir, config).catch(() => null))?.theme ?? undefined)
        : undefined
      // Com design (só no documento do projeto): estilo, fontes, capa, moldura e imagens do design.
      let design: { css: string; markup: import('@vvpost/core/docs').DesignMarkup } | undefined
      if (useProject && config.design) {
        try {
          const date = printDate(lang ?? config.language)
          const sources = (await ctx.plugins?.designSources?.(ctx.workspaceDir).catch(() => undefined)) ?? {}
          const [css, { markup }] = await Promise.all([
            docs.loadDesignCss(ctx.workspaceDir, config.design, sources),
            docs.loadDesignMarkup(ctx.workspaceDir, config, project.source!, project.sourceFile, { date }, sources)
          ])
          design = { css, markup }
        } catch (err) {
          throw new ToolError(`design: ${(err as Error).message}`, { code: 'VALIDATION' })
        }
      }
      const layout = printLayout(
        config,
        { title, project: name, date: printDate(lang ?? config.language), lang: lang ?? config.language, ...(logoUrl && { logo: logoUrl }) },
        { cover: useProject && config.cover !== false, ...(brand && { brand }), ...(design && { design }) }
      )
      const { printInSubprocess } = await import('../docs/print-spawn')
      try {
        pagesView = await printInSubprocess({ title, markdown: printMarkdown, layout, out: path }, view)
      } catch (err) {
        throw new ToolError(`o PDF não foi gerado: ${(err as Error).message}`, {
          code: 'PRINT_FAILED',
          hint: 'nesta máquina o PDF não sai (precisa do Electron com tela); a documentação já está gravada no projeto, então diga isso à pessoa em vez de exportar o Markdown no lugar. format: "md" só se ela pediu o .md'
        })
      }
    }
    const bytes = await readFile(path)
    const errors = (diagnostics as { severity?: string }[]).filter((d) => d.severity === 'error').length
    const result = {
      ok: true,
      file: rel.split(sep).join('/'),
      format,
      title,
      bytes: bytes.length,
      ...(format === 'pdf' && { pages: (bytes.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length, logo }),
      source: useProject ? project.sourceFile : 'referência gerada',
      ...(lang && { lang }),
      ...(outputType && { docType: outputType }),
      ...(untranslated.length && { untranslated }),
      ...(errors && { diagnostics: errors, hint: 'há diretivas com erro no documento: get_docs_project mostra onde' })
    }
    return view ? withPdfView(result, pagesView) : result
}

/**
 * export_docs { format: "site" }: o site HTML do vvpost docs export, numa pasta dentro do
 * projeto. Só o exportador html: o MCP não carrega plugins (o destino de um exportador de plugin
 * sai pelo CLI), e os publicadores remotos ficam no app, com confirmação.
 */
async function exportSite(args: Record<string, unknown>, ctx: ToolContext) {
  const text = (k: string) => (typeof args[k] === 'string' && (args[k] as string).trim() ? (args[k] as string).trim() : undefined)
  const [exp, site, docs] = await Promise.all([import('@vvpost/core/docs/export'), import('../docs/site-export'), import('@vvpost/core/docs')])
  const out = text('out')
  try {
    const folder = out ? await exp.workspaceExportFolder(ctx.workspaceDir, out) : undefined
    const { target, folder: written, result, diagnostics, warnings, languages } = await site.exportDocsSite(ctx.workspaceDir, {
      exporters: [exp.htmlExporter],
      generator: 'VVPost MCP',
      target: text('target'),
      folder,
      label: text('label'),
      force: args['force'] === true,
      targetOption: 'target',
      remoteHint: 'esse destino sai pelo app (Documentação → Enviar para…) ou, se for de um exportador de plugin, por vvpost docs export'
    })
    const errors = diagnostics.filter((d) => d.severity === 'error').length
    const all = [...warnings, ...result.plan.warnings]
    return {
      ok: true,
      format: 'site',
      target: target.id,
      dir: written.label,
      ...site.siteTally(result),
      ...(languages && { languages: languages.map((l) => ({ lang: l.lang, dir: l.folder.label, pages: site.siteTally(l.result).pages })) }),
      ...(all.length && { warnings: all }),
      ...(errors && { diagnostics: errors, hint: 'há diretivas com erro no documento: get_docs_project mostra onde' })
    }
  } catch (err) {
    const message = (err as Error).message
    if (/editadas à mão/.test(message)) {
      throw new ToolError(message.replace('use --force', 'force: true'), { code: 'CONFLICT', hint: 'alguém editou o site exportado; só sobrescreva com force: true se a pessoa pedir' })
    }
    if (err instanceof site.SiteConfigError || err instanceof docs.DocsError) throw new ToolError(message, { code: 'VALIDATION' })
    throw err
  }
}

/** Diagnósticos e título do documento do projeto montado, para a IA conferir o que escreveu. */
async function compileProjectDocs(ctx: ToolContext, config: unknown, source: string) {
  const docs = await import('@vvpost/core/docs')
  const ws = await load(ctx)
  const parsed = docs.parseDocsConfig(config)
  const composed = await docs.composeDocumentation(ws, await loadFlows(ctx.workspaceDir), {
    projectName: basename(ctx.workspaceDir),
    generator: 'VVPost MCP',
    source,
    sourceFile: docs.normalizeRel(parsed.source ?? docs.DEFAULT_DOCS_SOURCE),
    config: parsed
  })
  return { ws, docs, config: parsed, composed }
}

const getDocsProject: McpTool = {
  name: 'get_docs_project',
  title: 'Ler o documento do projeto',
  description:
    'Lista skills, skillGuide, artifacts e artifactGuide para dashboards HTML. O documento do projeto: vvpost.docs.json, o Markdown-fonte, as diretivas {{> ...}}, as páginas de docs/ com versão, imagens e diagnósticos por linha. Sem documento, source null e um starter. coverage: o backend citado por tipo de fato.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      offset: { type: 'integer', minimum: 0, description: 'De que caractere continuar o source longo (o sourceTruncated.next.offset da resposta anterior).' },
      reference: { type: 'boolean', description: 'Uso das diretivas e modelos.' },
      coverage: { type: 'boolean' }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args, ctx) {
    if (args['coverage'] === true) {
      const [{ workspaceCoverage }, ws] = await Promise.all([import('@vvpost/core/docs/facts/workspace-coverage'), load(ctx)])
      const { referencedWorkspaces } = await import('../workspace/references')
      return { backendCoverage: await workspaceCoverage(ws, { limit: 10, references: await referencedWorkspaces(ws.dir) }) }
    }
    const docs = await import('@vvpost/core/docs')
    // O uso de cada diretiva e os modelos são iguais em toda chamada (4,5 mil caracteres): vêm com reference, ou
    // quando ainda não há documento (é quando o agente monta um).
    const loadReference = args['reference'] === true
    const [project, files, templates] = await Promise.all([
      docs.loadDocsProject(ctx.workspaceDir),
      docs.listDocsFiles(ctx.workspaceDir),
      docs.listDocTemplates(ctx.workspaceDir)
    ])
    const compiled = project.source === null ? null : await compileProjectDocs(ctx, project.config, project.source).catch((err: Error) => err)
    // Idiomas: o nativo e as traduções (pagina.<idioma>.md), com as que ficaram para trás.
    const native = docs.normalizeLanguage(project.config.language ?? '') ?? docs.DEFAULT_DOCS_LANGUAGE
    const translations = await docs.listTranslations(ctx.workspaceDir, files)
    const translated = docs.translatedLanguages(translations.map((tr) => tr.file), native)
    return {
      configFile: docs.DOCS_CONFIG_FILE,
      language: native,
      ...(translated.length && {
        languages: [native, ...translated],
        translations,
        ...(translations.some((tr) => tr.stale || tr.missing) && {
          translationHint: 'stale: a página nativa mudou depois da tradução; atualize com write_docs_page { file: <nativa>, lang, edits } (gravar com lang marca a tradução em dia). missing: a tradução não tem página nativa'
        })
      }),
      versions: await fileVersions(ctx.workspaceDir, [docs.DOCS_CONFIG_FILE, project.sourceFile]),
      configExists: project.configExists,
      config: project.config,
      ...(project.configIssues.length && { configIssues: project.configIssues }),
      sourceFile: project.sourceFile,
      ...(project.source === null
        ? { source: null }
        : (({ text, truncated }) => ({ source: text, ...(truncated && { sourceTruncated: truncated }) }))(sliceText(project.source, Number(args['offset'] ?? 0)))),
      ...(project.source === null && { starter: docs.DOCS_STARTER_SOURCE }),
      ...(loadReference || project.source === null
        ? {
            directives: docs.DOC_DIRECTIVES,
            // hide= no fim de um trecho do catálogo esconde partes: {{> endpoint c/e hide=description,scenarios}}.
            hideParts: docs.DOC_HIDE_PARTS
          }
        : { directives: docs.DOC_DIRECTIVES.map((d) => d.usage), reference: 'o que cada diretiva faz e os modelos: get_docs_project { reference: true }' }),
      // As páginas em docs/ com a versão, para editar com write_docs_page { edits, expect } sem reler o texto.
      markdownFiles: await withPageVersions(ctx, files.markdown),
      skills: files.markdown.map(f => f.file).filter(file => projectSkillFile.test(file)),
      skillGuide: 'Use project skills only when requested. Read get_source {kind:"page",id:"docs/skills/<id>.md"}. Create or edit with write_docs_page {file, markdown}. Lowercase IDs, digits, hyphens and underscores. Max 8000 characters. Never include secrets. No permission grants. Stage bindings use the reviewed copy saved in the visual editor.',
      artifacts: files.artifacts,
      artifactGuide: 'Use write_docs_page {file:"docs/artifacts/id.html", markdown:html}. Use lowercase IDs (letters, digits, - and _). Read existing HTML via get_source {kind:"page", id:"docs/artifacts/id.html"}. Inline CSS/JS only. Up to 8 sources. Optional <script type="application/json" id="vvpost-sources">{"orders":{"kind":"api","connector":"sales","endpoint":"orders","method":"GET"},"totals":{"kind":"query","connector":"db","query":"totals","params":{}},"help":{"kind":"docs","file":"docs/help.md"},"live":{"kind":"logs","connector":"logs.api","endpoint":"logs-sse","filter":{"minutes":15}},"check":{"kind":"flow","flow":"health"},"report":{"kind":"tool","name":"get_api_catalog"}}</script>. Read window.vvpost.data.orders.body, .totals.rows, .help.markdown and .live.rows, .live.counts, .live.services after user approval. Logs require an open stream in the same environment, no MCP sharing. API params: query, pathParams, body. Use real saved IDs only. Only approved read tools, never raw SQL or URLs. Flow and API calls can change external state. No direct network or secrets. Render untrusted values with textContent. Edit in place with edits and expect.',
      images: files.images,
      diagrams: files.diagrams,
      ...((loadReference || project.source === null) && { templates: templates.templates.map((t) => ({ id: t.id, name: t.name, description: t.description, origin: t.origin })) }),
      ...(templates.issues.length && { templateIssues: templates.issues }),
      ...(compiled instanceof Error
        ? { compileError: compiled.message }
        : compiled && { title: compiled.composed.title, diagnostics: compiled.composed.diagnostics })
    }
  }
}

/**
 * write_docs_page com `lang`: a página que vai para o disco é a tradução (`docs/guia.md` + en →
 * `docs/guia.en.md`), e gravar uma tradução marca nela o hash da nativa de agora (fica em dia).
 */
async function translationTarget(file: string, lang: string | undefined, ctx: ToolContext): Promise<{ file: string; native?: string }> {
  const docs = await import('@vvpost/core/docs')
  const rel = docs.normalizeRel(file)
  if (lang) {
    const project = await docs.loadDocsProject(ctx.workspaceDir)
    const nativeLang = project.config.language ?? docs.DEFAULT_DOCS_LANGUAGE
    const own = docs.parseTranslation(rel)
    if (own) {
      if (!docs.sameLanguage(own.lang, lang)) throw new ToolError(`"${rel}" já é a tradução ${own.lang}; mande a página nativa (${own.native}) com lang`, { code: 'INVALID_ARGS' })
      return { file: rel, native: own.native }
    }
    if (docs.sameLanguage(lang, nativeLang)) return { file: rel }
    return { file: docs.translationPath(rel, lang), native: rel }
  }
  const own = docs.parseTranslation(rel)
  return own ? { file: rel, native: own.native } : { file: rel }
}

const saveDocsProject: McpTool = {
  name: 'save_docs_project',
  title: 'Escrever o documento do projeto',
  description:
    'Grava o documento do projeto: config (o vvpost.docs.json inteiro) e/ou source (o Markdown inteiro); o que não vier fica. template (ex.: builtin:c4) começa de um modelo mantendo título, logo e arquivo. Monta antes e devolve os diagnósticos; dryRun só monta. Recusa schema inválido, caminho fora e valor de segredo.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      config: { type: 'object', description: 'Modelo vvpost.docs.json inteiro (substitui o atual).' },
      source: { type: 'string', description: 'Documento-fonte em Markdown inteiro (substitui o atual).' },
      template: { type: 'string', description: 'Modelo de documentação para começar (builtin:c4, builtin:arc42, builtin:diataxis, builtin:adr, builtin:gdd, builtin:frontend, builtin:api-guide ou project:<arquivo>).' },
      dryRun: { type: 'boolean', description: 'Só monta e devolve os diagnósticos, sem gravar.' },
      expect: expectSchema
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    if (args['config'] === undefined && args['source'] === undefined && args['template'] === undefined) {
      throw new ToolError('mande config, source, template ou uma combinação', { code: 'INVALID_ARGS' })
    }
    if (args['source'] !== undefined && typeof args['source'] !== 'string') throw new ToolError('source precisa ser texto')
    const docs = await import('@vvpost/core/docs')
    const project = await docs.loadDocsProject(ctx.workspaceDir)
    let base = { config: project.config as unknown, source: project.source ?? docs.DOCS_STARTER_SOURCE }
    if (typeof args['template'] === 'string') {
      const { templates } = await docs.listDocTemplates(ctx.workspaceDir)
      const template = templates.find((t) => t.id === args['template'] || t.id === `builtin:${String(args['template'])}`)
      if (!template) throw new ToolError(`modelo "${String(args['template'])}" não existe; veja templates em get_docs_project`)
      base = docs.applyDocTemplate(template, project.config)
    }
    const config = args['config'] ?? base.config
    const source = (args['source'] as string | undefined) ?? base.source
    try {
      const { ws, composed } = await compileProjectDocs(ctx, config, source)
      const errors = composed.diagnostics.filter((d) => d.severity === 'error').length
      if (args['dryRun'] === true) return { dryRun: true, title: composed.title, diagnostics: composed.diagnostics, note: 'nada foi gravado' }
      writesBlocked(ctx)
      await assertExpected(ctx, args['expect'])
      const { files } = await docs.writeDocsProject(ws, { config, source })
      return {
        ok: true,
        files,
        versions: await fileVersions(ctx.workspaceDir, files),
        title: composed.title,
        diagnostics: composed.diagnostics,
        ...(errors && { note: `${errors} diretiva(s) com erro aparecem como aviso no documento; corrija e grave de novo` })
      }
    } catch (err) {
      if (err instanceof docs.DocsError) throw new ToolError(err.message)
      throw err
    }
  }
}

const EDITS_SCHEMA = {
  type: 'array',
  minItems: 1,
  description: 'Troca trechos da página atual em vez de reenviar o texto inteiro: cada find aparece exatamente uma vez.',
  items: {
    type: 'object',
    required: ['find', 'replace'],
    additionalProperties: false,
    properties: { find: { type: 'string', minLength: 1 }, replace: { type: 'string' } }
  }
}

class EditMismatch extends Error {}

/** Aplica as trocas em ordem; cada trecho tem de existir uma vez só, para não trocar o lugar errado. */
function applyEdits(file: string, text: string | null, edits: { find: string; replace: string }[]): string {
  if (text === null) throw new EditMismatch(`"${file}" não existe; para criar, mande markdown`)
  // O agente manda \n; a página pode estar com \r\n (Windows). Compara sem o \r e grava no fim de
  // linha que o arquivo já usava.
  const crlf = text.includes('\r\n')
  const lf = (s: string) => s.replace(/\r\n/g, '\n')
  let out = lf(text)
  edits.forEach(({ find, replace }, i) => {
    const target = lf(find)
    const first = out.indexOf(target)
    const count = first < 0 ? 0 : out.indexOf(target, first + target.length) < 0 ? 1 : 2
    if (count !== 1) throw new EditMismatch(`edits[${i}]: o trecho ${count ? 'aparece mais de uma vez' : 'não está'} em "${file}"`)
    out = out.slice(0, first) + lf(replace) + out.slice(first + target.length)
  })
  return crlf ? out.replace(/\n/g, '\r\n') : out
}

const writeDocsPage: McpTool = {
  name: 'write_docs_page',
  title: 'Escrever uma página da documentação',
  description:
    'Grava páginas, diagramas, widgets e artefatos HTML (get_docs_project.artifactGuide). markdown substitui ("" apaga); edits confere find e troca trechos sem exigir expect; pages grava em lote atômico. Recusa segredos.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      file: { type: 'string', description: 'Caminho docs/artifacts/<id>.html, docs/widgets/*.html, docs/*.md ou docs/diagramas/*.mmd.' },
      markdown: { type: 'string', description: 'Conteúdo inteiro da página ("" apaga).' },
      pages: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_DOC_PAGES,
        description: 'Várias páginas numa chamada, no lugar de file e markdown: tudo ou nada (com um erro, as já gravadas voltam ao que eram).',
        items: {
          type: 'object',
          required: ['file'],
          additionalProperties: false,
          properties: { file: { type: 'string' }, markdown: { type: 'string' }, edits: EDITS_SCHEMA }
        }
      },
      edits: EDITS_SCHEMA,
      lang: { type: 'string' },
      expect: expectSchema
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    await lintBaseline(ctx)
    writesBlocked(ctx)
    type Page = { file: string; markdown?: string; edits?: { find: string; replace: string }[] }
    const pages: Page[] | null = Array.isArray(args['pages'])
      ? (args['pages'] as Page[])
      : typeof args['file'] === 'string'
        ? [{ file: args['file'], markdown: args['markdown'] as string | undefined, edits: args['edits'] as Page['edits'] }]
        : null
    if (!pages || pages.some((p) => (p.markdown === undefined) === (p.edits === undefined))) {
      throw new ToolError('cada página leva markdown (o texto inteiro) ou edits (trechos a trocar), um dos dois', { code: 'INVALID_ARGS' })
    }
    await assertExpected(ctx, args['expect'])
    const docs = await import('@vvpost/core/docs')
    const ws = await load(ctx)
    // Tudo ou nada: guarda o texto de antes de cada página e devolve se uma falhar.
    const done: { path: string; before: string | null }[] = []
    const results: { file: string; deleted: boolean; changed: boolean; translationOf?: string }[] = []
    try {
      for (const page of pages) {
        const target = await translationTarget(page.file, await langOf({ lang: args['lang'] }), ctx)
        const path = join(ctx.workspaceDir, target.file)
        const before = await readFile(path, 'utf8').catch(() => null)
        let markdown = page.edits ? applyEdits(target.file, before, page.edits) : page.markdown!
        if (target.native && markdown !== '') {
          const native = await readFile(join(ctx.workspaceDir, target.native), 'utf8').catch(() => null)
          if (native === null) throw new EditMismatch(`a página nativa ${target.native} não existe; crie ela antes da tradução`)
          markdown = docs.stampTranslation(markdown, native, target.file)
        }
        const after = markdown === '' ? null : markdown.endsWith('\n') ? markdown : `${markdown}\n`
        const result = await docs.writeDocsPage(ws, target.file, markdown)
        done.push({ path, before })
        results.push({ ...result, changed: before !== after, ...(target.native && { translationOf: target.native }) })
      }
    } catch (err) {
      for (const { path, before } of done.reverse()) {
        await (before === null ? rm(path, { force: true }) : writeFile(path, before)).catch(() => {})
      }
      const at = results.length < pages.length ? ` em pages[${results.length}] (${pages[results.length]!.file})` : ''
      if (err instanceof docs.DocsError || err instanceof EditMismatch) {
        throw new ToolError(`${err.message}${at}; nada foi gravado`, {
          code: 'VALIDATION',
          ...(err instanceof EditMismatch && { hint: 'find precisa aparecer exatamente uma vez no texto atual da página (leia em get_docs_project ou mande o markdown inteiro)' })
        })
      }
      throw err
    }
    const project = await docs.loadDocsProject(ctx.workspaceDir)
    // Uma base do Compartilhado: as páginas dos projetos que herdam dela mudam junto.
    const inherited = await docs.sharedInheritors(
      ctx.workspaceDir,
      results.filter((r) => r.changed && r.file.endsWith('.md')).map((r) => r.file)
    )
    const inheritedBy = Object.fromEntries([...inherited.byFile].map(([file, list]) => [file, list.map((i) => `${i.project}:${i.page}`)]))
    // A tradução entra pelo include da página nativa: não precisa de include próprio. A base herdada pelos projetos
    // também não.
    const missing = results.filter(
      (r) => !r.deleted && !r.translationOf && !r.file.endsWith('.mmd') && !r.file.endsWith('.html') && !inherited.byFile.has(r.file) && !(project.source?.includes(`{{> include ${r.file}`) ?? false)
    )
    const versions = await fileVersions(ctx.workspaceDir, results.map((r) => r.file))
    const written = results.map((r) => ({
      file: r.file,
      ...(r.translationOf && { translationOf: r.translationOf }),
      ...(r.deleted && { deleted: true }),
      ...(!r.changed && { unchanged: true }),
      version: versions[r.file]
    }))
    // Mudou a página nativa: as traduções dela ficaram para trás.
    const nativesChanged = new Set(results.filter((r) => r.changed && !r.translationOf).map((r) => r.file))
    const staleTranslations = nativesChanged.size
      ? (await docs.listTranslations(ctx.workspaceDir)).filter((tr) => tr.stale && nativesChanged.has(tr.native)).map((tr) => tr.file)
      : []
    const note = missing.length
      ? `a página ainda não está no documento do projeto: inclua ${missing.map((r) => `{{> include ${r.file}}}`).join(', ')} no source (save_docs_project)`
      : undefined
    // O documento do projeto já montado com a página nova: o agente não precisa de outro generate_docs.
    const check = project.source === null ? null : await compileProjectDocs(ctx, project.config, project.source).catch(() => null)
    const diagnostics = check?.composed.diagnostics ?? []
    const docsCheck = check && {
      ...outlineOf(check.composed.markdown),
      outline: undefined,
      errors: diagnostics.filter((d) => d.severity === 'error').length,
      warnings: diagnostics.filter((d) => d.severity !== 'error').length,
      ...(diagnostics.length && { firstDiagnostics: diagnostics.slice(0, 3) })
    }
    return {
      ok: true,
      ...(Array.isArray(args['pages']) ? { pages: written } : written[0]),
      ...(note && { note }),
      ...(staleTranslations.length && {
        staleTranslations,
        translationHint: 'a página nativa mudou e estas traduções ficaram para trás: atualize cada uma com write_docs_page { file: <nativa>, lang, edits }'
      }),
      ...(docsCheck && { document: docsCheck }),
      ...(inherited.byFile.size && {
        inheritedBy,
        ...(inherited.partial && { inheritedByPartial: true }),
        inheritedHint: 'base do Compartilhado: estas páginas dos projetos herdam dela e mudaram junto; uma seção tirada ou renomeada vira doc-extends-orphan no lint de cada projeto'
      }),
      ...(await afterWrite(ctx, false))
    }
  }
}

const fixDiagrams: McpTool = {
  name: 'fix_diagrams',
  title: 'Corrigir os diagramas de arquitetura que divergem do catálogo',
  description:
    'Corrige nos diagramas de arquitetura de docs/ (C4 e os fluxogramas e architecture-beta com %% vvpost:) o que o lint acusa e o VVPost sabe fazer: ' +
    'acrescenta o elemento e o %% vvpost:bind do conector (ou fluxo) que não aparece, a relação que um fluxo faz e o diagrama não mostra, e tira o elemento (com as relações) ' +
    'ligado a algo que não existe mais, a relação que o fluxo não faz mais e a anotação que sobrou. Sem apply, devolve o plano (linhas a tirar e a acrescentar por arquivo). ' +
    'Revise o texto em volta (rótulos, descrições) depois: a correção é só estrutural.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      apply: { type: 'boolean', description: 'true grava; sem ele, só o plano.' },
      codes: { type: 'array', items: { type: 'string' }, description: 'Só estas regras (c4-connector-missing, c4-binding-unknown, c4-relation-missing, c4-relation-stale, c4-flow-missing).' },
      file: { type: 'string', description: 'Só este arquivo (docs/...).' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    await lintBaseline(ctx)
    const apply = args['apply'] === true
    if (apply) writesBlocked(ctx)
    const ws = await load(ctx)
    const { drift } = await (await import('../lint')).lintWorkspace(ctx.workspaceDir, { ws, noHistory: true })
    let plan
    try {
      plan = await (await import('../lint/architecture')).fixDiagrams(ctx.workspaceDir, drift, {
        apply,
        ws,
        ...(Array.isArray(args['codes']) && { codes: args['codes'] as string[] }),
        ...(typeof args['file'] === 'string' && { file: args['file'] })
      })
    } catch (err) {
      const { DocsError } = await import('@vvpost/core/docs')
      if (err instanceof DocsError) throw new ToolError(`${err.message}; nada foi gravado`, { code: 'VALIDATION' })
      throw err
    }
    const files = plan.files.map((f) => ({ ...f, fixes: f.fixes.map((x) => ({ ...x, message: ctx.sanitizer.text(x.message) })) }))
    if (!apply) return { ok: true, applied: false, total: plan.total, files, ...(plan.total && { hint: 'chame de novo com apply: true para gravar' }) }
    return { ok: true, applied: true, total: plan.total, files, ...(plan.total ? await afterWrite(ctx, false) : {}) }
  }
}

const saveDocsTemplate: McpTool = {
  name: 'save_docs_template',
  title: 'Salvar um modelo de documentação',
  description:
    'Cria um modelo de documentação próprio do projeto (docs/templates/<nome>.doc-template.vvpost.json, vai para o Git), que aparece no editor de documentação do app, em get_docs_project, em save_docs_project (template) e no vvpost docs init --template. ' +
    'Sem config e source, o modelo é o documento do projeto atual. Use para padronizar a documentação do time com uma metodologia própria.',
  inputSchema: {
    type: 'object',
    required: ['name'],
    additionalProperties: false,
    properties: {
      name: { type: 'string', description: 'Nome do modelo.' },
      description: { type: 'string', description: 'Quando usar o modelo.' },
      config: { type: 'object', description: 'Formato (schema docs, sem source). Padrão: o do documento atual.' },
      source: { type: 'string', description: 'Markdown do modelo, com diretivas {{> ...}}. Padrão: o do documento atual.' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    writesBlocked(ctx)
    const docs = await import('@vvpost/core/docs')
    const project = await docs.loadDocsProject(ctx.workspaceDir)
    const source = typeof args['source'] === 'string' ? args['source'] : project.source
    if (source === null) throw new ToolError('o projeto ainda não tem documento: mande source')
    try {
      const saved = await docs.saveDocTemplate(
        await load(ctx),
        {
          name: String(args['name'] ?? ''),
          ...(typeof args['description'] === 'string' && { description: args['description'] }),
          config: args['config'] ?? project.config,
          source
        },
        { origin: 'project' }
      )
      return { ok: true, id: saved.id, file: saved.file, name: saved.name }
    } catch (err) {
      if (err instanceof docs.DocsError) throw new ToolError(err.message)
      throw err
    }
  }
}

const CONFLICT_ENUM = { type: 'object', additionalProperties: { enum: ['merge', 'rename', 'replace'] } }

const importBundle: McpTool = {
  name: 'import_bundle',
  title: 'Importar um pacote do VVPost ou um .vvpost.zip',
  description:
    'Importa um pacote do VVPost pelo plano da revisão do app. Ids existentes seguem conflicts/environmentConflicts/flowConflicts: merge (padrão), rename ou replace; adjustments aplica os ajustes da revisão (renameConnector, setParent, excludeEndpoint...). Sem apply mostra o plano e as operações; com apply: true grava. Segredos ficam pendentes para a pessoa. ' +
    'archive (um .vvpost.zip dentro do projeto) entra como projeto novo do workspace (as troca o id, name o nome), nunca por cima de um que existe; os conectores com credencial e os fluxos com código dele ficam aguardando revisão da pessoa.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      bundle: { description: 'O pacote: objeto JSON ou o texto do arquivo .vvpost.bundle.json.' },
      archive: { type: 'string', description: 'Caminho de um .vvpost.zip dentro do projeto (no lugar de bundle).' },
      as: { type: 'string', description: 'archive: id do projeto novo (padrão: o do zip).' },
      name: { type: 'string', description: 'archive: nome do projeto novo.' },
      adjustments: { type: 'array', items: { type: 'object', required: ['op'] } },
      conflicts: CONFLICT_ENUM,
      environmentConflicts: CONFLICT_ENUM,
      flowConflicts: CONFLICT_ENUM,
      apply: { type: 'boolean', description: 'true: grava (com dryRun, só valida).' },
      dryRun: { type: 'boolean' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  async call(args, ctx) {
    if (args['archive'] !== undefined) {
      if (args['bundle'] !== undefined) throw new ToolError('mande bundle ou archive, não os dois', { code: 'INVALID_ARGS' })
      return importZip(args, ctx)
    }
    if (args['bundle'] === undefined) throw new ToolError('mande bundle (o pacote) ou archive (um .vvpost.zip no projeto)', { code: 'INVALID_ARGS' })
    let data = args['bundle']
    if (typeof data === 'string') {
      if (data.length > MAX_IMPORT_CHARS) throw new ToolError(`bundle maior que ${MAX_IMPORT_CHARS / 1024 / 1024} MB`)
      try {
        data = JSON.parse(data)
      } catch (err) {
        throw new ToolError(`bundle: JSON inválido (${(err as Error).message})`)
      }
    }
    if (!isBundle(data)) {
      throw new ToolError('não é um pacote do VVPost ($schema .../bundle.json); para coleções do Postman use import_postman')
    }
    return importPrepared(prepareSources([{ file: 'bundle.json', data }]), args, ctx, 'o pacote')
  }
}

/**
 * import_bundle { archive }: o .vvpost.zip como projeto novo, como o vvpost import <zip> num
 * workspace. Os arquivos entram como estão, sem passar pelas operações da IA, então o que leva
 * credencial (conectores) ou código (fluxos com Python ou plugin) fica aguardando revisão: a IA
 * não dispara com eles até a pessoa confirmar no app.
 */
async function importZip(args: Record<string, unknown>, ctx: ToolContext) {
  const archive = await import('../bundle/archive')
  const { projectLayout } = await import('@vvpost/core/projects')
  let rel: string
  try {
    rel = safeRel(String(args['archive']))
  } catch (err) {
    throw new ToolError((err as Error).message, { code: 'INVALID_ARGS' })
  }
  if (!/\.zip$/i.test(rel)) throw new ToolError('archive precisa ser um .vvpost.zip', { code: 'INVALID_ARGS' })
  let read
  try {
    read = archive.readWorkspaceArchive(await readFile(join(ctx.workspaceDir, rel)), basename(rel))
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'NOT_FOUND' : 'VALIDATION'
    throw new ToolError(`archive: ${(err as Error).message}`, { code })
  }
  const text = (k: string) => (typeof args[k] === 'string' && (args[k] as string).trim() ? (args[k] as string).trim() : undefined)
  const wanted = { ...(text('as') && { id: text('as')! }), ...(text('name') && { name: text('name')! }) }
  const root = projectLayout(ctx.workspaceDir).root
  const target = archive.projectTarget(read, root, wanted)
  const plan = {
    kind: read.manifest.kind,
    project: { id: target.id, name: target.name, folder: target.id },
    summary: read.summary,
    ...(read.warnings.length && { warnings: read.warnings }),
    ...(!projectLayout(root).projects.length && {
      note: 'o workspace não tem projetos: com o zip, o que está na raiz passa a ser o Compartilhado, visível no projeto novo; confirme com a pessoa antes'
    })
  }
  if (target.blocked) throw new ToolError(target.blocked, { code: 'VALIDATION', hint: 'abra o zip como workspace novo pelo app ou por vvpost import --workspace <pasta>' })
  if (target.taken) throw new ToolError(`${target.taken}; use as: "<outro-id>"`, { code: 'CONFLICT', hint: 'list_projects mostra os projetos que já existem' })
  if (args['apply'] !== true || args['dryRun'] === true) return { ...plan, applied: false }
  writesBlocked(ctx)
  let result
  try {
    result = await archive.importArchiveAsProject(read, ctx.workspaceDir, wanted)
  } catch (err) {
    throw new ToolError((err as Error).message, { code: 'VALIDATION' })
  }
  const review = await markImportedForReview(result.dir)
  return {
    ok: true,
    ...plan,
    files: result.written.length,
    ...(review.length && { review, note: 'aguardando revisão da pessoa no app (Catálogo › Alterações da IA): até lá, só plan nesses conectores e fluxos' }),
    ...(result.pendingSecrets && { pendingSecrets: result.pendingSecrets }),
    ...(result.warnings.length && { warnings: result.warnings })
  }
}

/** Conectores com credencial e fluxos com código de um projeto que a IA trouxe inteiro. */
async function markImportedForReview(dir: string): Promise<string[]> {
  const [{ loadWorkspace }, { connectorFingerprints }, { addReviewMarks, markUnreviewedFlows }] = await Promise.all([
    import('@vvpost/core/connectors/workspace'),
    import('../project/guard'),
    import('../project/review')
  ])
  const ws = await loadWorkspace(dir)
  const own = [...ws.connectors.keys()].filter((id) => !ws.shared?.has(id))
  const prints = connectorFingerprints(ws.connectors, [...ws.environments.values()])
  const connectors = own.filter((id) => prints.get(id) != null)
  const reasons = Object.fromEntries(connectors.map((id) => [id, 'importado pela IA de um .vvpost.zip: auth, destino e credenciais']))
  // O arquivo de cada um (o do fluxo, num fluxo-base) para o aviso do app; o "antes" não existe: veio tudo do pacote.
  const origins = Object.fromEntries(
    connectors.flatMap((id) => {
      const file = ws.flowSources?.get(id) ?? ws.connectorFiles.get(id)
      return file && !file.startsWith('shared:') ? [[id, { file, before: null }]] : []
    })
  )
  if (connectors.length) await addReviewMarks(dir, connectors, new Date(), reasons, origins)
  return [...connectors, ...(await markUnreviewedFlows(dir))]
}

/**
 * Plano e gravação de um import já preparado (pacote do VVPost ou spec OpenAPI), pelo
 * mesmo planImport da revisão do app. A IA nunca grava valor de segredo.
 */
const CREDENTIAL_SUFFIXES = ['CLIENT_SECRET', 'CLIENT_ID', 'API_KEY', 'TOKEN', 'USERNAME', 'PASSWORD']

export interface AdoptedVariable {
  connector: string
  /** O que o import escreveu: a variável que nenhum ambiente declara, ou a URL da spec. */
  from: string
  to: string
}

/** O nome do serviço do conector, para casar com o prefixo das variáveis do ambiente: "loja-api" e "connector.loja.x" → LOJA. */
const serviceOf = (id: string) => id.replace(/^connector\./, '').split(/[.\-_\s]/)[0]!.toUpperCase()

/**
 * O import escreve a auth com {{<TÍTULO>_API_KEY}} e a base com a URL da spec (ou o {{baseUrl}} da coleção). Quando o
 * ambiente já tem as variáveis do serviço com outro nome (LOJA_API_KEY e LOJA_URL para a "Loja API"), o conector passa a
 * citar as do ambiente; sem isso nada roda, nem o derive, até o agente trocar à mão. Só variável com o prefixo do
 * próprio serviço: a chave de uma API nunca vai para o host de outra. Os ambientes são os do projeto, não os que o
 * import traz (o {{baseUrl}} da coleção vem num ambiente dela, que não é onde a API roda).
 */
export function adoptEnvironmentVariables(
  connectors: readonly { id: string; config?: { baseUrl?: string; auth?: unknown } }[],
  environments: Iterable<{ variables?: Record<string, unknown> }>
): { credentials: AdoptedVariable[]; baseUrls: AdoptedVariable[] } {
  const envs = [...environments]
  const declared = new Set(envs.flatMap((e) => Object.keys(e.variables ?? {})))
  const entries = envs.flatMap((e) => Object.entries(e.variables ?? {}))
  const secrets = [...new Set(entries.filter(([, v]) => (v as { isSecret?: boolean })?.isSecret).map(([k]) => k))]
  const plain = [...new Set(entries.filter(([, v]) => !(v as { isSecret?: boolean })?.isSecret).map(([k]) => k))]
  const credentials: AdoptedVariable[] = []
  const baseUrls: AdoptedVariable[] = []
  for (const c of connectors) {
    if (!c.config) continue
    const service = serviceOf(c.id)
    const own = (k: string) => k.startsWith(`${service}_`)
    if (c.config.auth) {
      let text = JSON.stringify(c.config.auth)
      for (const from of new Set([...text.matchAll(/\{\{([A-Za-z0-9_]+)\}\}/g)].map((m) => m[1]!))) {
        if (declared.has(from)) continue
        // apiKey (da coleção) conta como API_KEY.
        const upper = from.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()
        const suffix = CREDENTIAL_SUFFIXES.find((x) => upper === x || upper.endsWith(`_${x}`))
        const found = suffix ? secrets.filter((k) => own(k) && k.endsWith(`_${suffix}`)) : []
        if (found.length !== 1) continue
        text = text.split(`{{${from}}}`).join(`{{${found[0]}}}`)
        credentials.push({ connector: c.id, from, to: found[0]! })
      }
      c.config.auth = JSON.parse(text) as never
    }
    const base = c.config.baseUrl
    if (base === undefined) continue
    const cited = base.match(/^\{\{([A-Za-z0-9_.-]+)\}\}/)?.[1]
    // Já cita uma variável do ambiente: fica como está.
    if (cited && declared.has(cited)) continue
    const found = plain.filter((k) => own(k) && /_(BASE_)?URL$/.test(k))
    if (found.length !== 1) continue
    // A URL da spec vira a variável inteira; o {{baseUrl}} da coleção, só a variável (o resto do caminho fica).
    const to = cited ? base.replace(`{{${cited}}}`, `{{${found[0]}}}`) : `{{${found[0]}}}`
    if (!cited && !/^https?:\/\/[^/]+\/?$/i.test(base)) continue
    c.config.baseUrl = to
    baseUrls.push({ connector: c.id, from: base, to })
  }
  return { credentials, baseUrls }
}

async function importPrepared(prepared: PreparedImport, args: Record<string, unknown>, ctx: ToolContext, what: string) {
  for (const s of prepared.result.secrets) ctx.sanitizer.add(s.value)
  const ws = await load(ctx)
  const adopted = adoptEnvironmentVariables(prepared.result.connectors, ws.environments.values())
  for (const w of prepared.result.warnings) for (const x of adopted.credentials) w.message = w.message.split(x.from).join(x.to)
  const input: ImportPlanInput = {
    adjustments: (args['adjustments'] as ImportPlanInput['adjustments']) ?? [],
    conflicts: (args['conflicts'] as Record<string, ImportConflictMode>) ?? {},
    environmentConflicts: (args['environmentConflicts'] as Record<string, ImportConflictMode>) ?? {},
    flowConflicts: (args['flowConflicts'] as Record<string, ImportConflictMode>) ?? {},
    syncDecisions: (args['syncDecisions'] as ImportPlanInput['syncDecisions']) ?? {}
  }
  const plan = planImport(prepared.result, await loadProject(ctx.workspaceDir), input)
  // A IA não grava valor de segredo: o que o import trouxe fica pendente para o usuário.
  const ops = plan.ops.filter((o) => o.op !== 'storeSecret') as ProjectOp[]
  const errors = [...prepared.result.errors, ...prepared.invalid]
  const summary = {
    connectors: plan.connectors
      .filter((c) => !c.untouched)
      .map((c) => ({
        id: c.id,
        name: c.name,
        origin: c.origin,
        ...(c.conflict && { conflict: c.conflict }),
        ...(c.extends && { extends: c.extends }),
        newEndpoints: c.endpoints.filter((e) => e.status === 'new').map((e) => e.id),
        ...(c.endpoints.some((e) => e.sync) && {
          specSync: c.endpoints
            .filter((e) => e.sync)
            .map((e) => ({ key: e.sync!.key, status: e.status, decision: e.sync!.decision, changes: e.sync!.changes }))
        })
      })),
    environments: plan.environments.map((e) => ({ id: e.id, origin: e.origin, excluded: e.excluded, ...(e.conflict && { conflict: e.conflict }) })),
    flows: plan.flows.map((f) => ({
      id: f.id,
      origin: f.origin,
      excluded: f.excluded,
      ...(f.conflict && { conflict: f.conflict }),
      ...(f.missingConnectors && { missingConnectors: f.missingConnectors })
    })),
    docs: plan.docs,
    ...(prepared.result.secrets.length && {
      pendingSecrets: {
        variables: prepared.result.secrets.map((s) => `${s.environmentId}/${s.variable}`),
        note: `${what} trazia valores de segredo: não foram gravados pela IA; o usuário preenche no app (Git › pendências)`
      }
    }),
    ...(prepared.result.warnings.length && { warnings: prepared.result.warnings }),
    ...(adopted.credentials.length && { credentialsFromEnvironment: adopted.credentials }),
      ...(adopted.baseUrls.length && { baseUrlFromEnvironment: adopted.baseUrls }),
    ...(plan.notes.length && { notes: plan.notes }),
    ...(plan.errors.length && { adjustmentErrors: plan.errors }),
    ...(errors.length && { errors })
  }
  const apply = args['apply'] === true
  if (apply) writesBlocked(ctx)
  if (errors.length) {
    if (apply) throw new ToolError(`${what} tem problemas: ${errors.slice(0, 3).map((e) => `${e.file}: ${e.message}`).join('; ')}`)
    return { ...summary, ops }
  }
  if (!ops.length) return { ...summary, ok: true, changes: [], note: 'nada para importar: tudo já está no projeto' }
  const result = await applyProjectOps(ctx.workspaceDir, ops, {
    actor: 'ai',
    dryRun: !apply || args['dryRun'] === true,
    checkText: (_path, content) => (ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real' : undefined)
  })
  if (result.ok && !result.dryRun) ctx.auth.clear()
  // Endpoints novos ainda sem cenários: o formato vai junto, para o agente não buscar o schema inteiro no get_schema.
  const fresh = result.ok && !result.dryRun && summary.connectors.some((c) => c.newEndpoints.length)
  // derive: os cenários que a spec permite afirmar rodam no ambiente e os que passam ficam gravados.
  const derived =
    fresh && typeof args['derive'] === 'string' ? await deriveScenarios(ctx, summary.connectors.map((c) => ({ id: c.id, newEndpoints: c.newEndpoints })), args['derive']) : undefined
  return {
    ...summary,
    ...report(result, ops),
    // As ops do plano só quando há o que ajustar à mão (conflito, ajuste recusado): sem isso, eram 8 mil
    // caracteres que o agente não usa antes do apply.
    ...(!apply &&
      (summary.connectors.some((c) => c.conflict) || plan.errors.length || !result.ok
        ? { ops, note: 'nada foi gravado: mande de novo com apply: true (ou ajuste as ops e use edit_project)' }
        : { note: 'nada foi gravado: mande de novo com apply: true (adjustments e conflicts mudam o plano)' })),
    ...(fresh && (ctx.once?.('scenario-format') ?? true) && { scenarios: SCENARIO_FORMAT }),
    ...(derived && { derived })
  }
}

/**
 * Caminho de um arquivo para importar: dentro da pasta do projeto ou do repositório de código (--repo),
 * como "../entrada/loja.yaml". O agente lê a spec do repositório pelo caminho em vez de colar o texto
 * dela na chamada. Fora dos dois, recusa.
 */
function importPath(ctx: ToolContext, location: string, what: string): string {
  const inside = (root: string, full: string) => {
    const rel = relative(root, full)
    return !!rel && !rel.startsWith('..') && !isAbsolute(rel)
  }
  let full = resolve(ctx.workspaceDir, location)
  // O caminho como o agente o vê, a partir da raiz do repositório (entrada/openapi.json, com o projeto em api/): vale
  // quando não existe a partir da pasta do projeto. Antes, a recusa custava uma chamada a mais (descrição→serviço, 04/12).
  if (ctx.codeRepo && !isAbsolute(location) && !existsSync(full)) {
    const fromRepo = resolve(ctx.codeRepo, location)
    if (inside(ctx.codeRepo, fromRepo) && existsSync(fromRepo)) full = fromRepo
  }
  if (!inside(ctx.workspaceDir, full) && !(ctx.codeRepo && inside(ctx.codeRepo, full))) {
    throw new ToolError(`${what}: o caminho precisa estar dentro da pasta do projeto${ctx.codeRepo ? ' ou do repositório' : ''} (ou use uma URL)`, {
      ...(ctx.codeRepo && { hint: `relativo à pasta do projeto: ${relative(ctx.workspaceDir, ctx.codeRepo).split(sep).join('/') || '.'}/<caminho no repositório>` })
    })
  }
  return full
}

/** O formato de um cenário, na resposta do import: o próximo passo costuma ser escrever os cenários. */
const SCENARIO_FORMAT =
  'edit_project { op: "upsertScenario", connectorId, endpointId, scenario: { id, name, overrides?: { pathParams, query, headers, body }, ' +
  'assertions: [{ target: "status" | "body" | "body.<caminho>" | "headers.<nome>", operator: equals | notEquals | exists | notExists | contains | matches | lessThan | greaterThan | matchesSchema | matchesExample, expected }], ' +
  'dependsOn?: ["<endpoint>/<cenário>"], capture?: { nome: "body.<caminho>" } } }; o capturado se lê com {{$capture.nome}}. Vários numa chamada só; ' +
  'rode com execute_dry_run { connectorId, environmentIds } (sem request). Endpoint com auth ganha sozinho o cenário $sem-credencial (401/403).'

const importOpenApi: McpTool = {
  name: 'import_openapi',
  title: 'Importar ou reimportar uma spec OpenAPI',
  description:
    'Importa ou reimporta specs OpenAPI 3.x/Swagger 2.0 de location(s) (URL ou caminho) ou de spec (conector por tag, endpoint por operação). Na reimportação, specSync mostra o que mudou e syncDecisions ("spec"|"keep" por "<conector>/<endpoint>") decide. conflicts e adjustments como no import_bundle. Sem apply mostra o plano.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      location: { type: 'string', description: 'URL ou caminho (do projeto ou da raiz).' },
      locations: { type: 'array', items: { type: 'string' }, description: 'Várias.' },
      spec: { description: 'A spec (objeto ou texto), no lugar de location.' },
      detach: { type: 'boolean', description: 'Sem vínculo à origem.' },
      derive: { type: 'string', description: 'Ambiente: grava os cenários da spec que passam ali; gaps: o que falta.' },
      syncDecisions: { type: 'object', additionalProperties: { enum: ['spec', 'keep'] } },
      adjustments: { type: 'array', items: { type: 'object', required: ['op'] } },
      conflicts: CONFLICT_ENUM,
      apply: { type: 'boolean', description: 'true: grava (com dryRun, só valida).' },
      dryRun: { type: 'boolean' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  async call(args, ctx) {
    const list = [...(typeof args['location'] === 'string' ? [args['location']] : []), ...((args['locations'] as unknown[] | undefined) ?? [])]
      .map((l) => (typeof l === 'string' ? l.trim() : ''))
      .filter(Boolean)
    if (args['spec'] !== undefined && list.length > 1) throw new ToolError('spec vale com uma location só')
    // A spec já lida sem location (o agente que acabou de escrevê-la): nada a vincular, o import fica sem origem. Antes
    // vinha a recusa, e o agente gravava a spec num arquivo para importar de novo (descrição→serviço, 04/12).
    if (!list.length && args['spec'] !== undefined) {
      let data: unknown = args['spec']
      if (typeof data === 'string') {
        if (data.length > MAX_IMPORT_CHARS) throw new ToolError(`spec maior que ${MAX_IMPORT_CHARS / 1024 / 1024} MB`)
        try {
          data = parseImportText(data, /^\s*[{[]/.test(data) ? 'spec.json' : 'spec.yaml')
        } catch (err) {
          throw new ToolError(`spec: ${(err as Error).message}`)
        }
      }
      if (!isOpenApi(data)) throw new ToolError('spec: não é uma spec OpenAPI 3.x nem Swagger 2.0 (falta "openapi": "3.x" ou "swagger": "2.0")')
      const prepared = prepareSources([{ file: 'spec.json', data }])
      detachSources(prepared)
      return importPrepared(prepared, args, ctx, 'a spec')
    }
    if (!list.length) throw new ToolError('location: diga a URL ou o caminho da spec (ou locations, para várias), ou mande a spec em spec')
    const sources = []
    for (const location of [...new Set(list)]) {
      const stored = isUrl(location) ? location : relative(ctx.workspaceDir, importPath(ctx, location, 'location')).split(sep).join('/')
      let data = args['spec']
      try {
        if (typeof data === 'string') {
          if (data.length > MAX_IMPORT_CHARS) throw new ToolError(`spec maior que ${MAX_IMPORT_CHARS / 1024 / 1024} MB`)
          data = parseImportText(data, basename(stored))
        } else if (data === undefined) {
          data = await readSourceLocation(stored, ctx.workspaceDir)
        }
      } catch (err) {
        if (err instanceof ToolError) throw err
        throw new ToolError(`${location}: ${(err as Error).message}`)
      }
      if (!isOpenApi(data)) throw new ToolError(`${location}: não é uma spec OpenAPI 3.x nem Swagger 2.0 (falta "openapi": "3.x" ou "swagger": "2.0")`)
      sources.push({ file: basename(stored.replace(/[?#].*$/, '')) || stored, data, location: stored })
    }
    const prepared = prepareSources(sources)
    if (args['detach'] === true) detachSources(prepared)
    return importPrepared(prepared, args, ctx, sources.length > 1 ? 'as specs' : 'a spec')
  }
}

/**
 * Import sem vínculo com a origem: o conector não guarda a location (sem sync_openapi) e os schemas não guardam a
 * marca x-vvpost. Para quando a spec é só o material recebido, e o projeto não deve depender dela.
 */
function detachSources(prepared: PreparedImport): void {
  for (const c of prepared.result.connectors) delete (c as { source?: unknown }).source
  for (const schema of Object.values(prepared.result.schemas ?? {})) delete (schema as Record<string, unknown>)['x-vvpost']
}

const syncOpenApi: McpTool = {
  name: 'sync_openapi',
  title: 'Sincronizar com a spec OpenAPI do código',
  description:
    'Relê a spec OpenAPI de cada conector vinculado (source.location) e devolve o drift por spec (endpoints new, updated, conflict, edited, linked e removed, com os campos que diferem e o que depende de um removido; schemas; onlyInProject) e breaks (o que a validação acusaria depois do sync). A spec ganha nos campos de contrato; cenários, exemplos, docs, fluxos, ambientes e config ficam. Sem apply só relata; apply: true grava. link + connector vincula um conector feito à mão a uma spec (URL ou caminho no projeto).',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      connector: {
        description: 'Só a spec deste conector (ou destes). Com link, o conector a vincular.',
        oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }]
      },
      link: { type: 'string', description: 'Vincula connector a esta spec: URL, ou caminho relativo à pasta do projeto.' },
      prune: { type: 'boolean', description: 'Apaga os endpoints que saíram da spec (sem isso ficam, como drift).' },
      keepEdits: { type: 'boolean', description: 'Endpoint ou schema editado no projeto fica com a edição (padrão: a spec ganha).' },
      apply: { type: 'boolean', description: 'true: grava.' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  async call(args, ctx) {
    const connectors = (Array.isArray(args['connector']) ? args['connector'] : args['connector'] === undefined ? [] : [args['connector']]).map((c) => {
      if (typeof c !== 'string' || !c.trim()) throw new ToolError('connector: o id do conector')
      return c.trim()
    })
    let link: { connector: string; location: string } | undefined
    if (args['link'] !== undefined) {
      const location = typeof args['link'] === 'string' ? args['link'].trim() : ''
      if (!location) throw new ToolError('link: a URL da spec, ou o caminho dela no projeto')
      if (connectors.length !== 1) throw new ToolError('link: diga em connector qual conector vincular')
      if (!isUrl(location)) {
        importPath(ctx, location, 'link')
      }
      link = { connector: connectors[0]!, location: isUrl(location) ? location : resolve(ctx.workspaceDir, location) }
    }
    const apply = args['apply'] === true
    if (apply) writesBlocked(ctx)
    const report = await syncSpecSources(ctx.workspaceDir, {
      ...(link ? { link } : connectors.length && { connectors }),
      prune: args['prune'] === true,
      keepEdits: args['keepEdits'] === true,
      apply,
      actor: 'ai',
      checkText: (_path, content) => (ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real' : undefined)
    })
    if (apply && report.ok && report.results.some((r) => r.changes.length)) ctx.auth.clear()
    return {
      ...report,
      inSync: report.results.every((r) => !r.drift),
      ...(!apply && report.results.some((r) => r.changes.length) && { note: 'nada foi gravado: mande de novo com apply: true' })
    }
  }
}

/** Workspaces com um sync_code que deixou pendência nas páginas: a escrita seguinte confere o que sobrou (syncLeft). */
const openSyncs = new Set<string>()

/**
 * Depois de uma escrita com um sync aberto: o que ainda falta nas páginas, pelo mesmo diff do sync_code. Sem
 * pendência, a resposta da escrita encerra o trabalho, e o agente não gasta outra chamada só para conferir.
 */
async function syncLeft(ctx: ToolContext): Promise<Record<string, unknown>> {
  if (!openSyncs.has(ctx.workspaceDir)) return {}
  try {
    const { diffSync } = await import('@vvpost/core/docs/diff-sync')
    const left = (await diffSync(ctx.workspaceDir, { apply: false })).pending
    if (!left.length) {
      openSyncs.delete(ctx.workspaceDir)
      return { sync: { pending: [], note: 'páginas em dia com o código: terminou, sem outro sync_code' } }
    }
    return { sync: { pending: left, note: 'ainda falta nas páginas; a próxima escrita confere de novo' } }
  } catch {
    return {}
  }
}

const syncCode: McpTool = {
  name: 'sync_code',
  alwaysLoad: true,
  title: 'Sync do código num passo só',
  description:
    'Leva o código ao catálogo. Regenera e aplica a spec, troca o renomeado nos fluxos, exemplos e páginas. pending: o que sobrou (arquivo e linha); vazio, terminou.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ops: {
        type: 'array',
        items: { type: 'object' },
        description: 'Ops do edit_project gravadas antes: writePage {file, edits}, setSchemaField {name, path, field}.'
      },
      apply: { type: 'boolean', description: 'Padrão true.' },
      since: { type: 'string' },
      done: { type: 'boolean', description: 'Só após commit.' },
      // API nova, código primeiro (code-first.ts): o formato vem na receita criar-servico, fora do prefixo da sessão.
      create: {}
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  async call(args, ctx) {
    const { diffSync, markDocsSynced } = await import('@vvpost/core/docs/diff-sync')
    const { codeGitProblem, codeRoot } = await import('@vvpost/core/docs/codemap')
    // O código pode estar num repositório separado da documentação (code.root no vvpost.docs.json).
    const gitProblem = codeGitProblem(ctx.workspaceDir)
    const inGit = !gitProblem
    // Carrega o workspace: os segredos dele entram no sanitizer, e uma página citada com um deles sai mascarada.
    await load(ctx).catch(() => undefined)
    if (args['done'] === true) {
      if (gitProblem) throw new ToolError(`done: ${gitProblem}`)
      writesBlocked(ctx)
      const head = await markDocsSynced(ctx.workspaceDir)
      if (!head) throw new ToolError('done: o repositório ainda não tem commit')
      return { done: true, base: head }
    }
    // since "" (ou só espaço) é o mesmo que não mandar, como o project "": o agente preenche o campo vazio.
    if (typeof args['since'] === 'string' && !args['since'].trim()) delete args['since']
    if (args['since'] !== undefined && args['since'] !== null && typeof args['since'] !== 'string') throw new ToolError('since: um commit, tag ou branch')
    const apply = args['apply'] !== false
    if (apply) {
      writesBlocked(ctx)
      await lintBaseline(ctx)
    }
    const out: Record<string, unknown> = {}
    const pending: object[] = []
    const fromDiff = new Set<object>()

    // Criação código primeiro: o catálogo sai das rotas do código e das respostas da API do repositório (code-first.ts).
    if (args['create'] !== undefined) {
      if (!apply) throw new ToolError('create grava: tire o apply: false', { code: 'INVALID_ARGS' })
      if (gitProblem) throw new ToolError(`create: ${gitProblem}`)
      const { opsFromCode, parseCreate } = await import('./code-first')
      const made = await opsFromCode(ctx, parseCreate(args['create']))
      const options = { actor: 'ai' as const, checkText: (_path: string, content: string) => (ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real' : undefined) }
      const wrote = (await editWithPages(ctx, made.ops, false, undefined, options)) as Record<string, unknown>
      if (wrote['ok'] === false) return { ...wrote, note: 'nada foi gravado: o catálogo derivado do código não passou na validação' }
      out['created'] = { ...made.summary, ...Object.fromEntries(['warnings', 'review', 'documentErrors'].flatMap((k) => (wrote[k] !== undefined ? [[k, wrote[k]]] : []))) }
    }

    // 0. O que o agente já sabe que muda nas páginas e nos schemas: gravado aqui, o sync confere tudo numa chamada só
    // (antes eram a busca do edit_project, o edit_project e outro sync_code para conferir).
    if (Array.isArray(args['ops']) && args['ops'].length) {
      if (!apply) throw new ToolError('ops grava: tire o apply: false', { code: 'INVALID_ARGS' })
      const given = (args['ops'] as unknown[]).filter((o): o is Record<string, unknown> => typeof o === 'object' && o !== null && typeof (o as Record<string, unknown>)['op'] === 'string')
      if (given.length !== args['ops'].length) throw new ToolError('ops: cada item é uma op do edit_project, com o campo op', { code: 'INVALID_ARGS', format: opFormats(['writePage', 'setSchemaField']) })
      const options = { actor: 'ai' as const, checkText: (_path: string, content: string) => (ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real; use uma variável {{NOME}} marcada como segredo' : undefined) }
      const wrote = (await editWithPages(ctx, given, false, undefined, options)) as Record<string, unknown>
      if (wrote['ok'] === false) return { ...wrote, note: 'nada foi gravado nem conferido: corrija as ops e chame de novo' }
      out['wrote'] = Object.fromEntries(['changes', 'warnings', 'pages', 'replaced', 'renamed', 'review', 'documentErrors', 'stalePdf'].flatMap((k) => (wrote[k] !== undefined ? [[k, wrote[k]]] : [])))
    }

    // 1. A spec que o código gera, pelo comando do projeto; o campo renomeado nela vira a troca no catálogo e nas páginas.
    const { regenerateSpecs } = await import('../importers/spec-command')
    const regen = await regenerateSpecs(ctx.workspaceDir, { run: apply, ...(ctx.signal && { signal: ctx.signal }) }).catch((err: Error) => {
      pending.push({ kind: 'spec', action: `não foi possível regenerar a spec: ${err.message}` })
      return { ran: [], renames: [] }
    })
    if (regen.ran.length) out['regenerated'] = regen.ran.map((r) => (r.ok ? r.command : { command: r.command, failed: ctx.sanitizer.text(r.output ?? '') }))
    for (const r of regen.ran) if (!r.ok) pending.push({ kind: 'spec', name: r.connector, action: `o comando que regenera a spec falhou: corrija e chame de novo (${r.command})` })
    if (regen.renames.length) {
      if (apply) {
        const ops = regen.renames.map((r) => ({ op: 'replaceReferences', from: r.from, to: r.to, optional: true }))
        const options = { actor: 'ai' as const, checkText: (_path: string, content: string) => (ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real' : undefined) }
        const done = (await editWithPages(ctx, ops, false, undefined, options).catch((err: Error) => ({ ok: false, error: err.message }))) as Record<string, unknown>
        if (done['ok'] === false) pending.push({ kind: 'field', action: `troca de ${regen.renames.map((r) => `${r.from} → ${r.to}`).join(', ')} recusada: ${String(done['error'] ?? JSON.stringify(done['errors'] ?? ''))}` })
        // Só o que trocou algo: a spec já regenerada é comparada com a do commit, e a troca feita antes não volta.
        if (typeof done['replaced'] === 'number' && done['replaced'] > 0) {
          out['renamed'] = regen.renames.map((r) => ({ from: r.from, to: r.to, schemas: r.schemas }))
          out['replaced'] = done['replaced']
        }
      } else out['renames'] = regen.renames
    }

    // 2. A spec no catálogo: a spec ganha nos campos de contrato.
    const spec = await syncSpecSources(ctx.workspaceDir, {
      apply,
      actor: 'ai',
      checkText: (_path, content) => (ctx.sanitizer.leaks(content) ? 'contém o valor de uma credencial real' : undefined)
    }).catch(() => null)
    if (apply && spec?.results.some((r) => r.changes.length)) ctx.auth.clear()
    for (const r of spec?.results ?? []) {
      const changed = r.endpoints.filter((e) => e.status !== 'linked' || e.fields?.length)
      if (changed.length || r.schemas.length) {
        ;((out['spec'] ??= []) as object[]).push({
          connector: r.connector,
          ...(changed.length && { endpoints: changed.map((e) => `${e.status === 'conflict' && e.applied ? 'updated' : e.status === 'edited' && e.applied && apply ? 'reverted' : e.status} ${e.method} ${e.path}${e.fields?.length ? ` (${e.fields.join(', ')})` : ''}`) }),
          ...(r.schemas.length && { schemas: r.schemas.map((x) => x.name) }),
          ...(!apply && { applied: false })
        })
      }
      for (const e of r.errors) pending.push({ kind: 'spec', name: r.connector, action: `${e.file}: ${e.message}` })
      for (const b of r.breaks) pending.push({ kind: 'spec', name: r.connector, action: `quebra: ${b.file}: ${b.message}` })
      // A edição feita só no catálogo (edit_project) num endpoint que segue a spec: a spec ganha e a edição volta. Sem a
      // pendência, o agente lia "edited" e "terminou" e achava que a edição tinha ficado.
      for (const e of r.endpoints)
        if (e.status === 'edited' && e.applied) {
          const fields = e.fields?.length ? ` (${e.fields.join(', ')})` : ''
          pending.push({ kind: 'spec', name: e.key, action: `${apply ? 'a edição feita no catálogo voltou para a spec' : 'a edição feita no catálogo volta para a spec com apply'}${fields}: o endpoint segue ${r.location}, que é a fonte dele; mude a spec (e o código) e chame de novo, ou sync_openapi { apply: true, keepEdits: true } fica com a edição` })
        }
      for (const e of r.endpoints) if (e.status === 'removed' && !e.applied) pending.push({ kind: 'spec', name: e.key, action: `saiu da spec e segue no catálogo${e.dependents?.length ? ` (depende dele: ${e.dependents.join(', ')})` : ''}: sync_openapi { apply: true, prune: true } apaga` })
    }

    // 3. O diff do Git nas páginas: o nome que mudou no código, trocado; o resto, pendente.
    if (inGit) {
      let result
      try {
        result = await diffSync(ctx.workspaceDir, { apply, ...(typeof args['since'] === 'string' && { base: args['since'].trim() }) })
      } catch (err) {
        throw new ToolError((err as Error).message)
      }
      out['base'] = result.base.slice(0, 12)
      out['files'] = result.files
      if (result.applied.length) out['applied'] = result.applied
      pending.push(...result.pending)
      for (const p of result.pending) fromDiff.add(p)
      // Spec escrita à mão (nenhum comando a regenerou): o campo do catálogo que saiu do código fica pendente.
      if (!regen.ran.length) {
        const { catalogFields, codeFieldsGone } = await import('./code-fields')
        const ws = await load(ctx).catch(() => undefined)
        const gone = ws ? await codeFieldsGone(codeRoot(ctx.workspaceDir), ctx.workspaceDir, result.base, catalogFields(ws)) : []
        for (const g of gone) {
          pending.push({
            kind: 'field',
            name: g.field,
            files: g.files,
            action: `virou ${g.to} no código e segue no catálogo: edit_project { ops: [{ op: "replaceReferences", from: "${g.field}", to: "${g.to}" }] } troca nos fluxos, schemas, exemplos e páginas`
          })
        }
      }
    } else if (!spec?.results.length) throw new ToolError(gitProblem ?? '')
    // Com pendência só das páginas (o diff do Git), a escrita seguinte já diz se sobrou alguma: o agente não chama de novo.
    if (apply && pending.length && pending.every((p) => fromDiff.has(p))) openSyncs.add(ctx.workspaceDir)
    else openSyncs.delete(ctx.workspaceDir)
    return {
      ...out,
      pending,
      note: pending.length
        ? 'resolva o pending e confira na mesma chamada: sync_code { ops: [{ op: "writePage", file, edits: [{ find, replace }] }] } (ops do edit_project; beside é a linha da página onde o vizinho está). Sem pendência, terminou'
        : apply
          ? 'catálogo e páginas em dia com o código: terminou, não há o que conferir'
          : 'nada foi gravado: chame sem apply: false para aplicar'
    }
  }
}

const importCollection: McpTool = {
  name: 'import_collection',
  title: 'Importar do Insomnia, Bruno, HAR ou WSDL',
  description:
    'Importa Insomnia (v4, v5), Bruno, HAR ou WSDL 1.1 de location (URL, arquivo ou pasta no projeto) ou de content (com file dando o nome): pastas viram conectores filhos, requisições viram endpoints. conflicts e adjustments como no import_bundle. Sem apply mostra o plano; apply: true grava. Segredos ficam pendentes.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      location: { type: 'string', description: 'URL, ou caminho de arquivo ou pasta dentro do projeto.' },
      content: { description: 'Opcional: o conteúdo já lido (objeto JSON ou texto), no lugar de location.' },
      file: { type: 'string', description: 'Com content: o nome do arquivo de origem (ex.: loja.har, pedido.bru, servico.wsdl).' },
      adjustments: { type: 'array', items: { type: 'object', required: ['op'] } },
      conflicts: CONFLICT_ENUM,
      environmentConflicts: CONFLICT_ENUM,
      apply: { type: 'boolean', description: 'true: grava (com dryRun, só valida).' },
      dryRun: { type: 'boolean' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  async call(args, ctx) {
    const location = typeof args['location'] === 'string' ? args['location'].trim() : ''
    let data = args['content']
    let file = typeof args['file'] === 'string' && args['file'].trim() ? basename(args['file'].trim()) : ''
    try {
      if (typeof data === 'string') {
        if (data.length > MAX_IMPORT_CHARS) throw new ToolError(`content maior que ${MAX_IMPORT_CHARS / 1024 / 1024} MB`)
        data = parseImportText(data, file || 'import.json')
      } else if (data === undefined) {
        if (!location) throw new ToolError('diga de onde importar: location (URL ou caminho no projeto) ou content')
        if (isUrl(location)) data = await fetchImportUrl(location)
        else {
          data = await readImportFile(importPath(ctx, location, 'location'))
        }
        file ||= basename(location.replace(/[?#].*$/, '')) || location
      }
    } catch (err) {
      if (err instanceof ToolError) throw err
      throw new ToolError(`${location || file || 'content'}: ${(err as Error).message}`)
    }
    file ||= 'import.json'
    if (!isForeignImport(file, data)) {
      throw new ToolError(
        'não é uma exportação do Insomnia, uma coleção do Bruno, um HAR nem um WSDL; para o Postman use import_postman, para OpenAPI import_openapi e para pacotes do VVPost import_bundle'
      )
    }
    return importPrepared(prepareSources([{ file, data, ...(location && { location }) }]), args, ctx, 'a coleção')
  }
}

/** Ferramentas que gravam no projeto (get_source e get_schema só leem, mas só servem para editar). */
export const EDIT_TOOLS: readonly McpTool[] = [
  getSchema,
  getSource,
  editProject,
  importPostman,
  exportProject,
  importBundle,
  importOpenApi,
  syncOpenApi,
  syncCode,
  importCollection,
  generateDocs,
  getDocsProject,
  saveDocsProject,
  writeDocsPage,
  fixDiagrams,
  saveDocsTemplate,
  searchDocs,
  findReferences,
  replaceReferences,
  exportDocs
]
