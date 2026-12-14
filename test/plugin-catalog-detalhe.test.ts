import { execFileSync } from 'node:child_process'
import { sign } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { absoluteReadmeLinks, rawReadmeUrls, searchCatalogItems } from '@vvpost/core/plugins/catalog'
import { PluginManager } from '@vvpost/core/plugins/manager'
import type { Fetcher } from '@vvpost/core/plugins/registry'
import { generateSigningKey, verifyPluginDir } from '@vvpost/core/plugins/signature'
import type { PluginCatalogItem, PluginCatalogListing } from '@vvpost/core/types'
import { validatePluginIndexEntry } from '@vvpost/schemas'
import { main, type Io } from '../src/main/cli/index'
import { categoriesOf, httpsRepository } from '../src/main/cli/plugin-submit'
import { searchPlugins } from '../src/main/mcp/plugin-tools'
import type { ToolContext } from '../src/main/mcp/tools'

/**
 * Catálogo de plugins, o que faltava da fase 3 e 4: o README no detalhe (do índice ou do GitHub no commit
 * fixado, guardado depois), a busca pelo agente (search_plugins, só lê) e o `vvpost plugin submit`.
 */

const COMMUNITY_INDEX_URL = 'https://espelho.vvpost.test/index.json'
const OFFICIAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins')
const COMMIT = 'c'.repeat(40)

let tmp: string
let userData: string
let manager: PluginManager
let served: Map<string, Buffer>
let asked: string[]
const fetcher: Fetcher = async (url) => {
  asked.push(url)
  const hit = served.get(url)
  if (!hit) throw new Error(`404 ${url}`)
  return hit
}

const previousIndexUrl = process.env['VVPOST_PLUGIN_INDEX_URL']
beforeEach(() => {
  process.env['VVPOST_PLUGIN_INDEX_URL'] = COMMUNITY_INDEX_URL
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-pdet-'))
  userData = mkdtempSync(join(tmpdir(), 'vvpost-pdet-ud-'))
  served = new Map()
  asked = []
  manager = new PluginManager({ officialDir: OFFICIAL, userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), graceMs: 200, fetcher, allowLocalSources: true, appVersion: '1.4.0' })
})
afterEach(async () => {
  if (previousIndexUrl === undefined) delete process.env['VVPOST_PLUGIN_INDEX_URL']
  else process.env['VVPOST_PLUGIN_INDEX_URL'] = previousIndexUrl
  await manager.shutdown()
  rmSync(tmp, { recursive: true, force: true })
  rmSync(userData, { recursive: true, force: true })
})

function entry(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    name: id.split('-').map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' '),
    summary: `Plugin ${id}.`,
    author: { name: 'Acme', github: 'acme' },
    repository: `https://github.com/acme/${id}`,
    license: 'MIT',
    categories: ['protocolo'],
    versions: [{ version: '1.0.0', commit: COMMIT, apiVersion: 1, artifactSha256: 'a'.repeat(64), permissions: { network: ['connector'] }, contributes: { adapters: [id.split('-')[1]] } }],
    ...over
  }
}

function serveCommunity(plugins: unknown[]): void {
  const signer = generateSigningKey()
  const bytes = Buffer.from(JSON.stringify({ version: 2, name: 'Comunidade', generatedAt: '2026-12-01T00:00:00Z', plugins }))
  const signature = sign(null, Buffer.concat([Buffer.from('vvpost-plugin-index:v1\n'), bytes]), signer.privateKeyPem).toString('base64')
  served.set(COMMUNITY_INDEX_URL, bytes)
  served.set(new URL('index.sig.json', COMMUNITY_INDEX_URL).toString(), Buffer.from(JSON.stringify({ version: 1, algorithm: 'ed25519', publicKey: signer.publicKey, signature })))
}

