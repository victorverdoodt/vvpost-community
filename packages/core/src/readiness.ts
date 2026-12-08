import { connect } from 'node:net'
import { resolveUrl } from './connectors/auth'
import { resolveConnector, type ResolvedConnector } from './connectors/resolve'
import { environmentValues, variableEnvironments, type LoadedWorkspace } from './connectors/workspace'
import { missingVariableMessage, similarVariable } from './connectors/template'
import { proxyFor, type ProxyConfig } from './http/proxy'
import { namesInScripts, referencedVariables } from './connectors/references'
import { connectorVariables } from './connectors/used-variables'
import { t } from './i18n'
import { isProtectedEnvironment } from './policy/protected'

/**
 * Prontidão (docs/readiness.md): o que impede o workspace de rodar alguma coisa, de uma vez só.
 *
 * O estado mais enganoso é o catálogo que lê normal e não roda: o conector resolve, os endpoints
 * aparecem, e todo cenário falha minutos depois por um segredo sem valor ou uma API fora do ar.
 * Aqui isso aparece antes, por ambiente, com todos os bloqueios juntos e o próximo passo de cada um.
 * Nada é enviado para as APIs: a sondagem só abre a conexão TCP e fecha.
 */

export type ReadinessSeverity = 'blocker' | 'warning' | 'agent'

export interface ReadinessFinding {
  /** Estável: missing-secret, undefined-variable, invalid-url, unreachable, connector-error... */
  code: string
  /** blocker: nada roda; warning: roda, mas algo vai faltar; agent: só a IA fica limitada. */
  severity: ReadinessSeverity
  message: string
  hint?: string
  connector?: string
  variable?: string
  origin?: string
}

export interface ReadinessProbe {
  origin: string
  /** null: não verificada (passa por proxy). */
  ok: boolean | null
  ms?: number
  error?: string
}

export interface EnvironmentReadiness {
  /** '' é "sem ambiente", quando o workspace não tem nenhum. */
  id: string
  name?: string
  /** Sem bloqueio: os cenários e fluxos deste ambiente conseguem rodar. */
  canExecute: boolean
  findings: ReadinessFinding[]
  probes?: ReadinessProbe[]
}

export interface ReadinessReport {
  ready: boolean
  connectors: number
  environments: EnvironmentReadiness[]
  /** Achados que não são de um ambiente: arquivo ignorado, conector com herança quebrada. */
  workspace: ReadinessFinding[]
  /** O que esta verificação não confere, para ninguém ler "pronto" como mais do que é. */
  unverified: string[]
  /** Com `only`: os conectores conferidos (o resto do workspace ficou de fora). */
  scope?: { connectors: string[] }
}

/**
 * Só o que um teste usa (um fluxo, um endpoint): os conectores dele e as variáveis que ele cita.
 * Variável ou segredo que só outro conector ou endpoint usa não bloqueia este teste.
 */
export interface ReadinessScope {
  connectors: readonly string[]
  /** Nós, endpoints e cenários do teste, como escritos: os {{VAR}} deles também contam. */
  references?: unknown
  /** Nomes que o próprio teste define (vars dos casos): não vêm do ambiente. */
  defined?: Iterable<string>
  /** Conectores que o teste chama sem a auth (endpoint público): o que só a auth usa não conta. */
  anonymous?: readonly string[]
}

export interface ReadinessOptions {
  /** Só estes ambientes; padrão: todos (ou "sem ambiente", se o workspace não tem nenhum). */
  environmentIds?: readonly string[]
  /** Abre a conexão TCP com cada origem (baseUrl e URL do token ou do login). Padrão: true. */
  probe?: boolean
  probeTimeoutMs?: number
  /** Só o que este teste usa; padrão: o workspace inteiro. */
  only?: ReadinessScope
  /** Proxy do cliente HTTP: origem que passa por ele fica como não verificada. */
  proxy?: ProxyConfig
  /** Troca a sondagem (testes). */
  connectTo?: (host: string, port: number, timeoutMs: number) => Promise<void>
}

const REF = /\{\{\s*([^{}]+?)\s*\}\}/g
const DEFAULT_TIMEOUT_MS = 3000

export { referencedVariables }

