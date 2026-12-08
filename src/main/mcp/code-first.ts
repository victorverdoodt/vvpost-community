import { readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { Assertion, Endpoint, ResponseExample, Scenario } from '@vvpost/schemas'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { shapeOf } from './derive'
import { load, mockDependencies, ToolError, type ToolContext } from './tools'

/**
 * Criação "código primeiro" (sync_code { create }): o agente escreveu a API e os testes; o catálogo sai do código, sem
 * spec escrita à mão. As rotas que os extratores leem e o catálogo ainda não tem viram endpoints de um conector, a API
 * do repositório sobe numa porta livre (npm start, como o execute_dry_run { startApi }) e cada endpoint novo é chamado
 * uma vez: a resposta vira o exemplo dele (com o formato do corpo), e o pedido que dá erro sem estado (corpo vazio, id
 * que não existe) vira cenário. O corpo de um pedido que só o agente sabe montar (o POST que cria) vem em `requests`.
 * Por fim, a página-fonte do documento ganha a seção do conector, que cita os endpoints e os códigos de erro do código
 * em vez de copiá-los.
 *
 * Medida que motivou (descrição→serviço, 04/12): a criação com o VVPost custava US$ 0,55 contra 0,23 sem spec, com
 * 22 a 25 requisições, porque o agente escrevia um openapi.json da API que acabara de codar, levava duas recusas do
 * import_openapi e tentava subir o servidor à mão.
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** O id que não existe nas sondagens: o 404 do recurso, sem tocar em nada que exista. */
export const MISSING_ID = 'nao-existe-vvpost'
const ID = /^[a-z0-9][a-z0-9._-]*$/
const PROBE_TIMEOUT_MS = 5_000

export interface CreateRequest {
  body?: unknown
  query?: Record<string, string>
}

export interface CreateArgs {
  connector: string
  name?: string
  baseUrl?: string
  /** "<MÉTODO> <caminho>" → o pedido que dá certo (o corpo do POST que cria, a query de um filtro). */
  requests: Record<string, CreateRequest>
  startApi: boolean
}

export function parseCreate(raw: unknown): CreateArgs {
  const given = typeof raw === 'string' ? { connector: raw } : raw
  if (!isObj(given)) throw new ToolError('create: o id do conector ("agenda") ou { connector, baseUrl?, requests? }', { code: 'INVALID_ARGS' })
  const connector = typeof given['connector'] === 'string' ? given['connector'].trim() : ''
  if (!ID.test(connector)) throw new ToolError('create.connector: o id do conector, em minúsculas (agenda, loja-api)', { code: 'INVALID_ARGS' })
  const requests = given['requests'] ?? {}
  if (!isObj(requests)) throw new ToolError('create.requests: { "POST /consultas": { body: {...} } }', { code: 'INVALID_ARGS' })
  for (const [k, v] of Object.entries(requests)) {
    if (!/^[A-Za-z]+\s+\//.test(k) || !isObj(v)) throw new ToolError(`create.requests["${k}"]: a chave é "<MÉTODO> <caminho>" e o valor { body?, query? }`, { code: 'INVALID_ARGS' })
  }
  return {
    connector,
    ...(typeof given['name'] === 'string' && given['name'].trim() && { name: given['name'].trim() }),
    ...(typeof given['baseUrl'] === 'string' && given['baseUrl'].trim() && { baseUrl: given['baseUrl'].trim() }),
    requests: requests as Record<string, CreateRequest>,
    startApi: given['startApi'] !== false
  }
}

/** /consultas/{}/cancelamento → /consultas/{id}/cancelamento; com mais de um parâmetro, {id1}, {id2}. */
export function namedPath(path: string): string {
  const count = (path.match(/\{\}/g) ?? []).length
  let n = 0
  return path.replace(/\{\}/g, () => (count === 1 ? '{id}' : `{id${++n}}`))
}

/** GET /consultas/{id}/cancelamento → get-consultas-id-cancelamento */
export function endpointId(method: string, path: string): string {
  const parts = path
    .split('/')
    .filter(Boolean)
    .map((p) => p.replace(/[{}]/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase())
    .filter(Boolean)
  return [method.toLowerCase(), ...(parts.length ? parts : ['raiz'])].join('-')
}

/** O código de erro de um corpo ({ erro: { codigo } }, { error: { code } }, { code }), para o nome do exemplo. */
function errorCode(body: unknown, depth = 0): string | undefined {
  if (!isObj(body) || depth > 2) return undefined
  for (const k of ['codigo', 'code', 'errorCode', 'error_code']) if (typeof body[k] === 'string' && /^[A-Z][A-Z0-9_]{2,}$/.test(body[k] as string)) return body[k] as string
  for (const v of Object.values(body)) {
    const found = errorCode(v, depth + 1)
    if (found) return found
  }
  return undefined
}

/** O id do recurso numa resposta de sucesso ({ id } ou { consulta: { id } }), para os endpoints que pedem o id. */
function idOf(body: unknown): string | undefined {
  if (!isObj(body)) return undefined
  if (typeof body['id'] === 'string' || typeof body['id'] === 'number') return String(body['id'])
  const inner = Object.values(body).filter(isObj)
  return inner.length === 1 ? idOf(inner[0]) : undefined
}

interface Route {
  method: string
  /** Normalizado pelo extrator ({} nos parâmetros). */
  path: string
  file: string
  line: number
}

interface Planned {
  route: Route
  endpoint: Endpoint
  /** A chave de `requests` que casou, se alguma. */
  request?: CreateRequest
}

/** A URL do serviço no ambiente: a única variável cujo valor é uma URL http (AGENDA_URL), como {{VAR}}. */
function baseFromEnvironments(ws: Awaited<ReturnType<typeof load>>): string | undefined {
  const names = new Set<string>()
  for (const env of ws.environments.values()) {
    for (const [name, v] of Object.entries(env.variables)) if (typeof v.value === 'string' && /^https?:\/\//.test(v.value) && !v.isSecret) names.add(name)
  }
  return names.size === 1 ? `{{${[...names][0]}}}` : undefined
}

/** A chave de requests que é desta rota: o método e o caminho, com o parâmetro escrito de qualquer jeito. */
function requestFor(requests: Record<string, CreateRequest>, method: string, normalized: string, normalize: (p: string) => string): CreateRequest | undefined {
  for (const [k, v] of Object.entries(requests)) {
    const [m, ...rest] = k.trim().split(/\s+/)
    if (m!.toUpperCase() === method && normalize(rest.join(' ')) === normalized) return v
  }
  return undefined
}

interface Probe {
  status: number
  body: unknown
}

async function send(baseUrl: string, method: string, path: string, req: { body?: unknown; query?: Record<string, string> }): Promise<Probe | null> {
  const url = new URL(baseUrl.replace(/\/$/, '') + path)
  for (const [k, v] of Object.entries(req.query ?? {})) url.searchParams.set(k, String(v))
  const hasBody = req.body !== undefined
  try {
    const res = await fetch(url, {
      method,
      ...(hasBody && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.body) }),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS)
    })
    const text = await res.text()
    let body: unknown = text
    try {
      body = text ? JSON.parse(text) : undefined
    } catch {
      /* texto */
    }
    return { status: res.status, body }
  } catch {
    return null
  }
}

/** O corpo de um erro observado com outro código (e a mensagem que o código escreve na mesma linha, quando há). */
function withCode(body: unknown, code: string, message: string | undefined): unknown {
  if (Array.isArray(body)) return body.map((v) => withCode(v, code, message))
  if (!isObj(body)) return body
  return Object.fromEntries(
    Object.entries(body).flatMap(([k, v]): [string, unknown][] => {
      if (typeof v === 'string' && /^[A-Z][A-Z0-9_]{2,}$/.test(v) && ['codigo', 'code', 'errorCode', 'error_code'].includes(k)) return [[k, code]]
      if (typeof v === 'string' && ['mensagem', 'message', 'detail', 'detalhe'].includes(k)) return message ? [[k, message]] : []
      return [[k, withCode(v, code, message)]]
    })
  )
}

const fill = (path: string, id: string) => path.replace(/\{[^}]+\}/g, encodeURIComponent(id))

