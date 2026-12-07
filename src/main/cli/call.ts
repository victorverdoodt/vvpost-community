import { existsSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { loadWorkspace, type LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import { featureDenial } from '@vvpost/core/policy/features'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import { defaultUserDataDir } from '@vvpost/core/paths'
import { enclosingProjectDir, projectDir } from '@vvpost/core/projects'
import type { Endpoint } from '@vvpost/schemas'
import { createActivityWriter } from '../mcp/activity'
import { openAgentPolicy } from '../mcp/agent-policy'
import { historyFile } from '../mcp/agent-runs'
import { createMcpServer, type McpServerOptions } from '../mcp/server'
import { catalogText } from './catalog-text'
import { t } from '../i18n'
import type { Io } from './index'

// i18n-ignore-next-line: a ajuda do vvpost call é a mesma nos dois idiomas (os exemplos são o que importa).
export const CALL_HELP = `vvpost call: chama um endpoint do catálogo pelo terminal, com a credencial do cofre.

Uso:
  vvpost call                         Lista os ambientes, os endpoints (com a query e a resposta) e os schemas
  vvpost call <endpoint> [opções]     Chama: <conector>.<endpoint>, só <endpoint> (se for único) ou "GET /caminho"

  --env <id>              Ambiente (padrão: o único que não é protegido)
  -q, --query k=v         Parâmetro de query (repetível); k= tira o padrão do endpoint
  -p, --path k=v          Parâmetro de rota (repetível)
  -H, --header k=v        Header (repetível); não cite segredos: a auth sai do cofre
  --body <json|@arquivo>  Corpo da requisição
  --select a,b            Só estes campos do corpo ("pedidos[].id")
  --count, --sum c, --avg c, --min c, --max c, --distinct c, --group-by c
                          Conta feita pelo VVPost sobre a lista da resposta (--from "pedidos[]";
                          padrão: a única lista do corpo), com --where k=v (repetível) para filtrar
  --aggregate <json>      A conta inteira, como o aggregate do execute_dry_run
  --plan                  Só monta a requisição, sem enviar
  --json                  A resposta inteira do VVPost em JSON
  --workspace, --project  Como nos outros comandos

A credencial vem do cofre e não aparece na saída; dados pessoais saem mascarados; ambiente protegido
(produção) só aceita --plan, e o disparo fica com a pessoa, no app. As mesmas travas do servidor MCP.
`

const OPTIONS = {
  workspace: { type: 'string' },
  project: { type: 'string' },
  connector: { type: 'string' },
  env: { type: 'string' },
  query: { type: 'string', short: 'q', multiple: true },
  path: { type: 'string', short: 'p', multiple: true },
  header: { type: 'string', short: 'H', multiple: true },
  body: { type: 'string' },
  select: { type: 'string', multiple: true },
  from: { type: 'string' },
  where: { type: 'string', multiple: true },
  count: { type: 'boolean' },
  sum: { type: 'string', multiple: true },
  avg: { type: 'string', multiple: true },
  min: { type: 'string', multiple: true },
  max: { type: 'string', multiple: true },
  distinct: { type: 'string', multiple: true },
  'group-by': { type: 'string' },
  aggregate: { type: 'string' },
  plan: { type: 'boolean' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' }
} as const

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']

class UsageError extends Error {}

/** `vvpost call`: o execute_dry_run do MCP pelo terminal, sem ferramenta carregada no agente. */
export async function callCommand(argv: string[], io: Io): Promise<number> {
  let parsed
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true })
  } catch (err) {
    io.stderr(`vvpost call: ${(err as Error).message}\n${t('Use vvpost call --help para ver as opções.')}\n`)
    return 2
  }
  const { values, positionals } = parsed
  if (values.help) {
    io.stdout(CALL_HELP)
    return 0
  }
  const folder = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
  let workspaceDir: string
  try {
    const base = existsSync(folder) && statSync(folder).isDirectory() ? folder : null
    if (!base) throw new UsageError(t('workspace não encontrado: {folder}', { folder }))
    const projectId = values.project ?? io.env['VVPOST_PROJECT']
    const found = workspaceFor(base)
    workspaceDir = projectId ? projectDir(enclosingProjectDir(found) ?? found, projectId) : (enclosingProjectDir(found) ?? found)
  } catch (err) {
    io.stderr(`vvpost call: ${(err as Error).message}\n`)
    return 2
  }
  const log = (line: string) => io.stderr(`[vvpost] ${line}\n`)
  const mcpOff = featureDenial('mcp')
  if (mcpOff) {
    io.stderr(`vvpost call: ${mcpOff}\n`)
    return 3
  }
  let ws: LoadedWorkspace
  try {
    ws = await loadWorkspace(workspaceDir)
  } catch (err) {
    io.stderr(`vvpost call: ${(err as Error).message}\n`)
    return 2
  }
  if (!positionals.length) {
    io.stdout(catalogText(ws))
    return 0
  }
  let args: Record<string, unknown>
  try {
    args = callArgs(ws, positionals, values, io.cwd)
  } catch (err) {
    io.stderr(`vvpost call: ${(err as Error).message}\n`)
    return 2
  }

  const policy = await openAgentPolicy(workspaceDir, { log }).catch((err: Error) => {
    io.stderr(`vvpost call: ${err.message}\n`)
    return null
  })
  if (!policy) return 2
  const http: McpServerOptions['http'] & { close?: () => Promise<void> } = io.http ?? createHttpDispatcher({}, { proxy: { mode: 'env' } })
  const server = createMcpServer({
    workspaceDir,
    http,
    auth: createAuthEngine(),
    ...(io.env['VVPOST_MCP_ACTIVITY'] !== '0' && { activity: createActivityWriter(workspaceDir) }),
    ...(io.env['VVPOST_MCP_HISTORY'] !== '0' && {
      history: historyFile(io.env['VVPOST_HISTORY_DB'] ?? resolve(defaultUserDataDir(io.env), 'vvpost.db'))
    }),
    ...(policy.central && { central: policy.central }),
    trackExternalEdits: false,
    surface: 'stdio',
    log
  })
  try {
    const reply = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'execute_dry_run', arguments: args } }, io.signal)) as {
      result?: { content?: { text?: string }[]; structuredContent?: unknown; isError?: boolean }
      error?: { message: string }
    } | null
    if (!reply?.result) {
      io.stderr(`vvpost call: ${reply?.error?.message ?? t('sem resposta')}\n`)
      return 2
    }
    const text = reply.result.content?.map((c) => c.text ?? '').join('\n') ?? ''
    const payload = (reply.result.structuredContent ?? safeJson(text)) as Record<string, unknown> | undefined
    if (reply.result.isError) {
      const e = payload ?? {}
      io.stderr(`vvpost call: ${String(e['error'] ?? text).replace('use plan: true', 'use --plan')}${e['hint'] ? `\n${t('dica')}: ${String(e['hint'])}` : ''}\n`)
      return /protegido|bloquead|POLICY/i.test(String(e['error'] ?? '') + String(e['code'] ?? '')) ? 3 : 2
    }
    if (values.json) {
      io.stdout(`${text}\n`)
    } else {
      io.stdout(resultText(payload))
    }
    return exitFor(payload)
  } finally {
    await Promise.all([http.close?.(), policy.close()])
  }
}

