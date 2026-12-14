// Requisições ao modelo numa transcrição do Claude Code, sem dependências: o rodar.mjs grava, o resumir.mjs reconta
// as rodadas antigas pela transcrição salva.

/**
 * Requisições ao modelo numa transcrição stream-json: as mensagens do assistente com `message.id` distinto (uma
 * requisição pode vir em vários eventos, um por bloco). `contexto1` é o contexto da primeira (entrada, escrita e
 * leitura de cache): o prefixo fixo da sessão, que toda requisição paga de novo. `escritaCache1` é o que a primeira
 * escreveu no cache (pago uma vez por sessão a 1,25× a entrada).
 */
export function requisicoes(eventos) {
  const vistas = new Set()
  let primeira = null
  for (const e of eventos) {
    const id = e?.type === 'assistant' ? e.message?.id : null
    if (!id || vistas.has(id)) continue
    vistas.add(id)
    primeira ??= e.message.usage ?? {}
  }
  const u = primeira ?? {}
  return {
    n: vistas.size,
    contexto1: primeira ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null,
    escritaCache1: primeira ? (u.cache_creation_input_tokens ?? 0) : null
  }
}

// Pedido de ajuda numa chamada ao MCP: `help` no topo (o `edit_project` e o `{ help: true }` das portas do núcleo) ou
// numa op do lote (`{ op: "help" }`, `{ op: "x", help: ... }`), as formas que o `helpAsked` do MCP aceita.
const pediuAjuda = (input) => {
  if (!input || typeof input !== 'object') return false
  if (input.help !== undefined && input.help !== false) return true
  const ops = Array.isArray(input.ops) ? input.ops : []
  return ops.some((o) => o && typeof o === 'object' && (o.op === 'help' || 'help' in o))
}

/**
 * O atrito com o MCP numa transcrição: chamadas recusadas (resultado com `is_error`) e pedidos de ajuda (`help`), que
 * custam uma requisição sem gravar nada. Meta do item 2 da eficiência para agentes: as duas somadas, até 0,1 por rodada.
 * Só as ferramentas do MCP do VVPost (`mcp__vvpost__*`) contam: no lado sem o VVPost fica 0.
 */
export function atrito(eventos) {
  const doVvpost = new Set()
  let recusas = 0
  let ajudas = 0
  for (const e of eventos) {
    for (const b of Array.isArray(e?.message?.content) ? e.message.content : []) {
      if (e.type === 'assistant' && b.type === 'tool_use' && String(b.name).startsWith('mcp__vvpost')) {
        doVvpost.add(b.id)
        if (pediuAjuda(b.input)) ajudas++
      }
      if (e.type === 'user' && b.type === 'tool_result' && b.is_error && doVvpost.has(b.tool_use_id)) recusas++
    }
  }
  return { recusas, ajudas }
}
