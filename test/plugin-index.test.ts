import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { generateSigningKey, signPluginDir } from '@vvpost/core/plugins/signature'
import { buildPlugin, canonicalPackage, fetchPluginSource } from '@vvpost/core/plugins/source-build'
import { main, type Io } from '../src/main/cli/index'

/** `vvpost plugin index init|check|mirror`: o índice privado de uma organização e o espelho da Comunidade. */

let tmp: string
let userData: string
const previousLocal = process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
const previousIndexUrl = process.env['VVPOST_PLUGIN_INDEX_URL']
beforeEach(() => {
  process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = '1'
  // A Comunidade não é lida nestes testes: a URL padrão exige a chave da curadoria e a rede.
  process.env['VVPOST_PLUGIN_INDEX_URL'] = 'https://espelho.vvpost.test/index.json'
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-pidx-'))
  userData = mkdtempSync(join(tmpdir(), 'vvpost-pidx-ud-'))
})
afterEach(() => {
  if (previousLocal === undefined) delete process.env['VVPOST_PLUGIN_SOURCE_LOCAL']
  else process.env['VVPOST_PLUGIN_SOURCE_LOCAL'] = previousLocal
  if (previousIndexUrl === undefined) delete process.env['VVPOST_PLUGIN_INDEX_URL']
  else process.env['VVPOST_PLUGIN_INDEX_URL'] = previousIndexUrl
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
    categories: ['protocolo'],
    ...(a.publicKey && { publicKey: a.publicKey }),
    versions: [{ version: '1.2.0', commit: a.commit, apiVersion: 1, artifactSha256: a.sha256, permissions: { network: ['connector'] }, contributes: { adapters: ['acme'] } }],
    ...over
  }
}

async function run(...args: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io: Io = { stdout: (s) => void out.push(s), stderr: (s) => void err.push(s), env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: userData }, cwd: tmp, isTTY: false, appDir: tmp }
  const code = await main(['plugin', ...args], io)
  return { code, out: out.join(''), err: err.join('') }
}

