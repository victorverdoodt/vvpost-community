import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { emitOpenBackend, parseOpenBackend, ObSyntaxError } from '@vvpost/core/open-backend/notation'
import { fromOpenApi } from '@vvpost/core/open-backend/openapi'
import { emptyOpenBackend, type OpenBackend } from '@vvpost/core/open-backend/model'

const ida = (ob: OpenBackend) => {
  const texto = emitOpenBackend(ob)
  const volta = parseOpenBackend(texto)
  expect(volta).toEqual(JSON.parse(JSON.stringify(ob)))
  expect(emitOpenBackend(volta)).toBe(texto)
  return texto
}

const pedidos: OpenBackend = {
  name: 'loja',
  connectors: [
    {
      id: 'loja-api',
      name: 'Loja API',
      attrs: { base: '{{LOJA_URL}}', timeoutMs: 5000 },
      endpoints: [
        {
          id: 'criarPedido',
          method: 'POST',
          path: '/pedidos',
          name: 'Cria um pedido',
          attrs: { tags: ['pedidos'] },
          links: [{ rel: 'publica', to: 'queue:pedidos.criados' }],
          headers: {
            type: 'object',
            properties: { 'Idempotency-Key': { type: 'string' } },
            required: ['Idempotency-Key']
          },
          body: { $ref: 'schema:NovoPedido' },
          responses: [{ status: '201', type: { $ref: 'schema:Pedido' } }, { status: '4XX' }]
        },
        {
          id: 'obterPedido',
          method: 'GET',
          path: '/pedidos/{id}',
          attrs: {},
          links: [],
          params: {
            type: 'object',
            properties: { id: { type: 'integer' } },
            required: ['id']
          },
          responses: [{ status: '200', type: { $ref: 'schema:Pedido' } }, { status: 'default' }]
        }
      ]
    }
  ],
  schemas: {
    Pedido: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        total: { type: 'number', minimum: 0 },
        status: { type: 'string', enum: ['aberto', 'pago'] }
      },
      required: ['id', 'total', 'status']
    },
    NovoPedido: {
      type: 'object',
      properties: { itens: { type: 'array', items: { type: 'string' } } },
      required: ['itens']
    }
  },
  environments: [
    {
      id: 'homolog',
      variables: [
        { name: 'LOJA_URL', secret: false },
        { name: 'LOJA_API_KEY', secret: true }
      ]
    }
  ],
  kinds: [
    {
      name: 'requirement',
      title: 'Requisito',
      attributes: {
        type: 'object',
        properties: { status: { type: 'string' } }
      }
    }
  ],
  objects: [
    {
      kind: 'queue',
      name: 'pedidos.criados',
      summary: 'Pedido criado',
      attrs: { payload: { $ref: 'schema:Pedido' }, broker: 'rabbitmq' },
      links: [{ rel: 'producer', to: 'service:loja' }],
      source: [{ file: 'src/fila.js', line: 3 }]
    },
    {
      kind: 'job',
      name: 'expirar-pedidos',
      attrs: { cron: '*/5 * * * *' },
      links: [{ rel: 'le', to: 'table:pedidos' }],
      source: [{ file: 'src/jobs/expirar.ts' }]
    },
    {
      kind: 'table',
      name: 'pedidos',
      attrs: { colunas: ['id', 'total'] },
      links: [],
      source: []
    },
    {
      kind: 'integration',
      name: 'gateway-pagamento',
      summary: 'Cobrança',
      attrs: { auth: 'oauth2', url: 'https://pay.example.com/v2' },
      links: [{ rel: 'chamado-por', to: 'endpoint:loja-api.criarPedido' }],
      source: []
    },
    {
      kind: 'requirement',
      name: 'REQ-1',
      summary: 'Pedido pago não expira',
      attrs: {
        status: 'aceito',
        doc: 'docs/specs/pedidos.md#expiracao',
        plan: 'docs/planos/pedidos.md'
      },
      links: [{ rel: 'cobre', to: 'job:expirar-pedidos' }],
      source: [],
      description: 'Um pedido com status pago\nnunca é expirado pelo job.'
    }
  ]
}

