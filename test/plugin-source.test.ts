import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { buildPlugin, canonicalPackage, checkLockfile, contributesSummary, fetchPluginSource } from '@vvpost/core/plugins/source-build'
import { generateSigningKey } from '@vvpost/core/plugins/signature'
import { main, type Io } from '../src/main/cli/index'

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-psrc-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))
const previousLocal = process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
afterAll(() => {
  if (previousLocal === undefined) delete process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
  else process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = previousLocal
})

function write(root: string, path: string, data: unknown): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()

const manifest = (over: Record<string, unknown> = {}) => ({
  id: 'acme-greeter',
  name: 'Acme Greeter',
  version: '1.2.0',
  main: 'index.js',
  apiVersion: 1,
  permissions: { network: ['connector'] },
  contributes: { adapters: [{ protocol: 'acme', title: 'Acme' }], nodes: [{ type: 'acme.greet', title: 'Greet' }] },
  ...over
})

/** Um repositório do autor com o plugin em `path` e um commit; devolve o SHA. */
function authorRepo(files: Record<string, unknown>, path = '.'): { repo: string; url: string; commit: string } {
  const repo = join(tmp, 'author')
  mkdirSync(repo, { recursive: true })
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  for (const [file, data] of Object.entries(files)) write(join(repo, path), file, data)
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'plugin')
  return { repo, url: pathToFileURL(repo).href, commit: git(repo, 'rev-parse', 'HEAD') }
}

const pluginFiles = {
  'vvpost-plugin.json': manifest(),
  'index.js': 'module.exports = {}',
  'lib/util.js': 'exports.x = 1',
  '.github/workflows/ci.yml': 'on: push',
  'node_modules/dev-only/index.js': 'lixo'
}

