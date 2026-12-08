// Compara o braço vvpost sem e com o do_task (rodar.mjs --do-task): por tarefa, rodadas corretas, nota, custo
// (o do Claude Code mais o do laço do do_task) e requisições, e quantas vezes o agente de fora delegou.
//   node bench/agentes/do-task.mjs <pasta sem> <pasta com> [--json <arquivo>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** O que uma chamada do do_task devolveu: delegou ao laço, terminou, portão, requisições e custo (o JSON da resposta). */
export function resultadoDoTask(texto) {
  const num = (k) => {
    const m = new RegExp(`\\\\?"${k}\\\\?":\\s*(-?[\\d.]+)`).exec(texto)
    return m ? Number(m[1]) : null
  }
  const bool = (k) => {
    const m = new RegExp(`\\\\?"${k}\\\\?":\\s*(true|false)`).exec(texto)
    return m ? m[1] === 'true' : null
  }
  return { delegou: bool('delegated'), terminou: bool('done'), requisicoes: num('requests'), custoUsd: num('costUsd'), modelo: /\\?"model\\?":\s*\\?"([^"\\]+)/.exec(texto)?.[1] ?? null }
}

/** As chamadas do do_task de uma rodada, somadas; `custoAgenteUsd` é o do Claude Code sozinho. */
export function resumoDoTask(cada, custoAgenteUsd) {
  const soma = (k) => cada.reduce((t, d) => t + (d[k] ?? 0), 0)
  return { chamadas: cada.length, delegou: cada.filter((d) => d.delegou).length, terminou: cada.filter((d) => d.terminou).length, requisicoes: soma('requisicoes'), custoUsd: soma('custoUsd'), custoAgenteUsd, cada }
}

const ler = (pasta) => {
  const f = join(resolve(pasta), 'rodadas.jsonl')
  return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
}
const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const fmt = (x, d = 2) => (x == null ? '—' : x.toFixed(d))

export function comparar(sem, com) {
  const tarefas = [...new Set([...sem, ...com].map((r) => r.tarefa))].sort()
  const braco = (rs) => ({
    rodadas: rs.length,
    corretas: rs.filter((r) => r.qualidade?.ok).length,
    nota: media(rs.map((r) => r.qualidade?.nota ?? 0)),
    custoUsd: media(rs.map((r) => r.custoUsd ?? 0)),
    requisicoes: media(rs.map((r) => r.requisicoes ?? 0)),
    chamouDoTask: rs.filter((r) => r.doTask?.chamadas).length,
    custoDoTaskUsd: media(rs.map((r) => r.doTask?.custoUsd ?? 0)),
    requisicoesDoTask: media(rs.map((r) => r.doTask?.requisicoes ?? 0))
  })
  const linhas = tarefas.map((t) => ({ tarefa: t, sem: braco(sem.filter((r) => r.tarefa === t)), com: braco(com.filter((r) => r.tarefa === t)) }))
  return { linhas, total: { sem: braco(sem), com: braco(com) } }
}

export function markdown({ linhas, total }) {
  const l = (nome, s, c) => `| ${nome} | ${s.corretas}/${s.rodadas} · ${fmt(s.nota)} | ${c.corretas}/${c.rodadas} · ${fmt(c.nota)} | ${fmt(s.custoUsd, 4)} | ${fmt(c.custoUsd, 4)} (laço ${fmt(c.custoDoTaskUsd, 4)}) | ${fmt(s.requisicoes, 1)} | ${fmt(c.requisicoes, 1)} + ${fmt(c.requisicoesDoTask, 1)} | ${c.chamouDoTask}/${c.rodadas} |`
  return [
    '# do_task: o braço vvpost sem e com a delegação',
    '',
    '| Tarefa | Sem: corretas · nota | Com: corretas · nota | Sem: US$/rodada | Com: US$/rodada | Sem: requisições | Com: requisições (+ laço) | Delegou |',
    '|---|---|---|---|---|---|---|---|',
    ...linhas.map((x) => l(x.tarefa, x.sem, x.com)),
    l('**Total**', total.sem, total.com),
    ''
  ].join('\n')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [semDir, comDir] = process.argv.slice(2)
  const r = comparar(ler(semDir), ler(comDir))
  const i = process.argv.indexOf('--json')
  if (i > 0) writeFileSync(process.argv[i + 1], JSON.stringify(r, null, 2))
  process.stdout.write(markdown(r))
}
