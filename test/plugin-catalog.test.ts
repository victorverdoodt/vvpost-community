import { execFileSync } from 'node:child_process'
import { sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COMMUNITY_INDEX_KEY, COMMUNITY_INDEX_URL as DEFAULT_COMMUNITY_URL, COMMUNITY_REPOSITORY, checkSourceUrl, isTeamPlugin, pickVersion, sourceKind } from '@vvpost/core/plugins/catalog'
import { PluginManager } from '@vvpost/core/plugins/manager'
import type { Fetcher } from '@vvpost/core/plugins/registry'
import { generateSigningKey, signPluginDir } from '@vvpost/core/plugins/signature'
import { buildPlugin, canonicalPackage, fetchPluginSource } from '@vvpost/core/plugins/source-build'
import type { PluginCatalogStep } from '@vvpost/core/types'
import type { PluginIndexEntry } from '@vvpost/schemas'
import { main, type Io } from '../src/main/cli/index'

/** A Comunidade aponta para um espelho nos testes: a URL padrão exige a chave da curadoria. */
const COMMUNITY_INDEX_URL = 'https://espelho.vvpost.test/index.json'
const OFFICIAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins')

let tmp: string
let userData: string
let manager: PluginManager
let served: Map<string, Buffer>
const fetcher: Fetcher = async (url) => {
  const hit = served.get(url)
  if (!hit) throw new Error(`404 ${url}`)
  return hit
}

const previousIndexUrl = process.env['VVPOST_PLUGIN_INDEX_URL']
beforeEach(() => {
  process.env['VVPOST_PLUGIN_INDEX_URL'] = COMMUNITY_INDEX_URL
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-pcat-'))
  userData = mkdtempSync(join(tmpdir(), 'vvpost-pcat-ud-'))
  served = new Map()
  manager = new PluginManager({ officialDir: OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), graceMs: 200, fetcher, allowLocalSources: true, appVersion: '1.4.0' })
})
afterEach(async () => {
  if (previousIndexUrl === undefined) delete process.env['VVPOST_PLUGIN_INDEX_URL']
  else process.env['VVPOST_PLUGIN_INDEX_URL'] = previousIndexUrl
  await manager.shutdown()
  rmSync(tmp, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
})

function write(root: string, path: string, data: unknown): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()

function repo(name: string, files: Record<string, unknown>): { dir: string; url: string; commit: string } {
  const dir = join(tmp, name)
  mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  for (const [file, data] of Object.entries(files)) write(dir, file, data)
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'commit')
  return { dir, url: pathToFileURL(dir).href, commit: git(dir, 'rev-parse', 'HEAD') }
}

const manifest = {
  id: 'acme-greeter',
  name: 'Acme Greeter',
  version: '1.2.0',
  main: 'index.js',
  apiVersion: 1,
  permissions: { network: ['connector'] },
  contributes: { adapters: [{ protocol: 'acme', title: 'Acme' }] }
}

/** O plugin no repositório do autor, montado uma vez para saber o hash e assinar como o autor faria. */
async function authorPlugin(): Promise<{ url: string; commit: string; sha256: string; publicKey: string; signature: string }> {
  const author = repo('author', { 'vvpost-plugin.json': manifest, 'index.js': 'module.exports = { adapters: {} }' })
  const src = await fetchPluginSource({ repository: author.url, commit: author.commit }, join(tmp, 'ref-src'), { allowLocal: true })
  const built = await buildPlugin(src, join(tmp, 'ref-out'))
  const key = generateSigningKey()
  const sig = await signPluginDir(built.dir, key.privateKeyPem, { id: manifest.id, version: manifest.version })
  const pkg = await canonicalPackage(built.dir)
  return { url: author.url, commit: author.commit, sha256: pkg.sha256, publicKey: key.publicKey, signature: JSON.stringify(sig) }
}

