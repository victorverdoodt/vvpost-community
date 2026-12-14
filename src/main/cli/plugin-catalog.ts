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
  workspace?: string
  'from-lock'?: boolean
  file?: string
  login?: boolean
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

function networkText(item: { network: string[]; connectorCredentials: boolean }): string {
  if (!item.network.length) return t('sem rede')
  if (item.network.includes('*')) return t('rede livre')
  return item.network.every((n) => n === 'connector' || n === 'config') ? t('rede só para o conector') : t('rede: {hosts}', { hosts: item.network.join(', ') })
}

function itemLine(item: PluginCatalogItem): string {
  const version = item.latest ?? t('incompatível')
  const state = item.blocked ? ` [${item.blocked}]` : item.revoked ? ` ${t('[revogado: {reason}]', { reason: item.revoked })}` : item.installed ? ` ${t('[instalado {version}]', { version: item.installed })}` : ''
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
    if (p.plugin.requires) lines.push(`${t('Depende de')}: ${Object.entries(p.plugin.requires).map(([id, range]) => `${id} ${range}`).join(', ')}`)
    if (p.plugin.extends?.length) lines.push(`${t('Estende')}: ${p.plugin.extends.join(', ')}`)
    if (p.plugin.extensionPoints?.length) lines.push(`${t('Pontos de extensão')}: ${p.plugin.extensionPoints.map((x) => x.id).join(', ')}`)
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
    if (sub === 'settings') {
      // settings <id> [chave=valor ...]: as configurações do plugin (contributes.settings); chave= tira o valor.
      const [id, ...pairs] = args
      if (!id) throw new Error(`settings: ${t('informe o id do plugin')}`)
      let state = await manager.settingsOf(id)
      if (pairs.length) {
        const change: Record<string, string | boolean | null> = {}
        for (const pair of pairs) {
          const eq = pair.indexOf('=')
          if (eq <= 0) throw new Error(t('settings: use chave=valor ({pair})', { pair }))
          const key = pair.slice(0, eq)
          const raw = pair.slice(eq + 1)
          const field = state.fields.find((f) => f.id === key)
          change[key] = raw === '' ? null : field?.type === 'boolean' ? /^(sim|true|1|yes)$/i.test(raw) : field?.type === 'file' || field?.type === 'folder' ? resolve(io.cwd, raw) : raw
        }
        state = await manager.setSettings(id, change)
      }
      if (json) io.stdout(`${JSON.stringify(state, null, 2)}\n`)
      else if (!state.fields.length) io.stdout(`${t('O plugin {id} não tem configurações.', { id })}\n`)
      else {
        for (const f of state.fields) {
          const v = state.values[f.id]
          io.stdout(`${f.id.padEnd(20)} ${v === undefined ? (f.required ? t('(obrigatória, sem valor)') : t('(sem valor)')) : String(v)}  ${f.title}\n`)
        }
        if (state.missing.length) io.stdout(`\n${t('Faltam: {list}', { list: state.missing.join(', ') })}\n`)
      }
      return state.missing.length ? 1 : 0
    }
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
      else for (const s of sources) io.stdout(`${s.name.padEnd(20)} ${s.enabled ? t('ligada') : t('desligada')}${s.builtin ? ` (${t('vem com o VVPost')})` : ''}${s.locked ? ` [${s.locked}]` : ''}  ${s.url}\n`)
      return 0
    }
    if (sub === 'search' || sub === 'info') {
      const listings = sourceFilter(await manager.browseCatalog(), values.source)
      for (const l of listings) if (l.error) io.stderr(`${t('Fonte {name}: {error}', { name: l.source.name, error: l.error })}\n`)
      const items = listings.flatMap((l) => l.plugins)
      if (sub === 'search') {
        const { searchCatalogItems } = await import('@vvpost/core/plugins/catalog')
        const found = searchCatalogItems(items, args.join(' '))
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
              `${t('Assinatura do autor')}: ${i.signed ? t('fixada no índice') : t('não fixada')}${i.unmaintained ? `\n${t('Sem manutenção.')}` : ''}${i.installed ? `\n${t('Instalado: {version}', { version: i.installed })}${i.installedFromHere ? '' : ` (${t('de outra origem')})`}` : ''}${i.revoked ? `\n${t('Revogado: {reason}', { reason: i.revoked })}` : ''}${i.tested ? `\n${t('Testado com o VVPost {version} (rodada noturna do índice)', { version: i.tested })}` : ''}${i.breaksNext ? `\n${t('Quebra no VVPost {version}: {reason}', { version: i.breaksNext.vvpost, reason: i.breaksNext.reason })}` : ''}\n`
          )
        }
      return 0
    }
    const workspaceDir = resolve(io.cwd, values.workspace ?? io.env['VVPOST_WORKSPACE'] ?? '.')
    if (sub === 'lock') return await lockCommand(io, manager, workspaceDir, json)
    if (values['from-lock']) return await installFromLock(io, manager, workspaceDir, values.yes === true, json)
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
    // install <id>[@versão]... [--file <lista>] [--login]: a lista inteira, com a prévia de todos antes de instalar.
    if (args.length > 1 || values.file || values.login) return await installList(io, manager, args, values, json)
    // install <id>[@versão] [--source <nome>] [--yes]
    const spec = args[0]
    if (!spec) throw new Error(`install: ${t('informe o id do plugin, ou --detect')}`)
    const at = spec.lastIndexOf('@')
    const [id, version] = at > 0 ? [spec.slice(0, at), spec.slice(at + 1)] : [spec, undefined]
    const preview = await previewOf(id, version)
    // Com dependências (requires) que faltam, vai como lista: elas entram antes, da mesma fonte.
    const installedNow = new Map((await manager.catalog()).plugins.map((p) => [p.id, p.version]))
    const { satisfiesVersion } = await import('@vvpost/core/plugins/requirements')
    if (Object.entries(preview.plugin?.requires ?? {}).some(([dep, range]) => !installedNow.has(dep) || !satisfiesVersion(installedNow.get(dep)!, range))) {
      return await installList(io, manager, [spec], values, json)
    }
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

