import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SchemaId, schemaUrl, validateBackendContract } from '../src/index.ts'
import { assertIssue, assertValid } from './helpers.ts'

const contract = (): any => ({
  $schema: SchemaId.Backend,
  strict: false,
  kinds: { flag: { title: 'Feature flag', attributes: { type: 'object', properties: { default: { type: 'boolean' } } } } },
  objects: {
    integration: {
      ViaCep: {
        summary: 'Consulta de endereço pelo CEP',
        attributes: { technology: 'HttpClient', base: ['viacep.com.br'] },
        links: [{ rel: 'connector', to: 'connector:viacep' }],
        source: [{ file: 'src/Infra/Cep.cs', line: 24 }],
        origin: 'extracted'
      }
    },
    schedule: {
      'relatorio-noturno': { attributes: { expression: 'cron(0 3 * * ? *)', timezone: 'America/Sao_Paulo', target: 'job:RelatorioDiario' }, status: 'planned', tags: ['aws'] }
    },
    flag: { Atividade: { ignore: true } }
  }
})

test('SchemaId.Backend é a URL canônica do contrato do backend', () => {
  assert.equal(SchemaId.Backend, schemaUrl('backend'))
})

test('aceita o contrato completo e o vazio', () => {
  assertValid(validateBackendContract(contract()))
  assertValid(validateBackendContract({}))
})

test('o nome tem espaço no meio, como a rota: GET /pedidos, e a ligação para ela', () => {
  assertValid(validateBackendContract({ objects: { route: { 'GET /pedidos': {} }, queue: { q: { links: [{ rel: 'produtor', to: 'route:GET /pedidos' }] } } } }))
})

test('recusa tipo, nome, ligação, origem e caminho inválidos', () => {
  assertIssue(validateBackendContract({ objects: { Integration: { X: {} } } }), '/objects')
  assertIssue(validateBackendContract({ objects: { integration: { ' espaço na ponta': {} } } }), '/objects/integration')
  assertIssue(validateBackendContract({ objects: { integration: { 'com`crase': {} } } }), '/objects/integration')
  assertIssue(validateBackendContract({ objects: { integration: { 'duas\nlinhas': {} } } }), '/objects/integration')
  assertIssue(validateBackendContract({ objects: { integration: { X: { links: [{ rel: 'connector', to: 'viacep' }] } } } }), '/objects/integration/X/links/0/to')
  assertIssue(validateBackendContract({ objects: { integration: { X: { origin: 'manual' } } } }), '/objects/integration/X/origin')
  assertIssue(validateBackendContract({ objects: { integration: { X: { source: [{ file: '../fora.cs' }] } } } }), '/objects/integration/X/source/0/file')
  assertIssue(validateBackendContract({ objects: { integration: { X: { nome: 'x' } } } }), '/objects/integration/X')
})
