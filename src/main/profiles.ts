import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { SchemaId, validateProfilesConfig, type ExecutionProfile, type ProfilesConfig } from '@vvpost/schemas'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import { accessCheckScenario } from '@vvpost/core/scenarios/access'
import { plainFlows } from '@vvpost/core/flows/workspace'
import { rowsOfFlow } from '@vvpost/core/flows/dependencies'
import { compileFilter, flowItem, refMatches, scenarioItem, TestFilterError, type TestItem } from '@vvpost/core/scenarios/filter'
import { PROFILES_FILE, ProfileError, profileTestFilter } from '@vvpost/core/scenarios/profiles'
import type { FlowCatalog } from '@vvpost/core/types'
import { planSize, planTests, UsageError } from './cli/run'
import { t } from './i18n'

// Perfis de execução (docs/tests.md, Perfis): ler e gravar .vvpost/profiles.json do projeto e conferir
// um perfil contra o workspace. O app (tela de Testes), o vvpost run --profile e o MCP passam por aqui.

/** Lê .vvpost/profiles.json do projeto; null sem o arquivo, erro com o motivo se ele é inválido. */
export async function loadProfiles(dir: string): Promise<ProfilesConfig | null> {
  let text: string
  try {
    text = await readFile(join(dir, PROFILES_FILE), 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new ProfileError(t('{file}: JSON inválido ({message})', { file: PROFILES_FILE, message: (err as Error).message }))
  }
  const check = validateProfilesConfig(parsed)
  if (!check.ok) {
    throw new ProfileError(t('{file} inválido: {issues}', { file: PROFILES_FILE, issues: check.issues.slice(0, 3).map((i) => `${i.path || '/'} ${i.message}`).join('; ') }))
  }
  return check.value
}

/** Grava os perfis (validados) com o $schema na frente, como os outros arquivos do workspace. */
export async function saveProfiles(dir: string, config: ProfilesConfig): Promise<void> {
  const { $schema: _, ...rest } = config
  const doc = { $schema: SchemaId.Profiles, ...rest }
  const check = validateProfilesConfig(doc)
  if (!check.ok) throw new ProfileError(t('perfil inválido: {issues}', { issues: check.issues.slice(0, 3).map((i) => `${i.path || '/'} ${i.message}`).join('; ') }))
  const path = join(dir, PROFILES_FILE)
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(doc, null, 2)}\n`)
}

/** O caminho da massa do perfil, dentro do projeto; erro se ele aponta para fora. */
export function profileDataPath(dir: string, data: string): string {
  const path = resolve(dir, data)
  const rel = relative(dir, path)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new ProfileError(t('perfil: data "{data}" fica fora do projeto', { data }))
  return path
}

/** As variáveis de `vars` que são secretas em algum ambiente: o perfil vai para o Git e não pode tê-las. */
export function secretProfileVars(ws: LoadedWorkspace, profile: ExecutionProfile): string[] {
  return Object.keys(profile.vars ?? {}).filter((name) => [...ws.environments.values()].some((env) => env.variables[name]?.isSecret))
}

/** Um problema do perfil: `stale` cita o que não existe mais, `empty` não escolhe nada, `invalid` não pode rodar. */
export interface ProfileFinding {
  kind: 'stale' | 'empty' | 'invalid'
  message: string
}

export interface ProfileCheck {
  /** Impedem a execução: ambiente, conector ou fluxo que não existe, variável secreta, massa fora do projeto. */
  errors: string[]
  /** Avisos do validate: tag que não marca nada, --skip de teste removido, perfil que não escolhe nada. */
  warnings: string[]
  /** Os mesmos, com o tipo, para as regras do lint (profile-stale-reference e profile-selects-nothing). */
  findings: ProfileFinding[]
  /** Quantos testes o perfil escolhe em cada ambiente; ausente quando ele não monta um plano. */
  tests?: { scenarios: number; flows: number; excluded: number }
}

/** Confere o perfil contra o workspace, sem rodar nada (vvpost validate, lint, list --profiles, MCP e app). */
export function checkProfile(profile: ExecutionProfile, ws: LoadedWorkspace, catalog: FlowCatalog): ProfileCheck {
  const findings: ProfileFinding[] = []
  const errors: string[] = []
  const warnings: string[] = []
  const error = (kind: ProfileFinding['kind'], message: string) => (errors.push(message), findings.push({ kind, message }))
  const warn = (kind: ProfileFinding['kind'], message: string) => (warnings.push(message), findings.push({ kind, message }))
  const s = profile.select ?? {}
  for (const id of profile.environments ?? []) {
    if (id !== 'all' && !ws.environments.has(id)) error('stale', t('ambiente "{id}" não existe', { id }))
  }
  for (const id of s.connectors ?? []) if (!ws.connectors.has(id)) error('stale', t('conector "{id}" não existe', { id }))
  for (const id of s.flows ?? []) if (!catalog.flows.some((f) => f.flow.id === id)) error('stale', t('fluxo "{id}" não existe', { id }))
  const secret = secretProfileVars(ws, profile)
  if (secret.length) error('invalid', t('vars não aceita variável secreta ({names}): o perfil vai para o Git', { names: secret.join(', ') }))
  for (const name of Object.keys(profile.vars ?? {})) {
    if (!secret.includes(name) && ![...ws.environments.values()].some((env) => name in env.variables)) warn('stale', t('vars: nenhum ambiente declara {name}', { name }))
  }
  if (profile.data) {
    try {
      if (!existsSync(profileDataPath(ws.dir, profile.data))) error('stale', t('data "{data}" não existe no projeto', { data: profile.data }))
    } catch (err) {
      error('invalid', (err as Error).message)
    }
  }
  const filter = profileTestFilter(profile)
  try {
    compileFilter(filter)
  } catch (err) {
    if (!(err instanceof TestFilterError)) throw err
    error('invalid', err.message)
  }
  if (errors.length) return { errors, warnings, findings }

  // O que existe no projeto, para achar tag sem teste e --skip de teste removido.
  const items = allTests(ws, catalog)
  const tagged = new Set(items.flatMap((i) => i.tags.map((x) => x.toLowerCase())))
  for (const tag of [...(s.tags ?? []), ...(s.excludeTags ?? [])]) {
    if (!tag.includes('*') && !tagged.has(tag.toLowerCase())) warn('stale', t('a tag {tag} não marca nenhum teste', { tag }))
  }
  for (const ref of s.skip ?? []) if (!items.some((i) => refMatches(ref, i))) warn('stale', t('skip "{ref}" não casa com nenhum teste (removido?)', { ref }))

  let tests: ProfileCheck['tests']
  try {
    tests = planSize(
      planTests(ws, catalog, {
        connectors: s.connectors ?? [],
        flows: s.flows ?? [],
        scenarios: s.scenarios ?? [],
        environments: profile.environments ?? [],
        ...(filter && { filter })
      })
    )
    if (!tests.scenarios && !tests.flows) warn('empty', t('o perfil não escolhe nenhum teste'))
  } catch (err) {
    if (!(err instanceof UsageError)) throw err
    warn('empty', t('o perfil não escolhe nenhum teste: {message}', { message: err.message }))
  }
  return { errors, warnings, findings, ...(tests && { tests }) }
}

/** Todos os testes do projeto como o filtro os vê: cenários (com o gate de acesso) e linhas de fluxo. */
function allTests(ws: LoadedWorkspace, catalog: FlowCatalog): TestItem[] {
  const out: TestItem[] = []
  for (const id of ws.connectors.keys()) {
    try {
      for (const e of resolveConnector(id, ws.connectors).endpoints) {
        for (const sc of [...(e.scenarios ?? []), accessCheckScenario(e)]) if (sc) out.push(scenarioItem(id, e.id, sc))
      }
    } catch {
      // Conector com herança quebrada: o validate já acusa.
    }
  }
  for (const { flow } of plainFlows(catalog, ws.flowSources)) out.push(...rowsOfFlow(flow).map(flowItem))
  return out
}

/** O perfil como o MCP e a tela de Testes listam: id, nome, ambientes e quantos testes escolhe. */
export function profileSummary(profile: ExecutionProfile, ws: LoadedWorkspace, catalog: FlowCatalog) {
  const check = checkProfile(profile, ws, catalog)
  return {
    id: profile.id,
    name: profile.name,
    ...(profile.environments?.length && { environments: profile.environments }),
    ...(check.tests && { tests: check.tests }),
    ...(check.errors.length && { errors: check.errors }),
    ...(check.warnings.length && { warnings: check.warnings })
  }
}

/**
 * O workspace com as `vars` do perfil nos ambientes que as declaram, numa cópia (o workspace em cache
 * do MCP e do app não muda). Variável secreta é recusada: o perfil vai para o Git.
 */
export function withProfileVars(ws: LoadedWorkspace, profile: ExecutionProfile): LoadedWorkspace {
  const vars = Object.entries(profile.vars ?? {})
  if (!vars.length) return ws
  const secret = secretProfileVars(ws, profile)
  if (secret.length) throw new ProfileError(t('perfil "{id}": vars não aceita variável secreta ({names})', { id: profile.id, names: secret.join(', ') }))
  const environments = new Map(
    [...ws.environments].map(([id, env]) => {
      const variables = { ...env.variables }
      for (const [name, value] of vars) if (variables[name]) variables[name] = { ...variables[name], value }
      return [id, { ...env, variables }]
    })
  )
  return { ...ws, environments }
}