function entry(a: { url: string; commit: string; sha256: string; publicKey?: string }, over: Record<string, unknown> = {}) {
  return {
    id: 'acme-greeter',
    name: 'Acme Greeter',
    summary: 'Cumprimenta pela API Acme.',
    author: { name: 'Acme', github: 'acme' },
    repository: a.url,
    license: 'MIT',
    categories: ['protocolo'] as ['protocolo'],
    ...(a.publicKey && { publicKey: a.publicKey }),
    versions: [{ version: '1.2.0', commit: a.commit, apiVersion: 1, artifactSha256: a.sha256, permissions: { network: ['connector'] }, contributes: { adapters: ['acme'] } }],
    ...over
  }
}

/** Índice privado num repositório Git (plugins/<id>.json, revoked.json, signatures/). */
function gitIndex(entries: unknown[], extra: Record<string, unknown> = {}) {
  const files: Record<string, unknown> = { 'revoked.json': { revoked: [] }, ...extra }
  for (const e of entries) files[`plugins/${(e as { id: string }).id}.json`] = e
  return repo('index', files)
}

/** O index.json publicado da Comunidade, assinado pela curadoria. */
function serveCommunity(plugins: unknown[], signer = generateSigningKey(), url = COMMUNITY_INDEX_URL): void {
  const bytes = Buffer.from(JSON.stringify({ version: 2, name: 'Comunidade', generatedAt: '2026-12-01T00:00:00Z', plugins }))
  const signature = sign(null, Buffer.concat([Buffer.from('vvpost-plugin-index:v1\n'), bytes]), signer.privateKeyPem).toString('base64')
  served.set(url, bytes)
  served.set(new URL('index.sig.json', url).toString(), Buffer.from(JSON.stringify({ version: 1, algorithm: 'ed25519', publicKey: signer.publicKey, signature })))
}

describe('fontes do catálogo', () => {
  it('a Comunidade vem primeiro e só desliga; a fonte acrescentada fica no plugins.json', async () => {
    serveCommunity([])
    const index = gitIndex([])
    let catalog = await manager.catalog()
    expect(catalog.sources).toEqual([{ name: 'Comunidade', url: COMMUNITY_INDEX_URL, builtin: true, enabled: true }])
    catalog = await manager.addSource(index.url, 'Acme')
    expect(catalog.sources.map((s) => s.name)).toEqual(['Comunidade', 'Acme'])
    await expect(manager.addSource(index.url, 'De novo')).rejects.toThrow(/já está na lista/)
    catalog = await manager.setSourceEnabled(COMMUNITY_INDEX_URL, false)
    expect(catalog.sources[0]!.enabled).toBe(false)
    expect(JSON.parse(readFileSync(join(userData, 'plugins.json'), 'utf8'))).toMatchObject({ sources: [{ name: 'Acme', url: index.url }], disabledSources: [COMMUNITY_INDEX_URL] })
    catalog = await manager.removeSource(index.url)
    expect(catalog.sources.map((s) => s.name)).toEqual(['Comunidade'])
  })

  it('recusa fonte que não é https, git@ ou um índice válido', async () => {
    expect(() => checkSourceUrl('http://exemplo.com/index.json', false)).toThrow()
    expect(() => checkSourceUrl('/pasta/local', false)).toThrow(/fonte recusada/)
    expect(sourceKind('https://x.dev/plugins/index.json')).toBe('http')
    expect(sourceKind('https://github.com/acme/indice')).toBe('git')
    const notIndex = repo('vazio', { 'plugins/x.json': { id: 'X maiúsculo' } })
    await expect(manager.addSource(notIndex.url, 'Ruim')).rejects.toThrow(/plugins\/x.json/)
  })

  it('a versão escolhida é a estável mais nova que roda neste VVPost', () => {
    const v = (version: string, over: Record<string, unknown> = {}) => ({ version, commit: 'a'.repeat(40), apiVersion: 1, artifactSha256: 'b'.repeat(64), ...over })
    const e = { ...entry({ url: 'https://x/y', commit: 'a'.repeat(40), sha256: 'b'.repeat(64) }), versions: [v('1.0.0'), v('1.1.0'), v('2.0.0-beta.1'), v('1.3.0', { yanked: true }), v('1.2.0', { vvpost: '>=2.0.0' })] } as unknown as PluginIndexEntry
    expect(pickVersion(e, '1.4.0').version?.version).toBe('1.1.0')
    expect(pickVersion(e, '2.1.0').version?.version).toBe('1.2.0')
    expect(pickVersion(e, '1.4.0', '1.2.0').reason).toMatch(/pede o VVPost >=2.0.0/)
    expect(pickVersion({ ...e, versions: [v('1.0.0', { apiVersion: 9 })] } as unknown as PluginIndexEntry, '1.4.0').reason).toMatch(/Plugin SDK 9/)
  })
})

