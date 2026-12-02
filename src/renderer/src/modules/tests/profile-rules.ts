import type { ExecutionProfile } from '@vvpost/schemas'
import type { DataFile } from '@shared/ipc'
import { compileFilter, flowItem, scenarioItem, type CompiledFilter } from '@vvpost/core/scenarios/filter'
import { profileTestFilter } from '@vvpost/core/scenarios/profiles'
import type { FlowRow } from '@vvpost/core/flows/dependencies'

// As regras do perfil na tela de Testes, sem React: o que ele escolhe na matriz (como o vvpost run
// --profile), se a tela mudou o que ele diz e o perfil que "Salvar" grava.

/** O que o perfil escolhe, para filtrar a matriz como o vvpost run --profile escolheria. */
export interface ProfileScope {
  scenario(connectorId: string, endpointId: string, scenario: { id: string; name: string; tags?: string[] }): boolean
  flow(row: FlowRow): boolean
}

export function profileScope(profile: ExecutionProfile | undefined): ProfileScope | null {
  if (!profile) return null
  const s = profile.select ?? {}
  let filter: CompiledFilter | null = null
  try {
    const compiled = compileFilter(profileTestFilter(profile))
    if (compiled.chooses || compiled.removes) filter = compiled
  } catch {
    // Expressão inválida: o aviso do perfil diz o motivo; a matriz mostra tudo.
  }
  const passes = (item: Parameters<CompiledFilter['chosen']>[0]) => !filter || (filter.chosen(item) && !filter.removed(item))
  const onlyFlows = !s.connectors?.length && !!s.flows?.length
  const onlyScenarios = !!s.connectors?.length && !s.flows?.length
  const scenarios = s.scenarios?.length ? new Set(s.scenarios) : null
  return {
    scenario: (connectorId, endpointId, sc) =>
      !onlyFlows &&
      (!s.connectors?.length || s.connectors.includes(connectorId)) &&
      (!scenarios || scenarios.has(endpointId) || scenarios.has(`${endpointId}/${sc.id}`)) &&
      passes(scenarioItem(connectorId, endpointId, sc)),
    flow: (row) => !onlyScenarios && (!s.flows?.length || s.flows.includes(row.flow.id)) && passes(flowItem(row))
  }
}

/** Os ambientes do perfil, com "all" expandido; sem nenhum, a coluna "Sem ambiente". */
export function profileEnvironments(profile: ExecutionProfile, all: readonly string[]): string[] {
  const envs = profile.environments?.includes('all') ? [...all] : (profile.environments ?? [])
  return envs.length ? envs : ['']
}

export interface ScreenState {
  environments: readonly string[]
  allEnvironments: readonly string[]
  tag: string
  concurrency: number
  data: DataFile | null
}

/** A tela mudou o que o perfil diz (ambientes, tag, concorrência ou massa). */
export function profileModified(profile: ExecutionProfile, screen: ScreenState): boolean {
  const expected = profileEnvironments(profile, screen.allEnvironments)
  const envs = new Set(screen.environments)
  if (expected.length !== envs.size || expected.some((e) => !envs.has(e))) return true
  if (screen.tag) return true
  if (profile.concurrency !== undefined && Math.min(profile.concurrency, 16) !== screen.concurrency) return true
  return (screen.data?.path ?? null) !== (profile.data ?? null)
}

/**
 * O perfil com o que está na tela: ambientes, a tag escolhida (somada ao filtro que ele já tem),
 * concorrência e massa (só a que está dentro do projeto). O resto do perfil fica como estava.
 */
export function profileFromScreen(base: ExecutionProfile | undefined, id: string, name: string, screen: ScreenState): ExecutionProfile {
  const envs = screen.environments.filter(Boolean)
  const keepsAll = base?.environments?.includes('all') && envs.length === screen.allEnvironments.length
  const select = { ...(base?.select ?? {}) }
  if (screen.tag) {
    // Sem filtro, a tag vira a lista de tags; com filtro, entra na expressão (vale junto, como na tela).
    if (!select.tags?.length && !select.filter) select.tags = [screen.tag]
    else select.filter = select.filter ? `(${select.filter}) & tag=${screen.tag}` : `tag=${screen.tag}`
  }
  const { environments: _e, select: _s, concurrency: _c, data: _d, ...rest } = base ?? { id, name }
  return {
    ...rest,
    id,
    name,
    ...(envs.length && { environments: keepsAll ? ['all'] : envs }),
    ...(Object.keys(select).length && { select }),
    concurrency: screen.concurrency,
    ...(screen.data?.path && { data: screen.data.path })
  }
}
