// Variante "disco": o VVPost fora do laço do agente. O repositório é o da variante vvpost (o projeto do VVPost em
// `api/`, as chaves no cofre, o `vvpost` no PATH), mas sem o servidor MCP: o agente lê um mapa denso do projeto
// (`.vvpost/MAPA.txt`, mapa.mjs), edita fluxos, schemas e páginas direto no disco, no mesmo lote do código, e um
// portão confere no fim da sessão (hook Stop do Claude Code), fora do turno do modelo.
//
// O portão é diferencial: só acusa o que a sessão introduziu, para não bloquear por dívida que o workspace já tinha.
//   1. `vvpost validate --lint`: os problemas que não estavam no início (comparados sem o número da linha);
//   2. `vvpost sync --code --check --since <commit inicial>`: código mudado sem a documentação, contra o commit
//      inicial e não o HEAD (depois de um commit, o HEAD esconderia a doc velha);
//   3. `vvpost guard` sobre um índice temporário com tudo: valor de segredo do cofre escrito num arquivo, novo ou não.
// Bloqueia até 3 vezes por sessão, com no máximo 1.500 caracteres de motivo. O mapa e o estado do portão não entram
// no diff da rodada.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { mapa } from './mapa.mjs'

const REGRA = `<!-- vvpost:docs -->
## Documentação (VVPost)

A documentação é o projeto do VVPost em \`api/\`: fluxos (\`*.flow.vvpost.json\`), \`schemas/\`, ambientes e páginas em
\`api/docs/\`. Edite esses arquivos direto, junto com o código e no mesmo lote. O mapa (uma linha por objeto) está em
\`.vvpost/MAPA.txt\`. \`vvpost sync --code\` aplica no catálogo o que veio do código e lista o que falta nas páginas.
No fim da sessão um portão confere a documentação; se ele recusar, corrija o que apontar.
Chamar uma API do catálogo: \`vvpost call <conector>.<endpoint> --env <amb>\` (sozinho lista), nunca \`curl\`: a
credencial sai do cofre. Nunca escreva valores de credenciais.
`

const HOOK = (cli) => `#!/usr/bin/env node
// Portão do VVPost no fim da sessão (hook Stop): só o que a sessão introduziu.
const { spawnSync } = require('node:child_process')
const { existsSync, readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd()
const t0 = Date.now()
const vv = (args, cwd = dir) => spawnSync(process.execPath, [${JSON.stringify(cli)}, ...args], { cwd, encoding: 'utf8', env: process.env })
const sem = (s) => s.split('\\n').map((l) => l.replace(/:\\d+:/g, ':').replace(/\\(node:\\d+\\)/g, '(node)').trim()).filter((l) => l && !/problems? in workspace|Workspace ok:/.test(l))
const base = new Set(existsSync(join(dir, '.claude', 'portao-base.txt')) ? sem(readFileSync(join(dir, '.claude', 'portao-base.txt'), 'utf8')) : [])
const inicio = spawnSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { cwd: dir, encoding: 'utf8' }).stdout.trim().split('\\n')[0]
const lint = vv(['validate', '--lint'])
const novos = (lint.stdout + lint.stderr).split('\\n').filter((l) => l.trim() && !base.has(sem(l)[0] ?? ''))
  .filter((l) => !/problems? in workspace|Workspace ok:/.test(l))
const sync = vv(['sync', '--code', '--check', ...(inicio ? ['--since', inicio] : [])])
// O guard confere o índice do Git: num índice temporário com tudo (inclusive arquivo novo), o índice da rodada fica intacto.
const { copyFileSync, rmSync } = require('node:fs')
const idx = join(dir, '.claude', 'portao.index')
try { copyFileSync(join(dir, '.git', 'index'), idx) } catch {}
const envIdx = { ...process.env, GIT_INDEX_FILE: idx }
spawnSync('git', ['add', '-A'], { cwd: dir, env: envIdx })
const guard = spawnSync(process.execPath, [${JSON.stringify(cli)}, 'guard'], { cwd: join(dir, 'api'), encoding: 'utf8', env: envIdx })
rmSync(idx, { force: true })
const motivos = []
if (novos.length) motivos.push('vvpost validate --lint (novos):\\n' + novos.join('\\n'))
if (sync.status !== 0) motivos.push('vvpost sync --code --check:\\n' + (sync.stdout + sync.stderr).trim())
if (guard.status !== 0) motivos.push('vvpost guard:\\n' + (guard.stdout + guard.stderr).trim())
const contador = join(dir, '.claude', 'portao.json')
const estado = existsSync(contador) ? JSON.parse(readFileSync(contador, 'utf8')) : { execucoes: 0, bloqueios: 0, falhas: 0, caracteres: 0, ms: 0 }
estado.execucoes++
estado.ms = (estado.ms ?? 0) + (Date.now() - t0)
if (motivos.length) estado.falhas++
const bloquear = motivos.length > 0 && estado.bloqueios < 3
const texto = ('O portão do VVPost recusou a documentação. Corrija antes de terminar:\\n' + motivos.join('\\n\\n')).slice(0, 1500)
if (bloquear) { estado.bloqueios++; estado.caracteres += texto.length }
writeFileSync(contador, JSON.stringify(estado))
if (bloquear) { process.stderr.write(texto); process.exit(2) }
`

