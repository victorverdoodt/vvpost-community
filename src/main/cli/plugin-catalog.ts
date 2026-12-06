import { defaultUserDataDir, pluginLocations } from '@vvpost/core/paths'
import type { PluginManager } from '@vvpost/core/plugins/manager'
import { featureDenial } from '@vvpost/core/policy/features'
import type { PluginCatalogItem, PluginCatalogListing, PluginCatalogStep, PluginInstallPreview } from '@vvpost/core/types'
import type { Io } from './index'
import { t } from '../i18n'
import { readdir } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'

/**
 * `vvpost plugin search|info|install|sources`: o catálogo de plugins no terminal, com as mesmas fontes
 * (userData/plugins.json) e a mesma instalação da aba Extensões e Plugins: monta da fonte, confere o
 * hash do índice e a assinatura. Sem --yes, install só mostra a prévia. `install --detect [pasta]` acha a stack do
 * repositório (os arquivos-marca de cada ecossistema) e instala os extratores oficiais que faltam.
 */

interface CatalogValues {
  json?: string
  source?: string
  name?: string
  yes?: boolean
  detect?: boolean
}

const SKIP_DIRS = new Set(['node_modules', 'bin', 'obj', 'vendor', 'dist', 'build', 'out', 'target', '__pycache__', 'coverage'])

/** Os arquivos do repositório: pelo git (sem os ignorados) ou, fora de um repositório, andando pelas pastas. */
async function repoFiles(root: string): Promise<string[]> {
  const { gitFiles } = await import('@vvpost/core/docs/facts/read')
  const listed = await gitFiles(root)
  if (listed) return listed
  const out: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 8 || out.length >= 50_000) return
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || SKIP_DIRS.has(e.name)) continue
      const p = join(dir, e.name)
      if (e.isDirectory()) await walk(p, depth + 1)
      else out.push(relative(root, p).split(sep).join('/'))
    }
  }
  await walk(root, 0)
  return out
}

const STEP_TEXT: Record<PluginCatalogStep, () => string> = {
  index: () => t('Lendo o índice da fonte'),
  fetch: () => t('Baixando a fonte do repositório do autor'),
  build: () => t('Montando (receita do manifesto)'),
  verify: () => t('Conferindo o hash do índice e a assinatura')
}

function sourceFilter(listings: PluginCatalogListing[], source: string | undefined): PluginCatalogListing[] {
  if (!source) return listings
  const wanted = source.toLowerCase()
  const hit = listings.filter((l) => l.source.name.toLowerCase() === wanted || l.source.url === source)
  if (!hit.length) throw new Error(t('a fonte {name} não está na lista (vvpost plugin sources)', { name: source }))
  return hit
}

function matches(item: PluginCatalogItem, text: string): boolean {
  const hay = [item.id, item.name, item.summary, item.author.name, ...item.categories, ...Object.values(item.contributes).flat()].join(' ').toLowerCase()
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w))
}

function networkText(item: { network: string[]; connectorCredentials: boolean }): string {
  if (!item.network.length) return t('sem rede')
  if (item.network.includes('*')) return t('rede livre')
  return item.network.every((n) => n === 'connector' || n === 'config') ? t('rede só para o conector') : t('rede: {hosts}', { hosts: item.network.join(', ') })
}

function itemLine(item: PluginCatalogItem): string {
  const version = item.latest ?? t('incompatível')
  const state = item.revoked ? ` ${t('[revogado: {reason}]', { reason: item.revoked })}` : item.installed ? ` ${t('[instalado {version}]', { version: item.installed })}` : ''
  return `${`${item.id}@${version}`.padEnd(36)} [${item.source.name}] ${item.summary}${state}\n`
}