/**
 * `vvpost plugin install a b c [--file <lista>] [--yes] [--login]`: a prévia de todos (o que pedem de rede e quem
 * assinou) e, com --yes e todos prontos, a instalação de cada um; com algum falho, nada é instalado. --login liga o
 * login desta máquina das CLIs de agente que os plugins instalados trazem (kits com clis), para a próxima subida.
 */
async function installList(io: Io, manager: PluginManager, args: string[], values: CatalogValues, json: boolean): Promise<number> {
  const { parsePluginList, previewPluginList, installPluginList, listItemSummary } = await import('../plugin-install-list')
  const { readFile } = await import('node:fs/promises')
  const specs = [...args, ...(values.file ? parsePluginList(await readFile(resolve(io.cwd, values.file), 'utf8')) : [])]
  if (!specs.length) throw new Error(`install: ${t('informe os ids dos plugins, ou --file <lista>')}`)
  const onStep = (id: string, step: PluginCatalogStep) => {
    if (!json) io.stderr(`… ${id}: ${STEP_TEXT[step]()}\n`)
  }
  const options = { ...(values.source && { source: values.source }), onStep }
  let items = await previewPluginList(manager, specs, options)
  const failed = items.some((i) => i.status === 'failed')
  if (values.yes && !failed) items = await installPluginList(manager, items, options)
  const installed = items.filter((i) => i.status === 'installed').map((i) => i.id)
  const ok = items.every((i) => i.status !== 'failed')
  // --login: as CLIs dos plugins da lista (instalados agora ou já antes) usam o login que já têm nesta máquina.
  let login: import('../containers/agents').AgentLoginResult[] = []
  if (values.login && values.yes && ok) {
    const [{ agentLogins }, { containerTools }] = await Promise.all([import('../containers/agents'), import('./plugin-containers')])
    const { setup } = await containerTools({ userData: defaultUserDataDir(io.env), env: io.env, ...io.containers })
    login = await agentLogins({ pages: () => manager.pages(), kitsFor: (id) => manager.kitsFor(id), setup }, { apply: true, only: items.map((i) => i.id) })
  }
  if (json) {
    io.stdout(`${JSON.stringify({ plugins: items.map(listItemSummary), ...(values.login && { login }) }, null, 2)}\n`)
  } else {
    const label: Record<string, string> = { ok: t('já instalado'), ready: t('pronto para instalar'), installed: t('instalado'), failed: t('falhou') }
    for (const i of items) {
      if (i.preview && !values.yes) io.stdout(`\n${previewText(i.preview)}`)
      io.stdout(`${`${i.id}${i.version ? `@${i.version}` : ''}`.padEnd(36)} ${label[i.status]}${i.requiredBy ? ` (${t('dependência de {id}', { id: i.requiredBy })})` : ''}${i.reason ? `: ${i.reason}` : ''}\n`)
    }
    if (failed) io.stdout(`\n${t('Nada foi instalado: corrija a lista (ou tire o que falhou) e rode de novo.')}\n`)
    else if (!values.yes && items.some((i) => i.status === 'ready')) io.stdout(`\n${t('Nada foi instalado. Confira as permissões e rode de novo com --yes.')}\n`)
    if (values.login && !values.yes && ok) io.stdout(`${t('O login das CLIs de agente é ligado depois da instalação, com --yes.')}\n`)
    if (login.length) {
      const { agentLoginText } = await import('../containers/agents')
      const namespaces = new Map((await manager.commands()).map((c) => [c.pluginId, c.namespace]))
      io.stdout(`\n${agentLoginText(login, (id) => namespaces.get(id))}`)
    } else if (values.login && values.yes && ok) io.stdout(`${t('Nenhum plugin da lista traz CLI de agente para uma página com login.')}\n`)
    if (installed.length) io.stdout(`${t('Instalados: {list}', { list: installed.join(', ') })}\n`)
  }
  return ok ? 0 : 1
}

