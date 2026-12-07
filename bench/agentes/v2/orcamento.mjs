// O teto de custo e as falhas de infraestrutura do benchmark v2 (plano do v2, "Reprodutibilidade e coerência").
//
// O runner (`../v2.mjs`) chama as bancadas como processos filhos; o teto vale para todos eles por um livro-caixa em
// disco (`BENCH_CAIXA`, uma linha JSON por rodada) e o limite em `BENCH_TETO_USD`. Cada bancada pergunta `podeRodar()`
// antes de começar uma rodada e `registrar()` depois; passado o teto, as rodadas que faltam ficam de fora e o resumo
// diz quais.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'

const caixa = () => process.env.BENCH_CAIXA || null
const teto = () => (process.env.BENCH_TETO_USD ? Number(process.env.BENCH_TETO_USD) : Infinity)

/** O que já foi gasto, somando o livro-caixa. */
export function gasto(arquivo = caixa()) {
  if (!arquivo || !existsSync(arquivo)) return 0
  return readFileSync(arquivo, 'utf8')
    .split('\n')
    .filter(Boolean)
    .reduce((s, l) => {
      try {
        return s + (JSON.parse(l).custoUsd ?? 0)
      } catch {
        return s
      }
    }, 0)
}

// Rodadas em paralelo começavam todas antes de o caixa registrar a primeira (07/12: teto de US$ 2 no Fable, gasto de
// US$ 3,30). Cada rodada liberada reserva o custo médio das já registradas (ou BENCH_RESERVA_USD, sem histórico) até
// registrar o seu.
let abertas = 0
function estimativa(arquivo = caixa()) {
  const custos = arquivo && existsSync(arquivo)
    ? readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { const c = JSON.parse(l).custoUsd; return c > 0 ? [c] : [] } catch { return [] } })
    : []
  return custos.length ? custos.reduce((a, b) => a + b, 0) / custos.length : Number(process.env.BENCH_RESERVA_USD ?? 0)
}

/** Se ainda cabe uma rodada no teto, contando a reserva das que já estão rodando. Sem livro-caixa, sempre. */
export function podeRodar() {
  if (!caixa()) return true
  const ok = gasto() + abertas * estimativa() < teto()
  if (ok) abertas++
  return ok
}

/** Grava o custo de uma rodada no livro-caixa (infra também conta: o dinheiro foi gasto). */
export function registrar(rodada, custoUsd, extra = {}) {
  const arquivo = caixa()
  if (!arquivo) return
  if (!extra.pulada) abertas = Math.max(0, abertas - 1)
  appendFileSync(arquivo, JSON.stringify({ rodada, custoUsd: custoUsd ?? 0, quando: new Date().toISOString(), ...extra }) + '\n')
}

/** Anota a rodada que ficou de fora pelo teto, para o resumo dizer o que faltou. */
export function pulada(rodada) {
  registrar(rodada, 0, { pulada: 'teto' })
}

// Sinais de que a rodada não chegou a medir o agente: a API do modelo, a rede, a cota ou o processo morreu.
const INFRA = /\b(API Error|overloaded_error|rate_limit_error|Overloaded|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|529|503 Service|Request timed out|Connection error|usage limit|exceeded your|credit balance)\b/i
export const REFAZER_INFRA = 2

/**
 * A rodada caiu por infraestrutura, não pelo agente: o Claude Code não chegou ao evento `result`, ou o `result` é um
 * erro da API do modelo, da rede ou da cota. Uma rodada que terminou, mesmo errada, nunca é infra: ela não é refeita
 * para melhorar a média.
 */
export function ehInfra(linhas, stderr = '', saidaCli = 0) {
  let fim = null
  for (let i = linhas.length - 1; i >= 0 && !fim; i--) {
    try {
      const e = JSON.parse(linhas[i])
      if (e.type === 'result') fim = e
    } catch {
      // linha cortada
    }
  }
  if (!fim) return { infra: true, motivo: saidaCli === null ? 'processo morto' : `sem o evento result (saída ${saidaCli}): ${stderr.slice(-300)}` }
  const texto = `${fim.result ?? ''} ${fim.subtype ?? ''} ${(fim.errors ?? []).join(' ')}`
  if (fim.is_error && INFRA.test(texto)) return { infra: true, motivo: texto.slice(0, 300) }
  if (fim.is_error && fim.num_turns <= 1 && INFRA.test(stderr)) return { infra: true, motivo: stderr.slice(-300) }
  return { infra: false }
}
