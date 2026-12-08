import { spawnSync } from 'node:child_process'
import { join, relative, resolve, sep } from 'node:path'
import type { ClienteModelo } from '../agent/loop-api'
import { ToolError, type McpTool, type ToolContext } from './tools'

/**
 * `do_task`: o agente de fora (Claude Code, Codex, Cursor) mudou o código e delega a documentação ao agente próprio do
 * VVPost (src/main/agent), que edita os `.obk` e as páginas num laço curto e barato (Haiku 5.5 por padrão), com o
 * portão do fim (lint novo, `sync --code --check` e `guard`). Parecer do Fable de 07/12: o produto estreito é este,
 * contrato e docs, não um agente de código geral.
 *
 * 1. Roda o `sync_code` (determinístico): troca nas páginas o nome que mudou e lista o que sobrou.
 * 2. Com a chave da Messages API (ANTHROPIC_API_KEY ou ANTHROPIC_AUTH_TOKEN), o laço resolve o pedido e o pendente,
 *    só dentro do projeto do VVPost (o código e os testes ficam como estão). Sem a chave, para no passo 1 e devolve o
 *    pendente, para o agente de fora resolver pelo edit_project.
 *
 * O que o laço grava entra no registro de gravações do VVPost (não vira `externalEdits`), e a resposta passa pelo
 * sanitizer como toda resposta do servidor.
 */

const PERMITIDOS = ['vvpost validate', 'vvpost sync', 'vvpost search']
const MODELO = 'claude-haiku-5-5'
const TETO_PADRAO = 0.25
const TETO_MAX = 2

/** Para os testes: um modelo de mentira no lugar da Messages API. */
export const doTaskModelo: { cliente: ClienteModelo | null } = { cliente: null }

function bloqueado(ctx: ToolContext): void {
  if (ctx.readOnly) throw new ToolError('servidor MCP em modo somente leitura: nada é gravado no projeto', { code: 'BLOCKED' })
  if (ctx.reference) throw new ToolError(`o projeto "${ctx.reference.project}" é uma referência só para leitura: a mudança vai no repositório de origem`, { code: 'BLOCKED' })
  if (ctx.noWrite) throw new ToolError('a edição do projeto está desligada neste servidor MCP (--no-write)', { code: 'BLOCKED' })
}

const temChave = () => !!(process.env['ANTHROPIC_API_KEY'] || process.env['ANTHROPIC_AUTH_TOKEN'])

/**
 * O servidor só anuncia o `do_task` com a chave da Messages API (ou VVPOST_DO_TASK=1, que força): sem ela, ele faria o
 * mesmo que o sync_code, e cada ferramenta anunciada custa o nome no prefixo de toda requisição do agente.
 */
export const doTaskAvailable = (): boolean => process.env['VVPOST_DO_TASK'] === '1' || (process.env['VVPOST_DO_TASK'] !== '0' && temChave())

