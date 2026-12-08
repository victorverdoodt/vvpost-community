#!/usr/bin/env node
/**
 * Os .md do repositório e o contrato do backend do próprio VVPost (vvpost/contrato.obk), com o extrator de Node.js
 * montado da fonte (packages/extractors): o núcleo não lê código, e as tabelas do {{> facts}} e o lint do contrato
 * precisam dele. O extrator vai para node_modules/.cache/vvpost-docs (fora do Git), que serve de pasta de usuário só
 * para estes comandos: o VVPost instalado na máquina não é tocado.
 *
 *   node scripts/docs.mjs            # regenera a tabela do benchmark, os .md e os diagramas, e atualiza o contrato
 *   node scripts/docs.mjs --check    # só confere (o gate do CI): sai com 1 se algo está atrás
 *
 * Precisa do build (out/main/cli.js).
 */
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const check = process.argv.includes('--check')
const cli = join(root, 'out', 'main', 'cli.js')
if (!existsSync(cli)) {
  console.error('docs: rode npm run build antes')
  process.exit(2)
}

const userData = join(root, 'node_modules', '.cache', 'vvpost-docs')
const work = mkdtempSync(join(tmpdir(), 'vvpost-docs-extractors-'))
try {
  const built = spawnSync(process.execPath, [join(root, 'scripts', 'build-official-extractors.mjs'), work], { cwd: root, encoding: 'utf8' })
  if (built.status !== 0) {
    process.stderr.write(built.stdout + built.stderr)
    process.exit(built.status ?? 1)
  }
  rmSync(join(userData, 'plugins'), { recursive: true, force: true })
  cpSync(join(work, 'vvpost-extractor-node'), join(userData, 'plugins', 'vvpost-extractor-node'), { recursive: true })
} finally {
  rmSync(work, { recursive: true, force: true })
}

// A tabela do benchmark sai dos resultados brutos (bench/agentes/numeros.mjs) e as páginas a citam por {{> table}}.
const numeros = spawnSync(process.execPath, [join(root, 'bench', 'agentes', 'numeros.mjs'), '--write'], { cwd: root, stdio: 'inherit' })
if (numeros.status !== 0) process.exit(numeros.status ?? 1)

const env = { ...process.env, VVPOST_USER_DATA: userData }
const run = (args) => spawnSync(process.execPath, [cli, ...args, '--workspace', 'vvpost'], { cwd: root, env, stdio: 'inherit' }).status ?? 1
let status = run(['backend', 'sync', ...(check ? ['--check'] : [])])
status = run(['docs', 'files', ...(check ? ['--check'] : [])]) || status
process.exit(status)
