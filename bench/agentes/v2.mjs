// Benchmark de agentes v2: um comando roda a matriz inteira (v2/matriz.json) sobre as bancadas que já existem, com os
// dois braços (sem o VVPost e com o VVPost em .obk), o manifesto da execução, o teto de custo e o resumo gerado.
// Plano: "Plano do benchmark de agentes v2"; metodologia em docs/benchmark-agentes.md.
//
//   npm run build
//   node bench/agentes/v2.mjs --fase smoke|piloto|cheia|opus [--saida <pasta>] [--celulas A-loja,B-loja]
//                             [--teto 250] [--paralelo 4] [--matriz <arquivo>] [--forcar]
//   node bench/agentes/v2.mjs --plano --fase cheia        (só mostra os comandos e as rodadas, sem rodar)
//
// Retomável: rodar o mesmo comando de novo pula as rodadas já gravadas em <saida>/<fase>/<célula>. O teto vale para a
// execução inteira (todas as fases da pasta), pelo livro-caixa <saida>/caixa.jsonl. Uma pasta guarda uma execução só:
// com outro commit do VVPost, outro Claude Code ou outras tarefas, o runner se recusa a continuar (--forcar ignora).
import './legado.mjs'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { conferir, manifesto } from './v2/manifesto.mjs'
import { gasto } from './v2/orcamento.mjs'
import { resumirV2 } from './v2/resumir.mjs'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = resolve(AQUI, '../..')

function args(a = process.argv.slice(2)) {
  const op = { fase: null, saida: null, celulas: null, teto: null, paralelo: 4, matriz: join(AQUI, 'v2/matriz.json'), forcar: false, plano: false }
  for (let i = 0; i < a.length; i++) {
    const v = a[i + 1]
    if (a[i] === '--fase') (op.fase = v), i++
    else if (a[i] === '--saida') (op.saida = resolve(v)), i++
    else if (a[i] === '--celulas') (op.celulas = v.split(',')), i++
    else if (a[i] === '--teto') (op.teto = Number(v)), i++
    else if (a[i] === '--paralelo') (op.paralelo = Number(v)), i++
    else if (a[i] === '--matriz') (op.matriz = resolve(v)), i++
    else if (a[i] === '--forcar') op.forcar = true
    else if (a[i] === '--plano') op.plano = true
    else throw new Error(`opção desconhecida: ${a[i]}`)
  }
  if (!op.fase) throw new Error('falta --fase (smoke, piloto, cheia ou opus)')
  return op
}

/** As células da fase, com as rodadas de cada uma. */
export function celulasDaFase(matriz, fase, filtro = null) {
  const f = matriz.fases[fase]
  if (!f) throw new Error(`fase desconhecida: ${fase} (${Object.keys(matriz.fases).join(', ')})`)
  return matriz.celulas
    .filter((c) => (!filtro || filtro.includes(c.id)) && (f.so !== 'opus' || c.opus))
    .map((c) => ({ ...c, rodadasDaFase: f.rodadas ?? (f.so === 'opus' ? c.opus : c.rodadas) }))
}

/** O comando de uma célula: a bancada que já existe, com os dois braços e o projeto do VVPost em .obk. */
export function comando(c, { modelo, saida, paralelo }) {
  const n = String(c.rodadasDaFase)
  const comum = ['--modelo', modelo, '--saida', saida]
  const bracos = (c.variantes ?? ['baseline', 'vvpost']).join(',')
  switch (c.bancada) {
    case 'loja':
      return [join(AQUI, 'rodar.mjs'), '--tarefas', c.tarefas.join(','), '--variantes', bracos, '--rodadas', n, '--paralelo', String(paralelo), '--obk', ...(c.stack ? ['--stack', c.stack] : []), ...comum]
    case 'reais':
      return [join(AQUI, 'reais/rodar.mjs'), '--repo', c.repo, '--tarefas', c.tarefas.join(','), '--variantes', bracos, '--rodadas', n, '--paralelo', String(paralelo), '--obk', ...comum]
    case 'realworld':
      return [join(AQUI, 'realworld/rodar.mjs'), '--stacks', c.stacks.join(','), '--tarefas', c.tarefas.join(','), '--variantes', bracos, '--rodadas', n, '--paralelo', String(paralelo), '--obk', ...comum]
    case 'prolongado':
      return [join(AQUI, 'prolongado.mjs'), '--series', n, '--variantes', bracos, '--obk', ...comum]
    case 'escala':
      return [join(AQUI, 'escala.mjs'), '--n', c.ns.join(','), '--rodadas', n, '--variantes', bracos, '--paralelo', String(paralelo), '--obk', ...comum]
    case 'formato':
      return [join(AQUI, 'formato.mjs'), '--formatos', c.formatos.join(','), '--rodadas', n, '--paralelo', String(paralelo), ...comum]
    case 'grandes':
      return [join(AQUI, 'grandes/agentes.mjs'), '--repos', c.repos.join(','), '--formatos', c.formatos.join(','), '--rodadas', n, '--paralelo', String(paralelo), ...(c.contratos ? ['--contratos', c.contratos] : []), ...comum]
    default:
      throw new Error(`${c.id}: bancada desconhecida ${c.bancada}`)
  }
}

