// O braço do VVPost em .obk (benchmark v2): o projeto do VVPost de cada rodada é convertido para Open Backend antes de
// o agente começar, como o `vvpost migrate --obk` deixa um projeto de verdade. As correções foram escritas para os
// arquivos em JSON: depois da rodada (com o diff já gravado em .obk), `paraJson` faz o caminho de volta numa cópia
// que só a correção vê.
import './legado.mjs'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const STATUS_ANTES = 'vvpost-bench-status-antes'

/** O git status --porcelain do repositório da rodada: o de antes da volta para JSON, no braço em .obk. */
export function statusDaRodada(repo) {
  const git = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
  const antes = git ? join(resolve(repo, git), STATUS_ANTES) : ''
  if (antes && existsSync(antes)) return readFileSync(antes, 'utf8').trim()
  return spawnSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
}

const CLI = join(resolve(dirname(fileURLToPath(import.meta.url)), '../..'), 'out/main/cli.js')

function migrar(ws, flag) {
  const r = spawnSync(process.execPath, [CLI, 'migrate', flag, '--workspace', ws, '--json', '-'], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`vvpost migrate ${flag} em ${ws}: ${r.stderr || r.stdout}`)
  return JSON.parse(r.stdout)
}

/** O projeto do VVPost em `ws` passa a .obk. Um arquivo que não converte sem perda derruba a rodada (é bug do .obk). */
export function paraObk(ws) {
  const { converted, skipped } = migrar(ws, '--obk')
  if (skipped.length) throw new Error(`não converteu para .obk: ${skipped.map((s) => `${s.file} (${s.reason})`).join('; ')}`)
  return converted.length
}

/** O caminho de volta, para a correção: cada .obk do projeto em `ws` vira o par em JSON. */
export function paraJson(ws) {
  // O que o agente mudou, antes da volta para JSON (que apaga os .obk e cria os .json): as correções que conferem o
  // repositório intacto leem daqui, e não do git status de depois da conversão.
  const repo = resolve(ws, '..')
  const st = spawnSync('git', ['status', '--porcelain'], { cwd: repo, encoding: 'utf8' }).stdout ?? ''
  const git = spawnSync('git', ['rev-parse', '--git-dir'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
  if (git) writeFileSync(join(resolve(repo, git), STATUS_ANTES), st)
  const { converted, skipped } = migrar(ws, '--to-json')
  return { convertidos: converted.length, ficaram: skipped }
}
