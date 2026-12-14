import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PluginPageEntry } from '@vvpost/core/plugins/manager'
import { buildPlugin, canonicalPackage, fetchPluginSource } from '@vvpost/core/plugins/source-build'
import type { PluginPageContainers } from '@vvpost/schemas'
import { main, type Io } from '../src/main/cli/index'
import { loginCommand } from '../src/main/cli/plugin-containers'
import { agentLogins } from '../src/main/containers/agents'
import { parseKit } from '../src/main/containers/kits'
import { ContainerSetup } from '../src/main/containers/setup'
import { installPlugins } from '../src/main/mcp/plugin-tools'
import type { ToolContext } from '../src/main/mcp/tools'
import { parsePluginList, type PluginListItem } from '../src/main/plugin-install-list'

/**
 * Setup da CLI do agente pelo VVPost (pedido do Victor, 14/12): instalar uma lista de plugins de uma vez pelo CLI
 * (vvpost plugin install a b c, --file) e pelo MCP (install_plugins, com a confirmação da pessoa no app), e ligar o
 * login desta máquina das CLIs de agente que os plugins trazem (kits com clis no kit.json).
 */

const OFFICIAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins')
let tmp: string
let userData: string
const previous = { index: process.env['VVPOST_PLUGIN_INDEX_URL'], local: process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] }

beforeEach(() => {
  process.env['VVPOST_PLUGIN_INDEX_URL'] = 'https://espelho.vvpost.test/index.json'
  process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = '1'
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-plist-'))
  userData = mkdtempSync(join(tmpdir(), 'vvpost-plist-ud-'))
})
afterEach(() => {
  for (const [k, v] of [['VVPOST_PLUGIN_INDEX_URL', previous.index], ['VVPOST_PLUGIN_SOURCE_LOCAL', previous.local]] as const) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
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

/** Um plugin no repositório do autor e a entrada do índice com o hash do que ele monta. */
async function plugin(id: string) {
  const manifest = { id, name: id, version: '1.0.0', main: 'index.js', apiVersion: 1, permissions: { network: ['connector'] }, contributes: { adapters: [{ protocol: id.split('-')[1], title: id }] } }
  const author = repo(id, { 'vvpost-plugin.json': manifest, 'index.js': 'module.exports = { adapters: {} }' })
  const src = await fetchPluginSource({ repository: author.url, commit: author.commit }, join(tmp, `${id}-src`), { allowLocal: true })
  const pkg = await canonicalPackage((await buildPlugin(src, join(tmp, `${id}-out`))).dir)
  return {
    id,
    name: id,
    summary: `O plugin ${id}.`,
    author: { name: 'Acme', github: 'acme' },
    repository: author.url,
    license: 'MIT',
    categories: ['protocolo'],
    versions: [{ version: '1.0.0', commit: author.commit, apiVersion: 1, artifactSha256: pkg.sha256, permissions: { network: ['connector'] }, contributes: { adapters: [id.split('-')[1]] } }]
  }
}

async function cli() {
  const entries = [await plugin('acme-alfa'), await plugin('acme-beta')]
  const files: Record<string, unknown> = { 'revoked.json': { revoked: [] } }
  for (const e of entries) files[`plugins/${e.id}.json`] = e
  const index = repo('index', files)
  const run = async (...args: string[]) => {
    const out: string[] = []
    const err: string[] = []
    const io: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: userData }, cwd: tmp, isTTY: false, appDir: tmp }
    const code = await main(['plugin', ...args], io)
    return { code, out: out.join(''), err: err.join('') }
  }
  expect((await run('sources', 'disable', 'https://espelho.vvpost.test/index.json')).code).toBe(0)
  expect((await run('sources', 'add', index.url, '--name', 'Acme')).code).toBe(0)
  return run
}

