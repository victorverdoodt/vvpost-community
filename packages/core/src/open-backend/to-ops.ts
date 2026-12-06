/**
 * Open Backend → ops do edit_project (v1, escrita). O agente manda um trecho do contrato na notação (o que o
 * `get_api_catalog { view: "ob" }` mostra, com as mudanças) e cada endpoint e schema citado vira a op de hoje
 * (`upsertEndpoint`, `upsertSchema`), gravada nos arquivos de sempre. O trecho manda só no que a notação mostra
 * (método, caminho, nome, auth, deprecated, query, headers, corpo e o tipo de cada resposta); exemplos, cenários e
 * scripts do endpoint ficam como estão. O que o trecho não cita não muda: apagar é com as ops de apagar.
 */
import type { Endpoint, QueryParam, ResponseExample } from '@vvpost/schemas'
import { t } from '../i18n'
import type { LoadedWorkspace } from '../connectors/workspace'
import type { ObEndpoint } from './model'
import { OB_VERSION, ObSyntaxError, parseOpenBackend } from './notation'
import type { JsonSchema } from './types'

export type ObWriteOp = { op: 'upsertSchema'; name: string; schema: JsonSchema } | { op: 'upsertEndpoint'; connectorId: string; endpoint: Endpoint }

export class ObWriteError extends Error {
  constructor(
    message: string,
    readonly hint?: string
  ) {
    super(message)
  }
}

/** Os atributos do conector que o trecho pode repetir; mudar algum deles é com o patchConnector (auth e destino a pessoa revisa). */
const CONNECTOR_ATTRS = ['extends', 'base', 'basePath', 'auth']
const ENDPOINT_ATTRS = ['auth', 'deprecated', 'sunset', 'successor']

type Props = { properties?: Record<string, JsonSchema>; required?: string[] }
const propsOf = (s: JsonSchema | undefined): [string, Record<string, unknown>, boolean][] => {
  if (!s || typeof s !== 'object') return []
  const { properties = {}, required = [] } = s as Props
  return Object.entries(properties).map(([k, v]) => [k, typeof v === 'object' ? v : {}, required.includes(k)])
}

/** JSON com as chaves em ordem: a notação não guarda a ordem das chaves do schema. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))) : x
  )

/** O texto do trecho com a primeira linha (`openbackend 0 <nome>`) quando o agente não a mandou. */
export function withHeader(text: string): string {
  // i18n-ignore-next-line
  return /^\s*openbackend\s/.test(text) ? text : `openbackend ${OB_VERSION} trecho\n${text}`
}

function mergeEndpoint(current: Endpoint | undefined, e: ObEndpoint): Endpoint {
  const extra = Object.keys(e.attrs).filter((k) => !ENDPOINT_ATTRS.includes(k))
  if (extra.length) throw new ObWriteError(t('endpoint {id}: atributo {a} não se grava pela notação', { id: e.id, a: extra[0]! }))
  if (e.links.length) throw new ObWriteError(t('endpoint {id}: ligações não se gravam pela notação', { id: e.id }))
  const out: Endpoint = { ...(current ?? { id: e.id, name: e.name ?? e.id }), id: e.id, method: e.method as Endpoint['method'], path: e.path }
  if (e.name) out.name = e.name
  const set = <K extends keyof Endpoint>(k: K, v: Endpoint[K] | undefined) => {
    if (v === undefined) delete out[k]
    else out[k] = v
  }
  set('requiresAuth', typeof e.attrs['auth'] === 'boolean' ? e.attrs['auth'] : undefined)
  set('deprecated', e.attrs['deprecated'] === true ? true : undefined)
  set('sunset', typeof e.attrs['sunset'] === 'string' ? e.attrs['sunset'] : undefined)
  set('successor', typeof e.attrs['successor'] === 'string' ? e.attrs['successor'] : undefined)
  // A query padrão (valor em todo pedido) continua padrão; o resto é parâmetro documentado.
  const fixed = current?.query ?? {}
  const query: Record<string, string> = {}
  const params: QueryParam[] = []
  for (const [k, s, required] of propsOf(e.query)) {
    if (k in fixed) {
      query[k] = typeof s['default'] === 'string' ? s['default'] : ''
      continue
    }
    const { description, ...schema } = s
    const old = current?.queryParams?.find((q) => q.name === k)
    params.push({
      ...old,
      name: k,
      ...(typeof description === 'string' ? { description } : { description: undefined }),
      ...(required ? { required: true } : { required: undefined }),
      schema
    })
  }
  set('query', Object.keys(query).length ? query : undefined)
  set('queryParams', params.length ? params.map((p) => JSON.parse(JSON.stringify(p)) as QueryParam) : undefined)
  const headers = Object.fromEntries(propsOf(e.headers).map(([k, s]) => [k, typeof s['default'] === 'string' ? s['default'] : '']))
  set('headers', Object.keys(headers).length ? headers : undefined)
  set('bodySchema', e.body && typeof e.body === 'object' ? (e.body as Record<string, unknown>) : undefined)
  // Cada status: o primeiro exemplo dele ganha o tipo; status novo ganha um exemplo sem corpo.
  const examples: ResponseExample[] = (current?.examples ?? []).map((x) => ({ ...x }))
  for (const r of e.responses) {
    const status = Number(r.status)
    if (!Number.isInteger(status)) throw new ObWriteError(t('endpoint {id}: status {s} não se grava pela notação (use um número, como 404)', { id: e.id, s: r.status }))
    const x = examples.find((y) => y.status === status)
    if (x) {
      if (r.type && typeof r.type === 'object') x.schema = r.type as Record<string, unknown>
      else delete x.schema
    } else
      examples.push({
        id: `status-${status}`,
        name: String(status),
        status,
        ...(r.type && typeof r.type === 'object' && { schema: r.type as Record<string, unknown> })
      })
  }
  set('examples', examples.length ? examples : undefined)
  return out
}

