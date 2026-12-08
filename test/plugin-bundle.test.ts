import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { BUILD_KIT, buildKitUrl, ensureBuildKit, matchesIntegrity, readTarEntries, type BuildKit } from '@vvpost/core/plugins/buildkit'
import { buildPlugin, canonicalPackage } from '@vvpost/core/plugins/source-build'
import type { Fetcher } from '@vvpost/core/plugins/registry'

/**
 * Receita bundle: o kit de build (esbuild-wasm) baixado sob demanda com a integridade fixada, e o bundle num processo
 * com as permissões do Node. O kit dos testes é o do devDependency (o mesmo pacote, conferido pelo hash).
 */

const repoRoot = join(__dirname, '..')
const kitSource = join(repoRoot, 'node_modules', 'esbuild-wasm')

let tmp: string
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'vvpost-bundle-'))
})
afterEach(() => rmSync(tmp, { recursive: true, force: true }))

function write(root: string, path: string, data: unknown): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
}

/** O kit já em disco, como o ensureBuildKit deixa (copiado do devDependency). */
function kitDir(): string {
  const dir = join(tmp, 'kit')
  for (const rel of Object.keys(BUILD_KIT.files)) {
    mkdirSync(dirname(join(dir, `${BUILD_KIT.name}-${BUILD_KIT.version}`, rel)), { recursive: true })
    cpSync(join(kitSource, rel), join(dir, `${BUILD_KIT.name}-${BUILD_KIT.version}`, rel))
  }
  return dir
}

const manifest = (over: Record<string, unknown> = {}) => ({
  id: 'acme-bundled',
  name: 'Acme Bundled',
  version: '1.0.0',
  main: 'dist/main.js',
  entry: 'src/index.ts',
  build: 'bundle',
  apiVersion: 1,
  contributes: { nodes: [{ type: 'acme.shout', title: 'Shout' }] },
  ...over
})

const tsPlugin = {
  'vvpost-plugin.json': manifest(),
  'src/index.ts': [
    "import { join } from 'node:path'",
    "import { shout, type Row } from './util.js'",
    "import data from './data.json'",
    'const rows: Row[] = data.rows',
    'export const nodes = { "acme.shout": { run: async () => ({ out: rows.map((r) => shout(r.name)), sep: join("a", "b") }) } }',
    ''
  ].join('\n'),
  'src/util.ts': 'export interface Row { name: string }\nexport const shout = (s: string): string => s.toUpperCase() + "!"\n',
  'src/data.json': { rows: [{ name: 'ana' }, { name: 'rui' }] },
  'README.md': '# Acme\n'
}