async function main() {
  const op = args()
  const matriz = JSON.parse(readFileSync(op.matriz, 'utf8'))
  const fase = matriz.fases[op.fase]
  const modelo = matriz.modelos[fase?.modelo] ?? fase?.modelo
  const celulas = celulasDaFase(matriz, op.fase, op.celulas)
  const teto = op.teto ?? matriz.teto
  const saida = op.saida ?? join(AQUI, 'resultados', `${new Date().toISOString().slice(0, 10)}-v2`)
  const pastaFase = join(saida, op.fase)
  const plano = celulas.map((c) => ({ id: c.id, rodadas: c.rodadasDaFase, argv: comando(c, { modelo, saida: join(pastaFase, c.id), paralelo: op.paralelo }) }))
  if (op.plano) {
    for (const p of plano) console.log(`${p.id} (${p.rodadas} por tarefa e braço): node ${p.argv.map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(' ')}`)
    return
  }
  if (!existsSync(join(RAIZ, 'out/main/cli.js'))) throw new Error('rode npm run build antes')
  mkdirSync(pastaFase, { recursive: true })
  // O manifesto da fase, conferido contra o da primeira fase desta pasta (a execução é uma só).
  const atual = manifesto({ fase: op.fase, modelo, matriz, teto, paralelo: op.paralelo, celulas: celulas.map((c) => c.id) })
  const primeiro = join(saida, 'manifesto.json')
  if (existsSync(primeiro)) {
    const dif = conferir(JSON.parse(readFileSync(primeiro, 'utf8')), atual)
    if (dif.length && !op.forcar) throw new Error(`a pasta ${saida} é de outra execução:\n  ${dif.join('\n  ')}\nuse outra --saida (ou --forcar)`)
  } else writeFileSync(primeiro, JSON.stringify(atual, null, 2) + '\n')
  writeFileSync(join(pastaFase, 'manifesto.json'), JSON.stringify(atual, null, 2) + '\n')
  const caixa = join(saida, 'caixa.jsonl')
  const env = { ...process.env, BENCH_CAIXA: caixa, BENCH_TETO_USD: String(teto) }
  console.log(`v2 ${op.fase}: ${celulas.length} células, modelo ${modelo}, teto US$ ${teto} (gasto até aqui US$ ${gasto(caixa).toFixed(2)})`)
  for (const p of plano) {
    if (gasto(caixa) >= teto) {
      console.log(`${p.id}: fora, o teto de US$ ${teto} foi atingido`)
      continue
    }
    console.log(`\n== ${p.id} ==`)
    mkdirSync(join(pastaFase, p.id), { recursive: true })
    const r = spawnSync(process.execPath, p.argv, { stdio: 'inherit', env, cwd: RAIZ })
    // Uma célula que caiu (erro da bancada, não do agente) não para as outras: o resumo mostra o que falta.
    if (r.status !== 0) console.error(`${p.id}: a bancada saiu com ${r.status}`)
  }
  const resumo = resumirV2(saida)
  console.log(`\nResumo em ${join(saida, 'resumo.md')} (US$ ${resumo.custoTotalUsd.toFixed(2)} gastos)`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e.message ?? e)
    process.exit(1)
  })
}