/** As ops do edit_project que gravam o trecho. Conector que não existe, ou atributo de conector mudado, é erro com a op certa. */
export function obToOps(ws: LoadedWorkspace, text: string): ObWriteOp[] {
  const full = withHeader(text)
  let ob
  try {
    ob = parseOpenBackend(full)
  } catch (err) {
    // A linha do erro conta no texto que o agente mandou, sem a primeira linha que pusemos.
    if (err instanceof ObSyntaxError) {
      const line = err.line - (full === text ? 0 : 1)
      throw new ObWriteError(`${t('linha')} ${line}: ${err.message.replace(/^linha \d+: /, '')}`)
    }
    throw err
  }
  // As linhas `env` copiadas da visão passam; mudar ambiente é com as ops de ambiente.
  for (const e of ob.environments) {
    const now = ws.environments.get(e.id)
    const same =
      !!now &&
      JSON.stringify(e.variables) === JSON.stringify(Object.entries(now.variables ?? {}).map(([name, v]) => ({ name, secret: !!v.isSecret })))
    if (!same) throw new ObWriteError(t('ambiente não se grava pela notação'), t('setVariable ou upsertEnvironment'))
  }
  if (ob.objects.length || ob.kinds.length) throw new ObWriteError(t('só conectores, endpoints e schemas se gravam pela notação'))
  // Schema igual ao gravado (sem a procedência x-vvpost) não vira op.
  const ops: ObWriteOp[] = Object.entries(ob.schemas)
    .filter(([name, schema]) => {
      const now = ws.schemas?.get(name)?.schema as Record<string, unknown> | undefined
      if (!now) return true
      const { 'x-vvpost': _origem, ...rest } = now
      return canon(rest) !== canon(schema)
    })
    .map(([name, schema]) => ({ op: 'upsertSchema', name, schema }))
  for (const c of ob.connectors) {
    const own = ws.unresolved?.get(c.id) ?? ws.connectors.get(c.id)
    if (!own) throw new ObWriteError(t('conector {id} não existe', { id: c.id }), t('upsertConnector cria o conector; depois o trecho grava os endpoints'))
    const now: Record<string, unknown> = {
      extends: typeof own.extends === 'string' ? own.extends : (own.extends as { id?: string } | undefined)?.id,
      base: own.config?.baseUrl,
      basePath: own.config?.basePath,
      auth: own.config?.auth && own.config.auth.type !== 'none' ? own.config.auth.type : undefined
    }
    for (const k of Object.keys(c.attrs)) {
      if (!CONNECTOR_ATTRS.includes(k)) throw new ObWriteError(t('conector {id}: atributo {a} não se grava pela notação', { id: c.id, a: k }), 'patchConnector')
      if (c.attrs[k] !== now[k]) throw new ObWriteError(t('conector {id}: {a} muda com o patchConnector, não pela notação', { id: c.id, a: k }), 'patchConnector')
    }
    for (const e of c.endpoints) {
      const current = own.endpoints?.find((x) => x.id === e.id)
      ops.push({ op: 'upsertEndpoint', connectorId: c.id, endpoint: mergeEndpoint(current, e) })
    }
  }
  return ops
}