describe('README no detalhe do plugin', () => {
  it('vem do que o índice publica e, depois da primeira vez, do disco, sem rede', async () => {
    serveCommunity([entry('acme-kafka')])
    served.set('https://espelho.vvpost.test/readmes/acme-kafka/1.0.0.md', Buffer.from('# Acme Kafka\n\nVeja o [guia](docs/guia.md) e ![logo](./logo.png).\n'))
    const first = await manager.catalogReadme(COMMUNITY_INDEX_URL, 'acme-kafka')
    expect(first).toMatchObject({ id: 'acme-kafka', version: '1.0.0', commit: COMMIT, from: 'index' })
    // Links e imagens relativos apontam para o repositório no commit fixado.
    expect(first.markdown).toContain(`[guia](https://github.com/acme/acme-kafka/blob/${COMMIT}/docs/guia.md)`)
    expect(first.markdown).toContain(`![logo](https://raw.githubusercontent.com/acme/acme-kafka/${COMMIT}/logo.png)`)
    served.delete('https://espelho.vvpost.test/readmes/acme-kafka/1.0.0.md')
    const again = await manager.catalogReadme(COMMUNITY_INDEX_URL, 'acme-kafka', '1.0.0')
    expect(again).toMatchObject({ from: 'cache', markdown: first.markdown })
  })

  it('sem o do índice, lê o arquivo do GitHub no commit; fora do GitHub, fica o link', async () => {
    serveCommunity([entry('acme-kafka', { versions: [{ ...entry('acme-kafka').versions[0], path: 'plugins/kafka' }] }), entry('acme-mqtt', { repository: 'https://gitlab.com/acme/mqtt' })])
    served.set(`https://raw.githubusercontent.com/acme/acme-kafka/${COMMIT}/plugins/kafka/README.md`, Buffer.from('# Do GitHub\n'))
    expect(await manager.catalogReadme(COMMUNITY_INDEX_URL, 'acme-kafka')).toMatchObject({ from: 'repository', markdown: '# Do GitHub\n' })
    expect(await manager.catalogReadme(COMMUNITY_INDEX_URL, 'acme-mqtt')).toMatchObject({ markdown: null })
    expect(asked.some((u) => u.includes('gitlab'))).toBe(false)
  })

  it('URLs do README: só GitHub, commit completo; links absolutos e âncoras ficam', () => {
    expect(rawReadmeUrls('https://github.com/a/b.git', COMMIT)[0]).toBe(`https://raw.githubusercontent.com/a/b/${COMMIT}/README.md`)
    expect(rawReadmeUrls('https://github.com/a/b', 'main')).toEqual([])
    expect(rawReadmeUrls('git@github.com:a/b.git', COMMIT)).toEqual([])
    const md = '[a](https://x.dev) [b](#uso) [c](/docs/x.md "título") [d](mailto:a@b)'
    expect(absoluteReadmeLinks(md, 'https://github.com/a/b', COMMIT)).toBe(`[a](https://x.dev) [b](#uso) [c](https://github.com/a/b/blob/${COMMIT}/docs/x.md "título") [d](mailto:a@b)`)
  })
})

const item = (id: string, over: Partial<PluginCatalogItem> = {}): PluginCatalogItem => ({
  source: { name: 'Comunidade', url: COMMUNITY_INDEX_URL, builtin: true },
  id,
  name: id,
  summary: `resumo de ${id}`,
  author: { name: 'Acme' },
  repository: `https://github.com/acme/${id}`,
  license: 'MIT',
  categories: [],
  latest: '1.0.0',
  versions: ['1.0.0'],
  network: [],
  connectorCredentials: false,
  contributes: {},
  signed: false,
  ...over
})

describe('busca no catálogo', () => {
  it('todas as palavras casam; id exato e palavra no nome vêm primeiro', () => {
    const items = [item('kafka-tools', { summary: 'utilitários' }), item('acme-mqtt', { summary: 'fala kafka também' }), item('kafka'), item('grpc')]
    expect(searchCatalogItems(items, 'kafka').map((i) => i.id)).toEqual(['kafka', 'kafka-tools', 'acme-mqtt'])
    expect(searchCatalogItems(items, 'kafka mqtt').map((i) => i.id)).toEqual(['acme-mqtt'])
    expect(searchCatalogItems(items, '').map((i) => i.id)).toEqual(['acme-mqtt', 'grpc', 'kafka', 'kafka-tools'])
  })
})

