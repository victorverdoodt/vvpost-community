/**
 * O laço pela Messages API (precisa de ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN ou um perfil do `ant auth login`):
 * pedido → ferramentas → resultados, até o modelo terminar e o portão aceitar. Tetos: requisições e US$.
 *
 * A transcrição sai na forma do `stream-json` do Claude Code (system/init, assistant, user, result), para a bancada
 * medir as duas coisas com o mesmo código.
 */
import Anthropic from '@anthropic-ai/sdk'
import { custo, type Uso } from './precos'
import { DESCRICOES, ESQUEMAS, NOMES, type Sessao } from './nucleo'

export interface ClienteModelo {
  criar(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>
}

export interface OpcoesLaco {
  modelo: string
  esforco: 'low' | 'medium' | 'high'
  maxRequisicoes: number
  tetoUsd: number
  emitir: (evento: Record<string, unknown>) => void
  cliente?: ClienteModelo
}

export interface FimLaco {
  terminou: boolean
  motivo: string
  resposta: string
  custoUsd: number
  requisicoes: number
  erroInfra?: string
}

export function clientePadrao(): ClienteModelo {
  const c = new Anthropic()
  return { criar: (p) => c.messages.create(p) }
}

export async function lacoApi(sessao: Sessao, pedido: string, op: OpcoesLaco): Promise<FimLaco> {
  const cliente = op.cliente ?? clientePadrao()
  const inicio = Date.now()
  const tools: Anthropic.Tool[] = NOMES.map((n) => ({ name: n, description: DESCRICOES[n], input_schema: ESQUEMAS[n] as Anthropic.Tool.InputSchema, strict: true }))
  const system: Anthropic.TextBlockParam[] = [{ type: 'text', text: sessao.sistema() }]
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: pedido }]
  const total: Required<{ [K in keyof Uso]: number }> = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }
  let gasto = 0
  let requisicoes = 0
  let resposta = ''
  op.emitir({ type: 'system', subtype: 'init', agente: 'vvpost', model: op.modelo, tools: [...NOMES], claude_code_version: null })

  const fim = (terminou: boolean, motivo: string, erroInfra?: string): FimLaco => {
    op.emitir({
      type: 'result',
      subtype: terminou ? 'success' : motivo,
      is_error: !terminou,
      num_turns: requisicoes,
      result: resposta,
      usage: total,
      total_cost_usd: gasto,
      modelUsage: { [op.modelo]: { costUSD: gasto } },
      duration_ms: Date.now() - inicio,
      ...(erroInfra && { erro_infra: erroInfra })
    })
    return { terminou, motivo, resposta, custoUsd: gasto, requisicoes, ...(erroInfra && { erroInfra }) }
  }

  for (;;) {
    if (requisicoes >= op.maxRequisicoes) return fim(false, 'error_max_turns')
    if (gasto >= op.tetoUsd) return fim(false, 'error_max_budget_usd')
    let msg: Anthropic.Message
    try {
      msg = await cliente.criar({
        model: op.modelo,
        max_tokens: 16_000,
        // O prefixo (ferramentas, sistema e a conversa até aqui) fica no cache: cada requisição relê só o que é novo.
        cache_control: { type: 'ephemeral' },
        system,
        tools,
        messages,
        thinking: { type: 'adaptive' },
        output_config: { effort: op.esforco }
      })
    } catch (e) {
      const st = (e as { status?: number }).status
      const infra = e instanceof Anthropic.APIConnectionError || st === 429 || (st !== undefined && st >= 500) || st === 529
      return fim(false, 'error_during_execution', infra ? `${st ?? 'conexão'}: ${(e as Error).message.slice(0, 200)}` : undefined)
    }
    requisicoes++
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += msg.usage[k] ?? 0
    gasto += custo(op.modelo, msg.usage)
    op.emitir({ type: 'assistant', message: msg })
    messages.push({ role: 'assistant', content: msg.content })
    const texto = msg.content.filter((b): b is Anthropic.TextBlock => b.type === 'text').map((b) => b.text).join('\n').trim()
    if (texto) resposta = texto

    if (msg.stop_reason === 'tool_use') {
      const resultados: Anthropic.ToolResultBlockParam[] = []
      // Em ordem: um editar depois de um ler vê o arquivo de antes, como o modelo pediu.
      for (const b of msg.content) {
        if (b.type !== 'tool_use') continue
        const r = await sessao.executar(b.name, b.input as Record<string, unknown>)
        resultados.push({ type: 'tool_result', tool_use_id: b.id, content: r.texto, ...(r.erro && { is_error: true }) })
      }
      messages.push({ role: 'user', content: resultados })
      op.emitir({ type: 'user', message: { role: 'user', content: resultados } })
      continue
    }
    if (msg.stop_reason === 'end_turn') {
      const recusa = await sessao.portao()
      if (!recusa) return fim(true, 'success')
      messages.push({ role: 'user', content: recusa })
      op.emitir({ type: 'user', message: { role: 'user', content: recusa }, portao: true })
      continue
    }
    return fim(false, msg.stop_reason === 'max_tokens' ? 'error_max_tokens' : `error_${msg.stop_reason}`)
  }
}
