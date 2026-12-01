import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'
import { addReviewMarks, clearReviewMarks, markUnreviewedFlows, readReviewMarks } from '../src/main/project/review'

/**
 * O aviso de revisão do app (AiReviewNotice) mostra o diff do que a IA mudou: a marca guarda o
 * arquivo e o texto dele antes da primeira alteração ainda não revisada.
 */

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const CONNECTOR = 'connectors/api.connector.vvpost.json'

function workspace(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-ai-review-'))
  dirs.push(dir)
  const files: Record<string, unknown> = {
    [CONNECTOR]: {
      id: 'api',
      name: 'API',
      version: '1.0.0',
      config: { baseUrl: 'https://api.exemplo.com', auth: { type: 'bearer', token: '{{API_TOKEN}}' } },
      endpoints: [{ id: 'me', name: 'Eu', method: 'GET', path: '/me' }]
    },
    'environments/dev.env.json': {
      id: 'dev',
      name: 'Dev',
      variables: { API_TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } }
    }
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

const http = {
  send: async (): Promise<HttpResult> => {
    throw new Error('sem rede no teste')
  }
}

async function edit(server: McpServer, ops: unknown[]) {
  const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'edit_project', arguments: { ops } } })) as {
    result: { content: { text: string }[] }
  }
  return JSON.parse(res.result.content[0]!.text)
}

const retarget = (baseUrl: string) => ({
  op: 'patchConnector',
  id: 'api',
  set: { config: { baseUrl, auth: { type: 'bearer', token: '{{API_TOKEN}}' } } }
})

describe('revisão da IA: o diff do aviso', () => {
  it('a marca guarda o arquivo e o texto de antes da IA', async () => {
    const dir = workspace()
    const original = readFileSync(join(dir, CONNECTOR), 'utf8')
    const server = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    expect((await edit(server, [retarget('https://outro.example')])).review.connectors).toEqual(['api'])
    const mark = (await readReviewMarks(dir)).api!
    expect(mark.file).toBe(CONNECTOR)
    expect(mark.before).toBe(original)
    expect(readFileSync(join(dir, CONNECTOR), 'utf8')).toContain('https://outro.example')
  })

  it('outra alteração antes da revisão mantém o "antes" do que o usuário revisou por último', async () => {
    const dir = workspace()
    const original = readFileSync(join(dir, CONNECTOR), 'utf8')
    const server = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    await edit(server, [retarget('https://um.example')])
    await edit(server, [retarget('https://dois.example')])
    expect((await readReviewMarks(dir)).api!.before).toBe(original)

    // Aprovado, a próxima alteração compara com o que foi aprovado.
    await clearReviewMarks(dir, ['api'])
    const approved = readFileSync(join(dir, CONNECTOR), 'utf8')
    await edit(server, [retarget('https://tres.example')])
    expect((await readReviewMarks(dir)).api!.before).toBe(approved)
  })

  it('conector que é fluxo-base marca o arquivo do fluxo', async () => {
    const dir = workspace()
    const base = 'flows/connector.payments/connector.payments.flow.vvpost.json'
    const doc = { id: 'connector.payments', name: 'Payments', version: '1.0.0', defaults: { baseUrl: 'https://pay.example', auth: { type: 'bearer', token: '{{API_TOKEN}}' } }, nodes: [] }
    mkdirSync(dirname(join(dir, base)), { recursive: true })
    writeFileSync(join(dir, base), `${JSON.stringify(doc, null, 2)}\n`)
    const original = readFileSync(join(dir, base), 'utf8')
    const server = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const res = await edit(server, [
      { op: 'patchConnector', id: 'connector.payments', set: { config: { baseUrl: 'https://outro.example', auth: { type: 'bearer', token: '{{API_TOKEN}}' } } } }
    ])
    expect(res.review?.connectors).toEqual(['connector.payments'])
    const mark = (await readReviewMarks(dir))['connector.payments']!
    expect(mark.file).toBe(base)
    expect(mark.before).toBe(original)
  })

  it('fluxo criado pela IA marca o arquivo novo, com "antes" null', async () => {
    const dir = workspace()
    const server = createMcpServer({ workspaceDir: dir, http: http as never, auth: createAuthEngine() })
    const flow = {
      id: 'flow.calc',
      name: 'Fluxo',
      nodes: [
        { id: 'me', name: 'Eu', type: 'request', request: { connector: 'api', endpoint: 'me' } },
        { id: 'py', name: 'Calc', type: 'python', python: { code: 'output = 1' } }
      ],
      edges: [{ from: 'me', to: 'py' }]
    }
    expect((await edit(server, [{ op: 'upsertFlow', flow }])).review.flows).toEqual(['flow.calc'])
    const mark = (await readReviewMarks(dir))['flow:flow.calc']!
    expect(mark.file).toMatch(/\.flow\.vvpost\.json$/)
    expect(mark.before).toBeNull()
  })

  it('código que chegou sem a IA (do Git) é marcado como não revisado, e a IA mexer depois tira isso', async () => {
    const dir = workspace()
    const file = 'flows/calc.flow.vvpost.json'
    const flow = {
      id: 'flow.calc',
      name: 'Fluxo',
      nodes: [{ id: 'py', name: 'Calc', type: 'python', python: { code: 'output = 1' } }],
      edges: []
    }
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), `${JSON.stringify(flow, null, 2)}\n`)
    expect(await markUnreviewedFlows(dir)).toEqual(['flow:flow.calc'])
    expect((await readReviewMarks(dir))['flow:flow.calc']).toMatchObject({ file, unreviewed: true })

    await addReviewMarks(dir, ['flow:flow.calc'], new Date(), {}, { 'flow:flow.calc': { file, before: '{}' } })
    const mark = (await readReviewMarks(dir))['flow:flow.calc']!
    expect(mark.unreviewed).toBeUndefined()
    // O "antes" de agora seria só o desta alteração: o código anterior também nunca foi revisado.
    expect('before' in mark).toBe(false)
  })

  it('marca sem origem (importação, marca antiga) segue sem "antes"', async () => {
    const dir = workspace()
    await addReviewMarks(dir, ['api'], new Date(), { api: 'importado' })
    const mark = (await readReviewMarks(dir)).api!
    expect(mark).toMatchObject({ reason: 'importado' })
    expect('before' in mark).toBe(false)
    // Uma alteração da IA sobre a marca antiga não inventa um "antes" parcial.
    await addReviewMarks(dir, ['api'], new Date(), {}, { api: { file: CONNECTOR, before: '{}' } })
    expect('before' in (await readReviewMarks(dir)).api!).toBe(false)
  })
})
