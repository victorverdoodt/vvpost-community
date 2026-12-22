import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, normalize, relative, resolve, sep } from 'node:path'
import type { Connector, Environment, Flow } from '@vvpost/schemas'
import type { LoadedWorkspace } from '../connectors/workspace'
import { plainFlows } from '../flows/workspace'
import type { FlowCatalog } from '../types'
import { architectureDiagrams, architectureDrift, staleReferences, type ArchitectureCatalog, type ArchitectureDiagram, type DriftItem } from '../docs/architecture'
import { authHeaderName } from '../connectors/auth-contract'
import { resolveConnector } from '../connectors/resolve'
import { SENSITIVE_HEADERS } from '../secrets'
import { loadBrand } from '../brand/load'
import { agentFilesCodeMapDrift, codeMapDrift, codeRoot } from '../docs/codemap'
import { parseTranslation } from '../docs/languages'
import { splitDirectiveOptions } from '../docs/directive-options'
import { canonicalDirective, deprecatedSyntax } from '../docs/syntax-aliases'
import { WIDGET_FENCE, WIDGET_FILE, widgetNetworkUses } from '../docs/widgets'
import { isStaleTranslation } from '../docs/translation-mark'
import { loadHintDocs } from '../hints'
import { formatTokenValue, type BrandItem } from '../brand/tokens'
import type { LintDocument, LintLocation } from './engine'
import type { JsonPathSegment } from './jsonpath'
import { t } from '../i18n'
import { loadDocsProject, locateDocFile, readDocText } from '../docs/compose'
import { loadDocTypes } from '../docs/doc-types'
import { extendsOf, mergeExtends } from '../docs/extends'
import type { AffectsCatalog } from '../docs/decisions'
import { loadPublishConfig } from '../docs/publish/config'
import { globToRegExp } from './ruleset'
import { pageStructure, type LintPageStructure } from './page-structure'
import { pageHeader } from '../docs/page-header'

/**
 * O documento que as regras do VVPost leem: os conectores do projeto como estão nos arquivos (sem
 * a herança resolvida), os ambientes, os fluxos comuns e as páginas de docs/. O `given` de uma
 * regra é um JSONPath sobre ele:
 *
 *   $.connectors[*]                      conector (id, name, description, config, endpoints...)
 *   $.connectors[*].endpoints[*]         endpoint (id, name, method, path, examples, scenarios...)
 *   $.environments[*]                    ambiente (id, name, variables: { NOME: { value, isSecret } })
 *   $.flows[*]                           fluxo (id, name, description, nodes, edges)
 *   $.docs[*]                            página (file, title, headings, text, references, header, type, docType)
 *   $.docs[*].sections[*]                seção (title, id, level, line, text com as subseções)
 *   $.docs[*].citations[*]               citação {{> ...}} (directive, arg, line, section)
 *   $.docs[*].numbers[*]                 número com unidade escrito à mão, fora de código e diretiva (value, unit, text, line, section)
 *   $.diagrams[*]                        diagrama C4 de docs/ (file, line, type, elements, relations, bindings)
 *   $.drift[*]                           divergência entre a documentação e o catálogo (code, message, file, line)
 *   $.auth[*]                            auth de cada conector com a herança (connector, auth, from, authHeader) e os
 *                                        headers de credencial que cada endpoint e cenário manda por conta própria
 *   $.tokens[*]                          token da marca de brand/*.tokens.json (name, type, value, modes, description, file)
 *   $.brand[*]                           achado da marca: tokens, contraste e o código do frontend (code, message, file, line)
 *
 * Os conectores compartilhados e os do Compartilhado de um projeto ficam de fora: são lidos, não
 * escritos, aqui.
 */
export interface LintWorkspaceDocument {
  connectors: Connector[]
  environments: Environment[]
  flows: Flow[]
  docs: LintDocPage[]
  diagrams: ArchitectureDiagram[]
  drift: DriftItem[]
  auth: LintConnectorAuth[]
  tokens: LintBrandToken[]
  brand: BrandItem[]
}

/** Token da marca para as regras do time: o valor resolvido em texto curto (#bd948a, 8px). */
export interface LintBrandToken {
  name: string
  type: string
  value: string
  modes?: Record<string, string>
  description?: string
  file: string
  line?: number
}

/** A auth efetiva de um conector e quem, nos endpoints dele, manda credencial no header por fora dela. */
export interface LintConnectorAuth {
  connector: string
  /** O tipo da auth com a herança, ou null sem auth. */
  auth: string | null
  /** O conector de onde a auth vem. */
  from?: string
  /** O header em que a auth põe a credencial (minúsculas), quando é header. */
  authHeader?: string
  endpoints: { id: string; credentialHeaders: string[]; scenarios: { id: string; credentialHeaders: string[] }[] }[]
}

/** A página, com a estrutura que as regras do time leem (cabeçalho, seções, citações e números; page-structure.ts). */
export interface LintDocPage extends LintPageStructure {
  file: string
  title: string
  headings: string[]
  text: string
  /** Diretivas {{> tipo}} usadas na página. */
  directives: string[]
  /** O que a página cita do catálogo: por diretiva, por "<conector>/<endpoint>" ou por "MÉTODO /caminho" no texto. */
  references: { connectors: string[]; endpoints: string[] }
}

