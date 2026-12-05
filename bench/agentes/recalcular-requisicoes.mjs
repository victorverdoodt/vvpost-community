// Recalcula, a partir das transcrições já salvas, as medidas que o resumir.mjs passou a mostrar (requisições ao
// modelo, contexto da 1ª requisição, cache escrito e custo por rodada correta) para todas as pastas de resultados,
// sem rodar nenhum agente. Grava resultados/requisicoes.md e resultados/requisicoes.json.
//   node bench/agentes/recalcular-requisicoes.mjs
// Uma linha por pasta e variante, somando as tarefas da pasta; o json traz também cada tarefa.
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { custoPorAcerto, medirRequisicoes } from './requisicoes.mjs'

const raiz = join(dirname(fileURLToPath(import.meta.url)), 'resultados')
const jsonl = (arq) => readFileSync(arq, 'utf8').split('\n').filter(Boolean)
const medirArquivo = (arq) => (existsSync(arq) ? medirRequisicoes(jsonl(arq)) : null)
const transcricoes = (pasta) => {
  if (!existsSync(pasta)) return []
  const out = []
  for (const n of readdirSync(pasta)) {
    const p = join(pasta, n)
    if (statSync(p).isDirectory()) out.push(...transcricoes(p))
    else if (n === 'transcricao.jsonl') out.push(p)
  }
  return out
}

// Pasta de rodadas avulsas (rodar.mjs): cada linha de rodadas.jsonl tem a transcrição em rodadas/<rodada>/.
function deRodadas(pasta) {
  return jsonl(join(pasta, 'rodadas.jsonl')).map((l) => {
    const r = JSON.parse(l)
    const m = typeof r.requisicoes === 'number' ? r : medirArquivo(join(pasta, 'rodadas', r.rodada ?? '', 'transcricao.jsonl'))
    return { tarefa: r.tarefa, variante: r.variante, ok: !!r.qualidade?.ok, custoUsd: r.custoUsd, passos: r.passos, escritaCache: r.tokens?.escritaCache, ...(m && { requisicoes: m.requisicoes, contexto1Turno: m.contexto1Turno, ferramentasPorRequisicao: m.ferramentasPorRequisicao }) }
  })
}

// Pasta de séries (servico.mjs, prolongado.mjs): uma linha por etapa; a etapa pode ter mais de uma sessão (a do
// OpenSpec aprova a proposta numa sessão à parte), e todas somam requisições. A nota fica na série, não na etapa.
function deSeries(pasta) {
  return jsonl(join(pasta, 'serie.jsonl')).map((l) => {
    const r = JSON.parse(l)
    const dir = join(pasta, 'series', r.serie, r.tarefa)
    const ms = transcricoes(dir).map(medirArquivo).filter(Boolean)
    const principal = medirArquivo(join(dir, 'transcricao.jsonl'))
    const req = ms.reduce((a, m) => a + m.requisicoes, 0)
    return { tarefa: r.tarefa, variante: r.braco, ok: null, custoUsd: r.custoUsd, passos: r.passos, escritaCache: r.tokens?.escritaCache, ...(ms.length && { requisicoes: req, contexto1Turno: (principal ?? ms[0]).contexto1Turno, ferramentasPorRequisicao: r.passos / req }) }
  })
}

// Pasta das perguntas de busca (busca.mjs): rodadas/<pergunta>.<variante>.<n>/resultado.json com as métricas.
function deBusca(pasta) {
  return readdirSync(join(pasta, 'rodadas')).filter((n) => existsSync(join(pasta, 'rodadas', n, 'resultado.json'))).map((n) => {
    const r = JSON.parse(readFileSync(join(pasta, 'rodadas', n, 'resultado.json'), 'utf8'))
    const x = r.metricas ?? {}
    const m = typeof x.requisicoes === 'number' ? x : medirArquivo(join(pasta, 'rodadas', n, 'transcricao.jsonl'))
    return { tarefa: r.pergunta, variante: r.variante, ok: !!r.ok, custoUsd: x.custoUsd, passos: x.passos, escritaCache: x.tokens?.escritaCache, ...(m && { requisicoes: m.requisicoes, contexto1Turno: m.contexto1Turno, ferramentasPorRequisicao: m.ferramentasPorRequisicao }) }
  })
}

const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
function grupo(rs) {
  const com = rs.filter((r) => typeof r.requisicoes === 'number')
  const num = (k, xs = rs) => media(xs.map((r) => r[k]).filter((x) => typeof x === 'number'))
  const notas = rs.every((r) => r.ok !== null)
  return {
    n: rs.length,
    corretas: notas ? rs.filter((r) => r.ok).length : null,
    comTranscricao: com.length,
    passos: num('passos'),
    requisicoes: num('requisicoes', com),
    ferramentasPorRequisicao: num('ferramentasPorRequisicao', com),
    contexto1Turno: num('contexto1Turno', com),
    escritaCache: num('escritaCache'),
    custoUsd: rs.every((r) => typeof r.custoUsd === 'number') ? num('custoUsd') : null,
    custoPorAcerto: notas ? custoPorAcerto(rs.map((r) => ({ custoUsd: r.custoUsd, qualidade: { ok: r.ok } }))) : null
  }
}
// O lado de referência do Δ: sem o VVPost (baseline ou o cofre corporativo, como no resumir.mjs), nas séries o braço
// sem spec, e nas perguntas de busca o grep puro (ou, sem ele, a busca por palavra contra a por sentido).
const semDe = (variantes) => ['baseline', 'cofre', 'sem-spec', 'grep', 'busca'].find((v) => variantes.includes(v))

