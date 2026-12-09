import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { validatePluginManifest } from '@vvpost/schemas'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { argsFromTool, commandInputSchema, commandToolName, parseCommandArgv, RESERVED_NAMESPACES } from '@vvpost/core/plugins/commands'
import { PluginManager } from '@vvpost/core/plugins/manager'
import { pluginLocations } from '@vvpost/core/paths'
import { main, type Io } from '../src/main/cli'
import { createMcpServer } from '../src/main/mcp/server'

// Comandos de plugin (contributes.commands): vvpost <namespace> <comando> na CLI e <namespace>_<comando> no MCP, com
// ctx.http preso ao conector declarado (a credencial do cofre fica no host) e o access de cada comando.
const SECRET = `k-${randomBytes(8).toString('hex')}`
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const temp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

const write = (root: string, path: string, data: unknown) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
}

const ITEMS = [
  { name: 'jobs', description: 'Lista as execuções.', access: 'read', args: [{ name: 'status', type: 'string', enum: ['rodando', 'entregue'] }, { name: 'limite', type: 'integer' }] },
  { name: 'job', description: 'Uma execução.', access: 'read', args: [{ name: 'id', type: 'integer', required: true, positional: true }, { name: 'eventos', type: 'boolean' }] },
  { name: 'pedir-mudanca', description: 'Pede mudança.', access: 'write', args: [{ name: 'id', type: 'integer', required: true, positional: true }, { name: 'comentario', type: 'string', required: true }] },
  { name: 'aprovar', description: 'Aprova a execução.', access: 'destructive', args: [{ name: 'id', type: 'integer', required: true, positional: true }] },
  { name: 'segredo-local', description: 'Só pela pessoa.', access: 'person' }
] as const

const CODE = `module.exports = { commands: {
  jobs: { async run(ctx) {
    const q = ctx.args.status ? '?status=' + ctx.args.status : ''
    const r = await ctx.http.send({ method: 'GET', url: '/api/jobs' + q })
    return { text: 'jobs: ' + r.json().jobs.join(', '), jobs: r.json().jobs }
  } },
  job: { async run(ctx) { return { id: ctx.args.id, eventos: ctx.args.eventos === true } } },
  'pedir-mudanca': { async run(ctx) {
    const r = await ctx.http.send({ method: 'POST', url: '/api/jobs/' + ctx.args.id + '/mudanca', body: JSON.stringify({ comentario: ctx.args.comentario }) })
    return { status: r.status }
  } },
  aprovar: { async run(ctx) {
    if (ctx.args.id === 13) throw Object.assign(new Error('a execução mudou de estado'), { code: 'HTTP_409' })
    return [ctx.args.id]
  } },
  'segredo-local': { async run() { return 'ok' } }
} }`

/** A pasta do app com o plugin entre os oficiais (plugins/) e o userData vazio. */
function app(manifest: Record<string, unknown> = {}, code = CODE): { appDir: string; userData: string } {
  const appDir = temp('vvpost-cmd-app-')
  write(appDir, 'plugins/vvpost-teste/vvpost-plugin.json', {
    id: 'vvpost-teste',
    name: 'Teste',
    version: '1.2.3',
    main: 'index.js',
    apiVersion: 1,
    contributes: { commands: { namespace: 'teste', connector: 'orq', items: ITEMS } },
    ...manifest
  })
  write(appDir, 'plugins/vvpost-teste/index.js', code)
  return { appDir, userData: temp('vvpost-cmd-user-') }
}

function workspace(): string {
  const dir = temp('vvpost-cmd-ws-')
  write(dir, 'connectors/orq.connector.vvpost.json', { id: 'orq', name: 'Orquestrador', version: '1.0.0', config: { baseUrl: '{{BASE_URL}}', headers: { authorization: 'Bearer {{TOKEN}}' } }, endpoints: [] })
  write(dir, 'environments/local.env.json', { id: 'local', name: 'Local', variables: { BASE_URL: { type: 'string', value: 'http://orq.local' }, TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } })
  write(dir, 'environments/producao.env.json', { id: 'producao', name: 'Produção', variables: { BASE_URL: { type: 'string', value: 'https://orq.prod' }, TOKEN: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } })
  write(dir, '.vvpost/secrets.local.json', { local: { TOKEN: SECRET }, producao: { TOKEN: SECRET } })
  return dir
}

