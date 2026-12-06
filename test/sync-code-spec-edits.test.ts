import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

// Smoke do benchmark v2 (6/12, RealWorld): o agente pôs o parâmetro novo no catálogo com edit_project (upsertFlowNode),
// num endpoint que segue a spec OpenAPI do repositório. O sync_code seguinte voltou o endpoint para a spec (a spec
// ganha) e respondeu "edited GET /articles (queryParams)" com pending vazio e "terminou": o agente achou que a edição
// tinha ficado. Agora a volta aparece como reverted e vira pendência, dizendo para mudar a spec.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })

const SPEC = {
  openapi: '3.0.3',
  info: { title: 'Artigos', version: '1.0.0' },
  paths: {
    '/articles': {
      get: {
        operationId: 'GetArticles',
        tags: ['Articles'],
        summary: 'Lista os artigos',
        parameters: [{ name: 'tag', in: 'query', schema: { type: 'string' }, description: 'Filtra pela tag' }],
        responses: { '200': { description: 'ok' } }
      }
    }
  }
}

async function mcp(dir: string) {
  const { createMcpServer } = await import('../src/main/mcp/server')
  const { createAuthEngine } = await import('@vvpost/core/connectors/auth')
  const server = createMcpServer({ workspaceDir: join(dir, 'vvpost'), codeRepo: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
  return async (name: string, args: Record<string, unknown>) => {
    const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as { result: { content: { text: string }[]; isError?: boolean } }
    return { ...JSON.parse(r.result.content[0]!.text), isError: !!r.result.isError }
  }
}

describe('sync_code com a edição feita só no catálogo de um endpoint que segue a spec', () => {
  it('a volta para a spec aparece como reverted e fica pendente, com o arquivo da spec', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-spec-edits-'))
    dirs.push(dir)
    mkdirSync(join(dir, 'vvpost/openapi'), { recursive: true })
    writeFileSync(join(dir, 'vvpost/openapi/artigos.json'), JSON.stringify(SPEC, null, 2))
    const call = await mcp(dir)
    const imp = await call('import_openapi', { location: 'openapi/artigos.json', apply: true })
    expect(imp.isError).toBe(false)
    // Como o catálogo do benchmark: os conectores em fluxos (um arquivo por endpoint).
    for (const id of ['artigos', 'artigos.articles']) expect((await call('edit_project', { ops: [{ op: 'migrateConnector', id }] })).ok).toBe(true)
    git(dir, 'init', '-q')
    git(dir, 'add', '-A')
    git(dir, 'commit', '-qm', 'inicio')

    const connector = readdirSync(join(dir, 'vvpost/flows')).find((d) => readdirSync(join(dir, 'vvpost/flows', d)).some((f) => f.startsWith('GetArticles.')))!
    const file = join(dir, 'vvpost/flows', connector, readdirSync(join(dir, 'vvpost/flows', connector)).find((f) => f.startsWith('GetArticles.'))!)
    const flowId = JSON.parse(readFileSync(file, 'utf8')).id as string
    const edit = await call('edit_project', {
      ops: [
        {
          op: 'upsertFlowNode',
          flowId,
          node: {
            id: 'request',
            name: 'Request',
            type: 'request',
            request: { method: 'GET', url: '/articles', queryParams: [{ name: 'tag', description: 'Filtra pela tag', schema: { type: 'string' } }, { name: 'search', description: 'Busca no texto', schema: { type: 'string' } }] }
          }
        }
      ]
    })
    expect(edit.ok).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('search')

    const sync = await call('sync_code', {})
    expect(sync.spec).toEqual([expect.objectContaining({ endpoints: ['reverted GET /articles (queryParams)'] })])
    expect(sync.pending).toEqual([expect.objectContaining({ kind: 'spec', action: expect.stringMatching(/voltou para a spec \(queryParams\): o endpoint segue openapi\/artigos\.json/) })])
    expect(sync.note ?? '').toMatch(/^resolva o pending/)
    expect(readFileSync(file, 'utf8')).not.toContain('search')
  })
})