/** Dentro de um repositório de código, o workspace do VVPost costuma ser uma pasta abaixo (api/, vvpost/). */
export function workspaceFor(dir: string): string {
  if (enclosingProjectDir(dir) || looksLikeWorkspace(dir)) return dir
  for (const sub of ['api', 'vvpost', 'docs/api']) {
    const candidate = resolve(dir, sub)
    if (looksLikeWorkspace(candidate)) return candidate
  }
  return dir
}

const looksLikeWorkspace = (dir: string) =>
  ['flows', 'connectors', 'environments'].some((d) => existsSync(resolve(dir, d)) && statSync(resolve(dir, d)).isDirectory())

const safeJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const pairs = (list: string[] | undefined, flag: string): [string, string][] =>
  (list ?? []).map((p) => {
    const i = p.indexOf('=')
    if (i <= 0) throw new UsageError(t('{flag} espera chave=valor (recebeu "{value}")', { flag, value: p }))
    return [p.slice(0, i), p.slice(i + 1)]
  })

const list = (values: string[] | undefined) => (values ?? []).flatMap((v) => v.split(',')).map((v) => v.trim()).filter(Boolean)

/** O valor do --where: JSON quando é JSON (número, true, null), senão o texto. */
const whereValue = (v: string): unknown => {
  const parsed = safeJson(v)
  return parsed === undefined || (typeof parsed === 'object' && parsed !== null) ? v : parsed
}

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true; strict: true }>>['values']