function fakeApi() {
  const sent: HttpRequestInput[] = []
  const reply = (status: number, body: unknown): HttpResult => {
    const text = JSON.stringify(body)
    return { ok: true, response: { status, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 2 } } }
  }
  return {
    sent,
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      if (input.headers.find((h) => h.name.toLowerCase() === 'authorization')?.value !== `Bearer ${SECRET}`) return reply(401, {})
      const url = new URL(input.url)
      if (url.pathname === '/api/jobs') return reply(200, { jobs: url.searchParams.get('status') === 'rodando' ? [7] : [7, 8], eco: SECRET })
      return reply(201, {})
    },
    cancel: () => {}
  }
}

async function cli(args: string[], opts: { appDir: string; userData: string; cwd: string; confirm?: Io['confirm'] }, http = fakeApi()) {
  let out = ''
  let err = ''
  const io: Io = {
    stdout: (s) => (out += s),
    stderr: (s) => (err += s),
    env: { VVPOST_USER_DATA: opts.userData, VVPOST_VAULT_DIR: join(opts.cwd, '.cofre-vazio'), LANG: 'pt_BR.UTF-8' },
    cwd: opts.cwd,
    isTTY: false,
    appDir: opts.appDir,
    http: http as unknown as Io['http'],
    ...(opts.confirm && { confirm: opts.confirm })
  }
  const code = await main(args, io)
  return { code, out, err, sent: http.sent }
}

describe('contributes.commands no manifesto', () => {
  const base = { id: 'p', name: 'P', version: '1.0.0', main: 'index.js', apiVersion: 1 }
  it('aceita os comandos e recusa nome repetido, opção do VVPost, enum do tipo errado e posicional obrigatório depois de opcional', () => {
    expect(validatePluginManifest({ ...base, contributes: { commands: { namespace: 'teste', items: ITEMS } } }).ok).toBe(true)
    const bad = validatePluginManifest({
      ...base,
      contributes: {
        commands: {
          namespace: 'teste',
          items: [
            { name: 'a', description: 'x', access: 'read', args: [{ name: 'env', type: 'string' }, { name: 'n', type: 'integer', enum: [1.5] }] },
            { name: 'a', description: 'y', access: 'read', args: [{ name: 'x', type: 'string', positional: true }, { name: 'y', type: 'string', positional: true, required: true }] }
          ]
        }
      }
    })
    expect(bad.ok).toBe(false)
    const messages = bad.ok ? [] : bad.issues.map((i) => i.message)
    expect(messages).toEqual(expect.arrayContaining([expect.stringContaining('comando a repetido'), expect.stringContaining('--env é uma opção do VVPost'), expect.stringContaining('do tipo integer'), expect.stringContaining('posicional obrigatório')]))
  })

  it('lê --nome valor, --nome=valor, flag e posicionais, e diz o que falta', () => {
    const job = ITEMS[1] as never
    expect(parseCommandArgv(job, ['12', '--eventos'])).toEqual({ id: 12, eventos: true })
    expect(parseCommandArgv(ITEMS[0] as never, ['--status=rodando', '--limite', '5'])).toEqual({ status: 'rodando', limite: 5 })
    expect(() => parseCommandArgv(job, [])).toThrow('falta <id>')
    expect(() => parseCommandArgv(job, ['doze'])).toThrow(/número inteiro/)
    expect(() => parseCommandArgv(ITEMS[0] as never, ['--status', 'parado'])).toThrow(/aceita rodando, entregue/)
    expect(() => parseCommandArgv(job, ['1', '--outra'])).toThrow(/opção desconhecida --outra/)
  })

  it('a ferramenta do MCP: nome com _, argumentos com _ e environment quando há conector', () => {
    expect(commandToolName('vv-builder', 'pedir-mudanca')).toBe('vv_builder_pedir_mudanca')
    const schema = commandInputSchema({ connector: 'orq', command: ITEMS[2] as never })
    expect(schema).toMatchObject({ required: ['id', 'comentario'], properties: { id: { type: 'integer' }, comentario: { type: 'string' }, environment: { type: 'string' } } })
    expect(argsFromTool({ name: 'x', description: 'x', access: 'read', args: [{ name: 'meu-arg', type: 'string' }] }, { meu_arg: 'a', environment: 'local' })).toEqual({ 'meu-arg': 'a' })
  })

  it('todo comando da ajuda do vvpost é um namespace reservado', async () => {
    const { appDir, userData } = app()
    const r = await cli(['--help'], { appDir, userData, cwd: appDir })
    const commands = [...r.out.split('Comandos:')[1]!.split(/\n\S/)[0]!.matchAll(/^ {2}([a-z][a-z-]+)\s/gm)].map((m) => m[1]!)
    expect(commands.length).toBeGreaterThan(15)
    expect(commands.filter((c) => !RESERVED_NAMESPACES.has(c))).toEqual([])
  })
})