// Cada plugin é montado do Git na prévia e de novo na instalação: no Windows do CI, a lista passa dos 30 s padrão.
describe('vvpost plugin install com uma lista', { timeout: 120_000 }, () => {
  it('mostra a prévia de todos, só instala com --yes e, de novo, o que já está fica', async () => {
    const run = await cli()
    const dry = await run('install', 'acme-alfa', 'acme-beta')
    expect(dry.code).toBe(0)
    expect(dry.out).toMatch(/acme-alfa@1\.0\.0\s+pronto para instalar/)
    expect(dry.out).toMatch(/acme-beta@1\.0\.0\s+pronto para instalar/)
    expect(dry.out).toMatch(/Nada foi instalado/)
    const done = await run('install', 'acme-alfa', 'acme-beta', '--yes', '--json', '-')
    expect(done.code).toBe(0)
    expect(JSON.parse(done.out).plugins.map((p: { id: string; status: string }) => `${p.id}:${p.status}`)).toEqual(['acme-alfa:installed', 'acme-beta:installed'])
    expect((await run('search', 'acme')).out).toMatch(/acme-beta@1\.0\.0.*\[instalado 1\.0\.0\]/)
    expect((await run('install', 'acme-alfa', 'acme-beta', '--yes')).out).toMatch(/acme-alfa@1\.0\.0\s+já instalado[\s\S]*acme-beta@1\.0\.0\s+já instalado/)
  })

  it('com um id que nenhuma fonte tem, nada da lista é instalado', async () => {
    const run = await cli()
    const r = await run('install', 'acme-alfa', 'acme-zeta', '--yes')
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/acme-zeta\s+falhou: nenhuma fonte ligada tem o plugin acme-zeta/)
    expect(r.out).toMatch(/Nada foi instalado/)
    expect((await run('search', 'acme')).out).not.toMatch(/instalado/)
  })

  it('--file lê um id por linha (com comentários) ou JSON', async () => {
    const run = await cli()
    write(tmp, 'plugins.txt', '# o setup do agente\nacme-alfa\nacme-beta@1.0.0 # fixo\n')
    const r = await run('install', '--file', 'plugins.txt', '--yes')
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/Instalados: acme-alfa, acme-beta/)
  })
})

describe('lista de plugins', () => {
  it('aceita linhas, array, {plugins: [...]} e {plugins: {id: versão}}', () => {
    expect(parsePluginList('a\n# b\n c, d@1.0.0 \n')).toEqual(['a', 'c', 'd@1.0.0'])
    expect(parsePluginList('["a", "b@2"]')).toEqual(['a', 'b@2'])
    expect(parsePluginList('{"plugins": [{"id": "a", "version": "1.0.0"}, "b"]}')).toEqual(['a@1.0.0', 'b'])
    expect(parsePluginList('{"plugins": {"a": "1.2.0", "b": "*"}}')).toEqual(['a@1.2.0', 'b'])
    expect(() => parsePluginList('{"plugins": 3}')).toThrow(/array de ids/)
  })
})