/** Os argumentos do execute_dry_run a partir da linha de comando. */
export function callArgs(ws: LoadedWorkspace, positionals: string[], values: Values, cwd: string): Record<string, unknown> {
  const { connectorId, endpoint, pathFromUrl } = findEndpoint(ws, positionals, values.connector)
  const environmentId = values.env ?? defaultEnvironment(ws)
  const query = Object.fromEntries(pairs(values.query, '--query').map(([k, v]) => [k, v === '' ? null : v]))
  const pathParams = { ...pathFromUrl, ...Object.fromEntries(pairs(values.path, '--path')) }
  const headers = Object.fromEntries(pairs(values.header, '--header'))
  let body: unknown
  if (values.body !== undefined) {
    const raw = values.body.startsWith('@') ? readFileSync(resolve(cwd, values.body.slice(1)), 'utf8') : values.body
    body = safeJson(raw) ?? raw
  }
  const overrides = {
    ...(Object.keys(query).length && { query }),
    ...(Object.keys(pathParams).length && { pathParams }),
    ...(Object.keys(headers).length && { headers }),
    ...(body !== undefined && { body })
  }
  const select = list(values.select)
  const aggregate = aggregateFrom(values, endpoint)
  return {
    connectorId,
    environmentIds: environmentId ? [environmentId] : [],
    request: {
      endpointId: endpoint.id,
      ...(Object.keys(overrides).length && { overrides }),
      ...(select.length && { select }),
      ...(aggregate && { aggregate })
    },
    ...(values.plan && { plan: true })
  }
}

function aggregateFrom(values: Values, endpoint: Endpoint): Record<string, unknown> | undefined {
  if (values.aggregate !== undefined) {
    const parsed = safeJson(values.aggregate)
    if (!parsed || typeof parsed !== 'object') throw new UsageError(t('--aggregate espera um objeto JSON ({"from":"pedidos[]","sum":["total"]})'))
    return parsed as Record<string, unknown>
  }
  const numeric = { sum: list(values.sum), avg: list(values.avg), min: list(values.min), max: list(values.max), distinct: list(values.distinct) }
  const where = pairs(values.where, '--where')
  const wanted = values.count || values['group-by'] !== undefined || where.length || Object.values(numeric).some((v) => v.length)
  if (!wanted) return undefined
  const from = values.from ?? listOf(endpoint)
  return {
    ...(from && { from }),
    ...(where.length && { filter: Object.fromEntries(where.map(([k, v]) => [k, whereValue(v)])) }),
    ...(values['group-by'] !== undefined && { groupBy: values['group-by'] }),
    ...Object.fromEntries(Object.entries(numeric).filter(([, v]) => v.length))
  }
}

/** A lista da resposta de sucesso: o próprio corpo, ou o único campo do corpo que é lista ("pedidos[]"). */
export function listOf(endpoint: Endpoint): string | undefined {
  const ok = (endpoint.examples ?? []).find((e) => e.status >= 200 && e.status < 300)
  if (!ok) return undefined
  const schema = ok.schema as Record<string, unknown> | undefined
  if (schema?.['type'] === 'object' && schema['properties']) {
    const arrays = Object.entries(schema['properties'] as Record<string, Record<string, unknown>>).filter(([, s]) => s?.['type'] === 'array')
    if (arrays.length === 1) return `${arrays[0]![0]}[]`
  }
  if (ok.body && typeof ok.body === 'object' && !Array.isArray(ok.body)) {
    const arrays = Object.entries(ok.body as Record<string, unknown>).filter(([, v]) => Array.isArray(v))
    if (arrays.length === 1) return `${arrays[0]![0]}[]`
  }
  return undefined
}

function defaultEnvironment(ws: LoadedWorkspace): string | undefined {
  const all = [...ws.environments.values()]
  if (!all.length) return undefined
  const open = all.filter((e) => !isProtectedEnvironment(e))
  if (open.length === 1) return open[0]!.id
  throw new UsageError(t('escolha o ambiente com --env: {envs}', { envs: all.map((e) => e.id + (isProtectedEnvironment(e) ? ' (protegido)' : '')).join(', ') }))
}