function previewText(p: PluginInstallPreview): string {
  const lines: string[] = []
  if (p.plugin) lines.push(`${p.plugin.name} ${p.plugin.id}@${p.plugin.version}${p.replaces ? ` (${t('substitui a {version}', { version: p.replaces })})` : ''}`)
  if (p.origin.source) lines.push(`${t('Fonte')}: ${p.origin.source}`)
  if (p.origin.repository) lines.push(`${t('Repositório')}: ${p.origin.repository} @ ${p.origin.commit?.slice(0, 12)}`)
  if (p.build) lines.push(`${t('Montagem')}: ${p.build.recipe}, SHA-256 ${p.build.artifactSha256.slice(0, 16)}…`)
  if (p.build?.installScripts.length) lines.push(t('Dependências com script de instalação (não rodaram): {list}', { list: p.build.installScripts.join(', ') }))
  const sig = p.signature
  lines.push(
    `${t('Assinatura')}: ${
      sig.status === 'unsigned'
        ? t('sem assinatura')
        : sig.status === 'invalid'
          ? t('inválida')
          : sig.status === 'trusted'
            ? t('confiável ({signer})', { signer: sig.signer ?? sig.fingerprint })
            : t('válida, chave não confiável ({fingerprint})', { fingerprint: sig.fingerprint })
    }`
  )
  if (p.plugin) {
    lines.push(`${t('Permissões')}: ${networkText(p.plugin.permissions)}${p.plugin.permissions.connectorCredentials ? `, ${t('recebe as credenciais do conector')}` : ''}`)
    for (const s of p.plugin.permissions.summary) lines.push(`  - ${s}`)
    if (p.plugin.contributions.length) lines.push(`${t('Contribui')}: ${p.plugin.contributions.map((c) => `${c.kind} ${c.name}`).join(', ')}`)
  }
  for (const c of p.conflicts ?? []) lines.push(`${t('Conflito')}: ${c}`)
  for (const problem of p.problems) lines.push(`${t('Problema')}: ${problem}`)
  return `${lines.join('\n')}\n`
}

