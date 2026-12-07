/**
 * O laço pelo Claude Agent SDK, com o login do Claude Code da máquina (sem chave de API): o mesmo prompt de sistema e
 * as mesmas quatro ferramentas do núcleo, sem nenhuma ferramenta padrão do Claude Code, sem CLAUDE.md, sem
 * configurações da máquina; o portão entra como hook Stop. O SDK já emite as mensagens na forma do `stream-json`.
 *
 * Difere do loop-api.ts no que o SDK decide: o pedido vai pelo processo do Claude Code (cache e repetições dele) e
 * as ferramentas aparecem como `mcp__vv__<nome>`.
 */
import { z } from 'zod'
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk'
import { DESCRICOES, NOMES, type Sessao } from './nucleo'
import type { FimLaco, OpcoesLaco } from './loop-api'

const nulo = <T extends z.ZodTypeAny>(t: T) => t.nullable().optional()

const FORMAS = {
  ler: { itens: z.array(z.object({ caminho: z.string(), de: nulo(z.number().int()), ate: nulo(z.number().int()) })) },
  buscar: { padrao: z.string(), glob: nulo(z.string()) },
  editar: {
    mudancas: z.array(z.object({ caminho: z.string(), antigo: nulo(z.string()), novo: nulo(z.string()), apagar: nulo(z.boolean()) }))
  },
  rodar: { comando: z.string() }
} as const

export async function lacoSdk(sessao: Sessao, pedido: string, op: Omit<OpcoesLaco, 'cliente'> & { raiz: string; executavel?: string }): Promise<FimLaco> {
  const servidor = createSdkMcpServer({
    name: 'vv',
    alwaysLoad: true,
    tools: NOMES.map((n) =>
      tool(n, DESCRICOES[n], FORMAS[n], async (args) => {
        const r = await sessao.executar(n, args as Record<string, unknown>)
        return { content: [{ type: 'text' as const, text: r.texto }], ...(r.erro && { isError: true }) }
      })
    )
  })
  let fim: FimLaco = { terminou: false, motivo: 'sem resultado', resposta: '', custoUsd: 0, requisicoes: 0 }
  const env: Record<string, string | undefined> = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ENABLE_TOOL_SEARCH: 'false' }
  for await (const m of query({
    prompt: pedido,
    options: {
      cwd: op.raiz,
      model: op.modelo,
      effort: op.esforco,
      thinking: { type: 'adaptive' },
      systemPrompt: sessao.sistema(),
      tools: [],
      mcpServers: { vv: servidor },
      allowedTools: NOMES.map((n) => `mcp__vv__${n}`),
      strictMcpConfig: true,
      settingSources: [],
      persistSession: false,
      maxTurns: op.maxRequisicoes,
      maxBudgetUsd: op.tetoUsd,
      env,
      ...(op.executavel && { pathToClaudeCodeExecutable: op.executavel }),
      hooks: {
        Stop: [
          {
            hooks: [
              async () => {
                const recusa = await sessao.portao()
                return recusa ? { decision: 'block' as const, reason: recusa } : {}
              }
            ]
          }
        ]
      }
    }
  }) as AsyncIterable<Record<string, unknown>>) {
    op.emitir(m)
    if (m.type === 'result') {
      const ok = m.subtype === 'success' && !m.is_error
      fim = {
        terminou: ok,
        motivo: String(m.subtype),
        resposta: String(m.result ?? ''),
        custoUsd: Number(m.total_cost_usd ?? 0),
        requisicoes: Number(m.num_turns ?? 0)
      }
    }
  }
  return fim
}