/**
 * As ops do edit_project que criam o conector (ou os endpoints novos nele), os exemplos e cenários observados e a seção
 * da página. `summary` vai na resposta do sync_code.
 */
export async function opsFromCode(ctx: ToolContext, create: CreateArgs): Promise<{ ops: Obj[]; summary: Obj }> {
  const [{ codeRoot }, { catalogEndpoints, normalizePath, readCodeHttp, same }, { loadDocsProject }, { readBackendFacts }] = await Promise.all([
    import('@vvpost/core/docs/codemap'),
    import('@vvpost/core/docs/code-http'),
    import('@vvpost/core/docs/compose'),
    import('@vvpost/core/docs/facts/read')
  ])
  const ws = await load(ctx)
  const root = codeRoot(ctx.workspaceDir)
  const http = await readCodeHttp(root, [ctx.workspaceDir])
  const catalog = catalogEndpoints(ws.connectors, (id) => resolveConnector(id, ws.connectors), () => '')
  const routes: Route[] = []
  const seen = new Set<string>()
  for (const r of http.routes) {
    const key = `${r.method} ${r.path}`
    if (r.method === '*' || seen.has(key) || catalog.some((e) => same(r, e))) continue
    seen.add(key)
    routes.push(r as Route)
  }
  // Roteador que o extrator não lê: as chaves de `requests` são as rotas (a página e os exemplos saem do mesmo jeito).
  const declared = !http.routes.length
  if (declared) {
    for (const k of Object.keys(create.requests)) {
      const [m, ...rest] = k.trim().split(/\s+/)
      const r = { method: m!.toUpperCase(), path: normalizePath(rest.join(' ')), file: '', line: 0 }
      if (!seen.has(`${r.method} ${r.path}`) && !catalog.some((e) => same(r as never, e))) seen.add(`${r.method} ${r.path}`), routes.push(r)
    }
  }
  if (!routes.length) {
    throw new ToolError(
      http.routes.length
        ? 'create: todas as rotas do código já estão no catálogo; o que mudou nelas, o sync_code sem create mostra'
        : 'create: nenhuma rota no código (sem extrator para a linguagem, ou um roteador que ele não lê). Liste cada rota em requests: { "GET /x": {}, "POST /x": { body } }',
      { code: 'VALIDATION' }
    )
  }

  const existing = ws.connectors.get(create.connector)
  const baseUrl = existing ? undefined : (create.baseUrl ?? baseFromEnvironments(ws))
  if (!existing && !baseUrl) {
    throw new ToolError('create.baseUrl: diga a URL base do serviço, de preferência {{VARIAVEL}} de um ambiente (nenhum ambiente tem uma URL só)', { code: 'INVALID_ARGS' })
  }
  const taken = new Set((existing?.endpoints ?? []).map((e) => e.id))
  const planned: Planned[] = routes.map((route) => {
    const path = namedPath(route.path)
    let id = endpointId(route.method, path)
    for (let n = 2; taken.has(id); n++) id = `${endpointId(route.method, path)}-${n}`
    taken.add(id)
    const request = requestFor(create.requests, route.method, route.path, normalizePath)
    const endpoint: Endpoint = {
      id,
      name: `${route.method} ${path}`,
      method: route.method as Endpoint['method'],
      path,
      description: route.file ? `Rota de ${route.file.split(sep).join('/')}:${route.line}.` : 'Rota declarada no sync_code create.'
    }
    if (request?.body !== undefined) endpoint.body = request.body
    if (request?.query) endpoint.queryParams = Object.entries(request.query).map(([name, v]) => ({ name, schema: { type: typeof v === 'number' ? 'number' : 'string' } }))
    return { route, endpoint, ...(request && { request }) }
  })

  // As sondagens contra a API do repositório, numa porta livre: só o que não muda nada que exista (id que não existe,
  // corpo vazio) vira cenário; o pedido de `requests` vira o exemplo de sucesso, e o id que ele cria alimenta as rotas
  // com parâmetro.
  const probe: Obj = {}
  const observed = new Map<string, { status: number; body: unknown; stateless: boolean; overrides?: Scenario['overrides']; fromCode?: string }[]>()
  const note = (p: Planned, r: Probe | null, stateless: boolean, overrides?: Scenario['overrides']) => {
    if (!r || r.status >= 500) return
    const list = observed.get(p.endpoint.id) ?? []
    if (!list.some((o) => o.status === r.status)) list.push({ status: r.status, body: r.body, stateless, ...(overrides && { overrides }) })
    observed.set(p.endpoint.id, list)
  }
  const canStart = create.startApi && ctx.codeRepo && !ctx.readOnly
  if (!create.startApi) probe['skipped'] = 'startApi: false'
  else if (!canStart) probe['skipped'] = 'sem o repositório do código: os endpoints ficam sem exemplo'
  else {
    const { startLocalApi, LocalApiError } = await import('./local-api')
    const deps = await mockDependencies(ctx, ctx.codeRepo!)
    let api
    try {
      api = await startLocalApi(ctx.codeRepo!, deps.env)
    } catch (err) {
      await deps.close()
      if (!(err instanceof LocalApiError)) throw err
      probe['skipped'] = `a API não subiu: ${err.message.slice(0, 300)}`
    }
    if (api) {
      try {
        probe['command'] = api.command
        const created = new Map<string, string>()
        const hasParam = (p: Planned) => /\{[^}]+\}/.test(p.endpoint.path)
        const order = [
          ...planned.filter((p) => !hasParam(p) && p.endpoint.method !== 'GET'),
          ...planned.filter((p) => !hasParam(p) && p.endpoint.method === 'GET'),
          ...planned.filter((p) => hasParam(p) && p.endpoint.method === 'GET'),
          ...planned.filter((p) => hasParam(p) && p.endpoint.method !== 'GET')
        ]
        for (const p of order) {
          const { method, path } = p.endpoint
          const writes = method !== 'GET' && method !== 'HEAD'
          if (hasParam(p)) {
            const params = Object.fromEntries([...path.matchAll(/\{([^}]+)\}/g)].map((m) => [m[1]!, MISSING_ID]))
            note(p, await send(api.baseUrl, method, fill(path, MISSING_ID), writes ? { body: {} } : {}), true, { pathParams: params, ...(writes && { body: {} }) })
            // O id criado antes, no recurso pai: GET /consultas/{id} lê a consulta que o POST /consultas criou.
            const parent = '/' + path.split('/').filter(Boolean)[0]
            const id = created.get(parent)
            if (id && method !== 'DELETE') note(p, await send(api.baseUrl, method, fill(path, id), { ...(p.request ?? (writes ? { body: {} } : {})) }), false)
          } else {
            if (writes) note(p, await send(api.baseUrl, method, path, { body: {} }), true, { body: {} })
            const r = await send(api.baseUrl, method, path, p.request ?? {})
            note(p, r, !writes, p.request?.query ? { query: p.request.query } : undefined)
            const id = r && r.status < 300 ? idOf(r.body) : undefined
            if (id) created.set(path.replace(/\/$/, ''), id)
          }
        }
      } finally {
        await api.stop()
        await deps.close()
      }
    }
  }

  // Os códigos de erro que o handler da rota devolve e a sondagem não provocou (o 409 do horário ocupado): exemplo com o
  // status escrito na mesma linha do código e o corpo no formato dos erros observados. Sem cenário: provocar pede estado.
  const errorFacts = (await readBackendFacts(root, { skipDirs: [ctx.workspaceDir], kinds: ['error', 'config'] }).catch(() => ({ facts: [] }))).facts
  const template = [...observed.values()].flat().find((o) => o.status >= 400 && errorCode(o.body))?.body
  const texts = new Map<string, string[]>()
  const lineOf = async (file: string, line: number) => {
    if (!texts.has(file)) texts.set(file, (await readFile(join(root, file), 'utf8').catch(() => '')).split('\n'))
    return texts.get(file)![line - 1] ?? ''
  }
  for (const p of planned) {
    // O handler vai até a próxima rota do arquivo (qualquer uma, também as que o catálogo já tem).
    const next = Math.min(...http.routes.filter((o) => o.file === p.route.file && o.line > p.route.line).map((o) => o.line), Infinity)
    for (const f of errorFacts) {
      if (f.kind !== 'error' || f.file !== p.route.file || f.line <= p.route.line || f.line >= next) continue
      const list = observed.get(p.endpoint.id) ?? []
      if (list.some((o) => errorCode(o.body) === f.name)) continue
      const text = await lineOf(f.file, f.line)
      const status = Number(/\b([45]\d\d)\b/.exec(text)?.[1] ?? 0)
      if (!status || list.some((o) => o.status === status)) continue
      // A mensagem é o texto logo depois do código, na mesma chamada (new ErroApi(409, 'X', 'mensagem')).
      const literals = [...text.matchAll(/(['"`])((?:(?!\1).)*)\1/g)].map((m) => m[2]!)
      const message = literals[literals.indexOf(f.name) + 1]
      const at = literals.indexOf(f.name)
      list.push({ status, body: template === undefined ? undefined : withCode(template, f.name, at >= 0 ? message : undefined), stateless: false, fromCode: `${f.file}:${f.line}` })
      observed.set(p.endpoint.id, list)
    }
  }

  for (const p of planned) {
    const list = (observed.get(p.endpoint.id) ?? []).sort((a, b) => a.status - b.status)
    if (!list.length) continue
    p.endpoint.examples = list.map((o): ResponseExample => {
      const code = errorCode(o.body)
      return {
        id: `${o.status < 400 ? 'ok' : 'erro'}-${o.status}`,
        name: `${o.status}${code ? ` ${code}` : ''}`,
        description: o.fromCode ? `Erro que o código devolve (${o.fromCode}); a resposta não foi provocada.` : 'Resposta da API do repositório (sync_code create).',
        status: o.status,
        ...(o.body !== undefined && { body: o.body }),
        ...(isObj(o.body) || Array.isArray(o.body) ? { schema: shapeOf(o.body) } : {})
      }
    })
    const scenarios: Scenario[] = []
    for (const o of list) {
      if (!o.stateless) continue
      const code = errorCode(o.body)
      const assertions: [Assertion, ...Assertion[]] = [{ target: 'status', operator: 'equals', expected: o.status }]
      if (isObj(o.body) || Array.isArray(o.body)) assertions.push({ target: 'body', operator: 'matchesExample' })
      scenarios.push({ id: `${o.status < 400 ? 'ok' : 'erro'}-${o.status}`, name: `${o.status}${code ? ` ${code}` : ''}`, ...(o.overrides && { overrides: o.overrides }), assertions })
    }
    if (scenarios.length) p.endpoint.scenarios = scenarios
  }

  const project = await loadDocsProject(ctx.workspaceDir)
  const pkg = await readFile(join(root, 'package.json'), 'utf8')
    .then((t) => JSON.parse(t) as { name?: string; description?: string })
    .catch(() => null)
  const ops: Obj[] = existing
    ? planned.map((p) => ({ op: 'upsertEndpoint', connectorId: create.connector, endpoint: p.endpoint }))
    : [
        {
          op: 'upsertConnector',
          connector: {
            id: create.connector,
            name: create.name ?? (project.config.title?.trim() || pkg?.name?.trim() || create.connector),
            ...(pkg?.description?.trim() && { description: pkg.description.trim() }),
            version: '1.0.0',
            config: { baseUrl },
            endpoints: planned.map((p) => p.endpoint)
          }
        }
      ]

  // A seção na página-fonte do documento: cita os endpoints e os códigos de erro do código, nunca copia.
  const source = project.source ?? ''
  const directives = planned.map((p) => `{{> endpoint ${create.connector}/${p.endpoint.id}}}`)
  const kinds = new Set(errorFacts.map((f) => f.kind))
  const files = [...new Set(planned.map((p) => p.route.file.split(sep).join('/')).filter(Boolean))]
  let page = source.replace(/\s*$/, '')
  if (!source.includes(`{{> endpoint ${create.connector}/`)) {
    page += `${page ? '\n\n' : ''}## Endpoints\n\n${files.length ? `Rotas em ${files.map((f) => `\`${f}\``).join(', ')}.\n\n` : ''}${directives.join('\n\n')}\n`
    // Os códigos de erro e a configuração que o código lê, citados pela diretiva: a página não copia a lista.
    if (kinds.has('error') && !/\{\{>\s*facts\s+error\b/.test(page)) page += '\n### Códigos de erro\n\n{{> facts error}}\n'
    if (kinds.has('config') && !/\{\{>\s*facts\s+config\b/.test(page)) page += '\n### Configuração\n\n{{> facts config}}\n'
  } else page += `\n\n${directives.join('\n\n')}\n`
  ops.push({ op: 'writePage', file: project.sourceFile, markdown: page })

  return {
    ops,
    summary: {
      connector: create.connector,
      ...(baseUrl && { baseUrl }),
      endpoints: planned.map((p) => `${p.endpoint.method} ${p.endpoint.path} → ${(p.endpoint.examples ?? []).map((e) => e.name).join(', ') || 'sem resposta'}`),
      page: relative(root, join(ctx.workspaceDir, project.sourceFile)).split(sep).join('/'),
      ...(declared && { routes: 'as de requests: o extrator não achou rota no código' }),
      ...(Object.keys(probe).length && { probe })
    }
  }
}
