import { ToolError, type McpTool, type ToolContext } from './tools'

/**
 * O resultado de uma execução do VVBuilder para o agente (docs/mcp.md, "O resultado do VVBuilder"): ver o diff, juntar
 * na branch do projeto e trazer arquivos, como o "Trazer para o projeto" do balão faz para a pessoa. O app traz o
 * bundle do job pelo conector do plugin vvpost-vvbuilder, para o Git da pasta de onde o pedido saiu (page-repo.ts).
 *
 * Juntar muda a branch da pessoa: pede a aprovação dela, a menos que ela tenha ligado "Juntar sozinho" no workspace (o
 * seletor da central, ou o botão no próprio pedido de aprovação). Pelo relay, a pergunta entra na conversa do pedido com
 * os botões, e o toque dela volta pela fila (a campainha acorda o agente); só esse toque aprova, nunca o que o agente
 * diz. Fora do relay (a CLI desta máquina, um agente local), o agente pergunta na conversa e chama com confirmado.
 */
export interface McpResultados {
  ver(job: number, opts: { diff?: boolean; arquivo?: string }, signal?: AbortSignal): Promise<Record<string, unknown>>
  juntar(job: number, signal?: AbortSignal): Promise<Record<string, unknown>>
  trazer(job: number, arquivos: string[], opts: { sobrescrever?: boolean }, signal?: AbortSignal): Promise<Record<string, unknown>>
  /** "Juntar sozinho" ligado no workspace de onde o pedido do job saiu. */
  juntarSozinho(job: number, signal?: AbortSignal): Promise<boolean>
}

const jobDe = (args: Record<string, unknown>): number => {
  const job = Number(args['job'])
  if (!Number.isInteger(job) || job < 1) throw new ToolError('job é o número da execução do VVBuilder', { code: 'INVALID_ARGS', hint: 'vvbuilder_jobs lista as execuções' })
  return job
}

function host(ctx: ToolContext): McpResultados {
  if (!ctx.resultados) throw new ToolError('o resultado do VVBuilder só vem pelo MCP do app VVPost aberto', { code: 'UNAVAILABLE' })
  return ctx.resultados
}

async function falhou<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (err) {
    if (err instanceof ToolError) throw err
    throw new ToolError((err as Error).message, { code: 'VALIDATION', hint: 'vvbuilder_job { id } mostra se a execução já entregou' })
  }
}

const JOB = { type: 'integer', minimum: 1, description: 'A execução do VVBuilder (o número do job).' }