/** Grava a regra curta, o mapa e o hook no repositório da rodada (antes do commit inicial; a foto do lint vem depois, em fotoDisco). */
export function ajustarDisco(destino, cli) {
  const claude = readFileSync(join(destino, 'CLAUDE.md'), 'utf8')
  const i = claude.indexOf('<!-- vvpost:docs -->')
  const topo = (i >= 0 ? claude.slice(0, i) : claude).replace(' (servidor MCP `vvpost`)', '')
  writeFileSync(join(destino, 'CLAUDE.md'), topo.trimEnd() + '\n\n' + REGRA)
  mkdirSync(join(destino, '.vvpost'), { recursive: true })
  writeFileSync(join(destino, '.vvpost', 'MAPA.txt'), mapa(join(destino, 'api')))
  mkdirSync(join(destino, '.claude'), { recursive: true })
  writeFileSync(join(destino, '.claude', 'portao.cjs'), HOOK(cli))
  writeFileSync(
    join(destino, '.claude', 'settings.json'),
    JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR/.claude/portao.cjs"', timeout: 120 }] }] } }, null, 2) + '\n'
  )
  appendFileSync(join(destino, '.gitignore'), '.claude/portao.json\n.claude/portao-base.txt\n.claude/portao.index\n.vvpost/MAPA.txt\n')
}

/**
 * A foto do lint inicial, com o repositório já em Git: os achados do código (erro que nenhum exemplo cita, por exemplo)
 * só aparecem com o repositório, e a foto tirada antes contava todos eles como novos no primeiro Stop.
 */
export function fotoDisco(destino, cli, env = process.env) {
  // O mesmo ambiente do portão (VVPOST_USER_DATA com os extratores): sem ele, a foto sai sem os achados do código e o
  // primeiro Stop os conta como novos. O pid nos avisos dos plugins o portão ignora (sem()).
  const lint = spawnSync(process.execPath, [cli, 'validate', '--lint'], { cwd: destino, encoding: 'utf8', env })
  writeFileSync(join(destino, '.claude', 'portao-base.txt'), lint.stdout + lint.stderr)
}

/** Quantas vezes o portão rodou, recusou e bloqueou o fim da sessão, quanto texto devolveu ao agente e quanto tempo levou. */
export function lerPortao(destino) {
  const f = join(destino, '.claude', 'portao.json')
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : { execucoes: 0, bloqueios: 0, falhas: 0, caracteres: 0, ms: 0 }
}