describe('instalar pelo catálogo', () => {
  it('monta da fonte, confere hash e assinatura do autor e instala com a fonte na origem', async () => {
    const a = await authorPlugin()
    const index = gitIndex([entry(a)], { 'signatures/acme-greeter/1.2.0.sig.json': a.signature })
    serveCommunity([])
    await manager.addSource(index.url, 'Acme')

    const listings = await manager.browseCatalog()
    expect(listings.map((l) => [l.source.name, l.indexSignature, l.error ?? null])).toEqual([
      ['Comunidade', 'valid', null],
      ['Acme', 'unsigned', null]
    ])
    expect(listings[1]!.plugins[0]).toMatchObject({ id: 'acme-greeter', latest: '1.2.0', source: { name: 'Acme' }, network: ['connector'], contributes: { adapters: ['acme'] }, signed: true })

    const steps: PluginCatalogStep[] = []
    const preview = await manager.previewFromCatalog(index.url, 'acme-greeter', undefined, (s) => steps.push(s))
    expect(preview.problems).toEqual([])
    expect(steps).toEqual(['index', 'fetch', 'build', 'verify'])
    expect(preview.signature.status).toBe('trusted')
    expect(preview.build).toMatchObject({ recipe: 'none', commit: a.commit, artifactSha256: a.sha256 })
    expect(preview.origin).toMatchObject({ kind: 'catalog', source: 'Acme', registry: index.url, repository: a.url, commit: a.commit })

    const catalog = await manager.install(preview.id)
    const installed = catalog.plugins.find((p) => p.id === 'acme-greeter')!
    expect(installed.origin).toMatchObject({ kind: 'catalog', source: 'Acme', commit: a.commit })
    const after = await manager.browseCatalog()
    expect(after[1]!.plugins[0]).toMatchObject({ installed: '1.2.0', installedFromHere: true })
  })

  it('pacote que não bate com o hash do índice não instala', async () => {
    const a = await authorPlugin()
    const index = gitIndex([entry({ ...a, sha256: 'f'.repeat(64) })])
    await manager.setSourceEnabled(COMMUNITY_INDEX_URL, false)
    await manager.addSource(index.url, 'Acme')
    const preview = await manager.previewFromCatalog(index.url, 'acme-greeter')
    expect(preview.canInstall).toBe(false)
    expect(preview.problems[0]).toMatch(/não confere com o hash do índice/)
  })

  it('entrada que fixa a chave do autor exige a assinatura dele', async () => {
    const a = await authorPlugin()
    const index = gitIndex([entry(a)])
    await manager.setSourceEnabled(COMMUNITY_INDEX_URL, false)
    await manager.addSource(index.url, 'Acme')
    const preview = await manager.previewFromCatalog(index.url, 'acme-greeter')
    expect(preview.canInstall).toBe(false)
    expect(preview.problems.join(' ')).toMatch(/fonte Acme exige a assinatura/)
  })

  it('regressão: a Comunidade não atualiza um plugin instalado de outra fonte com o mesmo id', async () => {
    const a = await authorPlugin()
    const { publicKey: _key, ...unsigned } = a
    const index = gitIndex([entry(unsigned)])
    serveCommunity([entry(unsigned)])
    await manager.addSource(index.url, 'Acme')
    await manager.install((await manager.previewFromCatalog(index.url, 'acme-greeter')).id)
    const fromCommunity = await manager.previewFromCatalog(COMMUNITY_INDEX_URL, 'acme-greeter')
    expect(fromCommunity.canInstall).toBe(false)
    expect(fromCommunity.problems.join(' ')).toMatch(/veio de Acme, não desta fonte/)
    const listing = (await manager.browseCatalog()).find((l) => l.source.builtin)!
    expect(listing.plugins[0]).toMatchObject({ installed: '1.2.0', installedFromHere: false })
  })

  it('versão revogada pela fonte não instala e aparece revogada em quem já tem', async () => {
    const a = await authorPlugin()
    const { publicKey: _key, ...unsigned } = a
    const index = gitIndex([entry(unsigned)])
    await manager.setSourceEnabled(COMMUNITY_INDEX_URL, false)
    await manager.addSource(index.url, 'Acme')
    await manager.install((await manager.previewFromCatalog(index.url, 'acme-greeter')).id)
    write(index.dir, 'revoked.json', { revoked: [{ id: 'acme-greeter', version: '1.2.0', reason: 'manda o token para fora' }] })
    git(index.dir, 'commit', '-qam', 'revoga')
    const [listing] = await manager.browseCatalog()
    expect(listing!.plugins[0]!.revoked).toBe('manda o token para fora')
    const preview = await manager.previewFromCatalog(index.url, 'acme-greeter')
    expect(preview.canInstall).toBe(false)
    expect(preview.build?.revoked).toBe('manda o token para fora')
  })

  it('índice publicado com assinatura que não confere vira erro da fonte, sem plugins', async () => {
    serveCommunity([])
    served.set(COMMUNITY_INDEX_URL, Buffer.from(JSON.stringify({ version: 2, name: 'Comunidade', generatedAt: '2026-12-02T00:00:00Z', plugins: [] })))
    const [listing] = await manager.browseCatalog()
    expect(listing!.error).toMatch(/assinatura do índice não confere/)
    expect(listing!.plugins).toEqual([])
  })

  it('o compat.json ao lado do índice publicado vira o selo "testado com"; compat.json estragado é ignorado', async () => {
    const e = entry({ url: 'https://github.com/acme/greeter', commit: 'a'.repeat(40), sha256: 'b'.repeat(64) })
    serveCommunity([e])
    served.set(
      new URL('compat.json', COMMUNITY_INDEX_URL).toString(),
      Buffer.from(JSON.stringify({ compatibility: [{ vvpost: '1.4.0', channel: 'release', checkedAt: '2026-12-08T04:00:00Z', results: { 'acme-greeter@1.2.0': 'ok' } }, { vvpost: '1.5.0-main', channel: 'next', checkedAt: '2026-12-08T04:00:00Z', results: { 'acme-greeter@1.2.0': 'o plugin não carregou' } }] }))
    )
    const item = (await manager.browseCatalog()).find((l) => l.source.builtin)!.plugins[0]!
    expect(item.tested).toBe('1.4.0')
    expect(item.breaksNext).toEqual({ vvpost: '1.5.0-main', reason: 'o plugin não carregou' })
    served.set(new URL('compat.json', COMMUNITY_INDEX_URL).toString(), Buffer.from('{"compatibility": [{"channel": "outro"}]}'))
    const plain = (await manager.browseCatalog()).find((l) => l.source.builtin)!.plugins[0]!
    expect(plain.tested).toBeUndefined()
  })

  it('a Comunidade na URL padrão exige a chave da curadoria fixada no app', async () => {
    delete process.env['VVPOST_PLUGIN_INDEX_URL']
    serveCommunity([], generateSigningKey(), DEFAULT_COMMUNITY_URL)
    const [listing] = await manager.browseCatalog()
    expect(listing!.source.url).toBe(DEFAULT_COMMUNITY_URL)
    expect(listing!.error).toMatch(/assinado por outra chave/)
    served.delete(new URL('index.sig.json', DEFAULT_COMMUNITY_URL).toString())
    expect((await manager.browseCatalog())[0]!.error).toMatch(/não está assinado/)
  })

  it('oficial do catálogo só com o índice fixado, o código em official/<id> e a chave da curadoria', async () => {
    const v = { version: '1.0.0', commit: 'a'.repeat(40), path: 'official/extrator', apiVersion: 1, artifactSha256: 'b'.repeat(64) }
    const team = { id: 'extrator', name: 'Extrator', summary: 'S', author: { name: 'VVPost' }, repository: COMMUNITY_REPOSITORY, license: 'MIT', publicKey: COMMUNITY_INDEX_KEY, versions: [v] } as PluginIndexEntry
    expect(isTeamPlugin(team, 'pinned')).toBe(true)
    expect(isTeamPlugin(team, 'valid')).toBe(false)
    expect(isTeamPlugin({ ...team, publicKey: generateSigningKey().publicKey }, 'pinned')).toBe(false)
    expect(isTeamPlugin({ ...team, repository: 'https://github.com/acme/vvpost-plugins' }, 'pinned')).toBe(false)
    expect(isTeamPlugin({ ...team, versions: [{ ...v, path: 'official/outro' }] }, 'pinned')).toBe(false)
    // Num espelho (assinatura válida, chave não fixada), a mesma entrada não ganha a marca.
    serveCommunity([team])
    const [listing] = await manager.browseCatalog()
    expect(listing!.plugins[0]!.id).toBe('extrator')
    expect(listing!.plugins[0]!.team).toBeUndefined()
  })

  it('fonte desligada ou desconhecida não instala', async () => {
    await manager.setSourceEnabled(COMMUNITY_INDEX_URL, false)
    expect((await manager.previewFromCatalog(COMMUNITY_INDEX_URL, 'x')).problems[0]).toMatch(/está desligada/)
    expect((await manager.previewFromCatalog('https://x.dev/index.json', 'x')).problems[0]).toMatch(/não está na lista/)
  })
})

