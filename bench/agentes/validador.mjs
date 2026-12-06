// Variante "validador": o baseline com um validador de spec rodando no fim da sessão, sem o VVPost.
// Serve para separar, no ganho de acerto do VVPost, o que vem de ter alguém conferindo a spec do que vem
// do catálogo em si. O validador é o Redocly CLI (`lint --extends minimal`: estrutura do OpenAPI, $ref
// resolvido, YAML válido), num hook Stop do Claude Code: se a spec estiver inválida, a sessão não termina
// e o agente recebe os erros, como receberia de um CI. O hook bloqueia até 3 vezes por sessão.
// As instruções e o resto do repositório são os do baseline, mais uma linha no CLAUDE.md avisando do validador.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const VERSAO = '2.80.0'
const CACHE = join(process.env.VVPOST_BENCH_CACHE ?? join(homedir(), '.cache', 'vvpost-bench'), `redocly-${VERSAO}`)

/** O Redocly CLI fixo numa versão, instalado uma vez fora do repositório da rodada. */
export function garantirRedocly() {
  // O cli.js do pacote, rodado pelo node: o atalho de .bin é um script de shell que o Windows não roda.
  const bin = join(CACHE, 'node_modules', '@redocly', 'cli', 'bin', 'cli.js')
  if (existsSync(bin)) return bin
  mkdirSync(CACHE, { recursive: true })
  const r = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--prefix', CACHE, `@redocly/cli@${VERSAO}`], { encoding: 'utf8', shell: process.platform === 'win32' })
  if (r.status !== 0 || !existsSync(bin)) throw new Error(`não instalou o @redocly/cli@${VERSAO}: ${r.stderr || r.stdout}`)
  return bin
}

const HOOK = (bin) => `#!/usr/bin/env node
// Validador de spec do time: roda no fim de cada sessão do agente (hook Stop).
const { spawnSync } = require('node:child_process')
const { appendFileSync, readdirSync, readFileSync, writeFileSync, existsSync } = require('node:fs')
const { join } = require('node:path')
const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd()
let entrada = {}
try { entrada = JSON.parse(readFileSync(0, 'utf8') || '{}') } catch {}
const specs = existsSync(join(dir, 'openapi')) ? readdirSync(join(dir, 'openapi')).filter((f) => /\\.ya?ml$/.test(f)).map((f) => join('openapi', f)) : []
if (!specs.length) process.exit(0)
const r = spawnSync(process.execPath, [${JSON.stringify(bin)}, 'lint', ...specs, '--extends', 'minimal', '--format', 'stylish'], { cwd: dir, encoding: 'utf8' })
const contador = join(dir, '.claude', 'validador.json')
const estado = existsSync(contador) ? JSON.parse(readFileSync(contador, 'utf8')) : { execucoes: 0, bloqueios: 0, falhas: 0 }
estado.execucoes++
if (r.status !== 0) estado.falhas++
const bloquear = r.status !== 0 && estado.bloqueios < 3
if (bloquear) estado.bloqueios++
writeFileSync(contador, JSON.stringify(estado))
if (bloquear) {
  process.stderr.write('O validador de spec (Redocly CLI) recusou as specs em openapi/. Corrija antes de terminar:\\n' + (r.stdout + r.stderr).slice(-6000))
  process.exit(2)
}
`

const LINHA = `
## Validador

No fim de cada sessão, um validador de spec (Redocly CLI) confere os arquivos de \`openapi/\`. Se ele
recusar, a sessão não termina: corrija o que ele apontar.
`

/** Grava o hook e a linha do CLAUDE.md no repositório da rodada (antes do commit inicial). */
export function ajustarValidador(destino) {
  const bin = garantirRedocly()
  mkdirSync(join(destino, '.claude'), { recursive: true })
  writeFileSync(join(destino, '.claude', 'validar-spec.cjs'), HOOK(bin))
  writeFileSync(
    join(destino, '.claude', 'settings.json'),
    JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/.claude/validar-spec.cjs"', timeout: 120 }] }] } }, null, 2) + '\n'
  )
  // O estado do hook não entra no diff da rodada.
  appendFileSync(join(destino, '.gitignore'), '.claude/validador.json\n')
  writeFileSync(join(destino, 'CLAUDE.md'), readFileSync(join(destino, 'CLAUDE.md'), 'utf8').trimEnd() + '\n' + LINHA)
}

/** Quantas vezes o validador rodou, recusou e bloqueou o fim da sessão. */
export function lerValidador(destino) {
  const f = join(destino, '.claude', 'validador.json')
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { execucoes: 0, bloqueios: 0, falhas: 0 }
}
