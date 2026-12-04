#!/usr/bin/env node
/**
 * Monta os drivers de banco que levam uma biblioteca de terceiros (o node-oracledb no driver Oracle):
 * a fonte em drivers/fontes/<driver>/driver.js, as versões fixadas em drivers/fontes/package-lock.json.
 * O esbuild junta tudo num drivers/<driver>/index.js só (o processo do plugin não instala nada) e as
 * licenças das bibliotecas vão para drivers/<driver>/THIRD_PARTY_LICENSES.txt.
 *
 *   node scripts/build-driver.mjs                  # todos os de drivers/fontes
 *   node scripts/build-driver.mjs vvpost-driver-oracle
 *   node scripts/build-driver.mjs --check          # falha se o index.js não é o que a fonte gera
 *
 * Depois de montar, rode os testes com VVPOST_UPDATE_DRIVERS=1 para o pacote e o hash.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const sources = join(root, 'drivers', 'fontes')
const args = process.argv.slice(2)
const check = args.includes('--check')
const wanted = args.filter((a) => !a.startsWith('--'))

if (!existsSync(join(sources, 'node_modules'))) {
  console.log('instalando as versões fixadas (npm ci em drivers/fontes)')
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: sources, stdio: 'inherit', shell: process.platform === 'win32' })
}
const require = createRequire(join(sources, 'package.json'))
const esbuild = require('esbuild')

const drivers = (wanted.length ? wanted : readdirSync(sources).filter((d) => existsSync(join(sources, d, 'driver.js')))).sort()
let stale = 0
for (const id of drivers) {
  const entry = join(sources, id, 'driver.js')
  if (!existsSync(entry)) throw new Error(`${id}: falta ${relative(root, entry)}`)
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    minify: true,
    legalComments: 'none',
    metafile: true,
    write: false,
    logLevel: 'warning'
  })
  const packages = new Map()
  for (const input of Object.keys(result.metafile.inputs)) {
    const parts = input.split(/[\\/]/)
    const at = parts.lastIndexOf('node_modules')
    if (at < 0) continue
    const name = parts[at + 1]?.startsWith('@') ? `${parts[at + 1]}/${parts[at + 2]}` : parts[at + 1]
    const dir = join(process.cwd(), ...parts.slice(0, at + 1 + name.split('/').length))
    packages.set(name, dir)
  }
  const deps = [...packages.entries()].sort(([a], [b]) => a.localeCompare(b))
  const versions = deps.map(([name, dir]) => `${name}@${JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version}`)
  const banner = `// ${id}: montado por scripts/build-driver.mjs a partir de drivers/fontes/${id}/driver.js com ${versions.join(', ')}.\n// Não edite: mude a fonte e monte de novo. Licenças em THIRD_PARTY_LICENSES.txt.\n`
  const code = banner + result.outputFiles[0].text
  const licenses = deps
    .map(([name, dir]) => {
      const file = readdirSync(dir).find((f) => /^licen[cs]e/i.test(f))
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
      const text = file ? readFileSync(join(dir, file), 'utf8').trim() : `Licença: ${pkg.license}`
      return `${name}@${pkg.version} (${pkg.license})\n${'='.repeat(78)}\n\n${text}\n`
    })
    .join('\n\n')
  const out = join(root, 'drivers', id)
  const files = [
    [join(out, 'index.js'), code],
    [join(out, 'THIRD_PARTY_LICENSES.txt'), licenses]
  ]
  for (const [file, text] of files) {
    const current = existsSync(file) ? readFileSync(file, 'utf8') : ''
    if (current === text) continue
    if (check) {
      console.error(`${relative(root, file).split(sep).join('/')} desatualizado: rode node scripts/build-driver.mjs ${id}`)
      stale++
    } else writeFileSync(file, text)
  }
  console.log(`${id}: ${(code.length / 1024).toFixed(0)} KB (${versions.join(', ')})`)
}
if (stale) process.exit(1)
