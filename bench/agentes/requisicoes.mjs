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

// As escritas do VVPost pelo MCP: o que conta como tentativa a mais (item 2 da eficiência para agentes, meta de até 0,1
// por rodada). O dryRun que passou não conta: foi pedido pelo agente, e aplicar pelo planId não reenvia as ops.
const ESCRITAS = new Set(['edit_project', 'sync_code'])

/**
 * Tentativas a mais nas escritas do VVPost numa transcrição stream-json: `recusas` são as chamadas ao `edit_project`
 * ou ao `sync_code` que voltaram com erro (`is_error`, `"ok": false` ou `"error"` no topo) e `help` as chamadas ao
 * `edit_project` só para ler o formato de uma op. `porRecusa` diz o `code` de cada recusa, para achar o atrito.
 */
export function tentativas(eventos) {
  const escritas = new Map()
  let recusas = 0
  let help = 0
  const porRecusa = {}
  for (const e of eventos) {
    for (const b of Array.isArray(e?.message?.content) ? e.message.content : []) {
      if (e.type === 'assistant' && b.type === 'tool_use') {
        const nome = String(b.name ?? '').split('__').pop()
        if (!ESCRITAS.has(nome)) continue
        escritas.set(b.id, nome)
        if (nome === 'edit_project' && b.input && b.input.help !== undefined && b.input.ops === undefined && b.input.planId === undefined) help++
      }
      if (e.type === 'user' && b.type === 'tool_result' && escritas.has(b.tool_use_id)) {
        const texto = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((c) => c?.text ?? '').join('') : ''
        let corpo = null
        try { corpo = JSON.parse(texto) } catch { /* texto solto */ }
        const recusou = b.is_error === true || corpo?.ok === false || (corpo && typeof corpo.error === 'string')
        if (!recusou) continue
        recusas++
        const code = corpo?.code ?? (b.is_error ? 'ERRO' : 'RECUSA')
        porRecusa[code] = (porRecusa[code] ?? 0) + 1
      }
    }
  }
  return { recusas, help, porRecusa }
}
