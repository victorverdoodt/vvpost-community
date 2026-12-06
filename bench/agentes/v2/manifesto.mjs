// O manifesto da execução do benchmark v2: tudo o que fixa a medição, gravado antes da primeira rodada. Outra pessoa,
// com o mesmo commit e o mesmo comando, refaz a medição (plano do v2, "Tudo fixado e gravado num manifesto").
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { arch, cpus, hostname, platform, release, totalmem } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BLOQUEADAS, claudeBin, PERMITIDAS } from '../rodar.mjs'
import { REPOS } from '../reais/repos.mjs'
import { STACKS } from '../realworld/repos.mjs'

const AQUI = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const RAIZ = resolve(AQUI, '../..')
const sha = (t) => createHash('sha256').update(t).digest('hex')
const run = (cmd, args, cwd = RAIZ) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32' && cmd !== 'git' })
  return r.status === 0 ? r.stdout.trim() : null
}

function arquivos(dir, filtro) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) return n === 'resultados' || n === 'node_modules' ? [] : arquivos(p, filtro)
    return filtro(p) ? [p] : []
  })
}

/** Hash de cada arquivo (caminho relativo a bench/agentes) e um hash só do conjunto. */
function hashes(lista) {
  const porArquivo = Object.fromEntries(lista.sort().map((p) => [relative(AQUI, p).replaceAll('\\', '/'), sha(readFileSync(p))]))
  return { total: sha(JSON.stringify(porArquivo)), arquivos: porArquivo }
}

export function manifesto({ fase, modelo, matriz, teto, paralelo, celulas }) {
  const commit = run('git', ['rev-parse', 'HEAD'])
  const sujo = (run('git', ['status', '--porcelain', '--', 'bench', 'src', 'packages', 'plugins']) ?? '').split('\n').filter(Boolean)
  const versao = JSON.parse(readFileSync(join(RAIZ, 'package.json'), 'utf8')).version
  return {
    criado: new Date().toISOString(),
    fase,
    vvpost: { commit, versao, alteradosSemCommit: sujo },
    // A versão do extrator é a do VVPost: os extratores oficiais saem desta árvore (scripts/build-official-extractors.mjs).
    extratores: versao,
    claudeCode: run(claudeBin(), ['--version']),
    modelo,
    node: process.version,
    sistema: { plataforma: platform(), versao: release(), arquitetura: arch(), maquina: hostname(), cpus: cpus().length, memoriaGb: Math.round(totalmem() / 2 ** 30) },
    repositorios: {
      reais: Object.fromEntries(Object.values(REPOS).map((r) => [r.nome, { url: r.url, commit: r.commit }])),
      realworld: Object.fromEntries(STACKS.map((s) => [s.id, { url: s.url, commit: s.commit }]))
    },
    // O texto de cada tarefa e o código das correções: mudou um, é outra medição.
    tarefas: hashes(arquivos(AQUI, (p) => /[\\/](tarefas|serie|mudancas)[\\/][^\\/]+\.md$/.test(p))),
    correcao: hashes(arquivos(AQUI, (p) => /\.(mjs|py|hurl)$/.test(p) && !/[\\/]v2[\\/]/.test(p))),
    permitidas: PERMITIDAS,
    bloqueadas: BLOQUEADAS,
    limiteTurnos: 80,
    paralelo,
    ordem: 'intercalada: rodada, tarefa, braço (cada bancada)',
    teto,
    matriz: { hash: sha(JSON.stringify(matriz)), celulas }
  }
}

/**
 * Uma execução não junta medições de commits diferentes: o manifesto gravado na pasta tem de bater com o de agora no
 * commit do VVPost, no Claude Code, no modelo e nos hashes das tarefas e da correção.
 */
export function conferir(antigo, novo) {
  const campos = [
    ['vvpost.commit', (m) => m.vvpost.commit],
    ['claudeCode', (m) => m.claudeCode],
    ['tarefas', (m) => m.tarefas.total],
    ['correcao', (m) => m.correcao.total]
  ]
  return campos.filter(([, f]) => f(antigo) !== f(novo)).map(([nome, f]) => `${nome}: ${f(antigo)} → ${f(novo)}`)
}
