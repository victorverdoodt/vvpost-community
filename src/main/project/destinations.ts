import { REQUIRED_SECRET } from '@vvpost/schemas'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { t } from '../i18n'
import { destinationKey, readVaultDestinations, updateVaultDestinations, type Destinations, type SecretsStore } from '@vvpost/core/vault'

/**
 * Para onde a chave de cada conector pode ir. O cofre guarda, junto com o valor de cada segredo, as
 * origens aprovadas para ele (DESTINATIONS_SCOPE em @vvpost/core/vault). Antes de enviar com um segredo
 * do cofre, o MCP (execute_dry_run e `vvpost call`) e o `vvpost run` conferem que toda origem do conector
 * (baseUrl, URL de token ou de login, endpoint com URL absoluta) está na lista: trocar o baseUrl no disco
 * (sed, editor, agente com shell) não leva mais a chave para outro host sem a pessoa aprovar.
 *
 * Aprovam: gravar o primeiro valor do segredo (app ou `vvpost secrets set`), salvar o conector no editor
 * do app, revisar a alteração da IA (app, console ou --approve-review) e `vvpost secrets approve` num
 * terminal. A edição da IA, mesmo a que não pede revisão, nunca aprova destino novo. Um segredo sem nenhum destino aprovado (cofre de antes desta
 * trava) aprova, no primeiro envio, os destinos de agora de todos os conectores que o citam.
 */

/** O que um conector leva do cofre num ambiente e para onde envia. */
export interface ConnectorReach {
  /** Segredos do cofre (com valor) citados pelo conector, pela herança ou pelos endpoints. */
  secrets: string[]
  /** Origens para onde ele manda requisição (ou o texto da URL, quando não vira URL). */
  origins: string[]
}

const TEMPLATE_REF = /\{\{\s*([^{}]+?)\s*\}\}/g
const ABSOLUTE = /^\s*([a-z][a-z0-9+.-]*:|\/\/)/i

function refsIn(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    for (const m of value.matchAll(TEMPLATE_REF)) out.add(m[1]!.replace(/^\$totp:/, '').trim())
  } else if (Array.isArray(value)) {
    for (const item of value) refsIn(item, out)
  } else if (value && typeof value === 'object') {
    for (const [k, item] of Object.entries(value)) {
      refsIn(k, out)
      refsIn(item, out)
    }
  }
}

function originOf(url: string, base?: string): string {
  try {
    return new URL(url, base).origin
  } catch {
    return url.trim()
  }
}

/** Os segredos do cofre e as origens de um conector num ambiente; null se o conector não resolve. */
export function connectorReach(ws: Pick<LoadedWorkspace, 'connectors' | 'environments'>, vault: SecretsStore, connectorId: string, envId: string): ConnectorReach | null {
  const env = ws.environments.get(envId)
  if (!env) return null
  let r
  try {
    r = resolveConnector(connectorId, ws.connectors)
  } catch {
    return null
  }
  const stored = vault[envId] ?? {}
  const plain = new Map<string, string>()
  const fromVault = new Set<string>()
  for (const [name, v] of Object.entries(env.variables)) {
    if (v.isSecret || v.value === REQUIRED_SECRET) {
      if (stored[name] !== undefined && stored[name] !== REQUIRED_SECRET) fromVault.add(name)
    } else plain.set(name, String(v.value))
  }
  const refs = new Set<string>()
  refsIn({ chain: r.chain.map((c) => ws.connectors.get(c)), endpoints: r.endpoints }, refs)
  const secrets = [...refs].filter((name) => fromVault.has(name)).sort()
  if (!secrets.length) return { secrets, origins: [] }

  const fill = (text: string) => text.replace(TEMPLATE_REF, (whole, name: string) => plain.get(name.trim()) ?? whole)
  const base = r.baseUrl === undefined ? undefined : fill(r.baseUrl)
  const origins = new Set<string>()
  if (base !== undefined) origins.add(originOf(base))
  const auth = r.auth?.config
  const authUrl = auth?.type === 'oauth2' ? auth.tokenUrl : auth?.type === 'login' ? auth.request.url : undefined
  if (authUrl !== undefined) origins.add(originOf(fill(authUrl), base))
  for (const e of r.endpoints) {
    const path = fill(e.path)
    if (ABSOLUTE.test(path)) origins.add(originOf(path))
  }
  return { secrets, origins: [...origins].sort() }
}

/** Um segredo que iria para uma origem fora das aprovadas. */
export interface BlockedDestination {
  environmentId: string
  secret: string
  origins: string[]
  approved: string[]
}

/** O que falta aprovar para o conector enviar nesses ambientes, e os segredos que nunca tiveram destino. */
export function checkDestinations(
  ws: Pick<LoadedWorkspace, 'connectors' | 'environments'>,
  vault: SecretsStore,
  destinations: Destinations,
  connectorId: string,
  envIds: readonly string[]
): { blocked: BlockedDestination[]; unbound: { environmentId: string; secret: string }[] } {
  const blocked: BlockedDestination[] = []
  const unbound: { environmentId: string; secret: string }[] = []
  for (const envId of envIds) {
    const reach = envId ? connectorReach(ws, vault, connectorId, envId) : null
    if (!reach) continue
    for (const secret of reach.secrets) {
      const approved = destinations[destinationKey(envId, secret)]
      if (!approved) {
        unbound.push({ environmentId: envId, secret })
        continue
      }
      const outside = reach.origins.filter((o) => !approved.includes(o))
      if (outside.length) blocked.push({ environmentId: envId, secret, origins: outside, approved })
    }
  }
  return { blocked, unbound }
}