function fill(text: string, values: ReadonlyMap<string, string>): string | undefined {
  let missing = false
  const out = text.replace(REF, (whole, raw: string) => {
    const name = raw.trim()
    if (name.startsWith('$')) return whole
    const value = values.get(name)
    if (value === undefined) missing = true
    return value ?? whole
  })
  return missing ? undefined : out
}

function origins(connector: ResolvedConnector, values: ReadonlyMap<string, string>): { field: string; url?: string; error?: string }[] {
  const out: { field: string; url?: string; error?: string }[] = []
  const base = connector.baseUrl === undefined ? undefined : fill(connector.baseUrl, values)
  if (connector.baseUrl !== undefined && base !== undefined) out.push({ field: 'baseUrl', url: base })
  const auth = connector.auth?.config
  const raw = auth?.type === 'oauth2' ? auth.tokenUrl : auth?.type === 'login' ? auth.request.url : undefined
  const field = auth?.type === 'oauth2' ? 'tokenUrl' : 'loginUrl'
  const filled = raw === undefined ? undefined : fill(raw, values)
  if (filled !== undefined) {
    try {
      out.push({ field, url: resolveUrl(filled, base, field) })
    } catch (err) {
      out.push({ field, error: (err as Error).message })
    }
  }
  return out
}

function defaultConnect(host: string, port: number, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port })
    const done = (err?: Error) => {
      socket.destroy()
      if (err) reject(err)
      else resolve()
    }
    socket.setTimeout(timeoutMs, () => done(new Error(t('sem resposta em {timeoutMs} ms', { timeoutMs }))))
    socket.once('connect', () => done())
    socket.once('error', (err: NodeJS.ErrnoException) => done(new Error(err.code ?? err.message)))
  })
}

function describeConnectError(error: string): string {
  if (error === 'ECONNREFUSED') return t('conexão recusada: nada escutando nessa porta (a API está rodando?)')
  if (error === 'ENOTFOUND' || error === 'EAI_AGAIN') return t('o host não resolve no DNS')
  if (error === 'EHOSTUNREACH' || error === 'ENETUNREACH') return t('rede sem rota para o host')
  return error
}

