import type { ExecutionProfile, ProfilesConfig } from '@vvpost/schemas'
import type { TestFilter } from './filter'
import { t } from '../i18n'

// Perfis de execução (docs/tests.md, Perfis): um nome no projeto para ambientes, seleção de testes,
// concorrência e massa, o mesmo no app, no vvpost run --profile e no MCP. O arquivo é
// .vvpost/profiles.json, versionado; quem lê e grava é o processo main (src/main/profiles.ts).
// Sem Node: o renderer usa este módulo para aplicar e salvar o perfil na tela de Testes.

export const PROFILES_FILE = '.vvpost/profiles.json'

export const PROFILE_ID = /^[a-z0-9][a-z0-9._-]*$/

/** Erro de perfil (não existe, id inválido): uso errado, antes de qualquer requisição. */
export class ProfileError extends Error {}

/** O filtro de testes do perfil (tags, excludeTags, skip e a expressão), ou undefined sem nenhum. */
export function profileTestFilter(profile: ExecutionProfile | undefined): TestFilter | undefined {
  const s = profile?.select
  if (!s) return undefined
  const filter: TestFilter = {
    ...(s.tags?.length && { tags: s.tags }),
    ...(s.excludeTags?.length && { excludeTags: s.excludeTags }),
    ...(s.skip?.length && { skip: s.skip }),
    ...(s.filter?.trim() && { expression: s.filter })
  }
  return Object.keys(filter).length ? filter : undefined
}

/**
 * Junta o filtro do perfil com o da chamada (as opções do CLI, o filter do MCP): as listas somam e
 * as expressões valem as duas (`(perfil) & (chamada)`).
 */
export function mergeTestFilters(base: TestFilter | undefined, extra: TestFilter | undefined): TestFilter | undefined {
  if (!base) return extra
  if (!extra) return base
  const join = (a?: readonly string[], b?: readonly string[]) => {
    const all = [...new Set([...(a ?? []), ...(b ?? [])])]
    return all.length ? all : undefined
  }
  const tags = join(base.tags, extra.tags)
  const excludeTags = join(base.excludeTags, extra.excludeTags)
  const skip = join(base.skip, extra.skip)
  const a = base.expression?.trim()
  const b = extra.expression?.trim()
  const expression = a && b ? `(${a}) & (${b})` : a || b
  return { ...(tags && { tags }), ...(excludeTags && { excludeTags }), ...(skip && { skip }), ...(expression && { expression }) }
}

/** O perfil pelo id; sem ele, um erro com os ids que existem. */
export function findProfile(config: ProfilesConfig | null, id: string): ExecutionProfile {
  const found = config?.profiles.find((p) => p.id === id)
  if (found) return found
  const ids = config?.profiles.map((p) => p.id) ?? []
  throw new ProfileError(
    ids.length
      ? t('perfil "{id}" não existe em {file} ({available})', { id, file: PROFILES_FILE, available: ids.join(', ') })
      : t('perfil "{id}" não existe: o projeto não tem {file}', { id, file: PROFILES_FILE })
  )
}

/** Troca o perfil de mesmo id ou o põe no fim, sem mudar a ordem dos outros. */
export function upsertProfile(config: ProfilesConfig | null, profile: ExecutionProfile): ProfilesConfig {
  if (!PROFILE_ID.test(profile.id)) throw new ProfileError(t('id de perfil inválido "{id}": use letras minúsculas, números, ".", "-" e "_"', { id: profile.id }))
  const profiles = [...(config?.profiles ?? [])]
  const at = profiles.findIndex((p) => p.id === profile.id)
  if (at >= 0) profiles[at] = profile
  else profiles.push(profile)
  return { ...config, profiles }
}

/** Tira o perfil; erro se ele não existe. */
export function deleteProfile(config: ProfilesConfig | null, id: string): ProfilesConfig {
  findProfile(config, id)
  return { ...config!, profiles: config!.profiles.filter((p) => p.id !== id) }
}

/** Um id livre a partir do nome: "Smoke em HML" vira "smoke-em-hml" (e "smoke-em-hml-2" se já existe). */
export function profileIdFromName(name: string, taken: Iterable<string>): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^[^a-z0-9]+|-+$/g, '')
      .slice(0, 56) || 'perfil'
  const used = new Set(taken)
  if (!used.has(base)) return base
  let n = 2
  while (used.has(`${base}-${n}`)) n++
  return `${base}-${n}`
}
