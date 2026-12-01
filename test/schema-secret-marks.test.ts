import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createPiiMasker, sensitiveFields, sensitiveType } from '@vvpost/core/pii'
import { createSecretSanitizer, REDACTED } from '@vvpost/core/sanitizer'
import { secretFields } from '@vvpost/core/schema-marks'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createMcpServer } from '../src/main/mcp/server'
import { convertOpenApi } from '../src/main/importers/openapi'
import { parsePrivacyChange, sensitiveInventory, writePrivacy } from '../src/main/workspace/sensitive'

// x-sensitive: "secret" junta as duas proteções do que uma resposta devolve: o schema marca a
// credencial (um token com nome que não parece token) e o Secret Sanitizer a mascara como faz com
// os segredos do cofre; os outros valores continuam sendo dado pessoal.

const KEY = 'k9Q2-vX7pL4mZ8wR3tY6'
const CPF = '529.982.247-25'

const dirs: string[] = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-marks-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const write = (dir: string, path: string, data: unknown) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true })
  writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
}

function seed(dir: string): void {
  write(dir, 'schemas/Sessao.schema.json', {
    type: 'object',
    properties: { chave_acesso: { type: 'string', 'x-sensitive': 'secret' }, cpf: { type: 'string', 'x-sensitive': 'cpf' }, cidade: { type: 'string' } }
  })
  write(dir, 'connectors/app.connector.vvpost.json', {
    $schema: 'https://vvpost.dev/schemas/v1/connector.json',
    id: 'app',
    name: 'App',
    version: '1.0.0',
    config: { baseUrl: 'https://app.exemplo.com' },
    endpoints: [
      {
        id: 'entrar',
        name: 'Entrar',
        method: 'POST',
        path: '/entrar',
        bodySchema: { type: 'object', properties: { codigo: { type: 'string', 'x-sensitive': 'Secret' } } },
        examples: [{ id: 'ok', name: 'ok', status: 200, schema: { $ref: 'schema:Sessao' } }]
      }
    ]
  })
}

const api = () => ({
  async send(input: HttpRequestInput): Promise<HttpResult> {
    const body = JSON.stringify({ chave_acesso: KEY, cpf: CPF, cidade: 'Recife', url: input.url })
    return {
      ok: true,
      response: {
        status: 200,
        statusText: 'OK',
        headers: [{ name: 'content-type', value: 'application/json' }],
        body,
        sizeBytes: body.length,
        truncated: false,
        timings: { ttfbMs: 1, downloadMs: 0, totalMs: 1 }
      }
    }
  },
  cancel: () => false
})

describe('x-sensitive: "secret"', () => {
  it('é credencial, não dado pessoal', () => {
    const schema = { properties: { token_x: { 'x-sensitive': 'secret' }, cpf: { 'x-sensitive': 'cpf' }, lista: { items: { 'x-sensitive': 'SECRET' } } } }
    expect([...secretFields(schema)].sort()).toEqual(['lista', 'tokenx'])
    expect([...sensitiveFields(schema).keys()]).toEqual(['cpf'])
    expect(sensitiveType('secret')).toBeUndefined()
    expect(sensitiveType('qualquer')).toBe('pii')
  })

  it('o Secret Sanitizer mascara o campo marcado em JSON, em texto e em chave=valor; o masker de PII não', async () => {
    const dir = tmp()
    seed(dir)
    const ws = await loadWorkspace(dir)
    const sanitizer = createSecretSanitizer()
    sanitizer.addWorkspace(ws)
    expect(sanitizer.sanitize({ chave_acesso: KEY, cidade: 'Recife' })).toEqual({ chave_acesso: REDACTED, cidade: 'Recife' })
    expect(sanitizer.text(`{"sessao":{"chaveAcesso":"${KEY}"}}`)).not.toContain(KEY)
    expect(sanitizer.text(`codigo=${KEY}&cidade=Recife`)).toBe(`codigo=${REDACTED}&cidade=Recife`)
    const pii = createPiiMasker()
    pii.addWorkspace(ws)
    expect(pii.sanitize({ chave_acesso: KEY, cpf: CPF })).toEqual({ chave_acesso: KEY, cpf: '[REDACTED_PII:cpf]' })
  })

  it('não chega ao agente pelo MCP, junto com o dado pessoal', async () => {
    const dir = tmp()
    seed(dir)
    const server = createMcpServer({ workspaceDir: dir, http: api(), auth: createAuthEngine() })
    const res = (await server.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'execute_dry_run', arguments: { connectorId: 'app', request: { endpointId: 'entrar', overrides: { body: { codigo: 'x' } } } } }
    })) as { result: { content: { text: string }[]; isError: boolean } }
    const text = res.result.content[0]!.text
    expect(res.result.isError, text).toBe(false)
    expect(text).not.toContain(KEY)
    expect(text).not.toContain(CPF)
    expect(text).toContain(REDACTED)
    expect(text).toContain('[REDACTED_PII:cpf]')
    expect(text).toContain('Recife')
  })

  it('a IA não tira a marca de credencial pelo edit_project', async () => {
    const dir = tmp()
    seed(dir)
    const server = createMcpServer({ workspaceDir: dir, http: api(), auth: createAuthEngine() })
    const res = (await server.handle({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'edit_project', arguments: { ops: [{ op: 'upsertSchema', name: 'Sessao', schema: { type: 'object', properties: { chave_acesso: { type: 'string' }, cpf: { type: 'string', 'x-sensitive': 'cpf' } } } }] } }
    })) as { result: { content: { text: string }[] } }
    expect(res.result.content[0]!.text).toContain('não tira a marca x-sensitive')
    expect(res.result.content[0]!.text).toContain('chave_acesso')
  })

  it('o import do OpenAPI mantém a marca', () => {
    const spec = {
      openapi: '3.0.3',
      info: { title: 'App', version: '1' },
      servers: [{ url: 'https://app.exemplo.com' }],
      paths: {
        '/entrar': {
          post: {
            operationId: 'entrar',
            requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { codigo: { type: 'string', 'x-sensitive': 'secret' } } } } } },
            responses: { '200': { description: 'ok' } }
          }
        }
      }
    }
    expect(JSON.stringify(convertOpenApi('app.json', spec, '/specs/app.json'))).toContain('"x-sensitive":"secret"')
  })
})

