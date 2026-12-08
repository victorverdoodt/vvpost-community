import { spawn } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { t } from '../i18n'
import { netnsAvailable, withoutNetwork } from '../sandbox/os'

/**
 * Receita `bundle`: o `entry` do manifesto (TypeScript ou JavaScript) e as dependências num `main` só (CommonJS),
 * pelo esbuild do kit de build (buildkit.ts).
 *
 * Roda num processo à parte com as permissões do Node ligadas: lê só a pasta de trabalho (o código do plugin com as
 * dependências do npm ci) e o kit, grava só a pasta de saída, sem subprocesso, worker, addon nem WASI; no Linux com
 * user namespaces, também sem rede. O esbuild nunca executa o código do plugin, só o lê.
 *
 * A saída é a mesma em qualquer máquina e pasta: os arquivos entram com caminhos relativos à pasta do plugin, a
 * resolução dos imports é feita aqui (não pelo sistema de arquivos do esbuild) e as opções são fixas.
 */

export const BUNDLE_TARGET = 'node20'

// i18n-ignore-next-line: código do processo do bundle, não texto da interface.
export const BUNDLE_SOURCE = String.raw`
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { builtinModules } = require('node:module')
const [kitDir, workDir, entry, outFile, target] = JSON.parse(process.argv[process.argv.length - 1])
const posix = path.posix
const BUILTIN = new Set(builtinModules)
const EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json']
const LOADERS = { '.ts': 'ts', '.tsx': 'tsx', '.mts': 'ts', '.cts': 'ts', '.js': 'js', '.jsx': 'jsx', '.mjs': 'js', '.cjs': 'js', '.json': 'json' }
const CONDITIONS = ['node', 'require', 'default', 'import']

function fail(message) {
  process.stderr.write(JSON.stringify({ error: message }) + '\n')
  process.exit(2)
}

// Caminho virtual: relativo à pasta de trabalho, começando por /.
const real = (v) => path.join(workDir, ...v.split('/').filter(Boolean))
function isFile(v) {
  try {
    return fs.statSync(real(v)).isFile()
  } catch {
    return false
  }
}
function isDir(v) {
  try {
    return fs.statSync(real(v)).isDirectory()
  } catch {
    return false
  }
}
function readJson(v) {
  try {
    return JSON.parse(fs.readFileSync(real(v), 'utf8'))
  } catch {
    return null
  }
}

// Arquivo, arquivo com extensão (o ./x.js do TypeScript ESM vira x.ts), ou pasta com index.
function asFile(v) {
  if (isFile(v)) return v
  const js = /\.(c|m)?js$/.exec(v)
  if (js) {
    const stem = v.slice(0, -js[0].length)
    for (const ext of js[1] === 'm' ? ['.mts'] : js[1] === 'c' ? ['.cts'] : ['.ts', '.tsx']) if (isFile(stem + ext)) return stem + ext
  }
  for (const ext of EXTENSIONS) if (isFile(v + ext)) return v + ext
  return null
}
function asPath(v) {
  const file = asFile(v)
  if (file) return file
  if (isDir(v)) {
    const pkg = readJson(v + '/package.json')
    if (pkg && typeof pkg.main === 'string') {
      const main = asFile(posix.join(v, pkg.main)) ?? asIndex(posix.join(v, pkg.main))
      if (main) return main
    }
    return asIndex(v)
  }
  return null
}
function asIndex(v) {
  for (const ext of EXTENSIONS) if (isFile(v + '/index' + ext)) return v + '/index' + ext
  return null
}

function pickExport(value) {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    for (const v of value) {
      const r = pickExport(v)
      if (r) return r
    }
    return null
  }
  if (value && typeof value === 'object') {
    for (const c of CONDITIONS) if (c in value) {
      const r = pickExport(value[c])
      if (r) return r
    }
  }
  return null
}
function fromExports(exportsField, sub) {
  if (typeof exportsField === 'string' || Array.isArray(exportsField)) return sub === '.' ? pickExport(exportsField) : null
  if (!exportsField || typeof exportsField !== 'object') return null
  const keys = Object.keys(exportsField)
  if (!keys.some((k) => k.startsWith('.'))) return sub === '.' ? pickExport(exportsField) : null
  if (sub in exportsField) return pickExport(exportsField[sub])
  for (const key of keys) {
    const star = key.indexOf('*')
    if (star < 0) continue
    const head = key.slice(0, star)
    const tail = key.slice(star + 1)
    if (sub.startsWith(head) && sub.endsWith(tail) && sub.length >= key.length - 1) {
      const target = pickExport(exportsField[key])
      if (target) return target.split('*').join(sub.slice(head.length, sub.length - tail.length))
    }
  }
  return null
}

function resolveBare(spec, fromDir) {
  const parts = spec.split('/')
  const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  const sub = '.' + spec.slice(name.length)
  for (let dir = fromDir; ; dir = posix.dirname(dir)) {
    const pkgDir = posix.join(dir, 'node_modules', name)
    if (isDir(pkgDir)) {
      const pkg = readJson(pkgDir + '/package.json') ?? {}
      if (pkg.exports !== undefined) {
        const target = fromExports(pkg.exports, sub)
        if (!target) return null
        return asFile(posix.join(pkgDir, target))
      }
      return sub === '.' ? asPath(pkgDir) : asPath(posix.join(pkgDir, sub))
    }
    if (dir === '/') return null
  }
}

const loader = {
  name: 'vvpost-plugin-files',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (a) => {
      if (a.kind === 'entry-point') return { path: '/' + a.path, namespace: 'plugin' }
      const spec = a.path
      if (spec.startsWith('node:') || BUILTIN.has(spec) || BUILTIN.has(spec.split('/')[0])) return { path: spec, external: true }
      const fromDir = posix.dirname(a.importer)
      const found = spec.startsWith('./') || spec.startsWith('../') || spec === '.' || spec === '..' ? asPath(posix.resolve(fromDir, spec)) : spec.startsWith('/') ? null : resolveBare(spec, fromDir)
      if (!found) return { errors: [{ text: 'não foi possível resolver "' + spec + '" (de ' + a.importer.slice(1) + ')' }] }
      return { path: found, namespace: 'plugin' }
    })
    build.onLoad({ filter: /.*/, namespace: 'plugin' }, (a) => {
      const ext = posix.extname(a.path)
      const kind = LOADERS[ext]
      if (!kind) return { errors: [{ text: a.path.slice(1) + ': tipo de arquivo que o bundle não carrega' }] }
      return { contents: fs.readFileSync(real(a.path)), loader: kind, resolveDir: posix.dirname(a.path) }
    })
  }
}

;(async () => {
  // Com -e, os módulos do Node viram globais: o shim do Go usaria o fs e o path de verdade (a saída do esbuild iria
  // para o stdout). Sem eles, o shim usa os dele.
  delete globalThis.fs
  delete globalThis.path
  globalThis.self = globalThis
  const esbuild = require(path.join(kitDir, 'lib', 'browser.js'))
  await esbuild.initialize({ wasmModule: new WebAssembly.Module(fs.readFileSync(path.join(kitDir, 'esbuild.wasm'))), worker: false })
  if (!asFile('/' + entry)) fail('o entry (' + entry + ') não existe')
  let result
  try {
    result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target,
      write: false,
      outfile: 'main.js',
      charset: 'utf8',
      legalComments: 'eof',
      logLevel: 'silent',
      plugins: [loader]
    })
  } catch (err) {
    const errors = (err && err.errors) || []
    fail(errors.length ? errors.slice(0, 5).map((e) => (e.location ? e.location.file.replace(/^plugin:\//, '') + ':' + e.location.line + ': ' : '') + e.text).join('; ') : String(err && err.message))
  }
  const out = result.outputFiles.find((f) => !f.path.endsWith('.map'))
  fs.writeFileSync(outFile, out.contents)
  process.stdout.write(JSON.stringify({ bytes: out.contents.length, warnings: result.warnings.length }) + '\n')
  process.exit(0)
})().catch((err) => fail(String(err && err.message)))
`

