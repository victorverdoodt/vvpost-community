import { describe, expect, it } from 'vitest'
import { prepareSources } from '../src/main/importers'
import { convertProto } from '../src/main/importers/proto'
import { convertGraphql } from '../src/main/importers/graphql'
import { parseImportText } from '../src/main/importers/source'
import { backendCoverage } from '@vvpost/core/docs/facts/coverage'
import { graphqlSource } from '../packages/extractors/src/graphql'
import { protoRoutes } from '../packages/extractors/src/http-frameworks'

const PROTO = `syntax = "proto3";
package loja.v1;

import "google/protobuf/timestamp.proto";

// Pedidos da loja.
service Pedidos {
  // Cria um pedido.
  rpc Criar (CriarPedido) returns (Pedido);
  rpc Acompanhar (PedidoId) returns (stream Pedido) {
    option (google.api.http) = { get: "/v1/pedidos/{id}" };
  }
  rpc Enviar (stream Item) returns (Pedido) {}
}

message CriarPedido {
  string cliente_id = 1;
  repeated Item itens = 2;
  Situacao situacao = 3 [deprecated = true];
  map<string, string> etiquetas = 4;
  google.protobuf.Timestamp quando = 5;
  oneof pagamento {
    string pix = 6;
    Cartao cartao = 7;
  }
  message Cartao { string numero = 1; }
}

message Item { int64 sku = 1; int32 quantidade = 2; double preco = 3; }
message PedidoId { string id = 1; }
message Pedido { string id = 1; CriarPedido pedido = 2; }

enum Situacao { SITUACAO_ABERTO = 0; SITUACAO_PAGO = 1; }
`

const SDL = `"""Loja"""
schema { query: Consulta mutation: Mutation }

type Consulta {
  "Lista os produtos"
  produtos(categoria: String, primeiros: Int = 10): [Produto!]!
  produto(id: ID!): Produto
}

type Mutation {
  criarPedido(entrada: NovoPedido!): Pedido @deprecated(reason: "use comprar")
}

extend type Mutation {
  cancelar(id: ID!, motivo: Motivo!): Resultado
}

type Subscription { pedidoMudou(id: ID!): Pedido }

type Produto implements No & Comprável { id: ID!, nome: String!, preco: Float, situacao: Situacao, loja: Loja, avaliacoes(minimo: Int!): [Int] }
type Pedido { id: ID! itens: [Produto] }
type Loja { nome: String }
union Resultado = Pedido | Erro
type Erro { mensagem: String }
interface No { id: ID! }
input NovoPedido { produtoId: ID!, quantidade: Int! = 1, nota: String, endereco: Endereco! }
input Endereco { cep: String! numero: Int }
enum Situacao { ATIVO INATIVO }
enum Motivo { DESISTIU @deprecated, ERRO }
scalar Data
directive @custo(valor: Int) on FIELD_DEFINITION
`