/** `vvpost plugin lock`: grava o vvpost.plugins.lock.json com o que está instalado para os plugins pedidos. */
async function lockCommand(io: Io, manager: PluginManager, dir: string, json: boolean): Promise<number> {
  const r = await import('@vvpost/core/plugins/requirements')
  const required = await r.readPluginRequirements(dir)
  if (!required) throw new Error(t('o workspace não tem {file}: declare os plugins antes de fixar', { file: r.PLUGINS_FILE }))
  const { plugins, problems } = r.lockFromInstalled(required, await manager.catalog())
  if (problems.length) {
    for (const p of problems) io.stderr(`${p}\n`)
    return 1
  }
  const path = await r.writePluginLock(dir, plugins)
  if (json) io.stdout(`${JSON.stringify({ file: path, plugins }, null, 2)}\n`)
  else {
    for (const [id, p] of Object.entries(plugins)) io.stdout(`${`${id}@${p.version}`.padEnd(36)} ${p.origin === 'catalog' ? `[${p.source ?? p.sourceUrl}] ${p.commit?.slice(0, 12) ?? ''}` : p.origin}\n`)
    io.stdout(`${t('Gravado: {file}', { file: path })}\n`)
  }
  return 0
}

/**
 * `vvpost plugin install --from-lock [--yes]`: instala exatamente o que o lock fixa. Cada plugin do catálogo vem da
 * mesma fonte, na versão do lock, e o commit e o hash montados têm de ser os do lock; o que já está igual fica.
 */
async function installFromLock(io: Io, manager: PluginManager, dir: string, yes: boolean, json: boolean): Promise<number> {
  const r = await import('@vvpost/core/plugins/requirements')
  const lock = await r.readPluginLock(dir)
  if (!lock) throw new Error(t('o workspace não tem {file}: rode vvpost plugin lock', { file: r.PLUGINS_LOCK_FILE }))
  const installed = (await manager.catalog()).plugins
  const sources = await manager.catalogSources()
  const report: { id: string; version: string; status: 'ok' | 'installed' | 'would-install' | 'failed'; reason?: string }[] = []
  for (const [id, locked] of Object.entries(lock.plugins)) {
    const have = installed.find((p) => p.id === id)
    const same = have?.version === locked.version && (locked.origin !== 'catalog' || (have.origin?.commit === locked.commit && (!locked.artifactSha256 || !have.origin?.artifactSha256 || have.origin.artifactSha256 === locked.artifactSha256)))
    if (same) {
      report.push({ id, version: locked.version, status: 'ok' })
      continue
    }
    if (locked.origin !== 'catalog') {
      report.push({ id, version: locked.version, status: 'failed', reason: locked.origin === 'official' ? t('o plugin oficial vem com o VVPost: atualize o VVPost para a versão que traz o {version}', { version: locked.version }) : t('veio de {origin}: instale à mão', { origin: locked.origin }) })
      continue
    }
    const source = sources.find((s) => s.url === locked.sourceUrl) ?? sources.find((s) => locked.source && s.name.toLowerCase() === locked.source.toLowerCase())
    if (!source) {
      report.push({ id, version: locked.version, status: 'failed', reason: t('a fonte {source} não está na lista: vvpost plugin sources add {url} --name "{source}"', { source: locked.source ?? '?', url: locked.sourceUrl ?? '<url>' }) })
      continue
    }
    const preview = await manager.previewFromCatalog(source.url, id, locked.version, (step) => {
      if (!json) io.stderr(`… ${id}: ${STEP_TEXT[step]()}\n`)
    })
    const differs =
      (locked.commit && preview.origin.commit && preview.origin.commit !== locked.commit && t('a fonte fixa agora o commit {now}, não o {locked} do lock', { now: preview.origin.commit.slice(0, 12), locked: locked.commit.slice(0, 12) })) ||
      (locked.artifactSha256 && preview.build && preview.build.artifactSha256 !== locked.artifactSha256 && t('o pacote montado tem outro SHA-256 ({now}) que o do lock ({locked})', { now: preview.build.artifactSha256.slice(0, 12), locked: locked.artifactSha256.slice(0, 12) }))
    if (differs || !preview.canInstall) {
      report.push({ id, version: locked.version, status: 'failed', reason: differs || preview.problems.join('; ') })
      continue
    }
    if (!yes) {
      report.push({ id, version: locked.version, status: 'would-install' })
      continue
    }
    await manager.install(preview.id)
    report.push({ id, version: locked.version, status: 'installed' })
  }
  if (json) io.stdout(`${JSON.stringify(report, null, 2)}\n`)
  else {
    const label = { ok: t('já instalado'), installed: t('instalado'), 'would-install': t('a instalar'), failed: t('falhou') }
    for (const x of report) io.stdout(`${`${x.id}@${x.version}`.padEnd(36)} ${label[x.status]}${x.reason ? `: ${x.reason}` : ''}\n`)
    if (!yes && report.some((x) => x.status === 'would-install')) io.stdout(`\n${t('Nada foi instalado. Rode de novo com --yes.')}\n`)
  }
  return report.some((x) => x.status === 'failed') ? 1 : 0
}
