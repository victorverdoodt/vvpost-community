import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { fieldRenames } from '../src/main/importers/spec-command'
import { main, type Io } from '../src/main/cli'
import { createMcpServer } from '../src/main/mcp/server'

// O sync num passo só: o comando do projeto regenera a spec, a spec vai para o catálogo e o campo renomeado nela é
// trocado nos fluxos, exemplos e páginas, sem o agente regenerar a spec nem chamar o replaceReferences.
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const git = (cwd: string, ...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8' })

function write(dir: string, files: Record<string, string>) {
  for (const [p, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, p)), { recursive: true })
    writeFileSync(join(dir, p), t)
  }
}

const userSchema = (field: string) => ({
  type: 'object',
  properties: { id: { type: 'integer' }, username: { type: 'string' }, [field]: { type: 'string', maxLength: 140, description: 'Sobre a pessoa' } }
})

describe('fieldRenames', () => {
  const spec = (schemas: Record<string, unknown>) => ({ openapi: '3.0.3', info: { title: 'x', version: '1' }, paths: {}, components: { schemas } })

  it('um campo sai e outro entra com a mesma forma: rename, nos schemas em que aconteceu', () => {
    const before = spec({ User: userSchema('about_me'), UpdateUser: { properties: { about_me: { type: 'string', maxLength: 140 } } } })
    const after = spec({ User: userSchema('bio'), UpdateUser: { properties: { bio: { type: 'string', maxLength: 140, description: 'novo texto' } } } })
    expect(fieldRenames(before, after)).toEqual([{ from: 'about_me', to: 'bio', schemas: ['User', 'UpdateUser'] }])
  })

  it('na dúvida não é rename: forma diferente, dois que saem, nome que segue noutro schema', () => {
    expect(fieldRenames(spec({ User: userSchema('about_me') }), spec({ User: { properties: { ...userSchema('x').properties, x: { type: 'integer' } } } }))).toEqual([])
    expect(
      fieldRenames(spec({ A: { properties: { a: { type: 'string' }, b: { type: 'string' } } } }), spec({ A: { properties: { c: { type: 'string' } } } }))
    ).toEqual([])
    expect(
      fieldRenames(
        spec({ A: { properties: { nome: { type: 'string' } } }, B: { properties: { nome: { type: 'string' } } } }),
        spec({ A: { properties: { titulo: { type: 'string' } } }, B: { properties: { nome: { type: 'string' } } } })
      )
    ).toEqual([])
  })
})

/**
 * Um repositório com o "código" (campos.json), o gerador da spec (gerar.mjs, o exportar_spec.py do projeto) e o projeto
 * do VVPost em vvpost/, importado da spec gerada e vinculado ao comando.
 */
async function repo(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-sync-cmd-'))
  dirs.push(dir)
  write(dir, {
    'campos.json': JSON.stringify({ campo: 'about_me' }),
    'gerar.mjs': `import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const { campo } = JSON.parse(readFileSync('campos.json', 'utf8'))
const user = ${JSON.stringify(userSchema('CAMPO'))}
user.properties[campo] = user.properties.CAMPO; delete user.properties.CAMPO
mkdirSync('vvpost/openapi', { recursive: true })
writeFileSync(process.argv[2], JSON.stringify({ openapi: '3.0.3', info: { title: 'Microblog', version: '1.0' }, servers: [{ url: 'http://localhost:5000' }],
  paths: { '/api/me': { get: { operationId: 'me', responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/User' } } } } } } } },
  components: { schemas: { User: user } } }, null, 2))
`
  })
  execFileSync(process.execPath, ['gerar.mjs', 'vvpost/openapi/microblog.json'], { cwd: dir })
  const ws = join(dir, 'vvpost')
  expect((await cli(['import', join(ws, 'openapi/microblog.json'), '--workspace', ws], dir)).code).toBe(0)
  const id = [...(await loadWorkspace(ws)).connectors.keys()][0]!
  const linked = await cli(['sync', '--link', 'vvpost/openapi/microblog.json', '--connector', id, '--command', 'node gerar.mjs vvpost/openapi/microblog.json', '--workspace', ws], dir)
  expect(linked.code, linked.stderr).toBe(0)
  write(ws, { 'docs/usuarios.md': '# Usuários\n\nO campo `about_me` tem até 140 caracteres.\n' })
  git(dir, 'init', '-q')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-qm', 'inicio')
  return dir
}

