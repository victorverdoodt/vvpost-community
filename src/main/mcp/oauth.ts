import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import type { AgentOAuthResource, AgentSession } from '../enterprise/control-plane'
import { loadEnterpriseModule, EnterpriseModuleMissingError, type EnterpriseSecretsModule, type OrganizationRef } from '../secret-engine/backend'
import { centralAgentPolicy, type CentralAgentPolicy } from './central'

/**
 * MCP por HTTP com OAuth no VVPost Enterprise (docs/mcp.md, "HTTP com OAuth"). Sem `--token`
 * compartilhado: cada cliente MCP traz o próprio access token do IdP da organização, para a API do
 * Control Plane. O Control Plane confere emissor, assinatura, validade e o papel no projeto, e
 * devolve a política do agente daquela pessoa (ou service account). Cada chamada roda com a
 * política de quem chamou, e a trilha central carimba o usuário pelo token.
 *
 * O token é conferido de novo a cada CALLER_TTL_MS (ou antes, quando vence): papel revogado ou
 * política mudada valem na próxima conferência. Sem resposta do Control Plane, a chamada é recusada
 * (503): sem saber quem chama, não há modo restrito que sirva.
 */

/** Quanto uma conferência do token vale antes de perguntar ao Control Plane de novo. */
export const CALLER_TTL_MS = 60_000
/** Tokens diferentes guardados ao mesmo tempo; o mais antigo sai (e manda a trilha dele). */
const MAX_CALLERS = 256

/** RFC 9728: o que o cliente MCP lê para saber onde pedir o token. */
export interface ProtectedResourceMetadata {
  resource: string
  authorization_servers: string[]
  scopes_supported: string[]
  bearer_methods_supported: ['header']
  resource_name: string
}

export interface GateCaller {
  user: string
  /** Hash do token: identifica o chamador sem guardar o token em claro fora da sessão. */
  key: string
  central: CentralAgentPolicy
}

export type GateResult =
  | { ok: true; caller: GateCaller }
  | { ok: false; status: 401 | 403 | 503; error: 'invalid_token' | 'insufficient_scope' | 'temporarily_unavailable'; description: string }

export interface OAuthGate {
  /** Origem do Control Plane e projeto, para o log. */
  readonly source: string
  metadata(resource: string): ProtectedResourceMetadata
  /** Confere o cabeçalho Authorization (Bearer) no Control Plane, com cache por token. */
  authenticate(authorization: string | undefined): Promise<GateResult>
  /** Roda o tratamento da mensagem com a política de quem chamou. */
  run<T>(caller: GateCaller, fn: () => Promise<T>): Promise<T>
  /** A política que o servidor MCP lê: a do chamador da chamada em curso. */
  readonly central: CentralAgentPolicy
  close(): Promise<void>
}

interface Entry {
  caller: GateCaller
  session: AgentSession
  until: number
}

export function createOAuthGate(resource: AgentOAuthResource, options: { log?: (line: string) => void; now?: () => number } = {}): OAuthGate {
  const log = options.log ?? (() => {})
  const now = options.now ?? Date.now
  const callers = new Map<string, Entry>()
  const pending = new Map<string, Promise<Entry>>()
  const current = new AsyncLocalStorage<GateCaller>()

  const drop = (key: string) => {
    const entry = callers.get(key)
    if (!entry) return
    callers.delete(key)
    // Fecha em segundo plano: manda a trilha que ficou na fila da sessão.
    void entry.session.close().catch(() => undefined)
  }

  async function open(token: string, key: string): Promise<Entry> {
    const found = await resource.caller(token)
    const until = Math.min(now() + CALLER_TTL_MS, found.expiresAt ?? Infinity)
    const entry: Entry = { caller: { user: found.user, key, central: centralAgentPolicy(found.session, log, now) }, session: found.session, until }
    if (callers.size >= MAX_CALLERS) drop(callers.keys().next().value!)
    callers.set(key, entry)
    return entry
  }

  return {
    source: resource.source,
    metadata: (url) => ({
      resource: url,
      authorization_servers: resource.authorizationServers,
      scopes_supported: resource.scopes,
      bearer_methods_supported: ['header'],
      resource_name: `VVPost MCP (${resource.source})`
    }),
    async authenticate(authorization) {
      const token = /^Bearer\s+([^\s]+)\s*$/i.exec(authorization ?? '')?.[1]
      if (!token) return { ok: false, status: 401, error: 'invalid_token', description: 'falta o access token do IdP da organização (Authorization: Bearer)' }
      const key = createHash('sha256').update(token).digest('hex')
      const cached = callers.get(key)
      if (cached && cached.until > now()) return { ok: true, caller: cached.caller }
      if (cached) drop(key)
      let opening = pending.get(key)
      if (!opening) {
        opening = open(token, key).finally(() => pending.delete(key))
        pending.set(key, opening)
      }
      try {
        return { ok: true, caller: (await opening).caller }
      } catch (err) {
        const status = (err as { status?: unknown }).status
        // A mensagem vai no cabeçalho e no log: o token nunca, nem se o módulo o citar.
        const description = ((err as Error).message || 'recusado pelo Control Plane').split(token).join('[token]')
        if (status === 401) return { ok: false, status: 401, error: 'invalid_token', description }
        if (status === 403) return { ok: false, status: 403, error: 'insufficient_scope', description }
        log(`OAuth: o Control Plane não conferiu o token (${description}); chamada recusada`)
        return { ok: false, status: 503, error: 'temporarily_unavailable', description: `o Control Plane (${resource.source}) não respondeu: ${description}` }
      }
    },
    run: (caller, fn) => current.run(caller, fn),
    central: {
      // Fora de uma chamada autenticada não há política: o modo mais restrito.
      state: () => current.getStore()?.central.state() ?? { status: 'unavailable', reason: 'chamada sem o token de quem chamou' },
      record: (event) => current.getStore()?.central.record(event),
      syncReviews: (dir) => current.getStore()?.central.syncReviews(dir) ?? Promise.resolve()
    },
    async close() {
      const all = [...callers.values()]
      callers.clear()
      await Promise.all(all.map((e) => e.session.close().catch(() => undefined)))
    }
  }
}

/**
 * O recurso OAuth do módulo Enterprise para a organização que o workspace declara. Lança com o
 * motivo quando não dá: sem o módulo, módulo anterior ao OAuth, ou sem Control Plane com OIDC.
 */
export async function openOAuthResource(
  declared: OrganizationRef | null,
  load: () => Promise<EnterpriseSecretsModule> = loadEnterpriseModule
): Promise<AgentOAuthResource> {
  let mod: EnterpriseSecretsModule
  try {
    mod = await load()
  } catch (err) {
    if (err instanceof EnterpriseModuleMissingError) throw new Error('--oauth precisa do módulo VVPost Enterprise instalado (a autorização é do Control Plane da organização).')
    throw err
  }
  if (declared && mod.organization) mod.organization.use(declared)
  const oauth = mod.controlPlane?.agent?.oauth
  if (!oauth) throw new Error('o módulo VVPost Enterprise instalado é anterior ao MCP por HTTP com OAuth; atualize-o.')
  const resource = await oauth.call(mod.controlPlane!.agent)
  if (!resource) throw new Error('--oauth precisa de uma organização com Control Plane e login OIDC (Entra ID, Okta ou Keycloak): declare-a no workspace (.vvpost/organization.json) ou entre com vvpost login.')
  return resource
}
