import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prepareSources } from '../src/main/importers'
import { convertGraphql, convertGraphqlIntrospection, isGraphqlIntrospection } from '../src/main/importers/graphql'
import { fetchImportUrl, isGraphqlUrl } from '../src/main/importers/source'
import { graphqlSource } from '../packages/extractors/src/graphql'

const INTROSPECTION = JSON.parse(readFileSync(join(__dirname, 'fixtures/graphql/introspection.json'), 'utf8')) as unknown

/** O mesmo schema da fixture escrito em SDL, para comparar as duas entradas. */
function plain(out: ReturnType<typeof convertGraphql>) {
  return out.connectors.flatMap((c) => c.endpoints!.map((e) => [e.name, e.path, e.plugin!.config!['query'], e.plugin!.config!['variables']]))
}

describe('import de GraphQL pela introspecção', () => {
  let server: Server
  let base = ''
  let bodies: string[] = []

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = ''
      req.on('data', (d: Buffer) => (body += d.toString()))
      req.on('end', () => {
        bodies.push(`${req.method} ${req.url} ${body}`)
        res.setHeader('content-type', 'application/json')
        if (req.url === '/fechada/graphql') return res.end(JSON.stringify({ errors: [{ message: 'introspection disabled' }] }))
        res.end(JSON.stringify(INTROSPECTION))
      })
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(() => server.close())

  it('o JSON salvo da introspecção vira os endpoints do adapter GraphQL, como o SDL', () => {
    expect(isGraphqlIntrospection(INTROSPECTION)).toBe(true)
    expect(isGraphqlIntrospection({ openapi: '3.0.0' })).toBe(false)
    const out = convertGraphqlIntrospection('api.json', INTROSPECTION)
    expect(out.errors).toEqual([])
    expect(out.sources).toEqual([{ file: 'api.json', kind: 'graphql', name: 'api (GraphQL)' }])
    expect(out.connectors[0]).toMatchObject({ id: 'api', config: { baseUrl: '{{GRAPHQL_URL}}' } })
    const names = out.connectors[0]!.endpoints!.map((e) => e.name)
    expect(names).toEqual(['query user', 'query users', 'query node', 'query legacy', 'mutation createUser'])
    const user = out.connectors[0]!.endpoints![0]!
    expect(user.plugin).toMatchObject({ adapter: 'graphql', config: { url: '/graphql', operationName: 'user', variables: { id: '1' } } })
    expect(String(user.plugin!.config!['query'])).toMatch(/^query user\(\$id: ID!\) \{\n {2}user\(id: \$id\) \{\n/)
    // O mesmo schema pelo { __schema } sem o data.
    const bare = convertGraphqlIntrospection('api.json', (INTROSPECTION as { data: unknown }).data)
    expect(plain(bare)).toEqual(plain(out))
  })

  it('no lote do import o JSON da introspecção é reconhecido e valida', () => {
    const prepared = prepareSources([{ file: 'schema.json', data: INTROSPECTION }])
    expect(prepared.result.errors).toEqual([])
    expect(prepared.invalid).toEqual([])
    expect(prepared.result.sources.map((s) => s.kind)).toEqual(['graphql'])
  })

  it('uma URL /graphql pede a introspecção ao servidor e o conector sai com o endereço dele', async () => {
    expect(isGraphqlUrl(`${base}/api/graphql`)).toBe(true)
    expect(isGraphqlUrl(`${base}/openapi.json`)).toBe(false)
    bodies = []
    const data = await fetchImportUrl(`${base}/api/graphql`)
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatch(/^POST \/api\/graphql \{"query":"query IntrospectionQuery/)
    const prepared = prepareSources([{ file: 'graphql', data, location: `${base}/api/graphql` }])
    expect(prepared.result.errors).toEqual([])
    expect(prepared.invalid).toEqual([])
    const [c] = prepared.result.connectors
    expect(c!.config).toEqual({ baseUrl: base })
    expect(c!.endpoints!.every((e) => e.path === '/api/graphql' && e.plugin!.config!['url'] === '/api/graphql')).toBe(true)
    // Com o endereço conhecido, o aviso do {{GRAPHQL_URL}} não aparece.
    expect(prepared.result.warnings.map((w) => w.message).join('\n')).not.toContain('GRAPHQL_URL')
  })

  it('o servidor que recusa a introspecção dá um erro claro', async () => {
    await expect(fetchImportUrl(`${base}/fechada/graphql`)).rejects.toThrow(/introspection disabled/)
  })
})

describe('extrator GraphQL com raízes renomeadas', () => {
  it('segue o schema { } do arquivo e só as raízes que ele nomeia', () => {
    const sdl = 'schema {\n  query: RaizConsulta\n  mutation: RaizMudanca\n}\ntype RaizConsulta {\n  pedidos: [Int]\n}\ntype RaizMudanca {\n  pagar(id: ID!): Int\n}\ntype Query { naoRaiz: Int }\n'
    expect(graphqlSource.facts('s.graphql', sdl).map((f) => [f.name, f.line, f.detail])).toEqual([
      ['query pedidos', 6, 'RaizConsulta'],
      ['mutation pagar', 9, 'RaizMudanca']
    ])
  })

  it('sem schema { }, os nomes que os geradores usam (QueryRoot, query_root, RootMutationType)', () => {
    const sdl = 'type query_root {\n  usuarios: [Int]\n}\ntype RootMutationType {\n  criar: Int\n}\ntype SubscriptionRoot { aoVivo: Int }\ntype Pedido { id: ID }\n'
    expect(graphqlSource.facts('s.graphql', sdl).map((f) => f.name)).toEqual(['query usuarios', 'mutation criar', 'subscription aoVivo'])
  })
})