describe('PluginManager com comandos', () => {
  it('lista os comandos, mostra a permissão e recusa namespace reservado e repetido', async () => {
    const { appDir, userData } = app()
    write(userData, 'plugins/vvpost-outro/vvpost-plugin.json', { id: 'vvpost-outro', name: 'Outro', version: '1.0.0', main: 'index.js', apiVersion: 1, contributes: { commands: { namespace: 'teste', items: [{ name: 'x', description: 'x', access: 'read' }] } } })
    write(userData, 'plugins/vvpost-outro/index.js', 'module.exports = { commands: { x: { run() { return 1 } } } }')
    write(appDir, 'plugins/vvpost-run/vvpost-plugin.json', { id: 'vvpost-run', name: 'Run', version: '1.0.0', main: 'index.js', apiVersion: 1, contributes: { commands: { namespace: 'run', items: [{ name: 'x', description: 'x', access: 'read' }] } } })
    write(appDir, 'plugins/vvpost-run/index.js', 'module.exports = {}')
    const manager = new PluginManager(pluginLocations(appDir, userData))
    try {
      const entries = await manager.commands()
      expect(entries.map((e) => `${e.namespace} ${e.command.name}`)).toEqual(['teste jobs', 'teste job', 'teste pedir-mudanca', 'teste aprovar', 'teste segredo-local'])
      const catalog = await manager.catalog()
      const info = catalog.plugins.find((p) => p.id === 'vvpost-teste')!
      expect(info.commands?.namespace).toBe('teste')
      expect(info.permissions.summary).toEqual(
        expect.arrayContaining([
          expect.stringContaining('acrescenta comandos à CLI (vvpost teste: jobs, job, pedir-mudanca, aprovar, segredo-local) que falam com o conector orq'),
          expect.stringContaining('acrescenta ferramentas ao MCP do VVPost (teste_*)'),
          expect.stringContaining('aprovar pedem confirmação'),
          expect.stringContaining('só pela pessoa, na CLI: segredo-local')
        ])
      )
      expect(catalog.plugins.find((p) => p.id === 'vvpost-outro')?.error).toMatch(/conflito: os comandos vvpost teste já vêm de Teste/)
      expect(catalog.issues.map((i) => i.message).join('\n')).toMatch(/namespace de comandos "run" é um comando do VVPost/)
    } finally {
      await manager.shutdown()
    }
  })
})

describe('vvpost <namespace> na CLI', () => {
  it('sem comando lista os comandos do plugin; com --help, os argumentos', async () => {
    const { appDir, userData } = app()
    const r = await cli(['teste'], { appDir, userData, cwd: workspace() })
    expect(r.code).toBe(0)
    expect(r.out).toContain('vvpost teste: comandos do plugin Teste 1.2.3')
    expect(r.out).toMatch(/segredo-local\s+Só pela pessoa\. \(só pela pessoa\)/)
    const h = await cli(['teste', 'job', '--help'], { appDir, userData, cwd: workspace() })
    expect(h.out).toContain('vvpost teste job <id> [--eventos]')
  })

  it('roda pelo conector com a chave do cofre no host, sem mostrá-la', async () => {
    const { appDir, userData } = app()
    const r = await cli(['teste', 'jobs', '--status', 'rodando'], { appDir, userData, cwd: workspace() })
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    expect(r.out).toBe('jobs: 7\n')
    expect(r.sent.map((s) => s.url)).toEqual(['http://orq.local/api/jobs?status=rodando'])
    const j = await cli(['teste', 'jobs', '--json'], { appDir, userData, cwd: workspace() })
    expect(JSON.parse(j.out)).toEqual({ text: 'jobs: 7, 8', jobs: [7, 8] })
  })

  it('a pessoa roda em ambiente protegido com --env; destrutivo pede confirmação ou --yes', async () => {
    const { appDir, userData } = app()
    const cwd = workspace()
    const prod = await cli(['teste', 'jobs', '--env', 'producao'], { appDir, userData, cwd })
    expect(prod.code).toBe(0)
    expect(prod.sent[0]!.url).toBe('https://orq.prod/api/jobs')
    const sem = await cli(['teste', 'aprovar', '12'], { appDir, userData, cwd })
    expect(sem.code).toBe(2)
    expect(sem.err).toContain('aprovar é destrutivo: confirme com --yes')
    const nao = await cli(['teste', 'aprovar', '12'], { appDir, userData, cwd, confirm: async () => false })
    expect(nao.code).toBe(130)
    const sim = await cli(['teste', 'aprovar', '12', '--yes'], { appDir, userData, cwd })
    expect(sim.code).toBe(0)
    expect(JSON.parse(sim.out)).toEqual([12])
    const erro = await cli(['teste', 'aprovar', '13', '--yes'], { appDir, userData, cwd })
    expect(erro.code).toBe(1)
    expect(erro.err).toContain('a execução mudou de estado')
  })

  it('argumento errado sai com 2 e o uso; nome que nenhum plugin usa continua comando desconhecido', async () => {
    const { appDir, userData } = app()
    const r = await cli(['teste', 'job'], { appDir, userData, cwd: workspace() })
    expect(r.code).toBe(2)
    expect(r.err).toContain('falta <id>')
    expect(r.err).toContain('uso: vvpost teste job <id>')
    const outro = await cli(['nada'], { appDir, userData, cwd: workspace() })
    expect(outro.code).toBe(2)
    expect(outro.err).toContain('comando desconhecido "nada"')
  })

  it('sem o conector no workspace, diz qual falta', async () => {
    const { appDir, userData } = app()
    const r = await cli(['teste', 'jobs'], { appDir, userData, cwd: temp('vvpost-cmd-vazio-') })
    expect(r.code).toBe(2)
    expect(r.err).toContain('o workspace não tem o conector orq')
  })
})

