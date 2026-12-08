import { readFile, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { validateWorkspacePlugins, validateWorkspacePluginsLock, type WorkspacePluginsLock } from '@vvpost/schemas'
import type { LoadedWorkspace } from '../connectors/workspace'
import { projectLayout } from '../projects'
import type { FlowCatalog, PluginCatalog } from '../types'
import { compareVersions } from './registry'
import { t } from '../i18n'

/** Na raiz do workspace (onde fica o Compartilhado): os plugins que os projetos usam, com a versão. */
export const PLUGINS_FILE = 'vvpost.plugins.json'

export interface PluginRequirements {
  /** Caminho relativo à pasta aberta (o workspace ou o projeto), para as mensagens. */
  file: string
  /** id do plugin → versão aceita (1.2.0, ^1.2.0, ~1.2.0, >=1.2.0 ou *). */
  plugins: Record<string, string>
  /** id do plugin → nome da fonte do catálogo de onde ele precisa ter vindo (a forma `{ version, source }`). */
  sources?: Record<string, string>
}

/** Um nó ou protocolo de plugin que o workspace usa, e onde. */
export interface UsedContribution {
  kind: 'node' | 'adapter'
  name: string
  /** Ex.: flows/checkout.flow.vvpost.json, nó Kafka. */
  where: string
}

/**
 * Lê o vvpost.plugins.json da raiz do workspace de `dir`. Sem o arquivo, null: os plugins
 * instalados valem como antes. Arquivo inválido é erro, com o caminho e o motivo.
 */
export async function readPluginRequirements(dir: string): Promise<PluginRequirements | null> {
  const root = projectLayout(dir).root
  const path = join(root, PLUGINS_FILE)
  const file = relative(dir, path).split(sep).join('/')
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error(`${file}: ${(err as Error).message}`)
  }
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (err) {
    throw new Error(t('{file}: JSON inválido ({message})', { file, message: (err as Error).message }))
  }
  const result = validateWorkspacePlugins(doc)
  if (!result.ok) throw new Error(`${file}: ${result.issues.map((i) => `${i.path || '/'}: ${i.message}`).join('; ')}`)
  const plugins: Record<string, string> = {}
  const sources: Record<string, string> = {}
  for (const [id, wanted] of Object.entries(result.value.plugins)) {
    if (typeof wanted === 'string') plugins[id] = wanted
    else {
      plugins[id] = wanted.version
      if (wanted.source) sources[id] = wanted.source
    }
  }
  return { file, plugins, ...(Object.keys(sources).length && { sources }) }
}

/** A versão instalada atende à pedida? Exata, ^ (mesma maior), ~ (mesma menor), >= ou *. */
export function satisfiesVersion(version: string, wanted: string): boolean {
  if (wanted === '*') return true
  const op = /^(\^|~|>=)/.exec(wanted)?.[1] ?? ''
  const base = wanted.slice(op.length)
  if (!op) return compareVersions(version, base) === 0
  if (compareVersions(version, base) < 0) return false
  if (op === '>=') return true
  const [major, minor] = base.split('.')
  const [vMajor, vMinor] = version.split('.')
  // ^0.y.z fica na mesma menor, como no npm: antes do 1.0, a menor quebra.
  if (op === '~' || major === '0') return vMajor === major && vMinor === minor
  return vMajor === major
}

/** Os nós e protocolos de plugin dos fluxos e dos endpoints do workspace. */
export function usedContributions(ws: LoadedWorkspace, flows: FlowCatalog): UsedContribution[] {
  const out: UsedContribution[] = []
  for (const { file, flow } of flows.flows) {
    for (const node of flow.nodes) {
      if (node.type !== 'plugin') continue
      const p = node.plugin
      if (p.node) out.push({ kind: 'node', name: p.node, where: `${file}, ${t('nó {name}', { name: node.name })}` })
      else if (p.adapter) out.push({ kind: 'adapter', name: p.adapter, where: `${file}, ${t('nó {name}', { name: node.name })}` })
    }
  }
  for (const [id, connector] of ws.connectors) {
    if (ws.shared?.has(id)) continue
    for (const e of connector.endpoints ?? []) {
      if (!e.plugin) continue
      const file = ws.flowSources?.get(`${id}/${e.id}`) ?? ws.connectorFiles.get(id) ?? id
      out.push({ kind: 'adapter', name: e.plugin.adapter, where: `${file}, endpoint ${e.id}` })
    }
  }
  return out
}