describe('login das CLIs de agente que os plugins trazem', () => {
  const SPEC: PluginPageContainers = {
    project: 'vvbuilder-local',
    compose: 'setup/compose.yml',
    images: ['ghcr.io/victorverdoodt/vvbuilder-worker:v0.26.0'],
    secrets: ['WORKER_TOKEN'],
    kits: { base: 'ghcr.io/victorverdoodt/vvbuilder-worker:v0.26.0' },
    login: {
      home: 'WORKER_LOGIN_HOME',
      agents: 'WORKER_LOGIN_CLI',
      options: [
        { id: 'claude-code', dir: '.claude', label: 'Claude Code' },
        { id: 'codex', dir: '.codex', label: 'Codex CLI' },
        { id: 'gemini', dir: '.gemini', label: 'Gemini CLI' }
      ]
    }
  }
  const page = { pluginId: 'vvpost-vvbuilder', id: 'console', title: 'VVBuilder', containers: SPEC } as unknown as PluginPageEntry

  /** Um plugin só de kit, como os do vvpost-plugins: kits/cli-<id>/kit.json com clis. */
  function kitPlugin(id: string, cli: string) {
    const root = join(tmp, id)
    write(root, `kits/cli-${cli}/kit.json`, { id: `cli-${cli}`, nome: cli, versao: '1.0.0', clis: { [cli]: { rotulo: cli } } })
    write(root, `kits/cli-${cli}/Dockerfile`, 'FROM base\n')
    return { pluginId: id, pluginName: id, root }
  }

  function setup(found: string[]) {
    const home = join(tmp, 'home')
    const dirs = new Set(found.map((d) => join(home, d)))
    return new ContainerSetup({ stateDir: join(tmp, 'state'), detect: async () => ({ runtime: null, cli: null, installed: [], problem: null }), env: {}, home, exists: async (p) => dirs.has(p) })
  }

  it('o kit.json diz as CLIs do kit pelo id do login', () => {
    expect(parseKit('cli-codex', JSON.stringify({ id: 'cli-codex', clis: { codex: {}, 'Fora Do Padrão': {} } }))).toMatchObject({ clis: ['codex'] })
    expect(parseKit('video', JSON.stringify({ id: 'video' }))).not.toHaveProperty('clis')
  })

  it('liga o login das CLIs que existem nesta máquina, soma ao que já estava e diz o que falta', async () => {
    const s = setup(['.claude', '.gemini'])
    await s.login(SPEC, ['gemini'])
    const kits = [kitPlugin('vvpost-vvbuilder-claude-code', 'claude-code'), kitPlugin('vvpost-vvbuilder-codex', 'codex')]
    const deps = { pages: async () => [page], kitsFor: async () => kits, setup: s }
    const before = await agentLogins(deps)
    expect(before[0]!.clis.map((c) => `${c.id}:${c.login}`)).toEqual(['claude-code:found', 'codex:missing'])
    const [r] = await agentLogins(deps, { apply: true })
    expect(r!.shared).toEqual(['claude-code'])
    expect(r!.clis.map((c) => `${c.id}:${c.login}`)).toEqual(['claude-code:shared', 'codex:missing'])
    expect((await s.status(SPEC)).login?.filter((o) => o.chosen).map((o) => o.id)).toEqual(['claude-code', 'gemini'])
    // De novo, nada muda.
    expect((await agentLogins(deps, { apply: true }))[0]!.shared).toEqual([])
  })

  it('only fica com os kits dos plugins da lista; containers login --agents faz o mesmo pela página', async () => {
    const s = setup(['.claude', '.codex'])
    const kits = [kitPlugin('vvpost-vvbuilder-claude-code', 'claude-code'), kitPlugin('vvpost-vvbuilder-codex', 'codex')]
    const [r] = await agentLogins({ pages: async () => [page], kitsFor: async () => kits, setup: s }, { apply: true, only: ['vvpost-vvbuilder-codex'] })
    expect(r!.shared).toEqual(['codex'])
    const out: string[] = []
    const io = { stdout: (x: string) => void out.push(x), stderr: (x: string) => void out.push(x) }
    const deps = { userData, env: {}, setup: s, detect: async () => ({ runtime: null, cli: null, installed: [], problem: null }), pluginKits: kits }
    expect((await loginCommand(page, { agents: true }, io, deps, false)).code).toBe(0)
    expect(out.join('')).toMatch(/claude-code\s+Claude Code\s+ligado[\s\S]*codex\s+Codex CLI\s+ligado[\s\S]*gemini\s+Gemini CLI\s+sem login/)
    expect((await loginCommand(page, { use: [] }, io, deps, true)).status?.login?.some((o) => o.chosen)).toBe(false)
  })
})

