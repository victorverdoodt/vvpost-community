import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { parseContractText } from '@vvpost/core/docs/facts/contract-format'
import { workspaceMessaging } from '@vvpost/core/docs/facts/docs'
import { buildAsyncApi } from '@vvpost/core/docs/facts/channels'
import { importAsyncApiToContract } from '../src/main/backend-import'
import { backendCommand } from '../src/main/cli/backend'
import { createMcpServer } from '../src/main/mcp/server'

// AsyncAPI no contrato do backend (fecha a etapa 6): os canais, as mensagens e os payloads da spec viram objetos
// declared no contrato.obk, nos tipos que os extratores leem do código, para o {{> events}}, a citação e o
// `vvpost docs asyncapi` enxergarem a fila de outro time. Antes a AsyncAPI só virava endpoints do plugin Kafka.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function write(dir: string, files: Record<string, string>) {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), text)
  }
}

const V3 = {
  asyncapi: '3.0.0',
  info: { title: 'Eventos da Loja', version: '1.0.0' },
  servers: { prod: { host: 'kafka:9092', protocol: 'kafka' } },
  channels: {
    pedidos: { address: 'pedidos.criados', messages: { PedidoCriado: { $ref: '#/components/messages/PedidoCriado' } } },
    pagamentos: { address: 'pagamentos.aprovados', messages: { PagamentoAprovado: { $ref: '#/components/messages/PagamentoAprovado' } } }
  },
  operations: {
    publicarPedido: { action: 'send', channel: { $ref: '#/channels/pedidos' }, summary: 'A loja avisa o pedido novo' },
    ouvirPagamento: { action: 'receive', channel: { $ref: '#/channels/pagamentos' } }
  },
  components: {
    messages: {
      PedidoCriado: { summary: 'Pedido fechado no checkout', payload: { $ref: '#/components/schemas/Pedido' } },
      PagamentoAprovado: { payload: { type: 'object', properties: { pedidoId: { type: 'string', format: 'uuid' }, valor: { type: 'number' } }, required: ['pedidoId'] } }
    },
    schemas: {
      Pedido: {
        type: 'object',
        required: ['id', 'itens'],
        properties: { id: { type: 'string', format: 'uuid' }, criadoEm: { type: 'string', format: 'date-time' }, itens: { type: 'array', items: { $ref: '#/components/schemas/Item' } }, total: { type: 'integer' } }
      },
      Item: { type: 'object', properties: { sku: { type: 'string' } } }
    }
  }
}

function setup(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-backend-import-'))
  dirs.push(dir)
  mkdirSync(join(dir, '.git'))
  write(dir, { 'docs/projeto.md': '# Projeto\n', 'eventos.json': JSON.stringify(V3), ...files })
  return dir
}

const contract = (dir: string, file = 'contrato.obk') =>
  parseContractText(file, readFileSync(join(dir, file), 'utf8')) as { objects: Record<string, Record<string, { origin?: string; summary?: string; tags?: string[]; attributes?: Record<string, unknown>; owner?: string }>> }