/**
 * Aprova os destinos de agora: para cada segredo do cofre citado pelos conectores escolhidos (todos, sem
 * `connectors`) nos ambientes escolhidos (todos, sem `environments`), soma as origens deles às aprovadas.
 * `secrets` limita a esses segredos ("<ambiente>\n<VAR>"). Devolve as chaves que ganharam origem.
 */
export async function approveDestinations(
  ws: Pick<LoadedWorkspace, 'dir' | 'connectors' | 'environments'>,
  scope: { connectors?: readonly string[]; environments?: readonly string[]; secrets?: readonly string[]; onlyUnbound?: boolean } = {}
): Promise<string[]> {
  const { secrets: vault, destinations } = await readVaultDestinations(ws.dir)
  const additions = collect(ws, vault, scope)
  if (scope.onlyUnbound) for (const key of [...additions.keys()]) if (destinations[key]) additions.delete(key)
  const changed = [...additions].filter(([key, origins]) => origins.some((o) => !destinations[key]?.includes(o))).map(([key]) => key)
  if (!changed.length) return []
  await updateVaultDestinations(ws.dir, (d) => {
    for (const key of changed) d[key] = [...new Set([...(d[key] ?? []), ...additions.get(key)!])]
  })
  return changed
}

function collect(
  ws: Pick<LoadedWorkspace, 'connectors' | 'environments'>,
  vault: SecretsStore,
  scope: { connectors?: readonly string[]; environments?: readonly string[]; secrets?: readonly string[] }
): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const only = scope.secrets && new Set(scope.secrets)
  for (const envId of scope.environments ?? [...ws.environments.keys()]) {
    for (const id of scope.connectors ?? [...ws.connectors.keys()]) {
      const reach = connectorReach(ws, vault, id, envId)
      if (!reach?.origins.length) continue
      for (const secret of reach.secrets) {
        const key = destinationKey(envId, secret)
        if (only && !only.has(key)) continue
        out.set(key, [...new Set([...(out.get(key) ?? []), ...reach.origins])])
      }
    }
  }
  return out
}

/**
 * approveDestinations pela pasta, para quem aprova sem o workspace carregado (revisão, gravar segredo).
 * Nunca derruba quem chamou: um cofre que não abre só deixa a aprovação para depois (o envio avisa).
 */
export async function approveDestinationsIn(
  dir: string,
  scope: { connectors?: readonly string[]; environments?: readonly string[]; secrets?: readonly string[]; onlyUnbound?: boolean } = {}
): Promise<string[]> {
  try {
    const { loadWorkspace } = await import('@vvpost/core/connectors/workspace')
    return await approveDestinations(await loadWorkspace(dir), scope)
  } catch {
    return []
  }
}

/**
 * A pessoa gravou o valor destes segredos (app ou `vvpost secrets set`): um segredo que ainda não tinha
 * destino aprovado passa a ir para onde os conectores que o citam apontam agora. Trocar o valor de um
 * segredo que já tem destino não aprova destino novo: assim um baseUrl trocado no disco pouco antes
 * não ganha a chave nova.
 */
export function approveNewSecrets(dir: string, values: readonly { environmentId: string; variable: string }[]): Promise<string[]> {
  if (!values.length) return Promise.resolve([])
  return approveDestinationsIn(dir, { secrets: values.map((v) => destinationKey(v.environmentId, v.variable)), onlyUnbound: true })
}

const list = (items: readonly string[]) => items.join(', ')

/**
 * A trava antes de enviar: null libera, ou o texto do motivo. Segredo sem destino aprovado (cofre de
 * antes da trava) aprova agora os destinos de todos os conectores que o citam e segue.
 */
export async function destinationGate(ws: Pick<LoadedWorkspace, 'dir' | 'connectors' | 'environments'>, connectorId: string, envIds: readonly string[]): Promise<string | null> {
  let read
  try {
    read = await readVaultDestinations(ws.dir)
  } catch {
    // Cofre que não abre: os segredos dele também não entram na requisição.
    return null
  }
  const { blocked, unbound } = checkDestinations(ws, read.secrets, read.destinations, connectorId, envIds)
  if (blocked.length) {
    const b = blocked[0]!
    return t(
      '"{connector}" mandaria {secret} ({env}) para {origins}, fora dos destinos aprovados para esse segredo ({approved}). O destino mudou fora da revisão (arquivo editado no disco?). Se foi a pessoa, ela aprova no app (salvar o conector no Catálogo) ou no terminal: vvpost secrets approve {env} {connector}',
      { connector: connectorId, secret: b.secret, env: b.environmentId, origins: list(b.origins), approved: list(b.approved) }
    )
  }
  if (unbound.length) await approveDestinations(ws, { secrets: unbound.map((u) => destinationKey(u.environmentId, u.secret)) })
  return null
}