describe('Open Backend: notação', () => {
  it('escreve uma linha por objeto e volta ao mesmo modelo', () => {
    const texto = ida(pedidos)
    expect(texto).toContain('connector loja-api "Loja API" base="{{LOJA_URL}}" timeoutMs=5000')
    expect(texto).toContain('  POST /pedidos criarPedido "Cria um pedido" tags=["pedidos"] publica->queue:pedidos.criados')
    expect(texto).toContain('  GET /pedidos/{id} obterPedido')
    expect(texto).toContain('    201 Pedido')
    expect(texto).toContain('env homolog LOJA_URL LOJA_API_KEY*')
    expect(texto).toContain('job expirar-pedidos cron="*/5 * * * *" le->table:pedidos @src/jobs/expirar.ts')
    expect(texto).toContain('requirement REQ-1 "Pedido pago não expira" status=aceito doc=docs/specs/pedidos.md#expiracao')
  })

  it('ligação para nome com espaço: escreve tipo:"nome" e lê as duas formas com aspas', () => {
    const ob = { ...emptyOpenBackend('x'), objects: [{ kind: 'queue', name: 'auditoria', attrs: {}, links: [{ rel: 'produtor', to: 'route:GET /issues' }, { rel: 'le', to: 'table:pedidos' }], source: [] }] }
    const texto = ida(ob)
    expect(texto).toContain('queue auditoria produtor->route:"GET /issues" le->table:pedidos')
    for (const forma of ['produtor->route:"GET /issues"', 'produtor->"route:GET /issues"'])
      expect(parseOpenBackend(`openbackend 0 x\nqueue auditoria ${forma} @src/fila.ts:12`).objects[0]!.links).toEqual([{ rel: 'produtor', to: 'route:GET /issues' }])
  })

  it('aceita comentário e linha em branco, e acusa a linha do erro', () => {
    expect(parseOpenBackend('# oi\nopenbackend 0 x\n\n# nada\n').name).toBe('x')
    expect(() => parseOpenBackend('openbackend 9 x')).toThrow(ObSyntaxError)
    expect(() => parseOpenBackend('openbackend 0 x\nqueue a b')).toThrow(/linha 2/)
    expect(() => parseOpenBackend('openbackend 0 x\n  GET /a a')).toThrow(/indentação/)
  })

  const specs = [
    ...['loja', 'entregaja', 'transnorte'].map((n) => join(__dirname, '..', 'bench', 'agentes', 'baseline', 'openapi', `${n}.yaml`)),
    join(__dirname, '..', '..', 'pl-unevie-backend', 'vvpost', 'openapi', 'unevie.json')
  ].filter((f) => existsSync(f))

  it.each(specs)('OpenAPI real sem perda: %s', (arquivo) => {
    const doc = arquivo.endsWith('.json') ? JSON.parse(readFileSync(arquivo, 'utf8')) : parse(readFileSync(arquivo, 'utf8'))
    const ob = fromOpenApi(doc, 'api')
    expect(ob.connectors[0]!.endpoints.length).toBeGreaterThan(0)
    const texto = ida(ob)
    const json = JSON.stringify(doc)
    // Não é para ser maior que a spec original em JSON compacto.
    expect(texto.length).toBeLessThan(json.length)
  })
})

describe('Open Backend: visão do catálogo do VVPost', () => {
  it('o workspace do bench vira o contrato sem perda e sem valor de variável', async () => {
    const { loadWorkspace } = await import('@vvpost/core/connectors/workspace')
    const { fromCatalog } = await import('@vvpost/core/open-backend/catalog')
    const ws = await loadWorkspace(join(__dirname, '..', 'bench', 'agentes', 'vvpost', 'api'))
    const texto = ida(fromCatalog(ws, 'loja'))
    expect(texto).toContain('connector loja-api "Loja API" base="{{LOJA_URL}}" auth=apiKey')
    expect(texto).toContain('    body NovoPedido')
    expect(texto).toContain('env homolog LOJA_URL LOJA_API_KEY*')
    expect(texto).not.toContain('x-vvpost')
    expect(texto).not.toContain('__REQUIRED_SECRET__')
  })
})

describe('Open Backend: contrato do backend', () => {
  it('o vvpost.backend.json vira objetos e tipos e volta sem perda', async () => {
    const { fromBackend } = await import('@vvpost/core/open-backend/backend')
    const ob = fromBackend(
      {
        kinds: { flag: { title: 'Feature flag', attributes: { type: 'object', properties: { padrao: { type: 'boolean' } } } } },
        objects: {
          table: { pedidos: { summary: 'Os pedidos', attributes: { detail: 'Pedido' }, source: [{ file: 'src/pedido.ts', line: 3 }], origin: 'extracted' } },
          queue: { 'pedido-criado': { links: [{ rel: 'consome', to: 'table:pedidos' }], tags: ['eventos'], description: 'Fila do RabbitMQ.\nUm consumidor.' } },
          flag: { Atividade: { attributes: { padrao: false }, status: 'planned', owner: 'time-app' } }
        }
      },
      'loja'
    )
    expect(ob.objects.map((o) => `${o.kind}:${o.name}`)).toEqual(['flag:Atividade', 'queue:pedido-criado', 'table:pedidos'])
    const texto = ida(ob)
    expect(texto).toContain('table pedidos "Os pedidos" detail=Pedido origin=extracted @src/pedido.ts:3')
  })
})

describe('contrato do backend no Open Backend', () => {
  it('o exemplo da documentação vira o contrato, com strict na primeira linha e os campos do objeto de volta no lugar', async () => {
    const { toBackend, fromBackend } = await import('@vvpost/core/open-backend/backend')
    const texto = [
      'openbackend 0 contrato strict=true',
      'kind outbox "Outbox" {table: string, channel: string}',
      'integration ViaCep "Endereço pelo CEP" status=deprecated tags=["cep"] connector->connector:viacep @src/Cep.cs:3',
      'schedule relatorio-noturno expression="cron(0 3 * * ? *)" timezone=America/Sao_Paulo target=job:RelatorioDiario',
      ''
    ].join('\n')
    const c = toBackend(parseOpenBackend(texto))
    expect(c.strict).toBe(true)
    expect(c.kinds?.['outbox']?.attributes).toMatchObject({ type: 'object', properties: { table: { type: 'string' }, channel: { type: 'string' } } })
    expect(c.objects?.['integration']?.['ViaCep']).toEqual({
      summary: 'Endereço pelo CEP',
      links: [{ rel: 'connector', to: 'connector:viacep' }],
      source: [{ file: 'src/Cep.cs', line: 3 }],
      status: 'deprecated',
      tags: ['cep']
    })
    expect(c.objects?.['schedule']?.['relatorio-noturno']?.attributes).toEqual({ expression: 'cron(0 3 * * ? *)', timezone: 'America/Sao_Paulo', target: 'job:RelatorioDiario' })
    expect(toBackend(parseOpenBackend(emitOpenBackend(fromBackend(c, 'contrato'))))).toEqual(c)
    expect(() => parseOpenBackend('openbackend 0 x @arquivo.cs\n')).toThrow(ObSyntaxError)
  })
})