const pastas = readdirSync(raiz).filter((n) => statSync(join(raiz, n)).isDirectory()).sort()
const saida = { geradoEm: new Date().toISOString(), pastas: {} }
for (const nome of pastas) {
  const pasta = join(raiz, nome)
  const rs = existsSync(join(pasta, 'rodadas.jsonl')) ? deRodadas(pasta) : existsSync(join(pasta, 'serie.jsonl')) ? deSeries(pasta) : existsSync(join(pasta, 'rodadas')) ? deBusca(pasta) : null
  if (!rs?.length) {
    saida.pastas[nome] = { semAgente: true }
    continue
  }
  const variantes = [...new Set(rs.map((r) => r.variante))]
  const sem = semDe(variantes)
  const todas = Object.fromEntries(variantes.map((v) => [v, grupo(rs.filter((r) => r.variante === v))]))
  const tarefas = {}
  for (const t of [...new Set(rs.map((r) => r.tarefa))]) tarefas[t] = Object.fromEntries(variantes.filter((v) => rs.some((r) => r.tarefa === t && r.variante === v)).map((v) => [v, grupo(rs.filter((r) => r.tarefa === t && r.variante === v))]))
  saida.pastas[nome] = { sem: sem ?? null, todas, tarefas }
}
writeFileSync(join(raiz, 'requisicoes.json'), JSON.stringify(saida, null, 2) + '\n')

const fmt = (x, d = 1) => (x == null ? '—' : x.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }))
const usd = (x) => (x == null ? '—' : `US$ ${fmt(x, 3)}`)
const mais = (x, d = 1) => (x == null ? '' : `${x > 0 ? '+' : ''}${fmt(x, d)}`)
const nomes = Object.keys(saida.pastas)
const comAgente = nomes.filter((n) => !saida.pastas[n].semAgente)
const linhas = [
  '# Requisições ao modelo e custo por rodada correta, em todos os resultados',
  '',
  `Recalculado das transcrições salvas por \`recalcular-requisicoes.mjs\`, sem rodar agente: ${nomes.length} pastas, ${comAgente.length} com rodadas de agente.`,
  'Uma linha por pasta e variante, somando as tarefas da pasta (média por rodada). Cada requisição ao modelo relê o',
  'contexto inteiro, então o custo acompanha prefixo × requisições, e não os passos: várias ferramentas no mesmo lote',
  'saem de uma requisição só. "Δ" é a variante menos o lado de referência da mesma pasta (sem o VVPost; nas séries, o braço sem spec; nas perguntas de busca, o grep). Nas séries (uma etapa por',
  'linha) a nota é da série inteira, então não há custo por rodada correta.',
  '',
  '| Pasta | Variante | Rodadas | Corretas | Passos | Requisições | Δ requisições | Ferram./req. | Contexto da 1ª req. | Δ 1ª req. | Cache escrito | Custo | Custo por correta |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |'
]
for (const n of nomes) {
  const p = saida.pastas[n]
  if (p.semAgente) continue
  const base = p.sem ? p.todas[p.sem] : null
  for (const [v, g] of Object.entries(p.todas)) {
    const delta = (k) => (base && v !== p.sem && g[k] != null && base[k] != null ? g[k] - base[k] : null)
    const semTr = g.comTranscricao < g.n ? ` (${g.comTranscricao} com transcrição)` : ''
    linhas.push(`| ${n} | ${v} | ${g.n}${semTr} | ${g.corretas ?? '—'} | ${fmt(g.passos)} | ${fmt(g.requisicoes)} | ${mais(delta('requisicoes'))} | ${fmt(g.ferramentasPorRequisicao, 2)} | ${g.contexto1Turno == null ? '—' : `${fmt(g.contexto1Turno / 1000)} mil`} | ${delta('contexto1Turno') == null ? '' : `${mais(delta('contexto1Turno') / 1000)} mil`} | ${g.escritaCache == null ? '—' : `${fmt(g.escritaCache / 1000)} mil`} | ${usd(g.custoUsd)} | ${usd(g.custoPorAcerto)} |`)
  }
}
const semAgente = nomes.filter((n) => saida.pastas[n].semAgente)
linhas.push('', `Sem rodadas de agente (medidas sem modelo): ${semAgente.map((n) => `\`${n}\``).join(', ')}.`, '')
writeFileSync(join(raiz, 'requisicoes.md'), linhas.join('\n'))
console.log(`${nomes.length} pastas, ${comAgente.length} com rodadas de agente: resultados/requisicoes.md e requisicoes.json`)