describe('search_plugins no MCP', () => {
  const listing = (name: string, plugins: PluginCatalogItem[], error?: string): PluginCatalogListing => ({
    source: { name, url: `https://${name}.test/index.json`, builtin: name === 'Comunidade', enabled: true },
    indexSignature: 'unsigned',
    ...(error && { error }),
    plugins
  })
  const ctx = (listings: PluginCatalogListing[]) => ({ plugins: { browse: async () => listings } }) as unknown as ToolContext

  it('acha nas fontes ligadas e devolve o comando para a pessoa, sem instalar', async () => {
    const acme = listing('Acme', [item('acme-kafka', { source: { name: 'Acme', url: 'https://Acme.test/index.json', builtin: false }, network: ['connector'], contributes: { adapters: ['kafka'] } })])
    const community = listing('Comunidade', [item('acme-kafka', { contributes: { adapters: ['kafka'] } }), item('grpc', { installed: '1.0.0' })])
    const out = (await searchPlugins.call({ query: 'kafka' }, ctx([community, acme, listing('Quebrada', [], 'git: sem acesso')]))) as {
      plugins: { id: string; source: string; install?: string; network: unknown }[]
      sourceErrors?: string[]
      note: string
    }
    expect(out.plugins.map((p) => [p.id, p.source, p.install])).toEqual([
      ['acme-kafka', 'Comunidade', 'vvpost plugin install acme-kafka --source "Comunidade"'],
      ['acme-kafka', 'Acme', 'vvpost plugin install acme-kafka --source "Acme"']
    ])
    expect(out.plugins[1]!.network).toEqual(['connector'])
    expect(out.sourceErrors).toEqual(['Quebrada: git: sem acesso'])
    expect(out.note).toMatch(/Só a pessoa instala/)
    const installed = (await searchPlugins.call({ query: 'grpc' }, ctx([community]))) as { plugins: { install?: string; installed?: string }[] }
    expect(installed.plugins[0]).toMatchObject({ installed: '1.0.0' })
    expect(installed.plugins[0]!.install).toBeUndefined()
  })

  it('fonte desconhecida é NOT_FOUND; plugins desligados pela política é POLICY_DENIED', async () => {
    await expect(searchPlugins.call({ source: 'Nada' }, ctx([listing('Comunidade', [])]))).rejects.toMatchObject({ details: { code: 'NOT_FOUND' } })
    const previous = process.env['VVPOST_DISABLE_FEATURES']
    process.env['VVPOST_DISABLE_FEATURES'] = 'plugins'
    try {
      await expect(searchPlugins.call({}, ctx([]))).rejects.toMatchObject({ details: { code: 'POLICY_DENIED' } })
    } finally {
      if (previous === undefined) delete process.env['VVPOST_DISABLE_FEATURES']
      else process.env['VVPOST_DISABLE_FEATURES'] = previous
    }
  })
})

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()

