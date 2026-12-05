// Requisições ao modelo numa transcrição stream-json do Claude Code: a unidade que se paga.
// Cada requisição relê o contexto inteiro (do cache), então o custo cresce com prefixo × requisições, e um passo
// (chamada de ferramenta) não diz quantas requisições houve: várias chamadas no mesmo lote saem de uma requisição só,
// e uma chamada por vez gasta uma requisição cada. O Claude Code grava um evento `assistant` por bloco da resposta,
// todos com o mesmo `message.id` e o mesmo `usage`: requisição = `message.id` distinto.

const contexto = (u) => (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0)

/**
 * Requisições de uma transcrição (linhas JSON). Devolve null se não houver nenhuma mensagem do Claude Code com id
 * (o Codex grava outro formato).
 *  - requisicoes: `message.id` distintos, subagentes incluídos (também são pagos);
 *  - contexto1Turno: tokens de contexto da 1ª requisição da sessão principal (regra, definições das ferramentas e
 *    pedido): o prefixo que toda requisição seguinte relê;
 *  - contextoSomado: soma do contexto de todas as requisições (o que o `usage` do fim conta como entrada e cache);
 *  - ferramentasPorRequisicao: chamadas de ferramenta por requisição (lote paralelo alto, uma por vez = 1).
 */
export function medirRequisicoes(linhas) {
  const porId = new Map()
  let ferramentas = 0
  for (const l of linhas) {
    let e = l
    if (typeof l === 'string') {
      try {
        e = JSON.parse(l)
      } catch {
        continue
      }
    }
    if (e?.type !== 'assistant' || !e.message?.id) continue
    if (!porId.has(e.message.id)) porId.set(e.message.id, { usage: e.message.usage, principal: !e.parent_tool_use_id })
    for (const b of Array.isArray(e.message.content) ? e.message.content : []) if (b?.type === 'tool_use') ferramentas++
  }
  if (!porId.size) return null
  const reqs = [...porId.values()]
  const primeira = reqs.find((r) => r.principal) ?? reqs[0]
  return {
    requisicoes: reqs.length,
    contexto1Turno: contexto(primeira.usage),
    contextoSomado: reqs.reduce((a, r) => a + contexto(r.usage), 0),
    ferramentasPorRequisicao: ferramentas / reqs.length
  }
}

/** Custo por rodada correta: o que se gastou em todas as rodadas dividido pelas que acertaram (null sem acerto). */
export function custoPorAcerto(rodadas) {
  const certas = rodadas.filter((r) => r.qualidade?.ok).length
  if (!certas || !rodadas.every((r) => typeof r.custoUsd === 'number')) return null
  return rodadas.reduce((a, r) => a + r.custoUsd, 0) / certas
}
