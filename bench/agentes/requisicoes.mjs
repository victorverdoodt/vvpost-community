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
