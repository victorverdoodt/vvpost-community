import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { parseDataFile } from '@vvpost/core/scenarios/data'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'

// generate_data: a massa de um campo sai do schema do catálogo, e o "válido" é do schema, não da API.

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-massa-'))
  dirs.push(dir)
  const files: Record<string, unknown> = {
    'connectors/loja.connector.vvpost.json': {
      id: 'loja',
      name: 'Loja',
      version: '1.0.0',
      config: { baseUrl: 'https://loja.exemplo.com' },
      endpoints: [
        {
          id: 'criar',
          name: 'Criar pedido',
          method: 'POST',
          path: '/pedidos',
          body: { entrega: { cep: '01001-000' }, quantidade: 2 },
          bodySchema: {
            type: 'object',
            properties: {
              entrega: { $ref: '#/$defs/Entrega' },
              quantidade: { type: 'integer', minimum: 1, maximum: 10 }
            },
            $defs: { Entrega: { type: 'object', properties: { cep: { type: 'string', pattern: '^\\d{5}-?\\d{3}$' } } } }
          }
        }
      ]
    }
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

const http = { cancel() {}, send: async () => ({ ok: false as const, error: { code: 'X', message: 'sem rede' } }) }

async function call(s: McpServer, args: Record<string, unknown>) {
  const res = (await s.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'generate_data', arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  return { isError: res.result.isError, data: JSON.parse(res.result.content[0]!.text) }
}

describe('generate_data', () => {
  it('gera as variações do CEP e marca válido pelo pattern; grava o CSV que o cenário lê', async () => {
    const dir = workspace()
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const { data } = await call(s, { connectorId: 'loja', endpointId: 'criar', field: 'entrega.cep', expect: { valid: 201, invalid: 400 } })
    const byClass = Object.fromEntries(data.rows.map((r: Record<string, string>) => [r['classe'], r]))
    expect(byClass['exemplo']).toEqual({ cep: '01001-000', classe: 'exemplo', valido: 'true', esperado: '201' })
    expect(byClass['sem-separador']).toMatchObject({ cep: '01001000', valido: 'true' })
    expect(byClass['curto']).toMatchObject({ cep: '01001-00', valido: 'false', esperado: '400' })
    expect(byClass['letra']).toMatchObject({ cep: 'A1001-000', valido: 'false' })
    expect(byClass['vazio']).toMatchObject({ cep: '', valido: 'false' })
    expect(byClass['espaco-fim']).toMatchObject({ valido: 'false' })
    expect(data.valid + data.invalid).toBe(data.rows.length)

    const saved = await call(s, { connectorId: 'loja', endpointId: 'criar', field: 'entrega.cep', file: 'massa/ceps.csv' })
    expect(saved.data).toMatchObject({ file: 'massa/ceps.csv', columns: ['cep', 'classe', 'valido'] })
    const rows = parseDataFile(readFileSync(join(dir, 'massa/ceps.csv'), 'utf8'), 'csv').rows
    expect(rows.find((r) => r['classe'] === 'espaco-inicio')!['cep']).toBe(' 01001-000')
    expect(rows.find((r) => r['classe'] === 'vazio')!['cep']).toBe('')
  })

  it('número: limites do schema; campo ou seed inválido é erro claro', async () => {
    const dir = workspace()
    const s = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const { data } = await call(s, { connectorId: 'loja', endpointId: 'criar', field: 'quantidade' })
    const valid = Object.fromEntries(data.rows.map((r: Record<string, string>) => [r['classe'], r['valido']]))
    expect(valid).toMatchObject({ exemplo: 'true', 'no-minimo': 'true', zero: 'false', 'no-maximo': 'true', 'acima-do-maximo': 'false', fracao: 'false' })
    expect((await call(s, { connectorId: 'loja', endpointId: 'criar', field: 'nada' })).isError).toBe(true)
    expect((await call(s, { connectorId: 'loja', endpointId: 'criar', field: 'entrega.cep', seed: 'abc' })).data.hint).toMatch(/seed/)
    expect((await call(s, { connectorId: 'loja', endpointId: 'criar', field: 'entrega.cep', file: '../fora.csv' })).isError).toBe(true)
  })
})
