import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

// Edições que o edit_project aceitava em silêncio e estragavam o catálogo (achadas na rodada limpa da bancada v2,
// no projeto do benchmark de agentes).

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function project(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-replace-'))
  dirs.push(dir)
  cpSync(join(__dirname, '..', 'bench', 'agentes', 'vvpost', 'api'), dir, { recursive: true })
  return dir
}

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }
const server = (dir: string): McpServer => createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })

async function call(s: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return { isError: res.result.isError, data: JSON.parse(res.result.content[0]!.text) }
}

const read = (dir: string, file: string) => readFileSync(join(dir, file), 'utf8')
const lojaFlows = (dir: string) =>
  [...readdirSync(join(dir, 'flows', 'loja-api')).map((f) => `flows/loja-api/${f}`), ...readdirSync(join(dir, 'schemas')).map((f) => `schemas/${f}`)]
    .map((f) => read(dir, f))
    .join('\n')

const flow = (dir: string, id: string) => JSON.parse(read(dir, `flows/loja-api/${id}.flow.vvpost.json`))

describe('edit_project não estraga o catálogo em silêncio', () => {
  it('setBodyField depois de um setSchemaField no mesmo plano mantém o obrigatório e o pattern', async () => {
    const dir = project()
    const s = server(dir)
    const res = await call(s, 'edit_project', {
      ops: [
        { op: 'setSchemaField', name: 'NovoPedido', path: 'cepEntrega', field: { type: 'string', required: true, pattern: '^\\d{8}$', description: 'CEP de entrega' } },
        { op: 'setBodyField', connectorId: 'loja-api', endpointId: 'criarPedido', path: 'cepEntrega', field: { type: 'string', description: 'CEP de entrega, só dígitos', example: '01001000' } }
      ]
    })
    expect(res.data.ok).toBe(true)
    const schema = JSON.parse(read(dir, 'schemas/NovoPedido.schema.json'))
    expect(schema.required).toContain('cepEntrega')
    expect(schema.properties.cepEntrega).toMatchObject({ type: 'string', pattern: '^\\d{8}$', description: 'CEP de entrega, só dígitos', examples: ['01001000'] })
    // null tira a restrição de propósito, e required: false tira o obrigatório.
    const off = await call(s, 'edit_project', { ops: [{ op: 'setSchemaField', name: 'NovoPedido', path: 'cepEntrega', field: { type: 'string', pattern: null, required: false } }] })
    expect(off.data.ok).toBe(true)
    const after = JSON.parse(read(dir, 'schemas/NovoPedido.schema.json'))
    expect(after.properties.cepEntrega.pattern).toBeUndefined()
    expect(after.required ?? []).not.toContain('cepEntrega')
  })

  it('o campo que sai do schema sai também dos exemplos que o citam', async () => {
    const dir = project()
    const s = server(dir)
    const res = await call(s, 'edit_project', { ops: [{ op: 'setSchemaField', name: 'Pedido', path: 'cep', field: null }] })
    expect(res.data.ok).toBe(true)
    expect(res.data.warnings.map((w: { message: string }) => w.message)).toEqual(expect.arrayContaining([expect.stringContaining('cep saiu também de')]))
    for (const f of ['obterPedido', 'cancelarPedido', 'listarPedidos']) {
      const ok = flow(dir, f).examples.find((x: { status: number }) => x.status === 200)
      expect(JSON.stringify(ok.body), f).not.toContain('"cep"')
    }
  })

  it('upsertExample com o schema na forma curta do catálogo cita o schema; o que não é schema é recusado', async () => {
    const dir = project()
    const s = server(dir)
    const ok = flow(dir, 'listarPedidos').examples[0]
    const res = await call(s, 'edit_project', { ops: [{ op: 'upsertExample', connectorId: 'loja-api', endpointId: 'listarPedidos', example: { ...ok, schema: { pedidos: 'Pedido[]', total: 'int' } } }] })
    expect(res.data.ok).toBe(true)
    expect(flow(dir, 'listarPedidos').examples[0].schema).toEqual({ type: 'object', properties: { pedidos: { type: 'array', items: { $ref: 'schema:Pedido' } }, total: { type: 'integer' } } })
    const bad = await call(s, 'edit_project', { ops: [{ op: 'upsertExample', connectorId: 'loja-api', endpointId: 'listarPedidos', example: { ...ok, schema: { pedidos: 'Encomenda[]' } } }] })
    expect(bad.data.ok).toBe(false)
    expect(JSON.stringify(bad.data)).toContain('não é um tipo nem um schema compartilhado')
    // Trocar o exemplo sem schema mantém o que ele tinha.
    const { schema: _s, ...semSchema } = ok
    await call(s, 'edit_project', { ops: [{ op: 'upsertExample', connectorId: 'loja-api', endpointId: 'listarPedidos', example: { ...semSchema, name: '200 Lista' } }] })
    expect(flow(dir, 'listarPedidos').examples[0]).toMatchObject({ name: '200 Lista', schema: { properties: { pedidos: { items: { $ref: 'schema:Pedido' } } } } })
  })

  it('o exemplo reenviado sem schema diz que manteve o de antes e ainda avisa se estiver fora dele; null tira', async () => {
    const dir = project()
    const s = server(dir)
    const ok = flow(dir, 'listarPedidos').examples[0]
    const { schema: _s, ...semSchema } = ok
    // O agente errou o schema (o Pedido no lugar da lista) e reenviou sem schema achando que tirava.
    const errado = await call(s, 'edit_project', { ops: [{ op: 'upsertExample', connectorId: 'loja-api', endpointId: 'listarPedidos', example: { ...ok, schema: { $ref: 'schema:Pedido' } } }] })
    expect(JSON.stringify(errado.data.warnings)).toContain('fora do schema dele')
    const de_novo = await call(s, 'edit_project', { ops: [{ op: 'upsertExample', connectorId: 'loja-api', endpointId: 'listarPedidos', example: semSchema }] })
    const msgs = de_novo.data.warnings.map((w: { message: string }) => w.message)
    expect(msgs).toEqual(expect.arrayContaining([expect.stringContaining('manteve o schema de antes (Pedido)'), expect.stringContaining('fora do schema dele')]))
    const tira = await call(s, 'edit_project', { ops: [{ op: 'upsertExample', connectorId: 'loja-api', endpointId: 'listarPedidos', example: { ...semSchema, schema: null } }] })
    expect(tira.data.ok).toBe(true)
    expect(flow(dir, 'listarPedidos').examples[0].schema).toBeUndefined()
  })
})