export const doTask: McpTool = {
  name: 'do_task',
  title: 'Delegar a documentação ao agente do VVPost',
  description:
    'Depois de mudar o código: o agente do VVPost atualiza contrato e páginas (.obk) pelo diff do Git (since, padrão HEAD) e pelo pedido, sem tocar no código, e confere no fim. Sem chave da API, devolve só o sync e o pending.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['pedido'],
    properties: {
      pedido: { type: 'string', minLength: 1, description: 'O que mudou e o que a documentação precisa dizer.' },
      since: { type: 'string' },
      maxUsd: { type: 'number', minimum: 0.01, maximum: TETO_MAX }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  async call(args, ctx) {
    bloqueado(ctx)
    const pedido = String(args['pedido'] ?? '').trim()
    if (!pedido) throw new ToolError('pedido: diga o que mudou e o que a documentação precisa dizer', { code: 'INVALID_ARGS' })
    const since = typeof args['since'] === 'string' && args['since'].trim() ? args['since'].trim() : 'HEAD'
    const teto = typeof args['maxUsd'] === 'number' ? Math.min(Math.max(args['maxUsd'], 0.01), TETO_MAX) : TETO_PADRAO

    // O projeto do VVPost precisa estar dentro do repositório que o laço lê e edita.
    // Pelo --show-cdup, a raiz sai escrita como a pasta do projeto: no Windows o --show-toplevel dá o nome longo
    // (C:/Users/runneradmin) e o tmpdir o curto (RUNNER~1), e o relative entre os dois sai do repositório.
    const top = spawnSync('git', ['rev-parse', '--show-cdup'], { cwd: ctx.workspaceDir, encoding: 'utf8' })
    if (top.status !== 0) throw new ToolError('o projeto não está num repositório Git: use sync_code e edit_project', { code: 'VALIDATION' })
    const raiz = resolve(ctx.workspaceDir, top.stdout.trim() || '.')
    const workspace = relative(raiz, ctx.workspaceDir).split(sep).join('/') || '.'

    // 1. O sync determinístico, como o sync_code.
    const { EDIT_TOOLS } = await import('./edit-tools')
    const syncCode = EDIT_TOOLS.find((t) => t.name === 'sync_code')!
    const sync = (await syncCode.call({ since }, ctx)) as Record<string, unknown>
    const pending = Array.isArray(sync['pending']) ? sync['pending'] : []
    const resumoSync = Object.fromEntries(['applied', 'renamed', 'replaced', 'spec', 'files'].flatMap((k) => (sync[k] !== undefined ? [[k, sync[k]]] : [])))

    const cliente = doTaskModelo.cliente
    if (!cliente && !temChave()) {
      return {
        delegated: false,
        sync: resumoSync,
        pending,
        note: pending.length
          ? 'sem ANTHROPIC_API_KEY o agente do VVPost não roda: o sync determinístico rodou, e o pending é com você (edit_project ou sync_code { ops })'
          : 'sem ANTHROPIC_API_KEY o agente do VVPost não roda; o sync não deixou pendência. Se o pedido pede mais que o diff (descrição, exemplo, página nova), faça pelo edit_project'
      }
    }

    // 2. O laço, só no projeto do VVPost.
    const [{ Sessao }, { lacoApi }, { recordWrites }] = await Promise.all([import('../agent/nucleo'), import('../agent/loop-api'), import('@vvpost/core/write-ledger')])
    const gravados = new Map<string, string | null>()
    const sessao = new Sessao({
      raiz,
      modo: 'vvpost',
      permitidos: PERMITIDOS,
      testes: null,
      workspace,
      cli: process.env['VVPOST_CLI_JS'] ?? join(__dirname, 'cli.js'),
      desde: since,
      soDocumentacao: true,
      gravou: (abs, texto) => void gravados.set(abs, texto)
    })
    await sessao.preparar()
    const contexto = pending.length || Object.keys(resumoSync).length ? `\n\nO \`vvpost sync --code\` já rodou contra ${since}:\n${JSON.stringify({ ...resumoSync, pending })}` : ''
    const modelo = process.env['VVPOST_AGENT_MODEL'] || MODELO
    const fim = await lacoApi(sessao, `${pedido}${contexto}`, {
      modelo,
      esforco: 'low',
      maxRequisicoes: 15,
      tetoUsd: teto,
      emitir: () => {},
      ...(cliente && { cliente })
    })
    recordWrites([...gravados].map(([path, text]) => ({ path, text })))
    ctx.auth.clear()
    const portao = sessao.eventosPortao.at(-1)
    const changed = [...gravados.keys()].map((abs) => relative(ctx.workspaceDir, abs).split(sep).join('/'))
    return {
      delegated: true,
      done: fim.terminou,
      ...(fim.resposta && { summary: fim.resposta }),
      changed,
      ...(Object.keys(resumoSync).length && { sync: resumoSync }),
      gate: portao ? { passed: !portao.recusou && !portao.liberou, ...(portao.motivos.length && { open: portao.motivos.map((m) => m.slice(0, 600)) }) } : { passed: false },
      model: modelo,
      requests: fim.requisicoes,
      costUsd: Math.round(fim.custoUsd * 10000) / 10000,
      ...(!fim.terminou && { stopped: fim.erroInfra ?? fim.motivo }),
      note: fim.terminou && portao && !portao.liberou
        ? 'documentação em dia com o código: terminou, sem sync_code nem releitura'
        : 'o agente do VVPost parou antes de o portão aceitar: o que ficou em gate.open é com você (edit_project)'
    }
  }
}

export const TASK_TOOLS: readonly McpTool[] = [doTask]