async function cli(args: string[], cwd: string) {
  let stdout = ''
  let stderr = ''
  const io: Io = { stdout: (t) => (stdout += t), stderr: (t) => (stderr += t), env: { VVPOST_LOCALE: 'pt-BR' }, cwd, isTTY: false, appDir: cwd }
  const code = await main(args, io)
  return { code, stdout, stderr }
}

const userProps = async (ws: string) => {
  const ws2 = await loadWorkspace(ws)
  return JSON.stringify([...ws2.connectors.values()]) + JSON.stringify([...(ws2.schemas?.values() ?? [])].map((s) => s.schema))
}

describe('sync num passo só', () => {
  it('o vínculo guarda o comando, e reimportar a spec não o tira', async () => {
    const dir = await repo()
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    expect([...ws.connectors.values()].find((c) => c.source)!.source).toMatchObject({ location: 'openapi/microblog.json', command: 'node gerar.mjs vvpost/openapi/microblog.json' })
    writeFileSync(join(dir, 'campos.json'), JSON.stringify({ campo: 'bio' }))
    expect((await cli(['sync', '--workspace', join(dir, 'vvpost')], dir)).code).toBe(0)
    expect([...(await loadWorkspace(join(dir, 'vvpost'))).connectors.values()].find((c) => c.source)!.source!.command).toBe('node gerar.mjs vvpost/openapi/microblog.json')
  })

  it('sync_code: o código mudou, uma chamada regenera a spec, aplica e troca o campo na página', async () => {
    const dir = await repo()
    writeFileSync(join(dir, 'campos.json'), JSON.stringify({ campo: 'bio' }))
    const server = createMcpServer({ workspaceDir: join(dir, 'vvpost'), codeRepo: dir, http: { send: async () => ({ ok: false }), cancel: () => {} } as never, auth: createAuthEngine(), trackExternalEdits: false })
    const r = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sync_code', arguments: {} } })) as { result: { content: { text: string }[]; isError?: boolean } }
    const out = JSON.parse(r.result.content[0]!.text)
    expect(r.result.isError, r.result.content[0]!.text).toBeFalsy()
    expect(out.regenerated).toEqual(['node gerar.mjs vvpost/openapi/microblog.json'])
    expect(out.renamed).toEqual([{ from: 'about_me', to: 'bio', schemas: ['User'] }])
    expect(out.pending).toEqual([])
    expect(readFileSync(join(dir, 'vvpost/docs/usuarios.md'), 'utf8')).toContain('`bio` tem até 140')
    const props = await userProps(join(dir, 'vvpost'))
    expect(props).toContain('"bio"')
    expect(props).not.toContain('about_me')
    // De novo, sem mudança: nada a fazer.
    const again = JSON.parse(((await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'sync_code', arguments: {} } })) as { result: { content: { text: string }[] } }).result.content[0]!.text)
    expect(again).toMatchObject({ pending: [] })
    expect(again.renamed).toBeUndefined()
    expect(again.spec).toBeUndefined()
  })

  it('vvpost sync sem opção faz o mesmo passo; comando que falha sai com 2 e não grava', async () => {
    const dir = await repo()
    writeFileSync(join(dir, 'campos.json'), JSON.stringify({ campo: 'bio' }))
    const r = await cli(['sync', '--workspace', join(dir, 'vvpost')], dir)
    expect(r.code, r.stderr).toBe(0)
    expect(r.stdout).toContain('Spec regenerada: node gerar.mjs')
    expect(r.stdout).toContain('Campo renomeado na spec: about_me → bio (User)')
    expect(readFileSync(join(dir, 'vvpost/docs/usuarios.md'), 'utf8')).toContain('`bio`')
    expect(await userProps(join(dir, 'vvpost'))).not.toContain('about_me')

    writeFileSync(join(dir, 'campos.json'), '{ quebrado')
    const failed = await cli(['sync', '--workspace', join(dir, 'vvpost')], dir)
    expect(failed.code).toBe(2)
    expect(failed.stderr).toContain('o comando que regenera a spec falhou')
    expect((await cli(['sync', '--command', 'x', '--workspace', join(dir, 'vvpost')], dir)).code).toBe(2)
  })
})
