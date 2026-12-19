import { liveLogs } from './live-logs'
import { createHmac, randomBytes } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import type { ArtifactInput, ArtifactView } from '@shared/ipc'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { ARTIFACT_FILE, MAX_WIDGET_BYTES, resolveWorkspaceFile, writeDocsPage, composeDocumentation } from '@vvpost/core/docs'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { createSecretSanitizer } from '@vvpost/core/sanitizer'
import { createPiiMasker } from '@vvpost/core/pii'
import type { AppMcpOptions } from './mcp/app'
import type { McpServer } from './mcp/server'

const revisionKey = randomBytes(32)
const sensitive = (key: string) =>
  /(?:password|passwd|authorization|cookie|secret|token|apikey|privatekey|accesskey|credential)$/i.test(
    key.split(':')[0]!.replace(/[^a-z0-9]/gi, ''),
  )
type Obj = Record<string, unknown>
function object(v: unknown): Obj {
  if (!v || Array.isArray(v) || typeof v !== 'object') throw Error('ARTIFACT_INVALID')
  return v as Obj
}
function id(v: unknown): string {
  if (typeof v !== 'string' || !/^[\w][\w.\/:-]{0,119}$/.test(v) || ['constructor', 'prototype', '__proto__'].includes(v))
    throw Error('ARTIFACT_INVALID')
  return v
}
export function sources(html: string) {
  const tags = [
    ...html.matchAll(/<script\s+type=["']application\/json["']\s+id=["']vvpost-sources["']\s*>([\s\S]*?)<\/script>/gi),
  ]
  if (!tags.length) return []
  const json = tags[0]![1]!
  if (tags.length !== 1 || json.length > 16384) throw Error('ARTIFACT_INVALID')
  const entries = Object.entries(object(JSON.parse(json)))
  if (entries.length > 8) throw Error('ARTIFACT_LIMIT')
  return entries.map(([key, value]) => {
    id(key)
    const v = object(value)
    const kind = v.kind
    if (kind === 'logs') {
      const connector = id(v.connector)
      const endpoint = id(v.endpoint)
      const filter = object(v.filter ?? {})
      if (endpoint !== 'logs-ws' && endpoint !== 'logs-sse') throw Error('ARTIFACT_INVALID')
      for (const [k, value] of Object.entries(filter)) {
        if (k === 'limit' || k === 'minutes') {
          if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > (k === 'limit' ? 200 : 10080))
            throw Error('ARTIFACT_INVALID')
        } else if (!['level', 'text', 'service', 'traceId'].includes(k) || typeof value !== 'string' || value.length > 200)
          throw Error('ARTIFACT_INVALID')
      }
      return {
        key,
        kind,
        connector,
        endpoint,
        filter,
        label: key + ' · Logs · ' + connector + '/' + endpoint + ' ' + JSON.stringify(filter), // i18n-ignore
      } as const
    }
    if (kind === 'docs' && typeof v.file === 'string' && /^docs\/[\w./ -]+\.md$/.test(v.file) && !v.file.includes('..'))
      return { key, kind, file: v.file, label: key + ' · ' + v.file } as const
    if (kind === 'tool') {
      const name = id(v.name)
      const args = object(v.args ?? {})
      if (
        ['project', 'environmentId', 'environmentIds', 'startApi', 'baseUrl', 'confirmWrite'].some((k) => Object.hasOwn(args, k))
      )
        throw Error('ARTIFACT_INVALID')
      return { key, kind, name, args, label: key + ' · ' + name + ' ' + JSON.stringify(args) } as const
    }
    if (kind === 'flow') {
      const flow = id(v.flow)
      return { key, kind, flow, label: key + ' · FLOW · ' + flow } as const // i18n-ignore
    }
    const connector = id(v.connector)
    const params = object(v.params ?? {})
    const detail = Object.keys(params).length ? ' ' + JSON.stringify(params) : ''
    if (kind === 'query') {
      const query = id(v.query)
      return { key, kind, connector, query, params, label: key + ' · SQL · ' + connector + '/' + query + detail } as const // i18n-ignore
    }
    if (kind === 'api') {
      const endpoint = id(v.endpoint),
        method = id(v.method ?? 'GET')
      if (
        !['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(method) ||
        Object.keys(params).some((k) => !['query', 'pathParams', 'body'].includes(k))
      )
        throw Error('ARTIFACT_INVALID')
      return {
        key,
        kind,
        connector,
        endpoint,
        method,
        params,
        label: key + ' · ' + method + ' · ' + connector + '/' + endpoint + detail,
      } as const
    }
    throw Error('ARTIFACT_INVALID')
  })
}

export async function callSource(server: McpServer, name: string, args: Obj, signal: AbortSignal) {
  const rpc = await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, signal)
  if (!rpc || Array.isArray(rpc) || rpc.error) throw Error('ARTIFACT_SOURCE_FAILED')
  const result = object(rpc.result)
  if (result.isError) throw Error('ARTIFACT_SOURCE_FAILED')
  const out = object(result.structuredContent)
  if (name === 'execute_dry_run') {
    const r = object(Array.isArray(out.results) && out.results[0])
    if (typeof r.status !== 'number') throw Error('ARTIFACT_SOURCE_FAILED')
    let body = r.body
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body)
      } catch {
        /* text */
      }
    }
    return { status: r.status, body, durationMs: r.durationMs, truncated: !!r.bodyTruncatedBytes }
  }
  if (name === 'query_database') {
    if (out.outcome !== 'ok') throw Error('ARTIFACT_SOURCE_FAILED')
    const columns = Array.isArray(out.columns) ? out.columns : []
    const rows = Array.isArray(out.rows)
      ? out.rows.map((row) =>
          Array.isArray(row) ? columns.map((col, i) => (sensitive(String(col)) ? '[redacted]' : row[i])) : [],
        )
      : []
    return { columns, rows, rowCount: out.rowCount, truncated: !!out.truncated }
  }
  if (name === 'execute_flow') {
    const nodes = (raw: unknown) =>
      Array.isArray(raw)
        ? raw.map((n) => {
            const { id, name, status, httpStatus, durationMs, data } = object(n)
            return { id, name, status, httpStatus, durationMs, data }
          })
        : []
    return {
      outcome: out.outcome,
      durationMs: out.durationMs,
      nodes: nodes(out.nodes),
      cases: Array.isArray(out.cases) ? out.cases.map((c) => ({ outcome: c.outcome, nodes: nodes(c.nodes) })) : [],
    }
  }
  return out
}
const pending = new Set<string>()
async function text(dir: string, file: string, limit: number) {
  const path = await resolveWorkspaceFile(dir, file)
  const info = await stat(path)
  if (!info.isFile() || info.size > limit) throw Error('ARTIFACT_LIMIT')
  return readFile(path, 'utf8')
}