const DOCS_DIR = 'docs'
const MAX_PAGES = 300
const MAX_PAGE_BYTES = 512 * 1024
const DIRECTIVE = /\{\{>\s*([a-z0-9]+)\b\s*([^}]*)\}\}/g
const METHOD_PATH = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[^\s`'")<>]*)/g

export async function buildLintDocument(ws: LoadedWorkspace, flows: FlowCatalog): Promise<LintDocument> {
  const own = (file: string | undefined) => file !== undefined && !file.startsWith('../') && !file.startsWith('shared:')
  const connectorFile = (id: string) => ws.flowSources?.get(id) ?? ws.connectorFiles.get(id)
  const connectors = [...ws.connectors.values()].filter((c) => !ws.shared?.has(c.id) && own(connectorFile(c.id)))
  const environments = [...ws.environments.values()].filter((e) => own(ws.environmentFiles?.get(e.id)))
  const flowEntries = plainFlows(flows, ws.flowSources)
  const { pages: docs, diagramFiles, widgetFiles } = await readDocPages(ws.dir, connectors)
  const catalog: ArchitectureCatalog = { connectors: [...ws.connectors.values()], ownConnectors: connectors, flows: flowEntries }
  const diagrams = [...docs.map((p) => ({ file: p.file, text: p.text })), ...diagramFiles].flatMap((f) => architectureDiagrams(f.file, f.text))
  const root = codeRoot(ws.dir, ws.root)
  const codeMaps = [
    ...(await Promise.all(docs.map((p) => codeMapDrift(root, p.file, p.text)))).flat(),
    ...(await agentFilesCodeMapDrift(ws.dir, root))
  ]
  const drift = [
    ...architectureDrift(diagrams, catalog),
    ...docs.flatMap((p) => staleReferences(p.file, p.text, catalog)),
    ...codeMaps,
    ...(await hintDrift(ws.dir, connectors, flowEntries, connectorFile)),
    ...translationDrift([...docs, ...diagramFiles]),
    ...(await outsideDocumentDrift(ws.dir, docs)),
    ...(await imageDrift(ws.dir, docs)),
    ...(await httpDrift(ws, root, connectorFile)),
    ...(await messagingAndAccessDrift(ws, root, connectorFile)),
    ...(await contractDrift(ws)),
    ...(await backendFactsDrift(ws, docs, flowEntries)),
    ...(await (await import('../docs/facts/db-drift')).databaseDrift(ws)),
    ...(await (await import('../docs/facts/db-drift')).modelDrift(ws)),
    ...(await extendsDrift(ws.dir, docs)),
    ...docs.flatMap((p) => syntaxDrift(p.file, p.text)),
    ...widgetDrift(docs, widgetFiles),
    ...(await requirementsDrift(ws, docs, flowEntries, connectorFile)),
    ...(await (await import('../docs/certified')).certifiedDrift(ws))
  ]
  const auth = connectorAuth(connectors, ws.connectors)
  const brandLoad = await loadBrand(ws.dir, { ...(ws.root && { root: ws.root }), scan: true })
  const tokens: LintBrandToken[] = brandLoad.files.flatMap((f) =>
    f.tokens
      .filter((t) => t.resolved !== undefined)
      .map((t) => ({
        name: t.name,
        type: t.type,
        value: formatTokenValue(t.resolved),
        ...(t.modes && { modes: Object.fromEntries(Object.entries(t.modes).map(([m, v]) => [m, formatTokenValue(v)])) }),
        ...(t.description && { description: t.description }),
        file: t.file,
        ...(t.line !== undefined && { line: t.line })
      }))
  )
  const brand = brandLoad.items
  const data: LintWorkspaceDocument = { connectors, environments, flows: flowEntries.map((f) => f.flow), docs, diagrams, drift, auth, tokens, brand }

  const locate = (path: JsonPathSegment[]): LintLocation | null => {
    const [root, index, ...rest] = path
    if (typeof index !== 'number') return null
    if (root === 'connectors') {
      const c = connectors[index]
      if (!c) return null
      const [key, ei, ...inner] = rest
      if (key === 'endpoints' && typeof ei === 'number' && c.endpoints?.[ei]) {
        const e = c.endpoints[ei]!
        const fromFlow = ws.flowSources?.get(`${c.id}/${e.id}`)
        const [sub, si] = inner
        const scenario = sub === 'scenarios' && typeof si === 'number' ? e.scenarios?.[si] : undefined
        const example = sub === 'examples' && typeof si === 'number' ? e.examples?.[si] : undefined
        return {
          file: fromFlow ?? connectorFile(c.id)!,
          pointer: fromFlow ? requestFlowPointer(inner) : rest,
          label: `${c.id}/${e.id}${scenario ? ` › ${t('cenário {id}', { id: scenario.id })}` : example ? ` › ${t('exemplo {name} ({status})', { name: example.name, status: example.status })}` : ''}`,
          target: scenario
            ? { kind: 'scenario', connectorId: c.id, endpointId: e.id, scenarioId: scenario.id }
            : { kind: 'endpoint', connectorId: c.id, endpointId: e.id }
        }
      }
      const fromFlow = ws.flowSources?.get(c.id)
      return { file: connectorFile(c.id)!, pointer: fromFlow ? (key === 'name' || key === 'description' ? rest : []) : rest, label: c.id, target: { kind: 'connector', connectorId: c.id } }
    }
    if (root === 'environments') {
      const env = environments[index]
      if (!env) return null
      const variable = rest[0] === 'variables' && typeof rest[1] === 'string' ? rest[1] : undefined
      return {
        file: ws.environmentFiles!.get(env.id)!,
        pointer: rest,
        label: variable ? t('ambiente {id}, variável {variable}', { id: env.id, variable }) : t('ambiente {id}', { id: env.id }),
        target: { kind: 'environment', environmentId: env.id, ...(variable && { variable }) }
      }
    }
    if (root === 'flows') {
      const entry = flowEntries[index]
      if (!entry) return null
      return { file: entry.file, pointer: rest, label: t('fluxo {id}', { id: entry.flow.id }), target: { kind: 'flow', flowId: entry.flow.id, file: entry.file } }
    }
    if (root === 'docs') {
      const page = docs[index]
      if (!page) return null
      // Achado numa seção, citação ou número: a linha dele; num campo do cabeçalho: a linha do campo.
      const [key, i] = rest
      const item = (key === 'sections' || key === 'citations' || key === 'numbers') && typeof i === 'number' ? page[key][i] : undefined
      const line = item?.line ?? (key === 'header' && typeof i === 'string' ? pageHeader(page.text)?.lines[i] : key === 'type' || key === 'docType' ? pageHeader(page.text)?.lines['type'] : undefined)
      const label = item && 'title' in item ? `${page.title || page.file} › ${item.title}` : page.title || page.file
      return { file: page.file, ...(line !== undefined && { line }), label, target: { kind: 'doc', file: page.file, ...(line !== undefined && { line }) } }
    }
    if (root === 'diagrams') {
      const d = diagrams[index]
      if (!d) return null
      const [key, i] = rest
      const item = key === 'elements' && typeof i === 'number' ? d.elements[i] : key === 'relations' && typeof i === 'number' ? d.relations[i] : key === 'bindings' && typeof i === 'number' ? d.bindings[i] : undefined
      const line = item?.line ?? d.line
      const label = item && 'alias' in item ? item.alias : item && 'from' in item ? `${item.from} → ${item.to}` : (d.title ?? d.type)
      return { file: d.file, ...(line !== undefined && { line }), label, target: { kind: 'doc', file: d.file, ...(line !== undefined && { line }) } }
    }
    if (root === 'auth') {
      // Achado de um endpoint ou cenário: o lugar dos headers dele; senão, o conector.
      const [key, ei, sub, si] = rest
      if (key !== 'endpoints' || typeof ei !== 'number') return locate(['connectors', index])
      const c = connectors[index]
      const scenario = sub === 'scenarios' && typeof si === 'number' ? (c?.endpoints?.[ei]?.scenarios ?? []).findIndex((x) => x.id === auth[index]?.endpoints[ei]?.scenarios[si]?.id) : -1
      return locate(['connectors', index, 'endpoints', ei, ...(scenario >= 0 ? ['scenarios', scenario, 'overrides', 'headers'] : ['headers'])])
    }
    if (root === 'tokens' || root === 'brand') {
      const item = root === 'tokens' ? tokens[index] : brand[index]
      if (!item) return null
      const label = 'label' in item && item.label ? item.label : 'name' in item ? item.name : undefined
      return {
        file: item.file,
        ...(item.line !== undefined && { line: item.line }),
        ...(label && { label }),
        target: { kind: 'doc', file: item.file, ...(item.line !== undefined && { line: item.line }) }
      }
    }
    if (root === 'drift') {
      const item = drift[index]
      if (!item) return null
      return {
        file: item.file,
        ...(item.line !== undefined && { line: item.line }),
        ...(item.label && { label: item.label }),
        target: { kind: 'doc', file: item.file, ...(item.line !== undefined && { line: item.line }) }
      }
    }
    return null
  }
  return { format: 'vvpost', data, locate }
}

/** Headers que levam credencial (sem os cookies, que muitas APIs usam para outra coisa). */
const CREDENTIAL_HEADERS = [...SENSITIVE_HEADERS].filter((h) => h !== 'cookie' && h !== 'set-cookie')

function connectorAuth(connectors: Connector[], catalog: ReadonlyMap<string, Connector>): LintConnectorAuth[] {
  return connectors.map((c) => {
    let resolved: ReturnType<typeof resolveConnector> | undefined
    try {
      resolved = resolveConnector(c.id, catalog)
    } catch {
      // Herança quebrada: o validate já acusa.
    }
    const config = resolved?.auth?.config
    const authHeader = config ? authHeaderName(config)?.toLowerCase() : undefined
    const credential = (headers: Record<string, string | null> | null | undefined) =>
      Object.entries(headers ?? {})
        .filter(([name, value]) => value !== null && (CREDENTIAL_HEADERS.includes(name.toLowerCase()) || name.toLowerCase() === authHeader))
        .map(([name]) => name.toLowerCase())
        .sort()
    return {
      connector: c.id,
      auth: config?.type ?? null,
      ...(resolved?.auth && { from: resolved.auth.from }),
      ...(authHeader && { authHeader }),
      endpoints: (c.endpoints ?? []).map((e) => ({
        id: e.id,
        credentialHeaders: credential(e.headers),
        scenarios: (e.scenarios ?? []).map((s) => ({ id: s.id, credentialHeaders: credential(s.overrides?.headers) }))
      }))
    }
  })
}

/** No fluxo de requisição, nome, descrição, cenários e exemplos ficam na raiz; a requisição, no nó. */
function requestFlowPointer(inner: JsonPathSegment[]): JsonPathSegment[] {
  const [key, ...rest] = inner
  if (key === 'name' || key === 'description' || key === 'requiresAuth' || key === 'deprecated' || key === 'sunset' || key === 'successor' || key === 'scenarios' || key === 'examples') return inner
  if (key === 'path') return ['nodes', 0, 'request', 'url']
  if (typeof key === 'string' && ['method', 'headers', 'query', 'body', 'bodySchema', 'payload'].includes(key)) return ['nodes', 0, 'request', key, ...rest]
  return []
}

/**
 * Traduções em docs/ (`pagina.<idioma>.md`, `diagrama.<idioma>.mmd`) que ficaram para trás: a página
 * nativa mudou depois da tradução (o hash da marca não bate), ou a tradução não tem página nativa.
 */
/**
 * O código no grafo: as rotas e as chamadas HTTP do repositório contra os endpoints do catálogo
 * (code-route-undocumented, code-route-missing, code-call-undocumented). Os arquivos saem
 * relativos ao workspace, como os outros achados (../src/app.js).
 */
async function httpDrift(ws: LoadedWorkspace, root: string, connectorFile: (id: string) => string | undefined): Promise<DriftItem[]> {
  const { catalogEndpoints, codeDrift, readCodeHttp } = await import('../docs/code-http')
  if (root === ws.dir) return []
  const http = await readCodeHttp(root, [ws.dir])
  if (!http.routes.length && !http.calls.length) return []
  const catalog = catalogEndpoints(ws.connectors, (id) => resolveConnector(id, ws.connectors), connectorFile)
  const fromWs = (file: string) => relative(ws.dir, join(root, file)).split(sep).join('/')
  return codeDrift(http, catalog).map((item) => (item.code === 'code-route-missing' ? item : { ...item, file: fromWs(item.file) }))
}

/**
 * A mensageria e o acesso do código (facts/channels.ts e facts/access.ts): fila sem par (code-queue-unpaired,
 * code-publish-unconsumed), rota sem exigência que o catálogo não marca como pública (code-route-unprotected) e o
 * desacordo entre o código e o requiresAuth do catálogo (code-route-auth-mismatch), e a integração HTTP sem conector
 * (code-integration-uncataloged).
 */
async function messagingAndAccessDrift(ws: LoadedWorkspace, root: string, connectorFile: (id: string) => string | undefined): Promise<DriftItem[]> {
  if (root === ws.dir) return []
  const [{ workspaceFacts, workspaceAccess, workspaceIntegrations }, { channelsDrift }, { accessDrift }, { catalogEndpoints }, { integrationsDrift }, { flagsDrift, flagsModel }, { observabilityDrift, vvcloudDrift }] = await Promise.all([
    import('../docs/facts/docs'),
    import('../docs/facts/channels'),
    import('../docs/facts/access'),
    import('../docs/code-http'),
    import('../docs/facts/integrations'),
    import('../docs/facts/flags'),
    import('../docs/facts/observability')
  ])
  const facts = await workspaceFacts(ws)
  const fromWs = (file: string) => relative(ws.dir, join(facts.root, file)).split(sep).join('/')
  const catalog = catalogEndpoints(ws.connectors, (id) => resolveConnector(id, ws.connectors), connectorFile)
  return [
    ...channelsDrift(facts.facts, fromWs),
    ...accessDrift(await workspaceAccess(ws, facts), catalog, fromWs),
    ...integrationsDrift((await workspaceIntegrations(ws, facts)).model, fromWs),
    ...flagsDrift(flagsModel((await workspaceFacts(ws, { kinds: ['flag-value'] })).facts), fromWs),
    ...observabilityDrift(facts.facts, fromWs),
    ...vvcloudDrift(facts.facts, fromWs)
  ]
}

/**
 * O contrato do backend (contrato.obk, facts/contract.ts): o arquivo inválido, o objeto extraído que sumiu do código ou
 * mudou, o não declarado com strict e a ligação com um objeto que não existe. Só quando o projeto tem contrato. O
 * vvpost.backend.json de antes não é lido: vira backend-invalid, que manda importar com `vvpost backend migrate`.
 */
async function contractDrift(ws: LoadedWorkspace): Promise<DriftItem[]> {
  const backend = await readdir(join(ws.dir, 'backend')).catch(() => [] as string[])
  const legacy = [...((await stat(join(ws.dir, 'vvpost.backend.json')).catch(() => null)) ? ['vvpost.backend.json'] : []), ...backend.filter((n) => n.endsWith('.backend.json')).map((n) => `backend/${n}`)]
  const legacyItems: DriftItem[] = legacy.map((file) => ({
    code: 'backend-invalid',
    file,
    label: file,
    message: t('{file} é o formato de antes e não é mais lido', { file }),
    hint: t('Importe para o contrato.obk com vvpost backend migrate.')
  }))
  const has = (await stat(join(ws.dir, 'contrato.obk')).catch(() => null)) || backend.some((n) => n.endsWith('.obk'))
  if (!has) return legacyItems
  const [{ workspaceFacts }, { contractDriftItems }] = await Promise.all([import('../docs/facts/docs'), import('../docs/facts/contract')])
  const facts = await workspaceFacts(ws)
  if (!facts.contract) return []
  return [...legacyItems, ...contractDriftItems(facts.contract.drift, (file) => relative(ws.dir, join(facts.root, file)).split(sep).join('/'))]
}

/**
 * Os fatos do backend nas páginas: a citação `<tipo>:<nome>` que o código não tem mais (doc-fact-missing) e o nome de
 * um fato escrito à mão em vez de citado (doc-fact-copied). O código só é lido quando há página.
 */
async function backendFactsDrift(ws: LoadedWorkspace, pages: readonly { file: string; text: string }[], flows: FlowCatalog['flows']): Promise<DriftItem[]> {
  if (!pages.length) return []
  const [{ factCitation, factsDrift, workspaceFacts }, { factKey }, { affectsExists, decisionsDrift }] = await Promise.all([
    import('../docs/facts/docs'),
    import('../docs/facts/read'),
    import('../docs/decisions')
  ])
  const facts = await workspaceFacts(ws)
  const [{ catalogEndpoints, normalizePath }, { proposalsDrift }, { requirementProofs }] = await Promise.all([
    import('../docs/code-http'),
    import('../docs/proposals'),
    import('../docs/requirements')
  ])
  const routes = new Set(
    catalogEndpoints(ws.connectors, (id) => resolveConnector(id, ws.connectors), (id) => ws.connectorFiles.get(id)).flatMap((e) => e.paths.map((p) => `${e.method.toUpperCase()} ${normalizePath(p)}`))
  )
  // O affects: do cabeçalho (ADR, proposta, guia) contra o catálogo e os mesmos fatos: doc-supersedes e doc-affects-missing.
  const affects: AffectsCatalog = {
    connectors: new Set(ws.connectors.keys()),
    endpoints: new Set([...ws.connectors.values()].flatMap((c) => (c.endpoints ?? []).map((e) => `${c.id}/${e.id}`))),
    flows: new Set(flows.map((f) => f.flow.id)),
    routes,
    // Só confere o tipo que o código tem: sem nenhuma tabela lida, `table:x` não dá para conferir.
    fact: (kind, name) => {
      const c = factCitation(`${kind}:${name}`, facts)
      return c && facts.facts.some((f) => f.kind === c.kind) ? facts.byName.has(factKey(c)) : undefined
    }
  }
  const decisions = decisionsDrift(pages, affects)
  // As propostas abertas: o que falta do affects: e dos requisitos, ou a sugestão de status: feita.
  const proven = new Set(requirementProofs(ws.connectors.values(), flows).map((p) => p.requirement))
  const proposals = proposalsDrift(pages, (item) => affectsExists(item, affects), (r) => proven.has(r))
  return [...pages.flatMap((p) => factsDrift(p.file, p.text, facts)), ...decisions, ...proposals, ...(await import('../docs/facts/errors')).errorCodesDrift(ws, pages, facts)]
}


/** Herança de páginas, com as bases do Compartilhado: a seção órfã e a base quebrada (docs/extends.ts). */
/** Sintaxe antiga em português (diretiva, argumento ou chave do cabeçalho): a linha já reescrita em inglês. */
function syntaxDrift(file: string, text: string): DriftItem[] {
  return deprecatedSyntax(text).map((d) => ({
    code: 'doc-syntax-deprecated' as const,
    message: t('sintaxe em português: {renames}', { renames: d.renames.join(', ') }),
    hint: t('A sintaxe da documentação é em inglês; a forma antiga segue valendo por enquanto. Troque por: {after}', { after: d.after.trim() }),
    file,
    line: d.line,
    fix: { remove: [d.line], insert: { after: d.line, lines: [d.after] } }
  }))
}

/**
 * Bloco vivo que busca algo na rede (CDN, fetch, imagem de fora): a CSP do bloco corta, e ele quebra em silêncio na
 * página. Nas extensões de docs/widgets/ e nos blocos ```widget escritos nas páginas.
 */
function widgetDrift(pages: readonly { file: string; text: string }[], widgetFiles: readonly { file: string; text: string }[]): DriftItem[] {
  const out: DriftItem[] = []
  const report = (file: string, text: string, firstLine: number) => {
    const uses = widgetNetworkUses(text)
    if (!uses.length) return
    const at = text.indexOf(uses[0]!)
    out.push({
      code: 'doc-widget-network' as const,
      message: t('o bloco vivo busca na rede: {uses}', { uses: uses.slice(0, 3).join(', ') }),
      hint: t('O bloco roda sem rede: ponha o script, o estilo e as imagens (em data:) dentro do HTML, e os dados no data= do {{> widget}}.'),
      file,
      line: firstLine + (at < 0 ? 0 : text.slice(0, at).split('\n').length - 1)
    })
  }
  for (const w of widgetFiles) report(w.file, w.text, 1)
  for (const p of pages) {
    const lines = p.text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const open = WIDGET_FENCE.exec(lines[i]!)
      if (!open) continue
      const fence = open[1]!
      let end = i + 1
      while (end < lines.length && !(lines[end]!.trim().startsWith(fence[0]!.repeat(fence.length)) && lines[end]!.trim().replace(/[`~]/g, '') === '')) end++
      report(p.file, lines.slice(i + 1, end).join('\n'), i + 2)
      i = end
    }
  }
  return out
}

async function extendsDrift(dir: string, pages: readonly { file: string; text: string }[]): Promise<DriftItem[]> {
  const [{ extendsDrift: drift }, { locateDocFile, readDocText }] = await Promise.all([import('../docs/extends'), import('../docs/compose')])
  // A base que o projeto não tem vem do Compartilhado, como na montagem.
  return drift(pages, async (rel) => {
    const file = await locateDocFile(dir, rel)
    return { text: await readDocText(dir, file), file }
  })
}

/** Requisitos (docs/requirements.ts): o sem prova, o id repetido e a citação de um id que não existe. */
async function requirementsDrift(
  ws: LoadedWorkspace,
  pages: readonly { file: string; text: string }[],
  flows: FlowCatalog['flows'],
  connectorFile: (id: string) => string | undefined
): Promise<DriftItem[]> {
  const m = await import('../docs/requirements')
  // Os testes de um fluxo de requisição já entram pelo conector que ele vira: o arquivo é o do fluxo.
  const connectors = [...ws.connectors.values()].filter((c) => !ws.shared?.has(c.id))
  const proofs = m.requirementProofs(connectors, flows, connectorFile)
  // A linha do id no arquivo do teste, para o achado de um id que não existe apontar para ela.
  const texts = new Map<string, Promise<string[]>>()
  for (const p of proofs) {
    if (!p.file || p.file.startsWith('shared:') || p.file.startsWith('../')) continue
    if (!texts.has(p.file)) texts.set(p.file, readFile(join(ws.dir, p.file), 'utf8').then((t) => t.split(/\r?\n/), () => []))
    const at = (await texts.get(p.file)!).findIndex((l) => l.includes(JSON.stringify(p.requirement)))
    if (at >= 0) p.line = at + 1
  }
  return m.requirementsDrift(pages, proofs)
}

const IMAGE_REF = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<img\b[^>]*\bsrc=["']([^"']+)["']/g

/**
 * Imagem citada numa página que não existe na pasta: no PDF e no site ela sai como um ícone
 * quebrado, e nada mais acusa. Só caminhos locais, fora de blocos de código.
 */
async function imageDrift(dir: string, pages: readonly { file: string; text: string }[]): Promise<DriftItem[]> {
  const items: DriftItem[] = []
  // Uma página-fonte dos arquivos do repositório (repository.pages) cita a imagem a partir de onde o .md sai, na raiz do
  // repositório: docs/repo/docs/x.md com assets/a.png procura <raiz>/docs/assets/a.png.
  const project = await loadDocsProject(dir).catch(() => null)
  const repository = project?.config.repository
  const repoPages = repository?.pages?.replace(/^\.\//, '').replace(/\/+$/, '')
  const repoRoot = repository ? resolve(dir, repository.root ?? '..') : null
  for (const page of pages) {
    const inRepo = !!repoPages && !!repoRoot && page.file.startsWith(`${repoPages}/`)
    const base = inRepo ? repoRoot! : dir
    const pageFile = inRepo ? page.file.slice(repoPages!.length + 1) : page.file
    let fence: string | null = null
    const lines = page.text.split('\n')
    for (const [i, line] of lines.entries()) {
      const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
      if (mark && (!fence || mark[0] === fence[0])) {
        fence = fence ? null : mark
        continue
      }
      if (fence) continue
      // Fora do código inline também: `![...](img/x.png)` num guia é exemplo de sintaxe.
      for (const m of line.replace(/(`+)[\s\S]*?\1/g, (code) => ' '.repeat(code.length)).matchAll(IMAGE_REF)) {
        const src = decodeURI((m[1] ?? m[2] ?? '').split(/[?#]/)[0] ?? '')
        if (!src || /^([a-z][a-z0-9+.-]*:|\/\/|\{\{)/i.test(src)) continue
        const rel = normalize(src.startsWith('/') ? src.slice(1) : join(dirname(pageFile), src))
        if (rel.startsWith('..')) continue
        if (await stat(join(base, rel)).then((s) => s.isFile()).catch(() => false)) continue
        items.push({
          code: 'doc-image-missing',
          message: t('a página cita a imagem {src}, que não existe', { src }),
          hint: t('No PDF e no site ela sai quebrada. Ponha o arquivo em {file} ou tire a imagem (um diagrama Mermaid desenha o mesmo sem arquivo).', { file: rel.split('\\').join('/') }),
          file: page.file,
          line: i + 1,
          label: src
        })
      }
    }
  }
  return items
}

/** Caminhos de .md citados numa página pelas diretivas ({{> include x.md}}, cell, extends): o que a liga a outra. */
function citedPages(file: string, text: string): string[] {
  const out: string[] = []
  const dir = file.split('/').slice(0, -1).join('/')
  const pieces = [...text.matchAll(/\{\{>[^}]*\}\}/g)].map((m) => m[0])
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1]
  if (front) pieces.push(...front.split('\n').filter((l) => /^\s*extends\s*:/.test(l)))
  for (const piece of pieces) {
    for (const m of piece.matchAll(/(?:\.{1,2}\/)?[\w\-./]+\.md\b/gi)) {
      const path = m[0]
      const rel = path.startsWith('./') || path.startsWith('../') ? normalize(join(dir, path)).split(sep).join('/') : path.replace(/^\/+/, '')
      out.push(rel)
    }
  }
  return out
}

/**
 * Página de docs/ que nada leva ao documento do projeto: nenhuma página incluída a cita e o vvpost.publish.json
 * não a publica. Ela não sai no PDF nem no site, e quem lê o documento não a vê (o agente costuma criar a página
 * e esquecer de incluí-la). Traduções, modelos e o próprio documento-fonte ficam de fora.
 */
async function outsideDocumentDrift(dir: string, pages: readonly { file: string; text: string }[]): Promise<DriftItem[]> {
  const project = await loadDocsProject(dir).catch(() => null)
  if (!project || project.source === null) return []
  const byFile = new Map(pages.map((p) => [p.file, p.text]))
  const reached = new Set<string>([project.sourceFile])
  const queue = [project.sourceFile]
  while (queue.length) {
    const file = queue.shift()!
    let text = file === project.sourceFile ? project.source : byFile.get(file)
    if (text === undefined) continue
    // Com extends:, o que a base inclui também entra no documento (o include vem da página montada).
    if ((await loadDocTypes(text), extendsOf(text))) {
      const merged = await mergeExtends(text, file, async (rel) => {
        const at = await locateDocFile(dir, rel)
        return { text: await readDocText(dir, at), file: at }
      }).catch(() => null)
      if (merged) {
        text = merged.text
        for (const b of merged.bases) reached.add(b)
      }
    }
    for (const rel of citedPages(file, text)) {
      if (!reached.has(rel)) {
        reached.add(rel)
        queue.push(rel)
      }
    }
  }
  const publish = await loadPublishConfig(dir).catch(() => null)
  const published: RegExp[] = []
  const walk = (nodes: readonly unknown[] | undefined) => {
    for (const node of nodes ?? []) {
      const n = node as { source?: string; pages?: string; children?: unknown[] }
      if (typeof n.pages === 'string') published.push(globToRegExp(n.pages))
      if (typeof n.source === 'string' && /\.md(#|$)/i.test(n.source)) reached.add(n.source.split('#')[0]!.replace(/^\.\//, ''))
      walk(n.children)
    }
  }
  for (const target of publish?.config?.targets ?? []) walk((target as { structure?: unknown[] }).structure)
  // As páginas-fonte dos arquivos do repositório (repository.pages) saem pelo vvpost docs files, cada uma no seu caminho.
  const repoPages = project.config.repository?.pages?.replace(/^\.\//, '').replace(/\/+$/, '')
  return pages
    .filter(
      (p) =>
        !reached.has(p.file) &&
        !parseTranslation(p.file) &&
        !p.file.startsWith(`${DOCS_DIR}/templates/`) &&
        !published.some((re) => re.test(p.file)) &&
        !(repoPages && p.file.startsWith(`${repoPages}/`))
    )
    .map((p) => ({
      code: 'doc-page-outside' as const,
      message: t('a página {file} não entra no documento do projeto: nada a inclui a partir de {source}', { file: p.file, source: project.sourceFile }),
      hint: t('Ela não sai no PDF nem no site. Inclua com {directive} em {source} (ou numa página incluída), ponha no vvpost.publish.json ou apague.', { directive: `{{> include ${p.file}}}`, source: project.sourceFile }),
      file: p.file,
      line: 1,
      label: p.file
    }))
}

function translationDrift(files: { file: string; text: string }[]): DriftItem[] {
  const byFile = new Map(files.map((f) => [f.file, f.text]))
  const items: DriftItem[] = []
  for (const { file, text } of files) {
    const tr = parseTranslation(file)
    if (!tr) continue
    const native = byFile.get(tr.native)
    if (native === undefined) {
      items.push({
        code: 'doc-translation-orphan',
        message: t('{file} é a tradução ({lang}) de {native}, que não existe', { file, lang: tr.lang, native: tr.native }),
        hint: t('Crie a página nativa ou renomeie a tradução.'),
        file,
        line: 1,
        label: tr.lang
      })
    } else if (isStaleTranslation(text, native)) {
      items.push({
        code: 'doc-translation-stale',
        message: t('a tradução ({lang}) ficou para trás: {native} mudou depois dela', { lang: tr.lang, native: tr.native }),
        hint: t('Atualize a tradução com o que mudou em {native}; gravar pelo MCP com lang (ou pelo app) renova a marca.', { native: tr.native }),
        file,
        line: 1,
        label: tr.lang
      })
    }
  }
  return items
}

async function readDocPages(
  dir: string,
  connectors: Connector[]
): Promise<{ pages: LintDocPage[]; diagramFiles: { file: string; text: string }[]; widgetFiles: { file: string; text: string }[] }> {
  const files: string[] = []
  const mmd: string[] = []
  const widgets: string[] = []
  const walk = async (rel: string, depth: number) => {
    if (depth > 6 || files.length >= MAX_PAGES) return
    const entries = await readdir(join(dir, rel), { withFileTypes: true }).catch(() => [])
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = `${rel}/${entry.name}`
      if (entry.isDirectory()) {
        if (path !== `${DOCS_DIR}/export` && !entry.name.startsWith('.') && entry.name !== 'node_modules') await walk(path, depth + 1)
      } else if (entry.isFile() && /\.md$/i.test(entry.name) && files.length < MAX_PAGES) files.push(path)
      else if (entry.isFile() && /\.mmd$/i.test(entry.name) && mmd.length < MAX_PAGES) mmd.push(path)
      else if (entry.isFile() && WIDGET_FILE.test(path) && widgets.length < MAX_PAGES) widgets.push(path)
    }
  }
  await walk(DOCS_DIR, 0)

  const endpointKeys = connectors.flatMap((c) => (c.endpoints ?? []).map((e) => ({ connector: c.id, key: `${c.id}/${e.id}`, method: e.method, path: e.path })))
  const read = async (file: string): Promise<string | null> => {
    try {
      if ((await stat(join(dir, file))).size > MAX_PAGE_BYTES) return null
      return (await readFile(join(dir, file), 'utf8')).replace(/\r\n?/g, '\n')
    } catch {
      return null
    }
  }
  const diagramFiles: { file: string; text: string }[] = []
  for (const file of mmd) {
    const text = await read(file)
    if (text !== null) diagramFiles.push({ file, text })
  }
  const widgetFiles: { file: string; text: string }[] = []
  for (const file of widgets) {
    const text = await read(file)
    if (text !== null) widgetFiles.push({ file, text })
  }
  const pages: LintDocPage[] = []
  for (const file of files) {
    const text = await read(file)
    if (text === null) continue
    const headings = [...text.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)].map((m) => m[1]!)
    const directives: string[] = []
    const refConnectors = new Set<string>()
    const refEndpoints = new Set<string>()
    for (const m of text.matchAll(DIRECTIVE)) {
      const canonical = canonicalDirective(m[1]!, m[2]!)
      const kind = canonical.kind
      const arg = splitDirectiveOptions(canonical.arg).arg
      directives.push(kind)
      if (kind === 'reference' || kind === 'map' || kind === 'c4') for (const e of endpointKeys) refEndpoints.add(e.key)
      else if (kind === 'connector') {
        refConnectors.add(arg)
        for (const e of endpointKeys) if (e.connector === arg) refEndpoints.add(e.key)
      } else if (kind === 'endpoint' || kind === 'request') {
        const key = endpointKeys.find((e) => arg === e.key || arg.startsWith(`${e.key}/`))
        if (key) refEndpoints.add(key.key)
      }
    }
    for (const e of endpointKeys) if (text.includes(e.key)) refEndpoints.add(e.key)
    for (const m of text.matchAll(METHOD_PATH)) {
      for (const e of endpointKeys) if (e.method === m[1] && e.path === m[2]) refEndpoints.add(e.key)
    }
    for (const key of refEndpoints) refConnectors.add(key.slice(0, key.lastIndexOf('/')))
    pages.push({
      file,
      title: headings[0] ?? '',
      headings,
      text,
      directives,
      references: { connectors: [...refConnectors].sort(), endpoints: [...refEndpoints].sort() },
      ...pageStructure(text, await loadDocTypes(text))
    })
  }
  return { pages, diagramFiles, widgetFiles }
}

/** Dica (endpoint.hints, flow.hints) cuja página ou seção não existe: a dica nunca teria prévia nem destino. */
async function hintDrift(
  dir: string,
  connectors: readonly Connector[],
  flows: readonly { file: string; flow: Flow }[],
  connectorFile: (id: string) => string | undefined
): Promise<DriftItem[]> {
  const owners: { file: string; label: string; connectorId?: string; flowId?: string; hints: NonNullable<Flow['hints']> }[] = [
    ...connectors.flatMap((c) =>
      (c.endpoints ?? [])
        .filter((e) => e.hints?.length)
        .map((e) => ({ file: connectorFile(c.id) ?? c.id, label: `${c.id}/${e.id}`, connectorId: c.id, hints: e.hints! }))
    ),
    ...flows.filter((f) => f.flow.hints?.length).map((f) => ({ file: f.file, label: f.flow.id, flowId: f.flow.id, hints: f.flow.hints! }))
  ]
  if (!owners.length) return []
  const docs = await loadHintDocs(dir, owners.flatMap((o) => o.hints))
  return owners.flatMap((o) =>
    o.hints
      .filter((h) => docs.get(h.doc) === null)
      .map((h) => ({
        code: 'hint-doc-missing' as const,
        message: t('A dica de {label} aponta para {doc}, que não existe', { label: o.label, doc: h.doc }),
        hint: h.doc.includes('#') ? t('Crie a seção com essa âncora ({#id} no título) ou corrija o doc da dica') : t('Crie a página ou corrija o doc da dica'),
        file: o.file,
        label: o.label,
        ...(o.connectorId && { connectorId: o.connectorId }),
        ...(o.flowId && { flowId: o.flowId })
      }))
  )
}