describe('vvpost plugin index', () => {
  it('init cria o layout do índice e o CI que chama o workflow reutilizável; pasta com arquivos é recusada', async () => {
    const dir = join(tmp, 'indice')
    const made = await run('index', 'init', dir, '--name', 'Plugins da Acme')
    expect(made.code).toBe(0)
    for (const f of ['plugins/.gitkeep', 'signatures/.gitkeep', 'readmes/.gitkeep', 'revoked.json', 'README.md', '.github/workflows/validar.yml']) expect(existsSync(join(dir, f))).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, 'revoked.json'), 'utf8'))).toEqual({ revoked: [] })
    const workflow = readFileSync(join(dir, '.github/workflows/validar.yml'), 'utf8')
    expect(workflow).toContain('uses: victorverdoodt/vvpost-plugins/.github/workflows/indice-privado.yml@main')
    expect(workflow).toContain('PLUGINS_TOKEN: ${{ secrets.PLUGINS_TOKEN }}')
    expect(readFileSync(join(dir, 'README.md'), 'utf8')).toMatch(/^# Plugins da Acme/)
    const again = await run('index', 'init', dir)
    expect(again.code).toBe(2)
    expect(again.err).toMatch(/não está vazia/)
    // O índice vazio confere.
    expect((await run('index', 'check', dir)).out).toMatch(/Índice ok: 0 plugin/)
  })

  it('check monta do commit cada versão nova desde a base e recusa versão publicada que mudou', async () => {
    const a = await authorPlugin()
    const dir = join(tmp, 'indice')
    expect((await run('index', 'init', dir)).code).toBe(0)
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'init')
    write(dir, 'plugins/acme-greeter.json', entry(a))
    write(dir, 'signatures/acme-greeter/1.2.0.sig.json', a.signature)
    const ok = await run('index', 'check', dir, '--base', 'main', '--json', '-')
    expect(ok.code).toBe(0)
    const report = JSON.parse(ok.out) as { ok: boolean; built: { id: string; version: string; ok: boolean; artifactSha256?: string }[] }
    expect(report.ok).toBe(true)
    expect(report.built).toEqual([{ id: 'acme-greeter', version: '1.2.0', ok: true, artifactSha256: a.sha256 }])
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'acme')
    // Nada novo desde a base: nada a montar.
    expect(JSON.parse((await run('index', 'check', dir, '--base', 'main', '--json', '-')).out)).toMatchObject({ ok: true, built: [] })
    // A versão publicada não muda de hash.
    write(dir, 'plugins/acme-greeter.json', entry({ ...a, sha256: 'f'.repeat(64) }))
    const changed = await run('index', 'check', dir, '--base', 'main')
    expect(changed.code).toBe(1)
    expect(changed.out).toMatch(/acme-greeter@1\.2\.0: a versão já publicada não muda de commit nem de hash/)
    // Hash errado numa versão nova: a montagem acusa.
    write(dir, 'plugins/acme-greeter.json', entry({ ...a, sha256: 'f'.repeat(64) }, { versions: [...entry(a).versions, { ...entry(a).versions[0], version: '1.3.0', artifactSha256: 'f'.repeat(64) }] }))
    const wrong = await run('index', 'check', dir, '--base', 'main')
    expect(wrong.code).toBe(1)
    // Entrada com id que não bate com o arquivo e revoked.json fora do formato.
    write(dir, 'plugins/acme-greeter.json', entry(a))
    write(dir, 'plugins/outro.json', entry(a))
    write(dir, 'revoked.json', { revoked: [{ id: 'x' }] })
    const bad = await run('index', 'check', dir)
    expect(bad.code).toBe(1)
    expect(bad.out).toMatch(/plugins\/outro\.json: o id acme-greeter não bate com o nome do arquivo/)
    expect(bad.out).toMatch(/revoked\.json: precisa ser/)
  })

  it('mirror copia da fonte a versão com a assinatura do autor e o README, e o espelho confere', async () => {
    const a = await authorPlugin()
    const source = repo('origem', {
      'revoked.json': { revoked: [] },
      'plugins/acme-greeter.json': entry(a),
      'signatures/acme-greeter/1.2.0.sig.json': a.signature,
      'readmes/acme-greeter/1.2.0.md': '# Acme Greeter\n'
    })
    expect((await run('sources', 'add', source.url, '--name', 'Origem')).code).toBe(0)
    const dir = join(tmp, 'espelho')
    expect((await run('index', 'init', dir)).code).toBe(0)
    const copied = await run('index', 'mirror', 'acme-greeter', 'nao-existe', '--index-dir', dir, '--from', 'Origem')
    expect(copied.code).toBe(1)
    expect(copied.out).toMatch(/acme-greeter@1\.2\.0\s+acrescentado/)
    expect(copied.out).toMatch(/nao-existe\s+falhou: a fonte Origem não tem o plugin nao-existe/)
    const mirrored = JSON.parse(readFileSync(join(dir, 'plugins/acme-greeter.json'), 'utf8')) as { repository: string; publicKey?: string; versions: { version: string; commit: string }[] }
    expect(mirrored.repository).toBe(a.url)
    expect(mirrored.publicKey).toBe(a.publicKey)
    expect(mirrored.versions.map((v) => v.commit)).toEqual([a.commit])
    expect(readFileSync(join(dir, 'signatures/acme-greeter/1.2.0.sig.json'), 'utf8')).toBe(a.signature)
    // No Windows, o clone da fonte pode trazer CRLF (core.autocrlf).
    expect(readFileSync(join(dir, 'readmes/acme-greeter/1.2.0.md'), 'utf8').replace(/\r\n/g, '\n')).toBe('# Acme Greeter\n')
    // De novo: já está; e o espelho monta e confere como o CI do índice faria.
    expect((await run('index', 'mirror', 'acme-greeter@1.2.0', '--index-dir', dir, '--from', 'Origem')).out).toMatch(/já está no espelho/)
    expect((await run('index', 'check', dir, '--all')).out).toMatch(/Índice ok: 1 plugin\(s\), 1 versão\(ões\) montada\(s\)/)
    // A origem revoga: não entra de novo (o espelho decide pelo próprio revoked.json).
    write(source.dir, 'revoked.json', { revoked: [{ id: 'acme-greeter', version: '1.2.0', reason: 'vazamento' }] })
    git(source.dir, 'commit', '-qam', 'revoga')
    rmSync(join(dir, 'plugins/acme-greeter.json'))
    const revoked = await run('index', 'mirror', 'acme-greeter', '--index-dir', dir, '--from', 'Origem')
    expect(revoked.code).toBe(1)
    expect(revoked.out).toMatch(/revogou esta versão: vazamento/)
  })

  it('compat monta e carrega a versão mais nova de cada plugin e acusa o que o manifesto declara e o plugin não exporta', async () => {
    const a = await authorPlugin()
    const good = repo('bom', { 'vvpost-plugin.json': { ...manifest, id: 'acme-ok' }, 'index.js': 'module.exports = { adapters: { acme: { send: async () => ({ status: 200 }) } } }' })
    const src = await fetchPluginSource({ repository: good.url, commit: good.commit }, join(tmp, 'bom-src'), { allowLocal: true })
    const pkg = await canonicalPackage((await buildPlugin(src, join(tmp, 'bom-out'))).dir)
    const dir = join(tmp, 'indice')
    expect((await run('index', 'init', dir)).code).toBe(0)
    write(dir, 'plugins/acme-greeter.json', entry(a))
    write(dir, 'signatures/acme-greeter/1.2.0.sig.json', a.signature)
    write(dir, 'plugins/acme-ok.json', entry({ url: good.url, commit: good.commit, sha256: pkg.sha256 }, { id: 'acme-ok' }))
    write(dir, 'plugins/acme-futuro.json', entry({ url: good.url, commit: good.commit, sha256: pkg.sha256 }, { id: 'acme-futuro', versions: [{ ...entry(a).versions[0], vvpost: '>=99.0.0' }] }))
    const r = await run('index', 'compat', dir, '--channel', 'next', '--json', '-')
    expect(r.code).toBe(1)
    const report = JSON.parse(r.out) as { vvpost: string; channel: string; results: Record<string, string>; skipped?: Record<string, string> }
    expect(report.channel).toBe('next')
    expect(report.results['acme-ok@1.2.0']).toBe('ok')
    expect(report.results['acme-greeter@1.2.0']).toMatch(/declara o adapter acme, mas o plugin não o exporta/)
    expect(report.skipped?.['acme-futuro@1.2.0']).toMatch(/pede o VVPost >=99\.0\.0/)
    expect((await run('index', 'compat', dir, '--channel', 'beta')).err).toMatch(/--channel vale release ou next/)
  })

  it('o compat.json do índice vira o selo "testado com" e o aviso de quebra na próxima versão', async () => {
    const a = await authorPlugin()
    const source = repo('origem', {
      'revoked.json': { revoked: [] },
      'plugins/acme-greeter.json': entry(a),
      'signatures/acme-greeter/1.2.0.sig.json': a.signature,
      'compat.json': {
        compatibility: [
          { vvpost: '0.5.3', channel: 'release', checkedAt: '2026-12-01T03:00:00Z', results: { 'acme-greeter@1.2.0': 'falhou antes' } },
          { vvpost: '0.5.4', channel: 'release', checkedAt: '2026-12-08T03:00:00Z', results: { 'acme-greeter@1.2.0': 'ok' } },
          { vvpost: '0.6.0-main', channel: 'next', checkedAt: '2026-12-08T03:00:00Z', results: { 'acme-greeter@1.2.0': 'o plugin não carregou: SyntaxError' } }
        ]
      }
    })
    expect((await run('sources', 'add', source.url, '--name', 'Origem')).code).toBe(0)
    const info = await run('info', 'acme-greeter', '--source', 'Origem')
    expect(info.out).toMatch(/Testado com o VVPost 0\.5\.4/)
    expect(info.out).toMatch(/Quebra no VVPost 0\.6\.0-main: o plugin não carregou: SyntaxError/)
  })

  it('plugin new gera um plugin que passa nos próprios testes, no check do índice e no compat sem ajuste', async () => {
    const dir = join(tmp, 'Meu Plugin')
    const made = await run('new', dir, '--github', 'acme', '--json', '-')
    expect(made.code).toBe(0)
    const { id } = JSON.parse(made.out) as { id: string }
    expect(id).toBe('meu-plugin')
    execFileSync(process.execPath, ['--test'], { cwd: dir, stdio: 'pipe' })
    git(dir, 'init', '-q', '-b', 'main')
    git(dir, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-q', '-m', 'plugin')
    const built = JSON.parse((await run('build', dir, '--out', join(tmp, 'mp-build'), '--json', '-')).out) as { version: { commit: string } }
    expect(built.version.commit).toBe(git(dir, 'rev-parse', 'HEAD'))
    const index = join(tmp, 'indice')
    expect((await run('index', 'init', index)).code).toBe(0)
    const m = JSON.parse(readFileSync(join(dir, 'vvpost-plugin.json'), 'utf8')) as { id: string; name: string; description: string; author: string }
    write(index, `plugins/${id}.json`, { id: m.id, name: m.name, summary: m.description, author: { name: m.author, github: 'acme' }, repository: pathToFileURL(dir).href, license: 'MIT', categories: ['no'], versions: [built.version] })
    const check = await run('index', 'check', index, '--all')
    expect(check.code, check.out).toBe(0)
    const compat = JSON.parse((await run('index', 'compat', index, '--json', '-')).out) as { results: Record<string, string> }
    expect(compat.results).toEqual({ 'meu-plugin@0.1.0': 'ok' })
    // Pasta com arquivos, id inválido e o prefixo reservado são recusados.
    expect((await run('new', dir)).err).toMatch(/não está vazia/)
    expect((await run('new', join(tmp, 'x'), '--id', 'Mau Id')).err).toMatch(/id inválido/)
    expect((await run('new', join(tmp, 'y'), '--id', 'vvpost-x')).err).toMatch(/reservado/)
  })
})