describe('install_plugins no MCP', () => {
  const item = (id: string, status: PluginListItem['status'], reason?: string): PluginListItem => ({ spec: id, id, version: '1.0.0', source: 'Comunidade', status, ...(reason && { reason }) })
  const ctx = (plugins: ToolContext['plugins'], extra: Partial<ToolContext> = {}) => ({ plugins, ...extra }) as unknown as ToolContext

  it('fora do app devolve a prévia e o comando para a pessoa, sem instalar', async () => {
    const asked: string[][] = []
    const plugins = { browse: async () => [], previewList: async (specs: string[]) => (asked.push(specs), [item('vvpost-vvbuilder', 'ok'), item('vvpost-vvbuilder-codex', 'ready')]) }
    const r = (await installPlugins.call({ plugins: ['vvpost-vvbuilder', 'vvpost-vvbuilder-codex'], login: true }, ctx(plugins))) as Record<string, unknown>
    expect(asked).toEqual([['vvpost-vvbuilder', 'vvpost-vvbuilder-codex']])
    expect(r).toMatchObject({ installed: false, command: 'vvpost plugin install vvpost-vvbuilder-codex --login' })
    expect(r['note']).toMatch(/Só a pessoa instala/)
    const failed = (await installPlugins.call({ plugins: ['x'] }, ctx({ browse: async () => [], previewList: async () => [item('x', 'failed', 'nenhuma fonte ligada tem o plugin x')] }))) as Record<string, unknown>
    expect(failed).not.toHaveProperty('command')
  })

  it('no app quem decide é a pessoa, no diálogo; servidor só de leitura recusa', async () => {
    const declined = { browse: async () => [], installList: async () => ({ confirmed: false, items: [item('a', 'ready')] }) }
    expect(await installPlugins.call({ plugins: ['a'] }, ctx(declined))).toMatchObject({ confirmed: false, note: expect.stringMatching(/não confirmou/) })
    const seen: unknown[] = []
    const accepted = { browse: async () => [], installList: async (_s: string[], o: unknown) => (seen.push(o), { confirmed: true, items: [item('a', 'installed')], login: [] }) }
    expect(await installPlugins.call({ plugins: ['a'], login: true, source: 'Acme' }, ctx(accepted))).toMatchObject({ confirmed: true, plugins: [{ id: 'a', status: 'installed' }] })
    expect(seen).toEqual([{ source: 'Acme', login: true }])
    await expect(installPlugins.call({ plugins: ['a'] }, ctx(accepted, { readOnly: true }))).rejects.toMatchObject({ details: { code: 'POLICY_DENIED' } })
    await expect(installPlugins.call({ plugins: [] }, ctx(accepted))).rejects.toMatchObject({ details: { code: 'INVALID_ARGS' } })
  })
})

describe('liberações do agente para instalar plugins (como no Claude Code)', () => {
  it('só desta vez não guarda; nesta conversa vale só para ela; sempre fica no arquivo; voltar a perguntar esquece tudo', async () => {
    const { AgentGrants } = await import('../src/main/mcp/agent-grants')
    const file = join(tmp, 'grants', 'agent-grants.json')
    const grants = new AgentGrants(file)
    expect(await grants.allowed('conversa:a')).toBeNull()
    await grants.grant('once', 'conversa:a')
    expect(await grants.allowed('conversa:a')).toBeNull()
    await grants.grant('conversation', 'conversa:a')
    expect(await grants.allowed('conversa:a')).toBe('conversation')
    expect(await grants.allowed('conversa:b')).toBeNull()
    expect(await grants.allowed(undefined)).toBeNull()
    await grants.grant('always', undefined)
    expect(await new AgentGrants(file).allowed(undefined)).toBe('always')
    expect(await grants.state()).toEqual({ installPlugins: 'always', conversations: 1 })
    await grants.reset()
    expect(await grants.state()).toEqual({ installPlugins: 'ask', conversations: 0 })
    expect(await new AgentGrants(file).allowed('conversa:a')).toBeNull()
  })

  it('a conversa vem da URL da central, do Mcp-Session-Id ou da sessão SSE, e chega à ferramenta pelo contexto', async () => {
    const { conversationKey, currentConversation, inConversation } = await import('../src/main/mcp/conversation')
    expect(conversationKey(new URL('http://x/mcp?profile=orchestrator&conversa=th-1'), { 'mcp-session-id': 's1' })).toBe('conversa:th-1')
    expect(conversationKey(new URL('http://x/mcp'), { 'mcp-session-id': 's1' })).toBe('sessao:s1')
    expect(conversationKey(new URL('http://x/messages?sessionId=abc'), {})).toBe('sse:abc')
    expect(conversationKey(new URL('http://x/mcp?conversa=a%20b'), {})).toBeUndefined()
    expect(await inConversation('conversa:th-1', async () => (await Promise.resolve(), currentConversation()))).toBe('conversa:th-1')
    expect(currentConversation()).toBeUndefined()
  })
})