describe('AsyncAPI no contrato do backend', () => {
  it('canais, mensagens e payloads viram objetos declared que o {{> events}} e o AsyncAPI do VVPost leem', async () => {
    const dir = setup()
    const r = await importAsyncApiToContract(dir, { file: 'eventos.json', data: V3 })
    expect(r).toMatchObject({ title: 'Eventos da Loja', written: true, warnings: [] })
    expect(r.changes.map((c) => `${c.change} ${c.kind}:${c.name}`)).toEqual([
      'added publish:pedidos.criados',
      'added message:PedidoCriado',
      'added message-schema:PedidoCriado',
      'added queue:pagamentos.aprovados',
      'added message:PagamentoAprovado',
      'added message-schema:PagamentoAprovado'
    ])
    const c = contract(dir)
    expect(c.objects['publish']!['pedidos.criados']).toMatchObject({ origin: 'declared', tags: ['asyncapi'], summary: 'A loja avisa o pedido novo', attributes: { detail: 'kafka, mensagem PedidoCriado' } })
    expect(c.objects['message']!['PedidoCriado']).toMatchObject({ summary: 'Pedido fechado no checkout', attributes: { detail: 'publicada em pedidos.criados' } })
    expect(JSON.parse(String(c.objects['message-schema']!['PedidoCriado']!.attributes!['detail']))).toEqual([
      { name: 'id', type: 'Guid' },
      { name: 'criadoEm', type: 'DateTime', optional: true },
      { name: 'itens', type: 'Item[]' },
      { name: 'total', type: 'int', optional: true }
    ])

    // O modelo dos canais lê o contrato como lê o código: quem publica, quem consome e o payload de cada mensagem.
    const { model, schemas } = await workspaceMessaging({ dir })
    expect(model.channels.map((ch) => [ch.name, ch.producers.length, ch.consumers.length, ch.messages])).toEqual([
      ['pagamentos.aprovados', 0, 1, ['PagamentoAprovado']],
      ['pedidos.criados', 1, 0, ['PedidoCriado']]
    ])
    const out = buildAsyncApi(model, schemas, { title: 'Loja' }) as { components: { schemas: Record<string, { properties: Record<string, unknown>; required?: string[] }> } }
    expect(out.components.schemas['PedidoCriado']).toMatchObject({ properties: { id: { type: 'string', format: 'uuid' }, total: { type: 'integer' } }, required: ['id', 'itens'] })
  })

  it('o import seguinte atualiza só o que veio da AsyncAPI; o escrito à mão fica e o que o código mostra fica de fora', async () => {
    const dir = setup({
      'vvpost.docs.json': JSON.stringify({ facts: { patterns: [{ kind: 'queue', regex: "consumir\\('([\\w.-]+)'\\)", files: 'src/**/*.js' }] } }),
      'src/consumidor.js': "consumir('pagamentos.aprovados')\n"
    })
    write(dir, { 'contrato.obk': 'openbackend 0 contrato\nmessage PedidoCriado "Escrito pela equipe" origin=declared\n' })
    let r = await importAsyncApiToContract(dir, { file: 'eventos.json', data: V3 })
    expect(r.changes.filter((c) => c.change !== 'added').map((c) => `${c.change} ${c.kind}:${c.name}`)).toEqual(['kept message:PedidoCriado', 'in-code queue:pagamentos.aprovados'])
    expect(contract(dir).objects['message']!['PedidoCriado']!.summary).toBe('Escrito pela equipe')
    expect(contract(dir).objects['queue']).toBeUndefined()

    // A pessoa acrescenta o dono num objeto importado; a spec muda o resumo.
    write(dir, { 'contrato.obk': readFileSync(join(dir, 'contrato.obk'), 'utf8').replace(/^(publish pedidos\.criados .*)$/m, '$1 owner=time-loja') })
    const v2 = structuredClone(V3)
    v2.operations.publicarPedido.summary = 'O checkout publica o pedido'
    r = await importAsyncApiToContract(dir, { file: 'eventos.json', data: v2 })
    expect(r.changes.filter((c) => c.change === 'updated' || c.change === 'added').map((c) => `${c.change} ${c.kind}:${c.name}`)).toEqual(['updated publish:pedidos.criados'])
    expect(contract(dir).objects['publish']!['pedidos.criados']).toMatchObject({ summary: 'O checkout publica o pedido', owner: 'time-loja' })

    // Sem mudança na spec, nada a gravar.
    r = await importAsyncApiToContract(dir, { file: 'eventos.json', data: v2 })
    expect(r.written).toBe(false)
  })

  it('AsyncAPI 2.x (subscribe é o que a aplicação envia), --check sem gravar e o destino em backend/', async () => {
    const dir = setup()
    const v2 = {
      asyncapi: '2.6.0',
      info: { title: 'Notificações', version: '1' },
      channels: { 'emails.enviar': { subscribe: { message: { name: 'EmailPedido', payload: { type: 'object', properties: { para: { type: 'string' } } } } } } }
    }
    const dry = await importAsyncApiToContract(dir, { file: 'n.json', data: v2 }, { check: true })
    expect(dry.changes.map((c) => `${c.kind}:${c.name}`)).toEqual(['publish:emails.enviar', 'message:EmailPedido', 'message-schema:EmailPedido'])
    expect(dry.written).toBe(false)
    expect(() => readFileSync(join(dir, 'contrato.obk'))).toThrow()
    await importAsyncApiToContract(dir, { file: 'n.json', data: v2 }, { target: 'backend/notificacoes.obk' })
    expect(Object.keys(contract(dir, 'backend/notificacoes.obk').objects)).toEqual(['message', 'message-schema', 'publish'])
    await expect(importAsyncApiToContract(dir, { file: 'n.json', data: v2 }, { target: '../fora.obk' })).rejects.toThrow(/destino/)
    await expect(importAsyncApiToContract(dir, { file: 'x.json', data: { openapi: '3.0.0' } })).rejects.toThrow(/AsyncAPI/)
  })

  it('pelo terminal (vvpost backend import) e pelo MCP (backend_contract import)', async () => {
    const dir = setup()
    let out = ''
    let err = ''
    const code = await backendCommand(['import', 'eventos.json', '--workspace', dir, '--json', '-'], {
      stdout: (s) => void (out += s),
      stderr: (s) => void (err += s),
      env: { VVPOST_NO_PLUGINS: '1' },
      cwd: dir,
      isTTY: false,
      appDir: ''
    })
    expect([code, err]).toEqual([0, ''])
    expect(JSON.parse(out)).toMatchObject({ title: 'Eventos da Loja', written: true })

    const s = createMcpServer({ workspaceDir: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const r = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'backend_contract', arguments: { action: 'import', spec: 'eventos.json', check: true } } })) as { result: { content: { text: string }[]; isError?: boolean } }
    expect(r.result.isError).toBeFalsy()
    const body = JSON.parse(r.result.content[0]!.text) as { action: string; written: boolean; changes: { change: string }[] }
    expect(body).toMatchObject({ action: 'import', written: false })
    expect(body.changes.every((c) => c.change !== 'added')).toBe(true)
  })
})