describe('vvpost plugin submit', () => {
  const manifest = {
    id: 'acme-greeter',
    name: 'Acme Greeter',
    description: 'Cumprimenta pela API Acme.',
    version: '1.0.0',
    main: 'index.js',
    apiVersion: 1,
    permissions: { network: ['connector'] },
    contributes: { adapters: [{ protocol: 'acme', title: 'Acme' }] }
  }

  function authorRepo(): string {
    const dir = join(tmp, 'author')
    mkdirSync(dir, { recursive: true })
    git(dir, 'init', '-q', '-b', 'main')
    writeFileSync(join(dir, 'vvpost-plugin.json'), JSON.stringify(manifest, null, 2))
    writeFileSync(join(dir, 'index.js'), 'module.exports = { adapters: {} }')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'acme-greeter', license: 'Apache-2.0' }))
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'v1')
    git(dir, 'remote', 'add', 'origin', 'git@github.com:acme/vvpost-plugin-greeter.git')
    return dir
  }

  const run = async (cwd: string, ...args: string[]) => {
    const out: string[] = []
    const err: string[] = []
    const io: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: userData, VVPOST_GH: join(tmp, 'sem-gh') }, cwd, isTTY: false, appDir: tmp }
    const code = await main(['plugin', ...args], io)
    return { code, out: out.join(''), err: err.join('') }
  }

  it('escreve a entrada, o owners e a assinatura no checkout do índice; a versão seguinte vai no fim', async () => {
    const author = authorRepo()
    const key = join(tmp, 'autor.key')
    writeFileSync(key, generateSigningKey().privateKeyPem)
    const index = join(tmp, 'indice')
    mkdirSync(join(index, 'plugins'), { recursive: true })

    const first = await run(author, 'submit', '--key', key, '--github', 'acme', '--index-dir', index, '--json', '-')
    expect(first.err).toMatch(/não está em nenhum branch remoto/)
    expect(first.code).toBe(0)
    const summary = JSON.parse(first.out) as { firstSubmission: boolean; files: string[]; commit: string }
    expect(summary.firstSubmission).toBe(true)
    expect(summary.files.sort()).toEqual(['owners/acme-greeter.json', 'plugins/acme-greeter.json', 'signatures/acme-greeter/1.0.0.sig.json'])
    const written = JSON.parse(readFileSync(join(index, 'plugins', 'acme-greeter.json'), 'utf8'))
    expect(validatePluginIndexEntry(written).ok).toBe(true)
    expect(written).toMatchObject({
      repository: 'https://github.com/acme/vvpost-plugin-greeter',
      license: 'Apache-2.0',
      summary: 'Cumprimenta pela API Acme.',
      author: { github: 'acme' },
      categories: ['protocolo'],
      versions: [{ version: '1.0.0', commit: summary.commit, build: 'none', permissions: { network: ['connector'] }, contributes: { adapters: ['acme'] } }]
    })
    expect(JSON.parse(readFileSync(join(index, 'owners', 'acme-greeter.json'), 'utf8'))).toEqual({ id: 'acme-greeter', maintainers: ['acme'] })

    // A mesma versão de novo: recusada (versões publicadas não mudam).
    expect((await run(author, 'submit', '--key', key, '--github', 'acme', '--index-dir', index)).err).toMatch(/já está no índice/)
    // Outra chave: recusada.
    const other = join(tmp, 'outra.key')
    writeFileSync(other, generateSigningKey().privateKeyPem)
    writeFileSync(join(author, 'vvpost-plugin.json'), JSON.stringify({ ...manifest, version: '1.1.0' }, null, 2))
    git(author, 'commit', '-q', '-am', 'v1.1')
    expect((await run(author, 'submit', '--key', other, '--github', 'acme', '--index-dir', index)).err).toMatch(/a chave não é a que o índice tem/)
    // A versão seguinte com a mesma chave entra no fim, sem mexer no owners.
    const next = await run(author, 'submit', '--key', key, '--github', 'acme', '--index-dir', index)
    expect(next.code).toBe(0)
    expect(next.out).toMatch(/Faça o commit e abra o pull request/)
    const updated = JSON.parse(readFileSync(join(index, 'plugins', 'acme-greeter.json'), 'utf8'))
    expect(updated.versions.map((v: { version: string }) => v.version)).toEqual(['1.0.0', '1.1.0'])
    expect(existsSync(join(index, 'signatures', 'acme-greeter', '1.1.0.sig.json'))).toBe(true)
  })

  it('a assinatura gravada confere com o plugin montado do commit', async () => {
    const author = authorRepo()
    const key = join(tmp, 'autor.key')
    writeFileSync(key, generateSigningKey().privateKeyPem)
    const dry = await run(author, 'submit', '--key', key, '--github', 'acme', '--dry-run', '--json', '-')
    expect(dry.code).toBe(0)
    const { contents } = JSON.parse(dry.out) as { contents: Record<string, string> }
    const out = join(tmp, 'montado')
    expect((await run(author, 'build', '.', '--out', out)).code).toBe(0)
    writeFileSync(join(out, 'vvpost-plugin.sig.json'), contents['signatures/acme-greeter/1.0.0.sig.json']!)
    expect((await verifyPluginDir(out, manifest)).status).toBe('valid')
  })

  it('pede commit, resumo e licença antes de escrever', async () => {
    const author = authorRepo()
    const key = join(tmp, 'autor.key')
    writeFileSync(key, generateSigningKey().privateKeyPem)
    writeFileSync(join(author, 'index.js'), 'module.exports = { adapters: { } }')
    expect((await run(author, 'submit', '--key', key, '--github', 'acme', '--dry-run')).err).toMatch(/faça o commit/)
    git(author, 'commit', '-q', '-am', 'x')
    writeFileSync(join(author, 'package.json'), JSON.stringify({ name: 'acme-greeter' }))
    git(author, 'commit', '-q', '-am', 'sem licença')
    expect((await run(author, 'submit', '--key', key, '--github', 'acme', '--dry-run')).err).toMatch(/falta a licença/)
    expect((await run(author, 'submit', '--key', key, '--github', 'acme', '--dry-run', '--license', 'MIT')).code).toBe(0)
  })

  it('remoto vira https e as categorias saem do que o plugin traz', () => {
    expect(httpsRepository('git@github.com:acme/x.git')).toBe('https://github.com/acme/x')
    expect(httpsRepository('https://token@github.com/acme/x.git')).toBe('https://github.com/acme/x')
    expect(httpsRepository('/caminho/local')).toBeNull()
    expect(categoriesOf({ ...manifest, contributes: { nodes: [{ type: 'a', title: 'A' }], exporters: [{ id: 'pdf', title: 'PDF' }] } } as never)).toEqual(['no', 'documentacao'])
    // A ferramenta abre pontos; o kit estende uma ferramenta ou traz kits para a imagem de outro plugin.
    expect(categoriesOf({ ...manifest, contributes: { extensionPoints: [{ id: 'emuladores', description: 'E' }] } } as never)).toEqual(['ferramenta'])
    expect(categoriesOf({ ...manifest, requires: { re: '*' }, contributes: { extends: { re: { emuladores: {} } }, kits: { plugin: 'vvpost-vvbuilder' } } } as never)).toEqual(['kit'])
  })
})
