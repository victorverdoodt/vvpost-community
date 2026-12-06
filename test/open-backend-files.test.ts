import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { readConnectorSource, saveConnector } from '@vvpost/core/connectors/edit'
import { loadFlows, saveFlow } from '@vvpost/core/flows/workspace'
import { findSecretLeaks } from '../src/main/workspace/leak-guard'
import { parseProjectFile, projectFileKind, projectFileText, twinFile } from '@vvpost/core/open-backend/files'

const LOJA = join(__dirname, '..', 'bench', 'agentes', 'vvpost', 'api')
const temps: string[] = []
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true })
})

function copy(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-obk-'))
  temps.push(dir)
  cpSync(LOJA, dir, { recursive: true })
  return dir
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? (n.startsWith('.') ? [] : walk(p)) : [p]
  })
}

/** Troca cada JSON do projeto pelo par .obk, sem o $schema (o tipo do arquivo diz o que ele é). */
function toObk(dir: string): number {
  let n = 0
  for (const path of walk(dir)) {
    if (!projectFileKind(path) || path.endsWith('.obk')) continue
    const { $schema: _, ...value } = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
    writeFileSync(twinFile(path)!, projectFileText(twinFile(path)!, value))
    rmSync(path)
    n++
  }
  return n
}

const strip = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (k === '$schema' ? undefined : x)))

describe('projeto em .obk: o loader lê os dois formatos', () => {
  it('o mesmo projeto em JSON e em .obk carrega igual (conectores, fluxos, ambientes e schemas)', async () => {
    const json = copy()
    const obk = copy()
    expect(toObk(obk)).toBeGreaterThan(10)
    const a = await loadWorkspace(json)
    const b = await loadWorkspace(obk)
    expect(b.issues).toEqual([])
    expect(strip([...b.connectors.values()])).toEqual(strip([...a.connectors.values()]))
    expect([...b.environments.values()]).toEqual([...a.environments.values()].map(strip))
    expect([...b.schemas!.values()].map((s) => [s.name, strip(s.schema)])).toEqual([...a.schemas!.values()].map((s) => [s.name, strip(s.schema)]))
    expect((await loadFlows(obk)).flows.map((f) => strip(f.flow))).toEqual((await loadFlows(json)).flows.map((f) => strip(f.flow)))
    expect([...b.connectorFiles.values()].some((f) => f.endsWith('.connector.obk') || f.endsWith('.flow.obk'))).toBe(true)
  })

  it('com os dois formatos do mesmo arquivo, vale o .obk e o JSON vira aviso', async () => {
    const dir = copy()
    const env = join(dir, 'environments', readdirSync(join(dir, 'environments')).find((n) => n.endsWith('.env.json'))!)
    const { $schema: _, ...value } = JSON.parse(readFileSync(env, 'utf8')) as Record<string, unknown>
    writeFileSync(twinFile(env)!, projectFileText(twinFile(env)!, { ...value, name: 'Do obk' }))
    const ws = await loadWorkspace(dir)
    expect(ws.environments.get(value['id'] as string)?.name).toBe('Do obk')
    expect(ws.issues.map((i) => i.message)).toContainEqual(expect.stringMatching(/ignorado: vale o .*\.env\.obk/))
  })

  it('o erro de um .obk aponta a linha e o resto do projeto continua', async () => {
    const dir = copy()
    toObk(dir)
    const env = join(dir, 'environments', readdirSync(join(dir, 'environments'))[0]!)
    writeFileSync(env, `${readFileSync(env, 'utf8')}   solto\n`)
    const ws = await loadWorkspace(dir)
    expect(ws.issues).toHaveLength(1)
    expect(ws.issues[0]!.message).toMatch(/^linha \d+:/)
    expect(ws.connectors.size).toBeGreaterThan(0)
  })

  it('o arquivo precisa ter um objeto de topo do tipo dele', () => {
    expect(() => parseProjectFile('a.env.obk', 'openbackend 1 a\nflow x\n')).toThrow(/esperava "environment"/)
    expect(() => parseProjectFile('a.env.obk', 'openbackend 1 a\nenvironment x\nenvironment y\n')).toThrow(/um objeto de topo só/)
  })

  it('o editor regrava conector e fluxo no formato do arquivo', async () => {
    const dir = copy()
    toObk(dir)
    const file = 'connectors/correios.connector.obk'
    await saveConnector(dir, { id: 'correios', name: 'Correios', version: '1.0.0', config: { baseUrl: 'https://correios.example' }, endpoints: [{ id: 'rastrear', name: 'Rastrear', method: 'GET', path: '/objetos/{codigo}' }] } as never, file)
    const { connector } = await readConnectorSource(dir, 'correios')
    await saveConnector(dir, { ...connector, name: 'Renomeado' }, file)
    const text = readFileSync(join(dir, file), 'utf8')
    expect(text.startsWith('openbackend 1 ')).toBe(true)
    expect(text).toContain('"Renomeado"')
    expect(text).not.toContain('$schema')

    const { flows } = await loadFlows(dir)
    const flow = flows.find((f) => f.file.endsWith('.flow.obk'))!
    await saveFlow(dir, { ...flow.flow, name: 'Fluxo renomeado' }, flow.file)
    expect(readFileSync(join(dir, flow.file), 'utf8')).toContain('"Fluxo renomeado"')
    expect(existsSync(join(dir, twinFile(flow.file)!))).toBe(false)
    expect((await loadWorkspace(dir)).issues).toEqual([])
  })

  it('credencial literal num conector .obk também bloqueia o commit', async () => {
    const dir = copy()
    const file = 'connectors/x.connector.obk'
    const content = projectFileText(file, { id: 'x', name: 'X', version: '1.0.0', config: { baseUrl: 'https://x.example', auth: { type: 'bearer', token: 'token-literal-123456' } }, endpoints: [] })
    const leaks = await findSecretLeaks(dir, [{ path: file, content }], {})
    expect(leaks.map((l) => l.reason)).toContainEqual(expect.stringContaining('credencial literal em auth.token'))
  })
})