/** <conector>.<endpoint>, <conector>/<endpoint>, só <endpoint> (único) ou "GET /pedidos/123". */
function findEndpoint(ws: LoadedWorkspace, positionals: string[], connectorFlag?: string): { connectorId: string; endpoint: Endpoint; pathFromUrl: Record<string, string> } {
  const all = [...ws.connectors.keys()].flatMap((id) => {
    try {
      return resolveConnector(id, ws.connectors).endpoints.map((endpoint) => ({ connectorId: id, endpoint }))
    } catch {
      return []
    }
  }).filter((e) => !connectorFlag || e.connectorId === connectorFlag)
  const [first, second] = positionals
  const byMethod = METHODS.includes(first!.toUpperCase()) ? { method: first!.toUpperCase(), path: second ?? '' } : /^[A-Z]+\s+\//.test(first!) ? { method: first!.split(/\s+/)[0]!, path: first!.split(/\s+/)[1]! } : null
  if (byMethod) {
    const path = byMethod.path.split('?')[0]!
    const hits = all.flatMap((e) => {
      if (e.endpoint.method !== byMethod.method) return []
      const params = matchPath(e.endpoint.path, path)
      return params ? [{ ...e, pathFromUrl: params }] : []
    })
    // O caminho literal vence o com parâmetro (/pedidos/novos antes de /pedidos/{id}).
    hits.sort((a, b) => Object.keys(a.pathFromUrl).length - Object.keys(b.pathFromUrl).length)
    if (hits.length) return hits[0]!
    throw new UsageError(t('nenhum endpoint {method} {path} no catálogo (vvpost call lista)', { method: byMethod.method, path }))
  }
  if (positionals.length > 1) throw new UsageError(t('argumento inesperado "{arg}" (query vai em -q k=v, rota em -p k=v)', { arg: second }))
  const ref = first!
  // O nome inteiro primeiro: conector filho tem ponto no id (realworld.articles.GetArticles), e cortar no primeiro ponto
  // achava o conector pai e um endpoint "articles.GetArticles" que não existe.
  const exact = all.filter((e) => ref === `${e.connectorId}.${e.endpoint.id}` || ref === `${e.connectorId}/${e.endpoint.id}`)
  if (exact.length === 1) return { ...exact[0]!, pathFromUrl: {} }
  const sep = ref.search(/[./]/)
  const [conn, id] = sep > 0 && ws.connectors.has(ref.slice(0, sep)) ? [ref.slice(0, sep), ref.slice(sep + 1)] : [undefined, ref]
  const hits = all.filter((e) => e.endpoint.id === id && (!conn || e.connectorId === conn))
  if (hits.length === 1) return { ...hits[0]!, pathFromUrl: {} }
  if (hits.length > 1) throw new UsageError(t('"{id}" existe em {list}: use <conector>.{id}', { id, list: hits.map((h) => h.connectorId).join(', ') }))
  const near = all.filter((e) => e.endpoint.id.toLowerCase().includes(id.toLowerCase().slice(0, 4))).slice(0, 6)
  throw new UsageError(
    `${t('endpoint "{ref}" não existe', { ref })}${near.length ? ` (${t('parecidos')}: ${near.map((e) => `${e.connectorId}.${e.endpoint.id}`).join(', ')})` : ''}; ${t('vvpost call lista todos')}`
  )
}

function matchPath(template: string, path: string): Record<string, string> | null {
  const a = template.split('/').filter(Boolean)
  const b = path.split('/').filter(Boolean)
  if (a.length !== b.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < a.length; i++) {
    const m = /^\{(.+)\}$/.exec(a[i]!)
    if (m) params[m[1]!] = decodeURIComponent(b[i]!)
    else if (a[i] !== b[i]) return null
  }
  return params
}

// ---------------------------------------------------------------------------------------------
// Saída

function exitFor(payload: Record<string, unknown> | undefined): number {
  const results = (payload?.['results'] as { outcome?: string; status?: number }[] | undefined) ?? []
  if (payload?.['mode'] === 'plan' || !results.length) return 0
  return results.every((r) => r.outcome !== 'failed' && r.outcome !== 'error' && (r.status === undefined || r.status < 400)) ? 0 : 1
}

/** Uma linha de status e o corpo (ou a conta), sem o resto do relatório: o que o agente lê é o que ele paga. */
export function resultText(payload: Record<string, unknown> | undefined): string {
  if (!payload) return '\n'
  const results = payload['results'] as Record<string, unknown>[] | undefined
  if (!results) return `${JSON.stringify(stripNoise(payload), null, 1)}\n`
  const out: string[] = []
  for (const r of results) {
    const req = r['request'] as { method?: string; url?: string } | undefined
    const head = [r['status'] ?? (payload['mode'] === 'plan' ? 'plano' : r['outcome']), req ? `${req.method} ${req.url}` : '', r['environmentId'] ? `(${String(r['environmentId'])})` : '']
      .filter(Boolean)
      .join(' ')
    out.push(head)
    for (const k of ['error', 'selectError', 'note']) if (r[k]) out.push(`${k}: ${String(r[k])}`)
    if (r['aggregate'] !== undefined) out.push(JSON.stringify(r['aggregate']))
    else if (r['body'] !== undefined) out.push(typeof r['body'] === 'string' ? (r['body'] as string) : JSON.stringify(r['body']))
    const failed = (r['assertions'] as { passed?: boolean }[] | undefined)?.filter((a) => !a.passed)
    if (failed?.length) out.push(JSON.stringify(failed))
    if (payload['mode'] === 'plan' && r['plan']) out.push(JSON.stringify(r['plan']))
  }
  for (const k of ['warning', 'warnings', 'hint']) if (payload[k]) out.push(`${k}: ${typeof payload[k] === 'string' ? payload[k] : JSON.stringify(payload[k])}`)
  return `${out.join('\n')}\n`
}

function stripNoise(payload: Record<string, unknown>): Record<string, unknown> {
  const { agentRules: _rules, ...rest } = payload
  return rest
}