export async function checkReadiness(ws: LoadedWorkspace, options: ReadinessOptions = {}): Promise<ReadinessReport> {
  const workspace: ReadinessFinding[] = ws.issues.map((i) => ({
    code: 'file-ignored',
    severity: 'warning' as const,
    message: `${i.file}: ${i.message}`,
    hint: t('o arquivo ficou de fora do catálogo; vvpost validate mostra o problema')
  }))
  const only = options.only
  const scopeIds = only ? [...new Set(only.connectors)].sort() : undefined
  const resolved: ResolvedConnector[] = []
  for (const id of scopeIds ?? [...ws.connectors.keys()].sort()) {
    try {
      resolved.push(resolveConnector(id, ws.connectors))
    } catch (err) {
      workspace.push({ code: 'connector-error', severity: 'blocker', connector: id, message: (err as Error).message, hint: t('corrija a herança (extends) do conector; nada dele roda até lá') })
    }
  }
  if (!ws.connectors.size) {
    workspace.push({ code: 'empty-catalog', severity: 'blocker', message: t('o projeto não tem conectores: não há o que rodar'), hint: t('importe a spec (import_openapi) ou crie um conector') })
  }

  // Variáveis que o teste cita fora do conector (path, body, nós). Nome que o ambiente não declara
  // pode vir de um caso ou de um nó anterior: só o segredo declarado e sem valor é certeza de falha.
  const defined = new Set(only?.defined ?? [])
  const testRefs = only?.references === undefined ? new Set<string>() : referencedVariables(only.references)
  const testText = only?.references === undefined ? '' : JSON.stringify(only.references)

  const definedIn = variableEnvironments(ws)
  const envNames = new Set(definedIn.keys())
  const envIds = options.environmentIds?.length ? [...options.environmentIds] : ws.environments.size ? [...ws.environments.keys()] : ['']
  const probe = options.probe !== false
  const timeoutMs = options.probeTimeoutMs ?? DEFAULT_TIMEOUT_MS
  const connectTo = options.connectTo ?? defaultConnect
  const probeCache = new Map<string, Promise<ReadinessProbe>>()
  const probeOrigin = (url: URL): Promise<ReadinessProbe> => {
    const origin = url.origin
    let pending = probeCache.get(origin)
    if (!pending) {
      pending = (async () => {
        if (await proxyFor(url, options.proxy)) return { origin, ok: null, error: t('passa pelo proxy: a conexão direta não diz nada') }
        const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
        const started = Date.now()
        try {
          await connectTo(url.hostname.replace(/^\[|\]$/g, ''), port, timeoutMs)
          return { origin, ok: true, ms: Date.now() - started }
        } catch (err) {
          return { origin, ok: false, ms: Date.now() - started, error: (err as Error).message }
        }
      })()
      probeCache.set(origin, pending)
    }
    return pending
  }

  const environments: EnvironmentReadiness[] = []
  for (const envId of envIds) {
    const env = envId ? ws.environments.get(envId) : undefined
    if (envId && !env) {
      environments.push({
        id: envId,
        canExecute: false,
        findings: [{ code: 'unknown-environment', severity: 'blocker', message: t('o ambiente "{envId}" não existe', { envId }), hint: t('ambientes: {list}', { list: [...ws.environments.keys()].join(', ') || t('(nenhum)') }) }]
      })
      continue
    }
    const { values, missingSecrets } = environmentValues(ws, envId || undefined)
    // Chave que o próprio projeto define (não de terceiro) não precisa esperar a pessoa: o VVPost gera sem mostrar.
    const genHint = (name: string) => (env && !isProtectedEnvironment(env) ? t('; chave que o próprio projeto define: vvpost secrets gen {env} {name}', { env: envId, name }) : '')
    const findings: ReadinessFinding[] = []
    const urls = new Map<string, { url: URL; connectors: string[] }>()
    const reportedSecret = new Set<string>()
    for (const connector of resolved) {
      // O que todo request do conector usa (a mesma regra do aviso do Quick Request): baseUrl, headers,
      // mTLS, scripts e auth. Variável de endpoint ou cenário depende do teste.
      const used = connectorVariables(connector, envNames)
      const refs = only?.anonymous?.includes(connector.id) ? used.variables : new Set([...used.variables, ...used.auth])
      for (const name of refs) {
        if (values.has(name)) continue
        if (missingSecrets.has(name)) {
          if (reportedSecret.has(name)) {
            findings.find((f) => f.code === 'missing-secret' && f.variable === name)!.message += `, ${connector.id}`
            continue
          }
          reportedSecret.add(name)
          findings.push({
            code: 'missing-secret',
            severity: 'blocker',
            variable: name,
            message: envId
              ? t('o segredo {ref} não tem valor em "{env}"; usado por {connector}', { ref: `{{${name}}}`, env: envId, connector: connector.id })
              : t('o segredo {ref} não tem valor; usado por {connector}', { ref: `{{${name}}}`, connector: connector.id }),
            hint: t('vvpost secrets set {x1} {name}, ou VVPOST_SECRET_{name3} no CI (o valor nunca passa pela IA)', { x1: envId || t('<ambiente>'), name, name3: name }) + genHint(name)
          })
        } else {
          // A mesma mensagem do envio (missingVariableMessage): o aviso e o erro não divergem.
          const elsewhere = definedIn.get(name) ?? []
          findings.push({
            code: 'undefined-variable',
            severity: 'blocker',
            connector: connector.id,
            variable: name,
            message: `${connector.id}: ${missingVariableMessage(name, envId, elsewhere, similarVariable(name, [...values.keys(), ...missingSecrets]))}`,
            hint: envId
              ? t('acrescente {name} ao ambiente (upsertEnvironment no edit_project)', { name })
              : elsewhere.length
                ? t('escolha o ambiente (--env, environmentIds)')
                : t('crie um ambiente com as variáveis do conector')
          })
        }
      }
      if (connector.baseUrl === undefined && connector.endpoints.some((e) => !/^https?:\/\//i.test(e.path))) {
        findings.push({ code: 'no-base-url', severity: 'blocker', connector: connector.id, message: t('{id} não tem baseUrl e os endpoints usam caminho relativo', { id: connector.id }), hint: t('defina config.baseUrl no conector (patchConnector)') })
      }
      for (const o of origins(connector, values)) {
        if (o.error) {
          findings.push({ code: 'invalid-url', severity: 'blocker', connector: connector.id, message: `${connector.id}: ${o.error}` })
          continue
        }
        let url: URL
        try {
          url = new URL(o.url!)
          if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error(`protocolo ${url.protocol}`)
        } catch {
          findings.push({ code: 'invalid-url', severity: 'blocker', connector: connector.id, message: t('{id}: {field} "{url}" não é uma URL http(s)', { id: connector.id, field: o.field, url: o.url }), hint: t('confira a variável do ambiente que monta a URL') })
          continue
        }
        const entry = urls.get(url.origin) ?? { url, connectors: [] }
        if (!entry.connectors.includes(connector.id)) entry.connectors.push(connector.id)
        urls.set(url.origin, entry)
      }
    }
    for (const name of testRefs) {
      if (defined.has(name) || values.has(name) || !missingSecrets.has(name) || reportedSecret.has(name)) continue
      reportedSecret.add(name)
      findings.push({
        code: 'missing-secret',
        severity: 'blocker',
        variable: name,
        message: envId
          ? t('o segredo {ref} não tem valor em "{env}"; o teste usa', { ref: `{{${name}}}`, env: envId })
          : t('o segredo {ref} não tem valor; o teste usa', { ref: `{{${name}}}` }),
        hint: t('vvpost secrets set {x1} {name}, ou VVPOST_SECRET_{name3} no CI (o valor nunca passa pela IA)', { x1: envId || t('<ambiente>'), name, name3: name }) + genHint(name)
      })
    }
    for (const name of missingSecrets) {
      if (reportedSecret.has(name)) continue
      // Com escopo, o segredo que o teste nem cita pelo nome (num script) é de outro teste: fica de fora.
      if (only && (defined.has(name) || !namesInScripts([testText], [name]).size)) continue
      findings.push({
        code: 'missing-secret',
        severity: 'warning',
        variable: name,
        message: envId
          ? t('o segredo {ref} não tem valor em "{env}"; nenhum conector o usa na auth, nos headers ou na baseUrl, mas um cenário ou fluxo pode usar', { ref: `{{${name}}}`, env: envId })
          : t('o segredo {ref} não tem valor; nenhum conector o usa na auth, nos headers ou na baseUrl, mas um cenário ou fluxo pode usar', { ref: `{{${name}}}` }),
        hint: t('vvpost secrets set {x1} {name}', { x1: envId || t('<ambiente>'), name }) + genHint(name)
      })
    }
    let probes: ReadinessProbe[] | undefined
    if (probe && urls.size) {
      probes = await Promise.all([...urls.values()].map(({ url }) => probeOrigin(url)))
      for (const p of probes) {
        if (p.ok !== false) continue
        const used = urls.get(p.origin)!.connectors.join(', ')
        findings.push({
          code: 'unreachable',
          severity: 'blocker',
          origin: p.origin,
          message: t('{origin} não responde: {x2} (usado por {used})', { origin: p.origin, x2: describeConnectError(p.error ?? ''), used }),
          hint: /localhost|127\.0\.0\.1|\[::1\]/.test(p.origin) ? t('suba a API local antes de rodar os cenários') : t('confira a URL no ambiente, a VPN e o firewall')
        })
      }
    }
    environments.push({
      id: envId,
      ...(env?.name && { name: env.name }),
      canExecute: !findings.some((f) => f.severity === 'blocker'),
      findings,
      ...(probes && { probes })
    })
  }

  const unverified = [
    t('a auth (credencial aceita, token emitido) só é conferida rodando um cenário'),
    ...(probe ? [t('a sondagem só abre a conexão TCP: TLS, rota e status ficam para o cenário')] : [t('a conexão com as APIs (probe: false)')])
  ]
  if (environments.some((e) => e.probes?.some((p) => p.ok === null))) unverified.push(t('as origens que passam pelo proxy'))
  const ready = !workspace.some((f) => f.severity === 'blocker') && environments.every((e) => e.canExecute)
  return { ready, connectors: ws.connectors.size, environments, workspace, unverified, ...(scopeIds && { scope: { connectors: scopeIds } }) }
}
