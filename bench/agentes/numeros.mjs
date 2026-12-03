// O número de cada tarefa (a tabela de docs/benchmark-agentes(.pt-BR).md, seção "O número de cada
// tarefa", de onde saem o gráfico do README e o do site) tirado dos resultados brutos: cada linha de
// numeros.json diz de que medição vem cada variante, e o custo médio e as rodadas corretas saem do
// rodadas.jsonl dela. Assim a doc não diverge do que foi medido.
//   node bench/agentes/numeros.mjs     imprime as linhas da tabela nos dois idiomas
// O teste test/benchmark-numeros.test.ts confere que as tabelas da doc são estas.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const aqui = dirname(fileURLToPath(import.meta.url))

function medida(pasta, tarefa, variante) {
  const linhas = readFileSync(join(aqui, 'resultados', pasta, 'rodadas.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const r = linhas.filter((x) => x.tarefa === tarefa && x.variante === variante)
  if (!r.length) throw new Error(`${pasta} não tem ${tarefa}/${variante}`)
  return { custo: r.reduce((s, x) => s + (x.custoUsd ?? 0), 0) / r.length, certas: r.filter((x) => x.qualidade?.ok).length, n: r.length }
}

const EMPATE = { pt: 'empate', en: 'tie' }

/** As linhas da tabela, em ordem de custo sem o VVPost, no formato da doc do idioma. */
export function linhas(lingua) {
  const dados = JSON.parse(readFileSync(join(aqui, 'numeros.json'), 'utf8'))
  const decimal = lingua === 'pt' ? ',' : '.'
  const num = (v) => v.toFixed(2).replace('.', decimal)
  return dados.tarefas
    .map((t) => ({ ...t, sem: medida(t.sem, t.tarefa, 'baseline'), com: medida(t.com, t.tarefa, 'vvpost') }))
    .sort((a, b) => a.sem.custo - b.sem.custo)
    .map((l) => {
      const d = Math.round(((l.com.custo - l.sem.custo) / l.sem.custo) * 100)
      const dif = Math.abs(d) < 1 ? EMPATE[lingua] : `${d > 0 ? '+' : '−'}${Math.abs(d)}%`
      return `| ${l.rotulo[lingua]} | US$ ${num(l.sem.custo)} | US$ ${num(l.com.custo)} | ${dif} | ${l.sem.certas}/${l.sem.n} · ${l.com.certas}/${l.com.n} |`
    })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const lingua of ['pt', 'en']) console.log(`\n${lingua}:\n${linhas(lingua).join('\n')}`)
}