export async function openArtifact(
  ws: LoadedWorkspace,
  input: ArtifactInput,
  valid: () => Promise<boolean>,
  options: () => Promise<AppMcpOptions>,
): Promise<ArtifactView> {
  const { file, environmentId, save } = input
  if (typeof file !== 'string' || !ARTIFACT_FILE.test(file)) throw Error('ARTIFACT_INVALID')
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  if (save) {
    if (typeof save.text !== 'string' || !save.text.trim()) throw Error('ARTIFACT_INVALID')
    sources(save.text)
    let prior: string | undefined
    try {
      prior = await text(ws.dir, file, MAX_WIDGET_BYTES)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    }
    if (prior !== save.previous || !(await valid())) throw Error('ARTIFACT_CONFLICT')
    await writeDocsPage(ws, file, save.text)
  }
  const html = await text(ws.dir, file, MAX_WIDGET_BYTES)
  if (sanitizer.leaks(html)) throw Error('ARTIFACT_SECRET')
  const list = sources(html)
  const flows = list.some((s) => s.kind === 'flow') ? (await loadFlows(ws.dir)).flows : undefined
  const logSources = new Map<string, string>()
  for (const s of list) {
    if (s.kind !== 'logs') continue
    const matches = [...liveLogs].filter(
      ([, stream]) =>
        stream.workspace === ws.dir &&
        stream.environmentId === (environmentId ?? '') &&
        stream.connectorId === s.connector &&
        stream.endpointId === s.endpoint,
    )
    if (matches.length === 1) logSources.set(s.key, matches[0]![0])
    else if (input.run !== undefined) throw Error('ARTIFACT_LOG_UNAVAILABLE')
  }
  const revision = createHmac('sha256', revisionKey)
    .update(
      JSON.stringify([
        ws.dir,
        file,
        environmentId,
        html,
        environmentId && ws.environments.get(environmentId),
        [...ws.connectors],
        flows,
        [...logSources],
      ]),
    )
    .digest('hex')
  const view = {
    html,
    revision,
    live: list.length > 0 && list.every((s) => s.kind === 'logs'),
    repeatable:
      list.length > 0 &&
      list.every((s) => s.kind === 'logs' || s.kind === 'query' || (s.kind === 'api' && ['GET', 'HEAD'].includes(s.method))),
    sources: list.map((s) => s.label),
  }
  if (input.run === undefined) return view
  if (input.run !== revision || !(await valid())) throw Error('ARTIFACT_CONFLICT')
  if (pending.has(revision)) throw Error('ARTIFACT_BUSY')
  pending.add(revision)
  try {
    const [{ appServerOptions }, { createMcpServer }, { pluginCommandTools }] = await Promise.all([
      import('./mcp/app'),
      import('./mcp/server'),
      import('./mcp/plugin-command-tools'),
    ])
    const opts = view.live ? undefined : await options()
    const available = new Set(['get_api_catalog', 'validate_body', 'search_docs', 'get_schema', 'find_references'])
    if (opts?.pluginCommands && list.some(s => s.kind === 'tool'))
      for (const t of await pluginCommandTools(opts.pluginCommands, true))
        if (t.plugin && t.annotations?.readOnlyHint && !t.effect) available.add(t.name)
    const names = new Set<string>()
    for (const s of list) {
      if (s.kind === 'tool') {
        if (!available.has(s.name)) throw Error('ARTIFACT_TOOL_DENIED')
        names.add(s.name)
      }
      if (s.kind === 'api' || s.kind === 'query' || s.kind === 'flow') {
        if ((!environmentId && ws.environments.size) || (environmentId && !ws.environments.has(environmentId)))
          throw Error('ARTIFACT_ENVIRONMENT')
        if (s.kind === 'api') {
          const ep = resolveConnector(s.connector, ws.connectors).endpoints.find((e) => e.id === s.endpoint)
          if (ep?.method !== s.method) throw Error('ARTIFACT_METHOD_CHANGED')
        }
        names.add(s.kind === 'flow' ? 'execute_flow' : s.kind === 'query' ? 'query_database' : 'execute_dry_run')
      }
    }
    const base = opts ? await appServerOptions(ws.dir, opts) : undefined
    const pii = createPiiMasker({ detect: true })
    try {
      const signal = AbortSignal.timeout(60000)
      const data: Obj = Object.create(null)
      for (const s of list) {
        if (signal.aborted || !(await valid())) throw Error('ARTIFACT_CONFLICT')
        if (s.kind === 'logs') {
          const stream = liveLogs.get(logSources.get(s.key)!)
          if (!stream) throw Error('ARTIFACT_LOG_UNAVAILABLE')
          const { rows, matching, status, discarded } = stream.read({ ...s.filter, limit: 1500 }, 1500)
          const services = new Map<string, number>()
          const counts = { error: 0, warn: 0, info: 0, debug: 0, unknown: 0 }
          for (const row of rows) {
            counts[row.level]++
            services.set(row.service, (services.get(row.service) ?? 0) + 1)
          }
          data[s.key] = {
            connector: s.connector,
            status,
            matching,
            discarded,
            counts,
            services: [...services].sort((a, b) => b[1] - a[1]).slice(0, 8),
            rows: rows.slice(0, Number(s.filter.limit ?? 100)),
          }
        } else if (s.kind === 'docs') {
          const source = await text(ws.dir, s.file, 1024 * 1024)
          const report = await composeDocumentation(ws, await loadFlows(ws.dir), { source, sourceFile: s.file })
          if (report.diagnostics.some((d) => d.severity === 'error')) throw Error('ARTIFACT_SOURCE_FAILED')
          data[s.key] = { markdown: report.markdown }
        } else {
          if (!base) throw Error('ARTIFACT_INVALID')
          const server = createMcpServer({
            ...base,
            sanitizer,
            pii,
            noWrite: true,
            toolNames: names,
            maxRequests: 4,
            ...(environmentId && { allowEnvironments: new Set([environmentId]) }),
            ...(s.kind === 'api' && { allowMethods: new Set([s.method as import('@vvpost/core/types').HttpMethod]) }),
          })
          if (s.kind === 'query')
            data[s.key] = await callSource(
              server,
              'query_database',
              { connectorId: s.connector, queryId: s.query, params: s.params, environmentId },
              signal,
            )
          else if (s.kind === 'api')
            data[s.key] = await callSource(
              server,
              'execute_dry_run',
              {
                connectorId: s.connector,
                environmentIds: environmentId ? [environmentId] : [],
                request: { endpointId: s.endpoint, overrides: s.params },
              },
              signal,
            )
          else if (s.kind === 'flow')
            data[s.key] = await callSource(server, 'execute_flow', { flowId: s.flow, environmentId }, signal)
          else data[s.key] = await callSource(server, s.name, { ...s.args }, signal)
        }
      }
      const clean = JSON.stringify(pii.sanitize(sanitizer.sanitize(data)), (key, v) => (sensitive(key) ? '[redacted]' : v))
      if (
        Buffer.byteLength(clean) > 1024 * 1024 ||
        sanitizer.leaks(clean) ||
        !(await valid()) ||
        (await text(ws.dir, file, MAX_WIDGET_BYTES)) !== html
      )
        throw Error('ARTIFACT_DENIED')
      return { ...view, data: JSON.parse(clean) }
    } finally {
      await base?.http.close()
    }
  } finally {
    pending.delete(revision)
  }
}