describe('módulo Secrets: campos sensíveis e privacy.json', () => {
  it('lista os campos marcados com a origem, credenciais primeiro', async () => {
    const dir = tmp()
    seed(dir)
    const inv = await sensitiveInventory(await loadWorkspace(dir), { agentDetect: false, peopleMask: false })
    expect(inv.fields.map((f) => [f.name, f.mark])).toEqual([
      ['chave_acesso', 'secret'],
      ['codigo', 'secret'],
      ['cpf', 'cpf']
    ])
    const chave = inv.fields[0]!
    expect(chave.sources).toContainEqual({ kind: 'shared', file: 'schemas/Sessao.schema.json', name: 'Sessao' })
    expect(chave.sources).toContainEqual({ kind: 'example', connector: 'App', endpoint: 'Entrar', example: 'ok', status: 200 })
    expect(inv.fields[1]!.sources).toEqual([{ kind: 'body', connector: 'App', endpoint: 'Entrar' }])
    expect(inv.privacy).toMatchObject({ agentDetect: [], peopleMask: false, fromRoot: { agentDetect: false, peopleMask: false } })
    // Nenhum valor de resposta: só nomes e origens.
    expect(JSON.stringify(inv)).not.toContain(KEY)
  })

  it('grava os interruptores no privacy.json sem perder o resto, e recusa arquivo inválido', async () => {
    const dir = tmp()
    seed(dir)
    write(dir, '.vvpost/privacy.json', { people: { detect: ['cpf'] } })
    await writePrivacy(dir, parsePrivacyChange({ agentDetect: true, peopleMask: true, outro: 1 }))
    const file = () => JSON.parse(readFileSync(join(dir, '.vvpost/privacy.json'), 'utf8')) as Record<string, unknown>
    expect(file()).toEqual({ $schema: 'https://vvpost.dev/schemas/v1/privacy.json', people: { detect: ['cpf'], mask: true }, agent: { detect: true } })
    const inv = await sensitiveInventory(await loadWorkspace(dir), { agentDetect: false, peopleMask: false })
    expect(inv.privacy).toMatchObject({ agentDetect: ['cpf', 'cnpj', 'email', 'phone', 'card'], peopleMask: true, peopleDetect: ['cpf'] })
    await writePrivacy(dir, { agentDetect: false, peopleMask: false })
    expect(file()).toEqual({ $schema: 'https://vvpost.dev/schemas/v1/privacy.json' })
    expect(() => parsePrivacyChange({ agentDetect: 'sim' })).toThrow()
    write(dir, '.vvpost/privacy.json', '{ quebrado')
    await expect(writePrivacy(dir, { peopleMask: true })).rejects.toThrow(/privacy\.json/)
    expect(readFileSync(join(dir, '.vvpost/privacy.json'), 'utf8')).toBe('{ quebrado')
    const broken = await sensitiveInventory(await loadWorkspace(dir), { agentDetect: true, peopleMask: false })
    expect(broken.privacy.problem).toBeTruthy()
    expect(broken.policy.agentDetect).toBe(true)
  })
})
