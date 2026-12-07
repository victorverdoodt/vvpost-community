/**
 * Preço de tabela (US$ por milhão de tokens) para o custo de uma rodada pela Messages API. Escrita no cache custa
 * 1,25× a entrada (TTL de 5 min) e leitura 0,1×, salvo onde a tabela diz outro valor.
 */
export interface Preco {
  entrada: number
  saida: number
  leituraCache?: number
}

export const PRECOS: Record<string, Preco> = {
  'claude-haiku-5-5': { entrada: 0.1, saida: 0.5 },
  'claude-sonnet-5-5': { entrada: 2, saida: 10, leituraCache: 0.1 },
  'claude-opus-5-5': { entrada: 4, saida: 20, leituraCache: 0.2 }
}

export interface Uso {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_creation_input_tokens?: number | null
  cache_read_input_tokens?: number | null
}

export function custo(modelo: string, u: Uso): number {
  const p = PRECOS[modelo]
  if (!p) return 0
  const m = 1e6
  return (
    ((u.input_tokens ?? 0) * p.entrada +
      (u.cache_creation_input_tokens ?? 0) * p.entrada * 1.25 +
      (u.cache_read_input_tokens ?? 0) * (p.leituraCache ?? p.entrada * 0.1) +
      (u.output_tokens ?? 0) * p.saida) /
    m
  )
}
