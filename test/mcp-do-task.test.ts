import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import type Anthropic from '@anthropic-ai/sdk'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { projectFileText } from '@vvpost/core/open-backend/files'
import { writtenByVvpost } from '@vvpost/core/write-ledger'
import { createMcpServer, type JsonRpcResponse, type McpServer } from '../src/main/mcp/server'
import { doTaskAvailable, doTaskModelo } from '../src/main/mcp/task-tool'
import type { ClienteModelo } from '../src/main/agent/loop-api'

// do_task: o agente de fora mudou o código e delega a documentação ao agente do VVPost, que só edita o projeto do
// VVPost (.obk e páginas) e passa pelo portão. Sem a chave da Messages API, fica no sync determinístico.

const CLI = join(__dirname, '..', 'out', 'main', 'cli.js')
const dirs: string[] = []
const servers: McpServer[] = []
const env = { ...process.env }
const ledgerDir = mkdtempSync(join(tmpdir(), 'vvpost-ledger-'))
beforeAll(() => {
  process.env['VVPOST_WRITE_LEDGER'] = join(ledgerDir, 'writes.jsonl')
  process.env['VVPOST_CLI_JS'] = CLI
})
afterEach(async () => {
  doTaskModelo.cliente = null
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'VVPOST_DO_TASK']) {
    if (env[k] === undefined) delete process.env[k]
    else process.env[k] = env[k]
  }
  await Promise.all(servers.splice(0).map((s) => s.settled()))
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
afterAll(() => {
  for (const k of ['VVPOST_WRITE_LEDGER', 'VVPOST_CLI_JS']) {
    if (env[k] === undefined) delete process.env[k]
    else process.env[k] = env[k]
  }
  rmSync(ledgerDir, { recursive: true, force: true })
})

const git = (dir: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8' })

function repo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-do-task-'))
  dirs.push(dir)
  const files: Record<string, string> = {
    'src/app.js': "app.get('/pedidos', listar)\n",
    'api/connectors/loja.connector.obk': projectFileText('api/connectors/loja.connector.obk', {
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: 'http://127.0.0.1:3000' },
      endpoints: [{ id: 'listar', name: 'Listar pedidos', method: 'GET', path: '/pedidos' }]
    }),
    'api/docs/pedidos.md': '# Pedidos\n\nLista os pedidos.\n'
  }
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), t)
  }
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicial')
  return dir
}

function server(dir: string): McpServer {
  const s = createMcpServer({ workspaceDir: join(dir, 'api'), codeRepo: dir, http: { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) } as never, auth: createAuthEngine() })
  servers.push(s)
  return s
}

async function call(s: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as JsonRpcResponse
  const r = res.result as { isError: boolean; content: { text: string }[] }
  return { isError: r.isError, data: JSON.parse(r.content[0]!.text) }
}