describe('ferramentas de plugin no MCP', () => {
  async function server(options: { readOnly?: boolean; allowEnvironments?: Set<string> } = {}) {
    const { appDir, userData } = app()
    const manager = new PluginManager(pluginLocations(appDir, userData))
    const http = fakeApi()
    const mcp = createMcpServer({
      workspaceDir: workspace(),
      http,
      auth: createAuthEngine(),
      ...options,
      pluginCommands: { list: () => manager.commands(), invoker: manager },
      trackExternalEdits: false
    })
    const call = async (method: string, params: Record<string, unknown> = {}) => ((await mcp.handle({ jsonrpc: '2.0', id: 1, method, params })) as { result: Record<string, unknown> }).result
    return { manager, http, call }
  }

  it('lista as de plugin com as anotações; person fica de fora; somente leitura só traz as de leitura', async () => {
    const { manager, call } = await server()
    try {
      const tools = (await call('tools/list'))['tools'] as { name: string; annotations?: Record<string, unknown> }[]
      const mine = tools.filter((t) => t.name.startsWith('teste_'))
      expect(mine.map((t) => t.name)).toEqual(['teste_jobs', 'teste_job', 'teste_pedir_mudanca', 'teste_aprovar'])
      expect(mine.find((t) => t.name === 'teste_aprovar')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true })
      expect(mine.find((t) => t.name === 'teste_jobs')?.annotations).toMatchObject({ readOnlyHint: true })
    } finally {
      await manager.shutdown()
    }
    const ro = await server({ readOnly: true })
    try {
      const names = ((await ro.call('tools/list'))['tools'] as { name: string }[]).map((t) => t.name).filter((n) => n.startsWith('teste_'))
      expect(names).toEqual(['teste_jobs', 'teste_job'])
    } finally {
      await ro.manager.shutdown()
    }
  })

  it('chama pelo conector no único ambiente aberto, recusa o protegido e não mostra o segredo', async () => {
    const { manager, http, call } = await server()
    try {
      const ok = await call('tools/call', { name: 'teste_jobs', arguments: {} })
      expect(ok['isError']).toBe(false)
      expect(ok['structuredContent']).toMatchObject({ jobs: [7, 8] })
      expect(JSON.stringify(ok)).not.toContain(SECRET)
      expect(http.sent[0]!.url).toBe('http://orq.local/api/jobs')
      const prod = await call('tools/call', { name: 'teste_aprovar', arguments: { id: 12, environment: 'producao' } })
      expect(prod['isError']).toBe(true)
      expect(JSON.stringify(prod)).toContain('ambiente protegido')
      const lista = await call('tools/call', { name: 'teste_aprovar', arguments: { id: 12 } })
      expect(lista['structuredContent']).toEqual({ result: [12] })
      const person = await call('tools/call', { name: 'teste_segredo_local', arguments: {} })
      expect(person).toBeUndefined()
    } finally {
      await manager.shutdown()
    }
  })
})
