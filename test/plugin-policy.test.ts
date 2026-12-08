import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PluginManager } from '@vvpost/core/plugins/manager'
import type { Fetcher } from '@vvpost/core/plugins/registry'
import { buildPlugin, canonicalPackage, fetchPluginSource } from '@vvpost/core/plugins/source-build'
import { networkLevel, pluginPolicyDenial, setPluginObserver, setPluginPolicy, type PluginEvent, type PluginPolicy } from '@vvpost/core/policy/plugins'

/**
 * Política de plugins do Enterprise (pontos de extensão no core): fontes impostas e travadas, Comunidade e fontes da
 * pessoa desligadas, permitidos e proibidos, teto de rede e de credenciais, o plugin instalado que passa a ser
 * proibido e a trilha das instalações.
 */

const COMMUNITY_INDEX_URL = 'https://espelho.vvpost.test/index.json'
const OFFICIAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins')
const SOURCE = 'política da organização (cp.acme.test)'

let tmp: string
let userData: string
let manager: PluginManager
const fetcher: Fetcher = async (url) => {
  throw new Error(`404 ${url}`)
}

const previousIndexUrl = process.env['VVPOST_PLUGIN_INDEX_URL']
beforeEach(() => {
  process.env['VVPOST_PLUGIN_INDEX_URL'] = COMMUNITY_INDEX_URL
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-ppol-'))
  userData = mkdtempSync(join(tmpdir(), 'vvpost-ppol-ud-'))
  manager = new PluginManager({ officialDir: OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), graceMs: 200, fetcher, allowLocalSources: true, appVersion: '1.4.0' })
})
afterEach(async () => {
  setPluginPolicy(null)
  setPluginObserver(null)
  if (previousIndexUrl === undefined) delete process.env['VVPOST_PLUGIN_INDEX_URL']
  else process.env['VVPOST_PLUGIN_INDEX_URL'] = previousIndexUrl
  await manager.shutdown()
  rmSync(tmp, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
})

const policy = (p: Omit<PluginPolicy, 'source'>) => setPluginPolicy(() => ({ ...p, source: SOURCE }))

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()

function repo(name: string, files: Record<string, unknown>): { url: string; commit: string } {
  const dir = join(tmp, name)
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  for (const [file, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'commit')
  return { url: pathToFileURL(dir).href, commit: git(dir, 'rev-parse', 'HEAD') }
}

/** Um plugin do autor e um índice Git com ele, como uma fonte privada. */
async function indexWith(id: string, network: string[]): Promise<string> {
  const manifest = { id, name: id, version: '1.0.0', main: 'index.js', apiVersion: 1, permissions: { network }, contributes: { adapters: [{ protocol: id, title: id }] } }
  const author = repo(`author-${id}`, { 'vvpost-plugin.json': manifest, 'index.js': 'module.exports = { adapters: {} }' })
  const src = await fetchPluginSource({ repository: author.url, commit: author.commit }, join(tmp, `src-${id}`), { allowLocal: true })
  const pkg = await canonicalPackage((await buildPlugin(src, join(tmp, `out-${id}`))).dir)
  const entry = {
    id,
    name: id,
    summary: `Plugin ${id}.`,
    author: { name: 'Acme' },
    repository: author.url,
    license: 'MIT',
    versions: [{ version: '1.0.0', commit: author.commit, apiVersion: 1, artifactSha256: pkg.sha256, permissions: { network }, contributes: { adapters: [id] } }]
  }
  return repo(`index-${id}`, { [`plugins/${id}.json`]: entry, 'revoked.json': { revoked: [] } }).url
}

describe('regras da política', () => {
  const subject = { id: 'acme-kafka', publicKey: 'K', origin: { name: 'Acme', url: 'https://acme.test/index.json' }, network: ['connector'], connectorCredentials: false }

  it('proibidos vencem os permitidos; permitidos por id, chave ou fonte', () => {
    expect(pluginPolicyDenial(subject)).toBeNull()
    policy({ allow: ['source:acme'] })
    expect(pluginPolicyDenial(subject)).toBeNull()
    expect(pluginPolicyDenial({ ...subject, origin: { name: 'Comunidade' } })).toMatch(/não está entre os plugins permitidos pela política da organização/)
    policy({ allow: ['key:K'], deny: ['acme-kafka'] })
    expect(pluginPolicyDenial(subject)).toMatch(/acme-kafka é proibido/)
    policy({ deny: ['key:K'] })
    expect(pluginPolicyDenial(subject)).toMatch(/é proibido/)
    expect(pluginPolicyDenial({ ...subject, publicKey: 'outra' })).toBeNull()
  })

  it('teto de rede, credenciais do conector e instalação fora das fontes', () => {
    expect([[], ['connector', 'config'], ['api.acme.dev'], ['*']].map(networkLevel)).toEqual(['none', 'connector', 'hosts', 'any'])
    policy({ maxNetwork: 'connector', connectorCredentials: false, allowLocalInstall: false })
    expect(pluginPolicyDenial(subject)).toBeNull()
    expect(pluginPolicyDenial({ ...subject, network: ['*'] })).toMatch(/pede rede livre, e a política da organização \(cp\.acme\.test\) permite no máximo rede só para o conector/)
    expect(pluginPolicyDenial({ ...subject, connectorCredentials: true })).toMatch(/recebe as credenciais do conector/)
    expect(pluginPolicyDenial({ ...subject, origin: undefined })).toMatch(/só deixa instalar plugins pelas fontes de índice/)
  })
})

describe('fontes com a política', () => {
  it('a fonte da organização entra travada; Comunidade e fontes da pessoa desligam com o motivo', async () => {
    const mine = await indexWith('acme-mine', [])
    await manager.addSource(mine, 'Minha')
    policy({ sources: [{ name: 'Acme', url: 'https://acme.test/index.json' }], allowCommunity: false, allowOtherSources: false })
    const sources = await manager.catalogSources()
    expect(sources.map((s) => [s.name, s.enabled, !!s.locked])).toEqual([
      ['Comunidade', false, true],
      ['Acme', true, true],
      ['Minha', false, true]
    ])
    expect(sources[0]!.locked).toMatch(/Comunidade foi desligada pela política da organização/)
    await expect(manager.setSourceEnabled(COMMUNITY_INDEX_URL, true)).rejects.toThrow(/desligada pela política/)
    await expect(manager.removeSource('https://acme.test/index.json')).rejects.toThrow(/fonte da política/)
    await expect(manager.addSource(await indexWith('acme-other', []), 'Outra')).rejects.toThrow(/só permite as fontes da organização/)
  })
})

describe('instalar com a política', () => {
  it('o catálogo mostra o motivo, a prévia não instala e a trilha recebe instalar e remover', async () => {
    const url = await indexWith('acme-free', ['*'])
    await manager.setSourceEnabled(COMMUNITY_INDEX_URL, false)
    await manager.addSource(url, 'Acme')
    const events: PluginEvent[] = []
    setPluginObserver((e) => events.push(e))

    policy({ maxNetwork: 'connector' })
    const listing = (await manager.browseCatalog()).find((l) => l.source.name === 'Acme')!
    expect(listing.plugins[0]!.blocked).toMatch(/pede rede livre/)
    const refused = await manager.previewFromCatalog(url, 'acme-free')
    expect(refused.canInstall).toBe(false)
    expect(refused.problems.join(' ')).toMatch(/pede rede livre/)

    setPluginPolicy(null)
    const preview = await manager.previewFromCatalog(url, 'acme-free')
    expect(preview.problems).toEqual([])
    // A política mudou entre a prévia e a confirmação: a instalação confere de novo.
    policy({ deny: ['acme-free'] })
    await expect(manager.install(preview.id)).rejects.toThrow(/acme-free é proibido/)
    setPluginPolicy(null)
    const again = await manager.previewFromCatalog(url, 'acme-free')
    await manager.install(again.id)
    expect(events).toMatchObject([{ action: 'install', id: 'acme-free', version: '1.0.0', originKind: 'catalog', source: 'Acme' }])
    expect(events[0]!.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(events[0]!.artifactSha256).toMatch(/^[0-9a-f]{64}$/)

    // Instalado e depois proibido: o plugin não sobe, com o motivo.
    policy({ deny: ['source:Acme'] })
    const installed = (await manager.catalog()).plugins.find((p) => p.id === 'acme-free')!
    expect(installed.error).toMatch(/acme-free é proibido/)
    setPluginPolicy(null)
    expect((await manager.catalog()).plugins.find((p) => p.id === 'acme-free')!.error).toBeUndefined()

    await manager.remove('acme-free')
    expect(events.map((e) => e.action)).toEqual(['install', 'remove'])
  })
})