export interface BundleRequest {
  kitDir: string
  /** Pasta com o código do plugin e o node_modules do npm ci. */
  workDir: string
  /** O entry do manifesto, relativo à pasta. */
  entry: string
  /** Arquivo de saída (o main, dentro da pasta de saída). */
  outFile: string
  /** Pasta que o processo pode gravar (a do outFile). */
  outDir: string
  signal?: AbortSignal
}

export class BundleError extends Error {}

/** Roda o bundle no processo com permissões; devolve o tamanho do main. */
export async function runBundle(req: BundleRequest): Promise<{ bytes: number; warnings: number }> {
  // O modelo de permissões compara caminhos reais (/var → /private/var no macOS).
  const [kit, work, out] = await Promise.all([realpath(req.kitDir), realpath(req.workDir), realpath(req.outDir)])
  const outFile = req.outFile.startsWith(req.outDir) ? out + req.outFile.slice(req.outDir.length) : req.outFile
  const args = ['--permission', `--allow-fs-read=${kit}`, `--allow-fs-read=${work}`, `--allow-fs-write=${out}`, '--max-old-space-size=1024', '-e', BUNDLE_SOURCE, '--', JSON.stringify([kit, work, req.entry, outFile, BUNDLE_TARGET])]
  const cmd = (await netnsAvailable()) ? withoutNetwork(process.execPath, args) : { command: process.execPath, args }
  const env: NodeJS.ProcessEnv = {}
  if (process.versions['electron']) env['ELECTRON_RUN_AS_NODE'] = '1'
  if (process.platform === 'win32') for (const name of ['SYSTEMROOT', 'SystemRoot']) if (process.env[name]) env[name] = process.env[name]
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd.command, cmd.args, { stdio: ['ignore', 'pipe', 'pipe'], env, windowsHide: true, ...(req.signal && { signal: req.signal }) })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (c: Buffer) => (stdout = (stdout + c.toString('utf8')).slice(-8_000)))
    child.stderr.on('data', (c: Buffer) => (stderr = (stderr + c.toString('utf8')).slice(-8_000)))
    child.on('error', (err) => reject(new BundleError(t('o processo do bundle não subiu: {message}', { message: err.message }))))
    child.on('close', (code) => {
      const last = (text: string) => text.trim().split('\n').pop() ?? ''
      if (code === 0) {
        try {
          resolvePromise(JSON.parse(last(stdout)) as { bytes: number; warnings: number })
        } catch {
          reject(new BundleError(t('o bundle terminou sem resultado')))
        }
        return
      }
      let message = last(stderr)
      try {
        message = (JSON.parse(message) as { error: string }).error
      } catch {
        // stderr sem o JSON do processo: a última linha já diz o que foi.
      }
      reject(new BundleError(t('bundle: {message}', { message: message || t('o processo saiu com o código {code}', { code: code ?? '?' }) })))
    })
  })
}