describe('kit de build', () => {
  it('a integridade fixada no código é a do package-lock.json (o mesmo pacote do devDependency)', () => {
    const lock = JSON.parse(readFileSync(join(repoRoot, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version: string; integrity: string; resolved: string }> }
    const pkg = lock.packages['node_modules/esbuild-wasm']!
    expect(pkg.version).toBe(BUILD_KIT.version)
    expect(pkg.integrity).toBe(BUILD_KIT.integrity)
    expect(pkg.resolved).toBe(buildKitUrl(BUILD_KIT, {}))
    for (const [rel, sha] of Object.entries(BUILD_KIT.files)) expect(createHash('sha256').update(readFileSync(join(kitSource, rel))).digest('hex'), rel).toBe(sha)
  })

  it('baixa o pacote, confere a integridade, guarda só os arquivos fixados e usa a cópia depois', async () => {
    // Um kit de mentira com o mesmo formato do npm.
    const files = { 'esbuild.wasm': Buffer.from('wasm'), 'lib/browser.js': Buffer.from('js'), 'LICENSE.md': Buffer.from('MIT'), 'bin/esbuild': Buffer.from('fora') }
    const tgz = gzipSync(tar(Object.fromEntries(Object.entries(files).map(([k, v]) => [`package/${k}`, v]))))
    const kit: BuildKit = {
      name: 'fake-kit',
      version: '1.0.0',
      tarball: 'fake-kit/-/fake-kit-1.0.0.tgz',
      integrity: `sha512-${createHash('sha512').update(tgz).digest('base64')}`,
      files: Object.fromEntries(['esbuild.wasm', 'lib/browser.js', 'LICENSE.md'].map((k) => [k, createHash('sha256').update(files[k as keyof typeof files]).digest('hex')])),
      license: 'MIT'
    }
    const urls: string[] = []
    const fetcher: Fetcher = async (url) => {
      urls.push(url)
      return tgz
    }
    const dir = await ensureBuildKit({ dir: tmp, kit, fetcher, env: { VVPOST_BUILDKIT_REGISTRY: 'https://espelho.contoso.com/npm' } })
    expect(urls).toEqual(['https://espelho.contoso.com/npm/fake-kit/-/fake-kit-1.0.0.tgz'])
    expect(readFileSync(join(dir, 'lib', 'browser.js'), 'utf8')).toBe('js')
    expect(existsSync(join(dir, 'bin'))).toBe(false)
    await ensureBuildKit({ dir: tmp, kit, fetcher })
    expect(urls).toHaveLength(1)

    // Cópia adulterada: baixa de novo. Pacote que não confere: recusa.
    writeFileSync(join(dir, 'lib', 'browser.js'), 'outro')
    await ensureBuildKit({ dir: tmp, kit, fetcher })
    expect(urls).toHaveLength(2)
    expect(readFileSync(join(dir, 'lib', 'browser.js'), 'utf8')).toBe('js')
    rmSync(dir, { recursive: true })
    await expect(ensureBuildKit({ dir: tmp, kit, fetcher: async () => Buffer.concat([tgz, Buffer.from('x')]) })).rejects.toThrow(/integridade fixada/)
    expect(matchesIntegrity(tgz, kit.integrity)).toBe(true)
    expect([...readTarEntries(tgz, new Set(['LICENSE.md'])).keys()]).toEqual(['LICENSE.md'])
  })
})

describe('receita bundle', () => {
  it('TypeScript, JSON e módulos do Node num main só, com o mesmo hash em outra pasta', async () => {
    const kit = kitDir()
    for (const [f, d] of Object.entries(tsPlugin)) write(join(tmp, 'a'), f, d)
    for (const [f, d] of Object.entries(tsPlugin)) write(join(tmp, 'outra', 'pasta', 'b'), f, d)
    const a = await buildPlugin(join(tmp, 'a'), join(tmp, 'out-a'), { buildKitDir: kit, fetcher: failFetch })
    const b = await buildPlugin(join(tmp, 'outra', 'pasta', 'b'), join(tmp, 'out-b'), { buildKitDir: kit, fetcher: failFetch })
    expect(a.recipe).toBe('bundle')
    const [pa, pb] = [await canonicalPackage(a.dir), await canonicalPackage(b.dir)]
    expect(pa.sha256).toBe(pb.sha256)
    expect(pa.files).toEqual(expect.arrayContaining(['dist/main.js', 'src/index.ts', 'vvpost-plugin.json', 'README.md']))
    const main = readFileSync(join(a.dir, 'dist', 'main.js'), 'utf8')
    expect(main).not.toContain(tmp)
    const plugin = createRequire(join(a.dir, 'x.js'))('./dist/main.js') as { nodes: Record<string, { run: () => Promise<{ out: string[]; sep: string }> }> }
    expect((await plugin.nodes['acme.shout']!.run()).out).toEqual(['ANA!', 'RUI!'])
  }, 60_000)

  it('erros de TypeScript, import que não existe e manifesto sem entry voltam com o arquivo e a linha', async () => {
    const kit = kitDir()
    write(join(tmp, 'p'), 'vvpost-plugin.json', manifest())
    write(join(tmp, 'p'), 'src/index.ts', "import { nada } from './nao-existe'\nexport const x = nada\n")
    await expect(buildPlugin(join(tmp, 'p'), join(tmp, 'o1'), { buildKitDir: kit, fetcher: failFetch })).rejects.toThrow(/src\/index\.ts:1: não foi possível resolver "\.\/nao-existe"/)
    write(join(tmp, 'p'), 'src/index.ts', 'export const x: number = (\n')
    await expect(buildPlugin(join(tmp, 'p'), join(tmp, 'o2'), { buildKitDir: kit, fetcher: failFetch })).rejects.toThrow(/src\/index\.ts:2:/)
    expect(existsSync(join(tmp, 'o2'))).toBe(false)
    write(join(tmp, 'p'), 'vvpost-plugin.json', manifest({ entry: undefined }))
    await expect(buildPlugin(join(tmp, 'p'), join(tmp, 'o3'), { buildKitDir: kit, fetcher: failFetch })).rejects.toThrow(/precisa do entry/)
    write(join(tmp, 'p'), 'vvpost-plugin.json', manifest({ main: 'dist/main.mjs' }))
    await expect(buildPlugin(join(tmp, 'p'), join(tmp, 'o4'), { buildKitDir: kit, fetcher: failFetch })).rejects.toThrow(/CommonJS/)
  }, 60_000)

  it('import para fora da pasta do plugin não sai dela', async () => {
    const kit = kitDir()
    write(tmp, 'segredo.ts', 'export const s = "segredo"\n')
    write(join(tmp, 'p'), 'vvpost-plugin.json', manifest())
    write(join(tmp, 'p'), 'src/index.ts', "export { s } from '../../segredo'\n")
    await expect(buildPlugin(join(tmp, 'p'), join(tmp, 'o'), { buildKitDir: kit, fetcher: failFetch })).rejects.toThrow(/não foi possível resolver/)
  }, 60_000)

  describe('com dependências do npm', () => {
    let server: Server
    let registry: string
    let tgz: Buffer
    beforeAll(async () => {
      const pkg = mkdtempSync(join(tmpdir(), 'vvpost-bundle-dep-'))
      write(pkg, 'package.json', { name: 'tiny-upper', version: '1.0.0', exports: { '.': { require: './lib/index.cjs', default: './lib/index.cjs' }, './extra': './lib/extra.cjs' } })
      write(pkg, 'lib/index.cjs', "exports.upper = (s) => s.toUpperCase()\n/*! tiny-upper licença MIT */\n")
      write(pkg, 'lib/extra.cjs', "exports.extra = 'extra'\n")
      const name = execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', '--silent', '--pack-destination', pkg], { cwd: pkg, encoding: 'utf8', shell: process.platform === 'win32' }).trim().split('\n').pop()!
      tgz = readFileSync(join(pkg, name))
      rmSync(pkg, { recursive: true, force: true })
      server = createServer((req, res) => {
        if (req.url === '/tiny-upper/-/tiny-upper-1.0.0.tgz') res.end(tgz)
        else res.writeHead(404).end()
      })
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
      registry = `http://127.0.0.1:${(server.address() as { port: number }).port}/`
    })
    afterAll(() => server?.close())

    it('as dependências de produção entram no main e o node_modules não entra no pacote', async () => {
      const kit = kitDir()
      const integrity = `sha512-${createHash('sha512').update(tgz).digest('base64')}`
      const files = {
        'vvpost-plugin.json': manifest(),
        'src/index.ts': "import { upper } from 'tiny-upper'\nimport { extra } from 'tiny-upper/extra'\nexport const nodes = { 'acme.shout': { run: async () => upper('ok') + extra } }\n",
        'package.json': { name: 'acme-bundled', version: '1.0.0', dependencies: { 'tiny-upper': '1.0.0' } },
        'package-lock.json': {
          name: 'acme-bundled',
          version: '1.0.0',
          lockfileVersion: 3,
          requires: true,
          packages: { '': { name: 'acme-bundled', version: '1.0.0', dependencies: { 'tiny-upper': '1.0.0' } }, 'node_modules/tiny-upper': { version: '1.0.0', resolved: `${registry}tiny-upper/-/tiny-upper-1.0.0.tgz`, integrity } }
        }
      }
      for (const [f, d] of Object.entries(files)) write(join(tmp, 'p'), f, d)
      const built = await buildPlugin(join(tmp, 'p'), join(tmp, 'o'), { buildKitDir: kit, fetcher: failFetch, registry })
      const pkg = await canonicalPackage(built.dir)
      expect(pkg.files.some((f) => f.startsWith('node_modules/'))).toBe(false)
      const main = readFileSync(join(built.dir, 'dist', 'main.js'), 'utf8')
      expect(main).toContain('tiny-upper licença MIT')
      const plugin = createRequire(join(built.dir, 'x.js'))('./dist/main.js') as { nodes: Record<string, { run: () => Promise<string> }> }
      expect(await plugin.nodes['acme.shout']!.run()).toBe('OKextra')
    }, 120_000)
  })
})

const failFetch: Fetcher = async () => {
  throw new Error('o teste não baixa o kit')
}

/** Um .tar ustar mínimo, como o do npm. */
function tar(entries: Record<string, Buffer>): Buffer {
  const blocks: Buffer[] = []
  for (const [name, data] of Object.entries(entries)) {
    const h = Buffer.alloc(512)
    h.write(name, 0, 100, 'utf8')
    h.write('0000644\0', 100)
    h.write('0000000\0', 108)
    h.write('0000000\0', 116)
    h.write(data.length.toString(8).padStart(11, '0') + '\0', 124)
    h.write('00000000000\0', 136)
    h.write('        ', 148)
    h.write('0', 156)
    h.write('ustar\0', 257)
    h.write('00', 263)
    let sum = 0
    for (const b of h) sum += b
    h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148)
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  blocks.push(Buffer.alloc(1024))
  return Buffer.concat(blocks)
}