export async function pluginCatalogCommand(io: Io, sub: string, args: string[], values: CatalogValues, managerFor?: () => PluginManager): Promise<number> {
  const off = featureDenial('plugins')
  if (off) {
    io.stderr(`vvpost plugin: ${off}\n`)
    return 3
  }
  const { VVPOST_VERSION } = await import('../version')
  const manager = managerFor?.() ?? new (await import('@vvpost/core/plugins/manager')).PluginManager(pluginLocations(io.appDir, defaultUserDataDir(io.env), VVPOST_VERSION))
  const json = values.json === '-'
  try {
    if (sub === 'sources') {
      const [action, url] = args
      if (action === 'add') {
        if (!url) throw new Error(`sources add: ${t('informe a URL do índice')}`)
        await manager.addSource(url, values.name)
      } else if (action === 'remove' || action === 'enable' || action === 'disable') {
        if (!url) throw new Error(`sources ${action}: ${t('informe a URL ou o nome da fonte')}`)
        const source = (await manager.catalogSources()).find((s) => s.url === url || s.name.toLowerCase() === url.toLowerCase())
        if (!source) throw new Error(t('a fonte {name} não está na lista (vvpost plugin sources)', { name: url }))
        if (action === 'remove') {
          if (source.builtin) throw new Error(t('a fonte {name} vem com o VVPost: desligue com "sources disable"', { name: source.name }))
          await manager.removeSource(source.url)
        } else await manager.setSourceEnabled(source.url, action === 'enable')
      } else if (action && action !== 'list') throw new Error(t('subcomando desconhecido "{sub}"', { sub: `sources ${action}` }))
      const sources = await manager.catalogSources()
      if (json) io.stdout(`${JSON.stringify(sources, null, 2)}\n`)
      else for (const s of sources) io.stdout(`${s.name.padEnd(20)} ${s.enabled ? t('ligada') : t('desligada')}${s.builtin ? ` (${t('vem com o VVPost')})` : ''}  ${s.url}\n`)
      return 0
    }
    if (sub === 'search' || sub === 'info') {
      const listings = sourceFilter(await manager.browseCatalog(), values.source)
      for (const l of listings) if (l.error) io.stderr(`${t('Fonte {name}: {error}', { name: l.source.name, error: l.error })}\n`)
      const items = listings.flatMap((l) => l.plugins)
      if (sub === 'search') {
        const found = items.filter((i) => matches(i, args.join(' ')))
        if (json) io.stdout(`${JSON.stringify(found, null, 2)}\n`)
        else if (!found.length) io.stdout(`${t('Nenhum plugin encontrado.')}\n`)
        else for (const i of found) io.stdout(itemLine(i))
        return 0
      }
      const id = args[0]
      if (!id) throw new Error(`info: ${t('informe o id do plugin')}`)
      const found = items.filter((i) => i.id === id)
      if (!found.length) throw new Error(t('nenhuma fonte ligada tem o plugin {id}', { id }))
      if (json) io.stdout(`${JSON.stringify(found, null, 2)}\n`)
      else
        for (const i of found) {
          io.stdout(
            `${i.name} (${i.id}) [${i.source.name}]\n${i.summary}\n` +
              `${t('Autor')}: ${i.author.name}${i.author.github ? ` (@${i.author.github})` : ''}  ${t('Licença')}: ${i.license}\n` +
              `${t('Repositório')}: ${i.repository}\n` +
              `${t('Versões')}: ${i.versions.join(', ')}${i.latest ? `  (${t('instala a {version}', { version: i.latest })})` : `  (${i.incompatible})`}\n` +
              `${t('Permissões')}: ${networkText(i)}${i.connectorCredentials ? `, ${t('recebe as credenciais do conector')}` : ''}\n` +
              `${t('Assinatura do autor')}: ${i.signed ? t('fixada no índice') : t('não fixada')}${i.unmaintained ? `\n${t('Sem manutenção.')}` : ''}${i.installed ? `\n${t('Instalado: {version}', { version: i.installed })}${i.installedFromHere ? '' : ` (${t('de outra origem')})`}` : ''}${i.revoked ? `\n${t('Revogado: {reason}', { reason: i.revoked })}` : ''}\n`
          )
        }
      return 0
    }
    const previewOf = async (id: string, version?: string): Promise<PluginInstallPreview> => {
      const listings = sourceFilter(await manager.browseCatalog(), values.source)
      const offering = listings.filter((l) => l.plugins.some((p) => p.id === id))
      if (!offering.length) throw new Error(t('nenhuma fonte ligada tem o plugin {id}', { id }))
      if (offering.length > 1) throw new Error(t('{id} está em mais de uma fonte ({list}): escolha com --source', { id, list: offering.map((l) => l.source.name).join(', ') }))
      return manager.previewFromCatalog(offering[0]!.source.url, id, version, (step) => {
        if (!json) io.stderr(`… ${STEP_TEXT[step]()}\n`)
      })
    }
    if (values.detect) {
      // install --detect [pasta] [--yes]: os extratores oficiais da stack do repositório que ainda não estão instalados.
      const { suggestExtractors } = await import('@vvpost/core/docs/facts/plugin-extractors')
      const root = resolve(io.cwd, args[0] ?? '.')
      const installed = new Set((await manager.catalog()).plugins.map((p) => p.id))
      const found = suggestExtractors(await repoFiles(root), installed)
      if (!found.length) {
        io.stdout(json ? `${JSON.stringify({ detected: [], installed: [] }, null, 2)}\n` : `${t('Os extratores da stack deste repositório já estão instalados (ou nenhum serve).')}\n`)
        return 0
      }
      if (!json) for (const s of found) io.stdout(`${s.id.padEnd(30)} ${s.title} (${t('por {file}', { file: s.because })})\n`)
      const done: string[] = []
      let failed = 0
      for (const s of found) {
        const preview = await previewOf(s.id).catch((err: Error) => err)
        if (preview instanceof Error || !preview.canInstall) {
          failed++
          io.stderr(`${s.id}: ${preview instanceof Error ? preview.message : preview.problems.join('; ')}\n`)
          continue
        }
        if (!values.yes) continue
        await manager.install(preview.id)
        done.push(`${preview.plugin!.id}@${preview.plugin!.version}`)
        if (!json) io.stdout(`${t('Instalado: {plugin}@{version}', { plugin: preview.plugin!.id, version: preview.plugin!.version })}\n`)
      }
      if (json) io.stdout(`${JSON.stringify({ detected: found, installed: done }, null, 2)}\n`)
      else if (!values.yes) io.stdout(`\n${t('Nada foi instalado. Os extratores oficiais leem só os arquivos do repositório, sem rede; rode de novo com --yes.')}\n`)
      return failed ? 1 : 0
    }
    // install <id>[@versão] [--source <nome>] [--yes]
    const spec = args[0]
    if (!spec) throw new Error(`install: ${t('informe o id do plugin, ou --detect')}`)
    const at = spec.lastIndexOf('@')
    const [id, version] = at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, undefined]
    const preview = await previewOf(id, version)
    if (!preview.canInstall || !values.yes) {
      if (json) io.stdout(`${JSON.stringify(preview, null, 2)}\n`)
      else io.stdout(previewText(preview))
      if (!preview.canInstall) return 1
      if (!json) io.stdout(`\n${t('Nada foi instalado. Confira as permissões e rode de novo com --yes.')}\n`)
      return 0
    }
    await manager.install(preview.id)
    io.stdout(json ? `${JSON.stringify({ installed: `${preview.plugin!.id}@${preview.plugin!.version}`, origin: preview.origin }, null, 2)}\n` : `${t('Instalado: {plugin}@{version}', { plugin: preview.plugin!.id, version: preview.plugin!.version })}\n`)
    return 0
  } finally {
    await manager.shutdown()
  }
}