describe('vvpost plugin search|info|install|sources', () => {
  it('acrescenta a fonte, acha o plugin, mostra a prévia e só instala com --yes', async () => {
    const a = await authorPlugin()
    const index = gitIndex([entry(a)], { 'signatures/acme-greeter/1.2.0.sig.json': a.signature })
    const previous = process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
    process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = '1'
    const run = async (...args: string[]) => {
      const out: string[] = []
      const err: string[] = []
      const io: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: userData }, cwd: tmp, isTTY: false, appDir: tmp }
      const code = await main(['plugin', ...args], io)
      return { code, out: out.join(''), err: err.join('') }
    }
    try {
      expect((await run('sources', 'disable', COMMUNITY_INDEX_URL)).code).toBe(0)
      const added = await run('sources', 'add', index.url, '--name', 'Acme')
      expect(added.out).toMatch(/Acme\s+ligada/)
      const found = await run('search', 'acme')
      expect(found.out).toMatch(/acme-greeter@1\.2\.0\s+\[Acme\] Cumprimenta/)
      expect((await run('info', 'acme-greeter')).out).toMatch(/Permissões: rede só para o conector/)
      const preview = await run('install', 'acme-greeter')
      expect(preview.code).toBe(0)
      expect(preview.err).toMatch(/Baixando a fonte/)
      expect(preview.out).toMatch(/Assinatura: confiável \(fonte Acme\)/)
      expect(preview.out).toMatch(/rode de novo com --yes/)
      expect((await run('install', 'acme-greeter', '--yes')).out).toMatch(/Instalado: acme-greeter@1\.2\.0/)
      expect((await run('search', 'acme')).out).toMatch(/\[instalado 1\.2\.0\]/)
      expect((await run('sources', 'remove', COMMUNITY_INDEX_URL)).err).toMatch(/desligue com/)
    } finally {
      if (previous === undefined) delete process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
      else process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = previous
    }
  })

  it('install --detect acha a stack do repositório e instala só os extratores oficiais que faltam', async () => {
    const goManifest = {
      id: 'vvpost-extractor-go',
      name: 'Extrator Go',
      version: '2.0.0',
      main: 'index.js',
      apiVersion: 1,
      contributes: { extractors: [{ id: 'go', title: 'Go', kinds: ['route'], files: ['**/*.go'], detect: { files: ['go.mod'] } }] }
    }
    const author = repo('author-go', { 'vvpost-plugin.json': goManifest, 'index.js': 'module.exports = { extractors: { go: { extract: () => ({ objects: [] }) } } }' })
    const src = await fetchPluginSource({ repository: author.url, commit: author.commit }, join(tmp, 'go-src'), { allowLocal: true })
    const built = await buildPlugin(src, join(tmp, 'go-out'))
    const pkg = await canonicalPackage(built.dir)
    const goEntry = {
      id: 'vvpost-extractor-go',
      name: 'Extrator Go',
      summary: 'Lê o código Go.',
      author: { name: 'VVPost' },
      repository: author.url,
      license: 'Apache-2.0',
      categories: ['documentacao'],
      versions: [{ version: '2.0.0', commit: author.commit, apiVersion: 1, artifactSha256: pkg.sha256, permissions: { network: [] }, contributes: { extractors: ['go'] } }]
    }
    const index = gitIndex([goEntry])
    const app = repo('app-go', { 'go.mod': 'module x\n', 'main.go': 'package main\n' })
    const previous = process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
    process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = '1'
    const run = async (...args: string[]) => {
      const out: string[] = []
      const err: string[] = []
      const io: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: userData }, cwd: app.dir, isTTY: false, appDir: tmp }
      const code = await main(['plugin', ...args], io)
      return { code, out: out.join(''), err: err.join('') }
    }
    try {
      expect((await run('sources', 'disable', COMMUNITY_INDEX_URL)).code).toBe(0)
      const added = await run('sources', 'add', index.url, '--name', 'Time')
      expect(added.err).toBe('')
      const preview = await run('install', '--detect')
      expect(preview.out).toMatch(/vvpost-extractor-go\s+Go \(por go\.mod\)/)
      expect(preview.out).toMatch(/rode de novo com --yes/)
      expect(preview.out).not.toMatch(/Instalado/)
      const done = await run('install', '--detect', '--yes', '--json', '-')
      expect(done.err).toBe('')
      expect(done.code).toBe(0)
      expect(JSON.parse(done.out).installed).toEqual(['vvpost-extractor-go@2.0.0'])
      expect((await run('install', '--detect')).out).toMatch(/já estão instalados/)
    } finally {
      if (previous === undefined) delete process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
      else process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = previous
    }
  })
})

