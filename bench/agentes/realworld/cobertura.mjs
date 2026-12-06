// Cobertura dos extratores do VVPost na API RealWorld, sem modelo: em cada uma das 6 stacks, as rotas que os extratores
// acham no código contra as 19 da especificação. Acerto é a rota da especificação achada; falta, a que não foi achada;
// falso positivo, a rota achada que a especificação não tem (e que o código não serve). A régua é a especificação, a
// mesma em todas as stacks, então o resultado compara os extratores entre linguagens.
//
//   node bench/agentes/realworld/cobertura.mjs [--stacks express,gin] [--cache <pasta>] [--saida <pasta>]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { comparar, normalizar, ROTAS, STACKS } from './repos.mjs'

const RAIZ = resolve(fileURLToPath(import.meta.url), '../../../..')
const jiti = createJiti(import.meta.url)
const { readBackendFacts } = await jiti.import(join(RAIZ, 'packages/core/src/docs/facts/read.ts'))
const { EXTRACTOR_SOURCES } = await jiti.import(join(RAIZ, 'packages/extractors/src/index.ts'))

const arg = (n) => {
  const i = process.argv.indexOf(n)
  return i > 0 ? process.argv[i + 1] : undefined
}
const filtro = arg('--stacks')?.split(',')
const cache = resolve(arg('--cache') ?? join(tmpdir(), 'vvpost-realworld'))
const saida = resolve(arg('--saida') ?? join(RAIZ, 'bench/agentes/resultados', `${new Date().toISOString().slice(0, 10)}-realworld-cobertura`))
mkdirSync(cache, { recursive: true })
mkdirSync(saida, { recursive: true })
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const fixados = existsSync(join(saida, 'commits.json')) ? JSON.parse(readFileSync(join(saida, 'commits.json'), 'utf8')) : {}

const linhas = []
for (const s of STACKS.filter((x) => !filtro || filtro.includes(x.id))) {
  const dir = join(cache, s.id)
  if (!existsSync(dir)) git(cache, 'clone', '--quiet', s.url, s.id)
  git(dir, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', s.commit ?? fixados[s.id] ?? 'HEAD')
  fixados[s.id] = git(dir, 'rev-parse', 'HEAD')
  const { facts } = await readBackendFacts(dir, { sources: EXTRACTOR_SOURCES, kinds: ['route'] })
  const rotas = facts.filter((f) => f.kind === 'route')
  const r = comparar(rotas.map((f) => f.name), s.prefixo)
  const onde = (rota) => rotas.filter((f) => comparar([f.name], s.prefixo).falsosPositivos.includes(rota)).map((f) => `${f.file}:${f.line}`)
  linhas.push({ id: s.id, linguagem: s.linguagem, commit: fixados[s.id], achadas: rotas.length, acertos: r.acertos.length, faltas: r.faltas, falsosPositivos: r.falsosPositivos.map((rota) => ({ rota, onde: onde(rota) })) })
  console.log(`${s.id}: ${r.acertos.length}/${ROTAS.length} rotas, ${r.falsosPositivos.length} falsos positivos`)
}
writeFileSync(join(saida, 'commits.json'), `${JSON.stringify(fixados, null, 2)}\n`)
writeFileSync(join(saida, 'cobertura.json'), `${JSON.stringify(linhas, null, 2)}\n`)
const md = [
  '# Extratores na API RealWorld: rotas achadas × especificação',
  '',
  `Gerado por \`bench/agentes/realworld/cobertura.mjs\`. A régua são as ${ROTAS.length} rotas da especificação RealWorld, iguais nas 6 stacks.`,
  '',
  '| Stack | Linguagem | Commit | Rotas certas | Faltas | Falsos positivos |',
  '| --- | --- | --- | --- | --- | --- |',
  ...linhas.map((l) => `| ${l.id} | ${l.linguagem} | ${l.commit.slice(0, 7)} | ${l.acertos}/${ROTAS.length} | ${l.faltas.join(', ') || '—'} | ${l.falsosPositivos.map((f) => f.rota).join(', ') || '—'} |`)
]
writeFileSync(join(saida, 'cobertura.md'), `${md.join('\n')}\n`)