describe('import de .proto e schema GraphQL para o catálogo', () => {
  it('cada rpc vira endpoint do adapter gRPC, com o caminho do HTTP/2 e a mensagem de exemplo', () => {
    const out = convertProto('loja.proto', PROTO)
    expect(out.errors).toEqual([])
    expect(out.sources).toEqual([{ file: 'loja.proto', kind: 'proto', name: 'loja.v1 (gRPC)' }])
    const [c] = out.connectors
    expect(c).toMatchObject({ id: 'loja-v1', name: 'loja.v1', description: 'Pedidos da loja.', config: { baseUrl: '{{GRPC_URL}}' } })
    expect(c!.endpoints!.map((e) => [e.id, e.name, e.method, e.path, e.description])).toEqual([
      ['criar', 'Pedidos.Criar', 'POST', '/loja.v1.Pedidos/Criar', 'Cria um pedido.'],
      ['acompanhar', 'Pedidos.Acompanhar', 'POST', '/loja.v1.Pedidos/Acompanhar', 'Chamada com server streaming.'],
      ['enviar', 'Pedidos.Enviar', 'POST', '/loja.v1.Pedidos/Enviar', 'Chamada com client streaming.']
    ])
    const criar = c!.endpoints![0]!.plugin!
    expect(criar.adapter).toBe('grpc')
    expect(criar.config).toEqual({
      service: 'loja.v1.Pedidos',
      method: 'Criar',
      message: {
        clienteId: 'texto',
        itens: [{ sku: '0', quantidade: 0, preco: 0 }],
        situacao: 'SITUACAO_ABERTO',
        etiquetas: {},
        quando: '2024-01-01T00:00:00Z',
        pix: 'texto',
        cartao: { numero: 'texto' }
      },
      proto: PROTO
    })
    // Client streaming: a lista envia várias mensagens.
    expect(c!.endpoints![2]!.plugin!.config!['message']).toEqual([{ sku: '0', quantidade: 0, preco: 0 }])
    // As rotas que o extrator lê do mesmo .proto são as do catálogo.
    expect(protoRoutes(PROTO).map((r) => `${r.method} ${r.path}`)).toEqual(c!.endpoints!.map((e) => `${e.method} ${e.path}`))
  })

  it('.proto que importa outro arquivo vai sem o texto (os tipos vêm do reflection), com aviso', () => {
    const out = convertProto('svc.proto', 'syntax = "proto3";\nimport "comum/tipos.proto";\nservice A { rpc B (comum.X) returns (comum.Y); }\n')
    expect(out.connectors[0]!.endpoints![0]!.plugin!.config).toEqual({ service: 'A', method: 'B', message: {} })
    expect(out.warnings.map((w) => w.message)[0]).toContain('comum/tipos.proto')
  })

  it('query e mutation viram endpoints do adapter GraphQL com operação, variáveis e seleção; subscription fica de fora', () => {
    const out = convertGraphql('loja.graphql', SDL)
    expect(out.errors).toEqual([])
    expect(out.sources).toEqual([{ file: 'loja.graphql', kind: 'graphql', name: 'loja (GraphQL)' }])
    const eps = out.connectors[0]!.endpoints!
    expect(eps.map((e) => [e.id, e.name, e.method, e.path, e.description])).toEqual([
      ['query-produtos', 'query produtos', 'POST', '/graphql', 'Lista os produtos'],
      ['query-produto', 'query produto', 'POST', '/graphql', undefined],
      ['mutation-criarpedido', 'mutation criarPedido', 'POST', '/graphql', undefined],
      ['mutation-cancelar', 'mutation cancelar', 'POST', '/graphql', undefined]
    ])
    expect(eps[0]!.plugin).toEqual({
      adapter: 'graphql',
      config: {
        url: '/graphql',
        operationName: 'produtos',
        query: 'query produtos($categoria: String, $primeiros: Int = 10) {\n  produtos(categoria: $categoria, primeiros: $primeiros) {\n    id\n    nome\n    preco\n    situacao\n  }\n}\n'
      }
    })
    expect(eps[2]!.plugin!.config).toMatchObject({
      query: 'mutation criarPedido($entrada: NovoPedido!) {\n  criarPedido(entrada: $entrada) {\n    id\n  }\n}\n',
      variables: { entrada: { produtoId: '1', quantidade: 0, endereco: { cep: 'texto' } } }
    })
    expect(eps[3]!.plugin!.config).toMatchObject({
      query: 'mutation cancelar($id: ID!, $motivo: Motivo!) {\n  cancelar(id: $id, motivo: $motivo) {\n    __typename\n  }\n}\n',
      variables: { id: '1', motivo: 'DESISTIU' }
    })
    expect(out.connectors[0]!.config).toEqual({ baseUrl: '{{GRAPHQL_URL}}' })
    expect(out.warnings.map((w) => w.message)[0]).toContain('1 subscription')
  })

  it('o import lê .proto e .graphql como texto, valida e a cobertura cita as operações e rotas do código', () => {
    const files = [
      { file: 'loja.proto', data: parseImportText(PROTO, 'loja.proto') },
      { file: 'schema.graphqls', data: parseImportText(SDL, 'schema.graphqls') }
    ]
    const prepared = prepareSources(files)
    expect(prepared.readErrors).toEqual([])
    expect(prepared.result.errors).toEqual([])
    expect(prepared.invalid).toEqual([])
    expect(prepared.result.sources.map((s) => s.kind)).toEqual(['proto', 'graphql'])
    expect(prepared.result.connectors.map((c) => c.id)).toEqual(['loja-v1', 'schema'])

    const facts = [
      ...graphqlSource.facts('schema.graphqls', SDL),
      ...protoRoutes(PROTO).map((r) => ({ kind: 'route', name: `${r.method} ${r.path}`, file: 'loja.proto', line: r.line }))
    ]
    const connectors = prepared.result.connectors
    const coverage = backendCoverage({
      facts,
      pages: [],
      endpoints: connectors.flatMap((c) => c.endpoints!.map((e) => ({ connectorId: c.id, endpointId: e.id, method: e.method, paths: [e.path], file: '' }))),
      catalogText: connectors.map((c) => JSON.stringify(c)).join('\n')
    })
    const byKind = Object.fromEntries(coverage.kinds.map((k) => [k.kind, [k.cited, k.total]]))
    // O extrator segue o schema { query: Consulta mutation: Mutation }: as duas queries e as duas mutations têm
    // endpoint (o type Subscription não é raiz, porque o schema não o nomeia).
    expect(byKind).toEqual({ operation: [4, 4], route: [3, 3] })
  })
})
