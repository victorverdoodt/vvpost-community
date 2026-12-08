import { describe, expect, it, vi } from 'vitest'
import { argumentosOpencode, configOpencode, infraOpencode, medirOpencode, nomeFerramenta, respostaFinalOpencode, vigiaSilencio } from '../bench/agentes/opencode.mjs'

// O OpenCode como agente do benchmark: a configuração da rodada e a leitura do `run --format json` (eventos step_start,
// tool_use, text, step_finish e error, um por linha).

const linhas = [
  { type: 'step_start', sessionID: 's', part: { type: 'step-start' } },
  { type: 'text', part: { type: 'text', text: 'Vou ver o catálogo.' } },
  { type: 'tool_use', part: { tool: 'vvpost_get_api_catalog', state: { status: 'completed', input: {}, output: 'catálogo' } } },
  { type: 'tool_use', part: { tool: 'bash', state: { status: 'completed', input: { command: 'npm test' }, output: 'ok' } } },
  { type: 'step_finish', part: { type: 'step-finish', reason: 'tool-calls', cost: 0.01, tokens: { input: 900, output: 40, reasoning: 10, cache: { read: 0, write: 3000 } } } },
  { type: 'step_start', part: { type: 'step-start' } },
  { type: 'tool_use', part: { tool: 'vvpost_edit_project', state: { status: 'error', input: {}, error: 'BAD_OP' } } },
  { type: 'tool_use', part: { tool: 'edit', state: { status: 'completed', input: {}, output: '' } } },
  { type: 'step_finish', part: { type: 'step-finish', reason: 'tool-calls', cost: 0.02, tokens: { input: 100, output: 30, reasoning: 0, cache: { read: 3000, write: 200 } } } },
  { type: 'step_start', part: { type: 'step-start' } },
  { type: 'text', part: { type: 'text', text: 'Pronto: o endpoint mudou.' } },
  { type: 'step_finish', part: { type: 'step-finish', reason: 'stop', cost: 0.005, tokens: { input: 50, output: 20, reasoning: 0, cache: { read: 3200, write: 0 } } } }
].map((e) => JSON.stringify(e))

describe('OpenCode no benchmark de agentes', () => {
  it('conta passos, chamadas ao MCP, erros, requisições, tokens e custo', () => {
    const m = medirOpencode([...linhas, 'linha cortada {'], { duracaoMs: 1234, modelo: 'opencode/x-free' })
    expect(m).toMatchObject({ agente: 'opencode', modelo: 'opencode/x-free', turnos: 3, requisicoes: 3, passos: 4, passosMcp: 2, errosDeFerramenta: 1, ferramentasComErro: ['mcp__vvpost__edit_project'], duracaoMs: 1234, terminou: true, contexto1: 3900, escritaCache1: 3000 })
    expect(m.porFerramenta).toEqual({ 'mcp__vvpost__get_api_catalog': 1, Bash: 1, 'mcp__vvpost__edit_project': 1, Edit: 1 })
    expect(m.tokens).toEqual({ entrada: 1050, escritaCache: 3200, leituraCache: 6200, saida: 100, total: 10550 })
    expect(m.custoUsd).toBeCloseTo(0.035)
    expect(m.caracteresPorFerramenta['mcp__vvpost__get_api_catalog']).toBe('catálogo'.length)
  })

  it('a resposta final é o texto da última requisição que escreveu; erro no fim não terminou', () => {
    expect(respostaFinalOpencode(linhas)).toBe('Pronto: o endpoint mudou.')
    expect(medirOpencode([...linhas, JSON.stringify({ type: 'error', error: { name: 'APIError', data: { message: 'x' } } })]).terminou).toBe(false)
    expect(medirOpencode(linhas.slice(0, 5)).terminou).toBe(false)
  })

  it('cota do modelo grátis, limite e queda antes do primeiro passo são infraestrutura, não o agente', () => {
    const erro = (message: string) => JSON.stringify({ type: 'error', error: { name: 'AI_APICallError', data: { message } } })
    expect(infraOpencode([erro('Free usage limit reached. Free models work in OpenCode')]).infra).toBe(true)
    expect(infraOpencode([erro('Rate limit exceeded')]).infra).toBe(true)
    expect(infraOpencode([], 1).infra).toBe(true)
    expect(infraOpencode(linhas).infra).toBe(false)
    expect(infraOpencode([...linhas, erro('o modelo errou o formato')]).infra).toBe(false)
  })

  it('nomes das ferramentas na forma do Claude Code', () => {
    expect(nomeFerramenta('vvpost_sync_code')).toBe('mcp__vvpost__sync_code')
    expect(nomeFerramenta('grep')).toBe('Grep')
    expect(nomeFerramenta('apply_patch')).toBe('Edit')
    expect(nomeFerramenta('desconhecida')).toBe('desconhecida')
  })

  it('a configuração vai por variável: MCP do VVPost só quando há, sem web nem subagentes, sem config do usuário', () => {
    const mcp = { mcpServers: { vvpost: { command: '/bin/node', args: ['mcp.js', '--workspace', '/w'], env: { VVPOST_MCP_HISTORY: '0' } } } }
    const { argv, env } = argumentosOpencode({ prompt: 'faça', modelo: 'opencode/x-free', mcp, configDir: '/tmp/cfg' })
    expect(argv).toEqual(['run', '--format', 'json', '--pure', '-m', 'opencode/x-free', 'faça'])
    expect(env.XDG_CONFIG_HOME).toBe('/tmp/cfg')
    const cfg = JSON.parse(env.OPENCODE_CONFIG_CONTENT)
    expect(cfg.mcp.vvpost).toEqual({ type: 'local', command: ['/bin/node', 'mcp.js', '--workspace', '/w', '--nucleo'], enabled: true, environment: { VVPOST_MCP_HISTORY: '0' }, timeout: 120000 })
    expect(cfg.permission).toMatchObject({ edit: 'allow', bash: 'allow', webfetch: 'deny', websearch: 'deny', task: 'deny' })
    expect(configOpencode({ mcp: { mcpServers: {} } }).mcp).toEqual({})
    expect(argumentosOpencode({ prompt: 'p', modelo: null, mcp: null, configDir: null }).argv).toContain('opencode/deepseek-v4.1-flash-free')
  })

  it('o vigia encerra o OpenCode que ficou em silêncio (cota grátis no fim) e não o que segue escrevendo', () => {
    vi.useFakeTimers()
    try {
      const kill = vi.fn()
      const v = vigiaSilencio({ kill } as never, 1000)
      vi.advanceTimersByTime(900)
      v.vivo()
      vi.advanceTimersByTime(900)
      expect(kill).not.toHaveBeenCalled()
      vi.advanceTimersByTime(200)
      expect(kill).toHaveBeenCalledWith('SIGTERM')
      const kill2 = vi.fn()
      vigiaSilencio({ kill: kill2 } as never, 1000).parar()
      vi.advanceTimersByTime(5000)
      expect(kill2).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
