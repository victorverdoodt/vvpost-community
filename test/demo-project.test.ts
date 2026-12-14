import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEMO_MARKER,
  demoApiRunning,
  demoSource,
  ensureDemoCopy,
  followWorkspace,
  isDemoProject,
  startDemoApi,
  stopDemoApi
} from '../src/main/demo/demo-project'

const root = join(__dirname, '..')
const dirs: string[] = []
const servers: Server[] = []
afterEach(async () => {
  await stopDemoApi()
  for (const s of servers.splice(0)) await new Promise((r) => s.close(r))
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
const temp = () => {
  const d = mkdtempSync(join(tmpdir(), 'vvpost-demo-'))
  dirs.push(d)
  return d
}
/** Uma porta livre do sistema, para não brigar com a 4010 de quem roda os testes. */
const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const port = (s.address() as { port: number }).port
      s.close(() => resolve(port))
    })
  })

describe('projeto de demonstração da tela inicial', () => {
  it('acha o projeto no código e no instalado, no idioma da interface', () => {
    const base = { packaged: false, resourcesPath: '/res', appPath: root }
    expect(demoSource('pt-BR', base)).toBe(join(root, 'examples', 'demo-workspace'))
    expect(demoSource('en', base)).toBe(join(root, 'examples', 'demo-workspace-en'))
    expect(demoSource('en', { ...base, packaged: true })).toBe(join('/res', 'demo', 'en'))
    // O que o electron-builder leva para resources/demo existe no repositório.
    const builder = readFileSync(join(root, 'electron-builder.config.cjs'), 'utf8')
    expect(builder).toContain("{ from: 'examples/demo-workspace', to: 'demo/pt-BR' }")
    expect(builder).toContain("{ from: 'examples/demo-workspace-en', to: 'demo/en' }")
  })

  it('copia com a marca, reabre a cópia de antes e nunca sobrescreve outra pasta com o mesmo nome', async () => {
    const parent = temp()
    const source = join(root, 'examples', 'demo-workspace')
    // Uma pasta de outra coisa com o nome da demonstração fica intacta.
    mkdirSync(join(parent, 'Projeto de demonstração'))
    writeFileSync(join(parent, 'Projeto de demonstração', 'meu.txt'), 'meu')

    const first = await ensureDemoCopy(source, parent, 'pt-BR')
    expect(first).toEqual({ dir: join(parent, 'Projeto de demonstração 2'), created: true })
    expect(readFileSync(join(parent, 'Projeto de demonstração', 'meu.txt'), 'utf8')).toBe('meu')
    expect(isDemoProject(first.dir)).toBe(true)
    expect(existsSync(join(first.dir, 'flows', 'connector.payments.v1', 'create_charge.flow.obk'))).toBe(true)
    expect(readFileSync(join(first.dir, '.gitignore'), 'utf8')).toContain('.vvpost/secrets.local.json')

    // O que a pessoa mudou na cópia fica: reabrir não copia de novo.
    writeFileSync(join(first.dir, 'docs', 'nota.md'), 'minha nota')
    const again = await ensureDemoCopy(source, parent, 'pt-BR')
    expect(again).toEqual({ dir: first.dir, created: false })
    expect(readFileSync(join(first.dir, 'docs', 'nota.md'), 'utf8')).toBe('minha nota')

    const en = await ensureDemoCopy(join(root, 'examples', 'demo-workspace-en'), parent, 'en')
    expect(en.dir).toBe(join(parent, 'Demo project'))
  })

  it('recusa uma origem sem o projeto (instalador sem resources/demo)', async () => {
    await expect(ensureDemoCopy(temp(), temp(), 'pt-BR')).rejects.toThrow(/não está em/)
  })

  it('sobe a API de mentira que aceita o segredo da demonstração', async () => {
    const port = await freePort()
    expect(await startDemoApi(port)).toBe('started')
    expect(await startDemoApi(port)).toBe('running')
    const token = await fetch(`http://127.0.0.1:${port}/oauth/token`, {
      method: 'POST',
      headers: { authorization: `Basic ${Buffer.from('vvpost-demo:demo-secret').toString('base64')}` },
      body: 'grant_type=client_credentials'
    })
    expect(((await token.json()) as { access_token: string }).access_token).toBe('demo-access-token')
    await stopDemoApi()
    expect(demoApiRunning()).toBe(false)
  })

  it('reconhece a API que já roda na porta (o demo-server.mjs) e avisa quando é outra coisa', async () => {
    const { demoServer } = await import('../src/main/demo/demo-api.mjs')
    const port = await freePort()
    const external = demoServer().listen(port, '127.0.0.1')
    servers.push(external)
    await new Promise((r) => external.once('listening', r))
    expect(await startDemoApi(port)).toBe('running')
    expect(demoApiRunning()).toBe(false)

    const other = await freePort()
    const busy = createServer((_req, res) => res.end('outro')).listen(other, '127.0.0.1')
    servers.push(busy)
    await new Promise((r) => busy.once('listening', r))
    expect(await startDemoApi(other)).toBe('busy')
  })

  it('a API segue o workspace: sobe no projeto com a marca e desce em qualquer outro', async () => {
    const demo = temp()
    mkdirSync(join(demo, '.vvpost'))
    writeFileSync(join(demo, DEMO_MARKER), '{}')
    const state = await followWorkspace(demo)
    // A 4010 pode estar com o demo-server.mjs de quem roda os testes: as duas respostas servem.
    expect(['started', 'running']).toContain(state)
    expect(await followWorkspace(temp())).toBeNull()
    expect(demoApiRunning()).toBe(false)
  })
})