const names = async (s: McpServer) => (((await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' })) as JsonRpcResponse).result as { tools: { name: string }[] }).tools.map((t) => t.name)

/** Um modelo de mentira: devolve as respostas na ordem e guarda os pedidos. */
function roteiro(respostas: Partial<Anthropic.Message>[]): ClienteModelo & { pedidos: Anthropic.MessageCreateParamsNonStreaming[] } {
  const pedidos: Anthropic.MessageCreateParamsNonStreaming[] = []
  let i = 0
  return {
    pedidos,
    criar: async (p) => {
      pedidos.push(structuredClone(p))
      const r = respostas[i++]
      if (!r) throw new Error('roteiro acabou')
      return { id: `msg_${i}`, type: 'message', role: 'assistant', model: p.model, usage: { input_tokens: 1000, output_tokens: 100, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }, ...r } as Anthropic.Message
    }
  }
}

const editar = (id: string, mudancas: { caminho: string; antigo: string | null; novo: string }[]) => ({
  stop_reason: 'tool_use' as const,
  content: [{ type: 'tool_use', id, name: 'editar', input: { mudancas: mudancas.map((m) => ({ ...m, apagar: null })) } }] as never
})

describe.skipIf(!existsSync(CLI))('do_task pelo MCP', () => {
  it('só aparece no tools/list com a chave da Messages API (ou VVPOST_DO_TASK=1)', async () => {
    delete process.env['ANTHROPIC_API_KEY']
    delete process.env['ANTHROPIC_AUTH_TOKEN']
    delete process.env['VVPOST_DO_TASK']
    expect(doTaskAvailable()).toBe(false)
    expect(await names(server(repo()))).not.toContain('do_task')
    process.env['ANTHROPIC_API_KEY'] = 'sk-teste'
    expect(await names(server(repo()))).toContain('do_task')
    process.env['VVPOST_DO_TASK'] = '0'
    expect(doTaskAvailable()).toBe(false)
  })

  it('sem a chave, roda só o sync e devolve o pending para o agente de fora', async () => {
    delete process.env['ANTHROPIC_API_KEY']
    delete process.env['ANTHROPIC_AUTH_TOKEN']
    process.env['VVPOST_DO_TASK'] = '1'
    const dir = repo()
    const r = await call(server(dir), 'do_task', { pedido: 'documente o filtro novo' })
    expect(r.isError).toBe(false)
    expect(r.data.delegated).toBe(false)
    expect(Array.isArray(r.data.pending)).toBe(true)
    expect(r.data.note).toMatch(/ANTHROPIC_API_KEY/)
  })

  it('com a chave, o agente edita só o projeto do VVPost, passa pelo portão e o que gravou não vira edição de fora', async () => {
    process.env['VVPOST_DO_TASK'] = '1'
    const dir = repo()
    // O agente de fora mudou o código e não commitou.
    writeFileSync(join(dir, 'src/app.js'), "app.get('/pedidos', listar) // aceita ?status=\n")
    const modelo = roteiro([
      // Tenta mexer no código junto: o lote inteiro é recusado.
      editar('t1', [
        { caminho: 'src/app.js', antigo: null, novo: 'quebrado' },
        { caminho: 'api/docs/pedidos.md', antigo: 'Lista os pedidos.', novo: 'Lista os pedidos; `?status=` filtra.' }
      ]),
      editar('t2', [{ caminho: 'api/docs/pedidos.md', antigo: 'Lista os pedidos.', novo: 'Lista os pedidos; `?status=` filtra.' }]),
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'A página de pedidos cita o filtro por status.' }] as never }
    ])
    doTaskModelo.cliente = modelo
    const s = server(dir)
    const r = await call(s, 'do_task', { pedido: 'O GET /pedidos aceita ?status=; documente.' })
    expect(r.isError).toBe(false)
    expect(r.data).toMatchObject({ delegated: true, done: true, summary: 'A página de pedidos cita o filtro por status.', changed: ['docs/pedidos.md'], requests: 3 })
    expect(r.data.gate.passed).toBe(true)
    expect(readFileSync(join(dir, 'src/app.js'), 'utf8')).toContain('aceita ?status=')
    expect(readFileSync(join(dir, 'api/docs/pedidos.md'), 'utf8')).toContain('`?status=` filtra')
    // O lote com código foi recusado por inteiro, com o motivo.
    expect(JSON.stringify(modelo.pedidos[1]!.messages)).toMatch(/só o projeto do VVPost em api\/ se edita aqui/)
    // O pedido leva o resultado do sync; o sistema diz que é só documentação.
    expect(JSON.stringify(modelo.pedidos[0]!.messages[0])).toContain('vvpost sync --code')
    expect((modelo.pedidos[0]!.system as Anthropic.TextBlockParam[])[0]!.text).toMatch(/já mudou o código/)
    expect((modelo.pedidos[0]!.system as Anthropic.TextBlockParam[])[0]!.text).not.toContain('no mesmo\n`editar` do código')
  })

  it('o conector .obk que o agente gravou entra no registro do VVPost', async () => {
    process.env['VVPOST_DO_TASK'] = '1'
    const dir = repo()
    const file = 'api/connectors/loja.connector.obk'
    const novo = readFileSync(join(dir, file), 'utf8').replace('Listar pedidos', 'Listar pedidos por status')
    doTaskModelo.cliente = roteiro([editar('t1', [{ caminho: file, antigo: null, novo }]), { stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] as never }])
    const s = server(dir)
    const r = await call(s, 'do_task', { pedido: 'renomeie o endpoint na doc' })
    expect(r.data.changed).toEqual(['connectors/loja.connector.obk'])
    expect(writtenByVvpost(join(dir, file), novo)).toBe(true)
    // A resposta seguinte do MCP não acusa o arquivo como editado à mão.
    expect((await call(s, 'get_source', { kind: 'connector', id: 'loja' })).data.externalEdits).toBeUndefined()
  })

  it('servidor só leitura recusa', async () => {
    process.env['VVPOST_DO_TASK'] = '1'
    const dir = repo()
    const s = createMcpServer({ workspaceDir: join(dir, 'api'), http: {} as never, auth: createAuthEngine(), readOnly: true })
    servers.push(s)
    const names2 = await names(s)
    if (!names2.includes('do_task')) return
    const r = await call(s, 'do_task', { pedido: 'x' })
    expect(r.isError).toBe(true)
  })
})