const verResultado: McpTool = {
  name: 'ver_resultado',
  title: 'Ver o resultado de uma execução do VVBuilder',
  description:
    'O que uma execução entregue do VVBuilder muda no projeto, contra a branch atual da pasta de onde o pedido saiu: os arquivos (+/-), ' +
    'os que mudaram também aqui (podem conflitar), as mudanças sem commit em risco e o diff (até 60 mil caracteres; arquivo traz um só). Não muda nada na pasta.',
  inputSchema: {
    type: 'object',
    required: ['job'],
    additionalProperties: false,
    properties: {
      job: JOB,
      arquivo: { type: 'string', description: 'O diff só deste arquivo.' },
      diff: { type: 'boolean', description: 'false: só a lista de arquivos.' }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async call(args, ctx) {
    const job = jobDe(args)
    return falhou(() =>
      host(ctx).ver(job, { ...(args['diff'] === false && { diff: false }), ...(typeof args['arquivo'] === 'string' && { arquivo: args['arquivo'] }) }, ctx.signal)
    )
  }
}

const juntarResultado: McpTool = {
  name: 'juntar_resultado',
  title: 'Juntar o resultado do VVBuilder na branch do projeto',
  description:
    'Junta a branch de uma execução entregue do VVBuilder na branch atual da pasta de onde o pedido saiu, com merge de verdade (o mesmo "Trazer para o projeto" do balão). ' +
    'Devolve juntado ou o conflito (os arquivos; a pessoa resolve no painel Git). Pede a aprovação da pessoa na conversa, a menos que ela tenha ligado "Juntar sozinho": ' +
    'pelo relay, a resposta chega pelo proximo_pedido; com o sim, chame de novo.',
  inputSchema: {
    type: 'object',
    required: ['job'],
    additionalProperties: false,
    properties: {
      job: JOB,
      pedido: { type: 'integer', description: 'Relay: o pedido em que a aprovação aparece (padrão: o que está com você).' },
      confirmado: { type: 'boolean', description: 'Fora do relay: a pessoa disse sim na conversa.' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  async call(args, ctx) {
    if (ctx.readOnly || ctx.noWrite) throw new ToolError('a edição está desligada neste servidor MCP', { code: 'BLOCKED' })
    const job = jobDe(args)
    const r = host(ctx)
    const queue = ctx.relayQueue
    const sozinho = await falhou(() => r.juntarSozinho(job, ctx.signal))
    // Pelo relay, só o toque da pessoa no botão do VVPost aprova; confirmado vale só fora dele.
    const aprovado = sozinho || (queue ? queue.aprovado(`juntar:${job}`) : args['confirmado'] === true)
    if (aprovado) return falhou(() => r.juntar(job, ctx.signal))
    if (!queue) {
      throw new ToolError(`juntar a execução #${job} muda a branch da pessoa: pergunte a ela na conversa antes`, {
        code: 'APPROVAL_REQUIRED',
        hint: 'com o sim dela, chame juntar_resultado de novo com confirmado: true (ver_resultado mostra o que entra)'
      })
    }
    const p = typeof args['pedido'] === 'number' ? { id: args['pedido'] } : queue.comAgente()
    if (!p) throw new ToolError('diga o pedido em que a aprovação aparece', { code: 'INVALID_ARGS', hint: 'juntar_resultado { job, pedido }: o pedido que você pegou no proximo_pedido' })
    const visto = await falhou(() => r.ver(job, { diff: false }, ctx.signal))
    const n = Array.isArray(visto['arquivos']) ? visto['arquivos'].length : 0
    const atual = typeof visto['atual'] === 'string' ? visto['atual'] : 'a branch atual'
    const branch = typeof visto['branch'] === 'string' ? ` (${visto['branch']})` : ''
    const riscos = Array.isArray(visto['dosDoisLados']) && visto['dosDoisLados'].length ? ` ${visto['dosDoisLados'].length} deles mudaram também aqui e podem conflitar.` : ''
    const texto = `O agente quer juntar o resultado da execução #${job}${branch} em ${atual}: ${n} arquivo${n === 1 ? '' : 's'}.${riscos} Juntar agora?` // i18n-ignore: vai à conversa e ao agente
    const out = queue.pedirAprovacao(p.id, texto, [
      { id: `juntar:${job}`, rotulo: `Juntar #${job}` }, // i18n-ignore: rótulo do botão
      { id: `juntar:${job}:sozinho`, rotulo: 'Juntar sozinho' }, // i18n-ignore: rótulo do botão
      { id: `juntar:${job}:nao`, rotulo: 'Agora não' } // i18n-ignore: rótulo do botão
    ])
    if (!out.ok) throw new ToolError(out.error, { code: out.code === 'NOT_FOUND' ? 'NOT_FOUND' : 'VALIDATION' })
    return {
      aguardando_aprovacao: true,
      pedido: p.id,
      job,
      arquivos: n,
      proximo:
        'A pergunta está na conversa do pedido com os botões Juntar, Juntar sozinho e Agora não. A resposta da pessoa chega pelo proximo_pedido (a campainha toca): ' +
        `com juntar:${job} ou juntar:${job}:sozinho, chame juntar_resultado { job: ${job} } de novo; com juntar:${job}:nao, não junte. Responda o pedido normalmente depois.`
    }
  }
}

const trazerArquivos: McpTool = {
  name: 'trazer_arquivos',
  title: 'Trazer arquivos do resultado do VVBuilder para o projeto',
  description:
    'Copia arquivos (ou pastas) de uma execução entregue do VVBuilder para a pasta de onde o pedido saiu, como estão no resultado, sem commit nem merge. ' +
    'Um arquivo com mudança sem commit na pasta fica como está (pulados), a menos que sobrescrever seja true.',
  inputSchema: {
    type: 'object',
    required: ['job', 'arquivos'],
    additionalProperties: false,
    properties: {
      job: JOB,
      arquivos: { type: 'array', minItems: 1, maxItems: 200, items: { type: 'string' }, description: 'Caminhos relativos à raiz do repositório.' },
      sobrescrever: { type: 'boolean', description: 'Sobrescreve também os arquivos com mudança sem commit na pasta.' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  async call(args, ctx) {
    if (ctx.readOnly || ctx.noWrite) throw new ToolError('a edição está desligada neste servidor MCP', { code: 'BLOCKED' })
    const job = jobDe(args)
    const arquivos = Array.isArray(args['arquivos']) ? (args['arquivos'] as unknown[]).filter((a): a is string => typeof a === 'string') : []
    if (!arquivos.length) throw new ToolError('arquivos: os caminhos a trazer', { code: 'INVALID_ARGS', hint: 'ver_resultado { job } lista os arquivos do resultado' })
    return falhou(() => host(ctx).trazer(job, arquivos, { ...(args['sobrescrever'] === true && { sobrescrever: true }) }, ctx.signal))
  }
}

export const RESULTADO_TOOLS: readonly McpTool[] = [verResultado, juntarResultado, trazerArquivos]