/**
 * O que impede o workspace de rodar como foi declarado: plugin pedido que falta, está desligado,
 * com erro ou em outra versão, e nó ou protocolo usado que nenhum plugin ligado fornece ou que vem
 * de um plugin fora do vvpost.plugins.json. Sem o arquivo, só o que falta. Uma linha por problema.
 */
export function pluginProblems(required: PluginRequirements | null, catalog: PluginCatalog, used: readonly UsedContribution[]): string[] {
  const problems: string[] = []
  const byId = new Map(catalog.plugins.map((p) => [p.id, p]))
  if (required) {
    for (const [id, wanted] of Object.entries(required.plugins)) {
      const plugin = byId.get(id)
      if (!plugin) problems.push(t('{file} pede o plugin {id} {wanted}, que não está instalado', { file: required.file, id, wanted }))
      else if (!plugin.enabled) problems.push(t('{file} pede o plugin {id} {wanted}, que está desligado', { file: required.file, id, wanted }))
      else if (!satisfiesVersion(plugin.version, wanted)) problems.push(t('{file} pede o plugin {id} {wanted}; o instalado é o {version} ({dir})', { file: required.file, id, wanted, version: plugin.version, dir: plugin.dir }))
      else if (plugin.error) problems.push(t('o plugin {id}, pedido em {file}, não pode rodar: {error}', { id, file: required.file, error: plugin.error }))
      else if (required.sources?.[id] && plugin.origin?.source?.toLowerCase() !== required.sources[id]!.toLowerCase()) {
        const from = plugin.origin?.source ?? (plugin.source === 'official' ? t('o próprio VVPost') : plugin.origin?.kind ?? t('uma pasta'))
        problems.push(t('{file} pede o plugin {id} da fonte {source}; o instalado veio de {from}', { file: required.file, id, source: required.sources[id]!, from }))
      }
    }
  }
  const label = { node: t('o nó'), adapter: t('o protocolo') }
  const reported = new Set<string>()
  for (const u of used) {
    const key = `${u.kind}:${u.name}`
    if (reported.has(key)) continue
    const providers = catalog.plugins.filter((p) => p.contributions.some((c) => c.kind === u.kind && c.name === u.name))
    const usable = providers.find((p) => p.enabled && !p.error)
    if (!usable) {
      reported.add(key)
      const declared = required && Object.keys(required.plugins).find((id) => providers.some((p) => p.id === id))
      // O plugin declarado que falta já tem a linha dele acima.
      if (declared) continue
      const hint = providers.length
        ? ` ${providers[0]!.enabled ? t('(o plugin {id} o fornece, mas está com erro)', { id: providers[0]!.id }) : t('(o plugin {id} o fornece, mas está desligado)', { id: providers[0]!.id })}`
        : ''
      problems.push(t('{where} usa {what} {name}, que nenhum plugin ligado fornece{hint}', { where: u.where, what: label[u.kind], name: u.name, hint }))
      continue
    }
    if (required && !(usable.id in required.plugins)) {
      reported.add(key)
      problems.push(t('{where} usa {x2} {name}, do plugin {id}, que não está em {file}; declare "{id6}": "^{version}"', { where: u.where, x2: label[u.kind], name: u.name, id: usable.id, file: required.file, id6: usable.id, version: usable.version }))
    }
  }
  return problems
}

/** Ao lado do vvpost.plugins.json: o commit e o hash que a equipe testou (vvpost plugin lock). */
export const PLUGINS_LOCK_FILE = 'vvpost.plugins.lock.json'

export type LockedPlugin = WorkspacePluginsLock['plugins'][string]

export interface PluginLock {
  /** Caminho relativo à pasta aberta, para as mensagens. */
  file: string
  plugins: Record<string, LockedPlugin>
}

/** Lê o vvpost.plugins.lock.json da raiz do workspace de `dir`. Sem o arquivo, null. Inválido é erro. */
export async function readPluginLock(dir: string): Promise<PluginLock | null> {
  const path = join(projectLayout(dir).root, PLUGINS_LOCK_FILE)
  const file = relative(dir, path).split(sep).join('/')
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error(`${file}: ${(err as Error).message}`)
  }
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (err) {
    throw new Error(t('{file}: JSON inválido ({message})', { file, message: (err as Error).message }))
  }
  const result = validateWorkspacePluginsLock(doc)
  if (!result.ok) throw new Error(`${file}: ${result.issues.map((i) => `${i.path || '/'}: ${i.message}`).join('; ')}`)
  return { file, plugins: result.value.plugins }
}