describe('lock no workspace (vvpost.plugins.lock.json)', () => {
  it('grava o que está instalado, acusa o que difere e instala exatamente o lock', async () => {
    const { lockProblems, pluginProblems, readPluginLock, readPluginRequirements } = await import('@vvpost/core/plugins/requirements')
    const a = await authorPlugin()
    const index = gitIndex([entry(a)], { 'signatures/acme-greeter/1.2.0.sig.json': a.signature })
    const ws = join(tmp, 'ws')
    write(ws, 'vvpost.plugins.json', { plugins: { 'acme-greeter': { version: '^1.2.0', source: 'Acme' } } })
    const previous = process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
    process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = '1'
    const run = async (...args: string[]) => {
      const out: string[] = []
      const err: string[] = []
      const io: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: userData }, cwd: ws, isTTY: false, appDir: tmp }
      const code = await main(['plugin', ...args], io)
      return { code, out: out.join(''), err: err.join('') }
    }
    try {
      expect((await run('lock')).err).toMatch(/acme-greeter \^1\.2\.0, que não está instalado/)
      await manager.setSourceEnabled(COMMUNITY_INDEX_URL, false)
      await manager.addSource(index.url, 'Acme')
      expect((await run('install', 'acme-greeter', '--yes')).code).toBe(0)

      const locked = await run('lock')
      expect(locked.code).toBe(0)
      const file = JSON.parse(readFileSync(join(ws, 'vvpost.plugins.lock.json'), 'utf8'))
      expect(file).toMatchObject({ lockVersion: 1, plugins: { 'acme-greeter': { version: '1.2.0', origin: 'catalog', source: 'Acme', sourceUrl: index.url, repository: a.url, commit: a.commit, artifactSha256: a.sha256 } } })

      const lock = await readPluginLock(ws)
      let catalog = await manager.catalog()
      expect(lockProblems(lock, catalog)).toEqual([])
      expect(pluginProblems(await readPluginRequirements(ws), catalog, [])).toEqual([])

      // Fonte declarada diferente da de onde o plugin veio.
      write(ws, 'vvpost.plugins.json', { plugins: { 'acme-greeter': { version: '^1.2.0', source: 'Outra' } } })
      expect(pluginProblems(await readPluginRequirements(ws), catalog, [])).toEqual([expect.stringMatching(/da fonte Outra; o instalado veio de Acme/)])

      // Sem o plugin: o validate manda instalar pelo lock; o --from-lock mostra, e com --yes instala o mesmo commit.
      catalog = await manager.remove('acme-greeter')
      expect(lockProblems(lock, catalog)).toEqual([expect.stringMatching(/fixa o plugin acme-greeter 1\.2\.0, que não está instalado \(rode vvpost plugin install --from-lock\)/)])
      const dry = await run('install', '--from-lock')
      expect(dry.out).toMatch(/acme-greeter@1\.2\.0\s+a instalar/)
      expect((await manager.catalog()).plugins.some((p) => p.id === 'acme-greeter')).toBe(false)
      const done = await run('install', '--from-lock', '--yes')
      expect(done.code).toBe(0)
      expect(done.out).toMatch(/acme-greeter@1\.2\.0\s+instalado/)
      catalog = await manager.catalog()
      expect(catalog.plugins.find((p) => p.id === 'acme-greeter')!.origin).toMatchObject({ commit: a.commit, artifactSha256: a.sha256 })
      expect(lockProblems(lock, catalog)).toEqual([])
      expect((await run('install', '--from-lock', '--yes')).out).toMatch(/já instalado/)

      // Lock com outro commit: o instalado difere e o --from-lock recusa o que a fonte fixa agora.
      write(ws, 'vvpost.plugins.lock.json', { ...file, plugins: { 'acme-greeter': { ...file.plugins['acme-greeter'], commit: 'c'.repeat(40) } } })
      const other = await readPluginLock(ws)
      expect(lockProblems(other, catalog)[0]).toMatch(/no commit cccccccccccc; o instalado foi montado de/)
      const refused = await run('install', '--from-lock', '--yes')
      expect(refused.code).toBe(1)
      expect(refused.out).toMatch(/a fonte fixa agora o commit/)

      // Revogada pela fonte: o validate lê da cópia do índice em disco, sem rede.
      write(index.dir, 'revoked.json', { revoked: [{ id: 'acme-greeter', version: '1.2.0', reason: 'manda o token para fora' }] })
      git(index.dir, 'commit', '-qam', 'revoga')
      await manager.browseCatalog()
      const revoked = await manager.revokedInstalled()
      expect(revoked.get('acme-greeter')).toBe('manda o token para fora')
      expect(lockProblems(null, catalog, revoked)).toEqual([expect.stringMatching(/acme-greeter 1\.2\.0 foi revogado pela fonte Acme: manda o token para fora/)])
    } finally {
      if (previous === undefined) delete process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
      else process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = previous
    }
  })
})