describe('buscar e montar da fonte', () => {
  it('busca o commit fixado, monta sem .git, .github e node_modules, e o hash se repete', async () => {
    const { url, commit, repo } = authorRepo(pluginFiles)
    write(repo, 'index.js', '// commit depois do fixado')
    git(repo, 'commit', '-qam', 'depois')
    const sums: string[] = []
    for (const run of ['a', 'b']) {
      const src = await fetchPluginSource({ repository: url, commit }, join(tmp, `src-${run}`), { allowLocal: true })
      expect(readFileSync(join(src, 'index.js'), 'utf8')).toBe('module.exports = {}')
      expect(existsSync(join(src, '.git'))).toBe(false)
      const built = await buildPlugin(src, join(tmp, `out-${run}`))
      expect(built.recipe).toBe('none')
      const pkg = await canonicalPackage(built.dir)
      expect(pkg.files).toEqual(['index.js', 'lib/util.js', 'vvpost-plugin.json'])
      sums.push(pkg.sha256)
    }
    expect(sums[0]).toBe(sums[1])
  })

  it('regressão: o .gitattributes do repositório e o autocrlf não mudam os bytes (nem o hash)', async () => {
    const { url, commit } = authorRepo({ ...pluginFiles, '.gitattributes': '* text eol=crlf\n', 'lib/util.js': 'exports.x = 1\nexports.y = 2\n' })
    const src = await fetchPluginSource({ repository: url, commit }, join(tmp, 'src'), { allowLocal: true })
    expect(readFileSync(join(src, 'lib', 'util.js'), 'utf8')).toBe('exports.x = 1\nexports.y = 2\n')
  })

  it.skipIf(process.platform === 'win32')('pasta de monorepo: só ela é conferida e sai do Git', async () => {
    const { repo } = authorRepo(pluginFiles, 'plugins/greeter')
    write(repo, 'outro/README.md', 'resto do monorepo')
    symlinkSync('/etc/passwd', join(repo, 'outro', 'link'))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'resto')
    const commit = git(repo, 'rev-parse', 'HEAD')
    const src = await fetchPluginSource({ repository: pathToFileURL(repo).href, commit, path: 'plugins/greeter' }, join(tmp, 'src'), { allowLocal: true })
    expect(existsSync(join(src, 'vvpost-plugin.json'))).toBe(true)
    expect(existsSync(join(tmp, 'src', 'outro'))).toBe(false)
    await expect(fetchPluginSource({ repository: pathToFileURL(repo).href, commit, path: 'plugins/nada' }, join(tmp, 'b'), { allowLocal: true })).rejects.toThrow(/pasta do plugin inválida/)
  })

  it('recusa commit curto, repositório local sem permissão, caminho para fora e commit que não existe', async () => {
    const { url, commit } = authorRepo(pluginFiles)
    await expect(fetchPluginSource({ repository: url, commit: commit.slice(0, 7) }, join(tmp, 'a'), { allowLocal: true })).rejects.toThrow(/40 caracteres/)
    await expect(fetchPluginSource({ repository: url, commit }, join(tmp, 'b'))).rejects.toThrow(/https:\/\/ ou git@/)
    await expect(fetchPluginSource({ repository: '--upload-pack=touch /tmp/x', commit }, join(tmp, 'c'), { allowLocal: true })).rejects.toThrow(/recusado/)
    await expect(fetchPluginSource({ repository: url, commit, path: '../fora' }, join(tmp, 'd'), { allowLocal: true })).rejects.toThrow(/pasta do plugin inválida/)
    await expect(fetchPluginSource({ repository: url, commit: 'f'.repeat(40) }, join(tmp, 'e'), { allowLocal: true })).rejects.toThrow()
  })

  it.skipIf(process.platform === 'win32')('recusa link simbólico e submódulo no repositório', async () => {
    const { repo, url } = authorRepo(pluginFiles)
    symlinkSync('/etc/passwd', join(repo, 'senha'))
    git(repo, 'add', '-A')
    git(repo, 'commit', '-qm', 'link')
    await expect(fetchPluginSource({ repository: url, commit: git(repo, 'rev-parse', 'HEAD') }, join(tmp, 'a'), { allowLocal: true })).rejects.toThrow(/link simbólico/)
    git(repo, 'rm', '-q', 'senha')
    git(repo, 'update-index', '--add', '--cacheinfo', `160000,${'a'.repeat(40)},vendor/sub`)
    git(repo, 'commit', '-qm', 'sub')
    await expect(fetchPluginSource({ repository: url, commit: git(repo, 'rev-parse', 'HEAD') }, join(tmp, 'b'), { allowLocal: true })).rejects.toThrow(/submódulo/)
  })

  it('o lockfile só aceita dependências do registro com integridade', () => {
    const lock = {
      lockfileVersion: 3,
      packages: {
        '': { name: 'x' },
        'node_modules/ok': { resolved: 'https://registry.npmjs.org/ok/-/ok-1.0.0.tgz', integrity: 'sha512-abc', hasInstallScript: true },
        'node_modules/git': { resolved: 'git+ssh://git@github.com/a/b.git#abc', integrity: 'sha512-abc' },
        'node_modules/local': { link: true, resolved: '../local' },
        'node_modules/semhash': { resolved: 'https://registry.npmjs.org/semhash/-/semhash-1.0.0.tgz' },
        'node_modules/devonly': { resolved: 'https://evil.dev/x.tgz', dev: true }
      }
    }
    const check = checkLockfile(lock)
    expect(check.installScripts).toEqual(['ok'])
    expect(check.problems).toEqual([
      expect.stringMatching(/^git: dependência fora do registro/),
      expect.stringMatching(/^local: dependência por link/),
      expect.stringMatching(/^semhash: sem integridade/)
    ])
    expect(checkLockfile({ lockfileVersion: 1 }).problems[0]).toMatch(/lockfileVersion 2 ou 3/)
  })

  it('receita npm sem dependências roda o npm ci e não deixa arquivos que mudam entre máquinas', async () => {
    const files = { ...pluginFiles, 'package.json': { name: 'acme-greeter', version: '1.2.0' }, 'package-lock.json': { name: 'acme-greeter', version: '1.2.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'acme-greeter', version: '1.2.0' } } } }
    files['vvpost-plugin.json'] = manifest({ build: 'npm' })
    const { url, commit } = authorRepo(files)
    const src = await fetchPluginSource({ repository: url, commit }, join(tmp, 'src'), { allowLocal: true })
    const built = await buildPlugin(src, join(tmp, 'out'))
    expect(built.recipe).toBe('npm')
    expect(existsSync(join(tmp, 'out', 'node_modules', '.package-lock.json'))).toBe(false)
    expect((await canonicalPackage(built.dir)).files).toContain('package-lock.json')
  }, 60_000)

  it('resumo do que o plugin contribui, em ordem', () => {
    expect(contributesSummary(manifest() as never)).toEqual({ adapters: ['acme'], nodes: ['acme.greet'] })
    const comPaginas = { ...manifest(), contributes: { pages: [{ id: 'painel', title: 'Painel', file: 'ui/painel.html', connector: 'api' }, { id: 'ajuda', title: 'Ajuda', file: 'ui/ajuda.html' }] } }
    expect(contributesSummary(comPaginas as never)).toEqual({ pages: ['ajuda', 'painel'] })
  })
})

describe('vvpost plugin build e check-entry', () => {
  const io = () => {
    const out: string[] = []
    const err: string[] = []
    const value: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env: { VVPOST_LOCALE: 'pt-BR' }, cwd: tmp, isTTY: false, appDir: tmp }
    return { value, out, err }
  }

  it('o build do autor e o check-entry do índice chegam ao mesmo hash; a assinatura do autor vale no build do índice', async () => {
    const { repo, url, commit } = authorRepo(pluginFiles)
    const key = generateSigningKey()
    write(tmp, 'acme.key', key.privateKeyPem)
    const b = io()
    expect(await main(['plugin', 'build', 'author', '--out', 'build', '--key', 'acme.key', '--json', '-'], b.value)).toBe(0)
    const report = JSON.parse(b.out.join(''))
    expect(report.version).toMatchObject({ version: '1.2.0', commit, build: 'none', apiVersion: 1, contributes: { adapters: ['acme'], nodes: ['acme.greet'] } })
    expect(existsSync(join(repo, 'vvpost-build'))).toBe(false)
    write(tmp, 'signatures/acme-greeter/1.2.0.sig.json', readFileSync(join(tmp, 'build', 'vvpost-plugin.sig.json'), 'utf8'))
    const entry = { id: 'acme-greeter', name: 'Acme Greeter', summary: 'Saudações', author: { name: 'Acme' }, repository: url, license: 'MIT', publicKey: key.publicKey, versions: [report.version] }
    write(tmp, 'plugins/acme-greeter.json', entry)
    process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = '1'
    const ok = io()
    expect(await main(['plugin', 'check-entry', 'plugins/acme-greeter.json', '--signatures', 'signatures'], ok.value)).toBe(0)
    expect(ok.out.join('')).toBe(`acme-greeter@1.2.0: confere (${report.version.artifactSha256})\n`)

    // A entrada mente sobre as permissões e o hash; e outra chave assinou.
    const other = generateSigningKey()
    write(tmp, 'plugins/acme-greeter.json', { ...entry, publicKey: other.publicKey, versions: [{ ...report.version, permissions: { network: ['*'] }, artifactSha256: '0'.repeat(64) }] })
    const bad = io()
    expect(await main(['plugin', 'check-entry', 'plugins/acme-greeter.json', '--signatures', 'signatures'], bad.value)).toBe(1)
    const text = bad.out.join('')
    expect(text).toContain('permissions: a entrada diz {"network":["*"]}, o manifesto no commit diz {"network":["connector"]}')
    expect(text).toContain('a montagem não reproduziu')
    expect(text).toMatch(/não pela publicKey da entrada/)
  }, 60_000)

  it('sem o repositório local liberado, o check-entry recusa file://', async () => {
    const { url, commit } = authorRepo(pluginFiles)
    delete process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
    write(tmp, 'e.json', { id: 'acme-greeter', name: 'A', summary: 'S', author: { name: 'A' }, repository: url, license: 'MIT', versions: [{ version: '1.2.0', commit, apiVersion: 1, artifactSha256: '0'.repeat(64) }] })
    const r = io()
    expect(await main(['plugin', 'check-entry', 'e.json'], r.value)).toBe(1)
    expect(r.out.join('')).toMatch(/https:\/\/ ou git@/)
  })

  it('entrada fora do schema para antes de buscar', async () => {
    write(tmp, 'e.json', { id: 'X', versions: [] })
    const r = io()
    expect(await main(['plugin', 'check-entry', 'e.json'], r.value)).toBe(1)
    expect(r.out.join('')).toMatch(/e\.json\/id: deve seguir o padrão/)
  })
})

describe('engines.vvpost na instalação', () => {
  it('recusa um plugin que pede outra versão do VVPost', async () => {
    const userData = join(tmp, 'ud')
    const manager = new PluginManager({ officialDir: join(tmp, 'oficiais'), userDir: join(userData, 'plugins'), stateFile: join(userData, 'plugins.json'), appVersion: '0.5.2-beta' })
    const dir = join(tmp, 'p')
    write(dir, 'index.js', 'module.exports = {}')
    write(dir, 'vvpost-plugin.json', manifest({ engines: { vvpost: '>=0.9.0' } }))
    const preview = await manager.previewInstall(dir)
    expect(preview.problems).toContain('o plugin pede o VVPost >=0.9.0, e este é o 0.5.2-beta')
    write(dir, 'vvpost-plugin.json', manifest({ engines: { vvpost: '^0.5.0' } }))
    expect((await manager.previewInstall(dir)).problems).toEqual([])
    await manager.shutdown()
  })
})