/** Grava o lock na raiz do workspace de `dir` (chaves em ordem, para o diff ser estável). */
export async function writePluginLock(dir: string, plugins: Record<string, LockedPlugin>): Promise<string> {
  const path = join(projectLayout(dir).root, PLUGINS_LOCK_FILE)
  const sorted = Object.fromEntries(Object.entries(plugins).sort(([a], [b]) => a.localeCompare(b)))
  await writeFile(path, `${JSON.stringify({ $schema: 'https://vvpost.dev/schemas/v1/workspace-plugins-lock.json', lockVersion: 1, plugins: sorted }, null, 2)}\n`)
  return path
}

/**
 * O lock dos plugins pedidos no vvpost.plugins.json, pelo que está instalado agora. Plugin pedido que falta ou não
 * atende à versão vira problema (o lock não fixa o que a equipe não testou).
 */
export function lockFromInstalled(required: PluginRequirements, catalog: PluginCatalog): { plugins: Record<string, LockedPlugin>; problems: string[] } {
  const plugins: Record<string, LockedPlugin> = {}
  const problems: string[] = []
  for (const [id, wanted] of Object.entries(required.plugins)) {
    const p = catalog.plugins.find((x) => x.id === id)
    if (!p) {
      problems.push(t('{file} pede o plugin {id} {wanted}, que não está instalado', { file: required.file, id, wanted }))
      continue
    }
    if (!satisfiesVersion(p.version, wanted)) {
      problems.push(t('{file} pede o plugin {id} {wanted}; o instalado é o {version} ({dir})', { file: required.file, id, wanted, version: p.version, dir: p.dir }))
      continue
    }
    const o = p.origin
    if (p.source === 'official' || !o) plugins[id] = { version: p.version, origin: p.source === 'official' ? 'official' : 'folder' }
    else
      plugins[id] = {
        version: p.version,
        origin: o.kind,
        ...(o.source && { source: o.source }),
        ...(o.registry && { sourceUrl: o.registry }),
        ...(o.repository && { repository: o.repository }),
        ...(o.commit && { commit: o.commit }),
        ...(o.artifactSha256 && { artifactSha256: o.artifactSha256 })
      }
  }
  return { plugins, problems }
}

/**
 * O instalado que difere do lock (versão, fonte, commit ou hash) e a versão instalada que a fonte revogou (`revoked`:
 * id → motivo, lido da cópia do índice em disco). Uma linha por problema.
 */
export function lockProblems(lock: PluginLock | null, catalog: PluginCatalog, revoked: ReadonlyMap<string, string> = new Map()): string[] {
  const problems: string[] = []
  const fix = t('rode vvpost plugin install --from-lock')
  for (const [id, locked] of Object.entries(lock?.plugins ?? {})) {
    const p = catalog.plugins.find((x) => x.id === id)
    if (!p) {
      problems.push(t('{file} fixa o plugin {id} {version}, que não está instalado ({fix})', { file: lock!.file, id, version: locked.version, fix }))
      continue
    }
    if (p.version !== locked.version) {
      problems.push(t('{file} fixa o plugin {id} {version}; o instalado é o {installed} ({fix})', { file: lock!.file, id, version: locked.version, installed: p.version, fix }))
      continue
    }
    if (locked.origin !== 'catalog') continue
    const o = p.origin
    if (locked.sourceUrl && o?.registry !== locked.sourceUrl) {
      problems.push(t('{file} fixa o plugin {id} da fonte {source}; o instalado veio de outra origem ({fix})', { file: lock!.file, id, source: locked.source ?? locked.sourceUrl, fix }))
    } else if (locked.commit && o?.commit !== locked.commit) {
      problems.push(t('{file} fixa o plugin {id} no commit {commit}; o instalado foi montado de {installed} ({fix})', { file: lock!.file, id, commit: locked.commit.slice(0, 12), installed: o?.commit?.slice(0, 12) ?? '?', fix }))
    } else if (locked.artifactSha256 && o?.artifactSha256 && o.artifactSha256 !== locked.artifactSha256) {
      problems.push(t('{file} fixa o pacote de {id} com o SHA-256 {sha}; o instalado tem outro ({fix})', { file: lock!.file, id, sha: locked.artifactSha256.slice(0, 12), fix }))
    }
  }
  for (const [id, reason] of revoked) {
    const p = catalog.plugins.find((x) => x.id === id)
    if (p) problems.push(t('o plugin {id} {version} foi revogado pela fonte {source}: {reason}', { id, version: p.version, source: p.origin?.source ?? '?', reason }))
  }
  return problems
}
