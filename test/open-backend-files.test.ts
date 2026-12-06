import { rm } from 'node:fs/promises'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { summarizeWorkspace } from '@vvpost/core/connectors/summary'
import { readConnectorSource, saveConnector } from '@vvpost/core/connectors/edit'
import { loadFlows, saveFlow } from '@vvpost/core/flows/workspace'
import { findSecretLeaks } from '../src/main/workspace/leak-guard'
import { applyProjectOps } from '../src/main/project'
import { migrateToJson, migrateToObk } from '../src/main/project/migrate-obk'
import { findMissingSecrets, findUnredacted, redactFiles } from '../src/main/workspace/vault'
import { exportArchive, readWorkspaceArchive } from '../src/main/bundle/archive'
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

  it('o lote do MCP num projeto em .obk: arquivo existente fica em .obk, arquivo novo nasce em .obk, rename segue a convenção', async () => {
    const dir = copy()
    toObk(dir)
    const res = await applyProjectOps(dir, [
      { op: 'upsertEnvironment', environment: { id: 'env.staging', name: 'Staging', variables: { baseUrl: { type: 'string', value: 'https://staging.example' } } } },
      { op: 'upsertSchema', name: 'Cupom', schema: { type: 'object', properties: { codigo: { type: 'string' } } } },
      { op: 'moveConnector', id: 'entregaja', newId: 'entregaja2' }
    ] as never)
    expect(res.errors).toEqual([])
    const paths = res.changes.map((c) => c.path)
    expect(paths).toContain('environments/staging.env.obk')
    expect(paths).toContain('schemas/Cupom.schema.obk')
    expect(paths.filter((p) => p.endsWith('.json'))).toEqual([])
    expect(paths).toContain('flows/entregaja2/entregaja2.flow.obk')
    const ws = await loadWorkspace(dir)
    expect(ws.issues).toEqual([])
    expect(ws.environments.get('env.staging')?.name).toBe('Staging')
    expect(ws.connectors.has('entregaja2')).toBe(true)
    expect(readFileSync(join(dir, 'environments/staging.env.obk'), 'utf8').startsWith('openbackend 1 staging\n')).toBe(true)
  })

  it('num projeto em JSON, o lote continua gravando JSON', async () => {
    const dir = copy()
    const res = await applyProjectOps(dir, [{ op: 'upsertEnvironment', environment: { id: 'env.staging', name: 'Staging', variables: {} } }] as never)
    expect(res.changes.map((c) => c.path)).toEqual(['environments/staging.env.json'])
  })

  it('vvpost migrate --obk troca cada JSON pelo .obk, e o projeto carrega igual', async () => {
    const json = copy()
    const dir = copy()
    const dry = await migrateToObk(dir, { dryRun: true })
    expect(dry.converted.length).toBeGreaterThan(10)
    expect(walk(dir).some((p) => p.endsWith('.obk'))).toBe(false)
    const done = await migrateToObk(dir)
    expect(done.skipped).toEqual([])
    expect(done.converted).toEqual(dry.converted)
    expect(walk(dir).filter((p) => projectFileKind(p) && !p.endsWith('.obk'))).toEqual([])
    const [a, b] = [await loadWorkspace(json), await loadWorkspace(dir)]
    expect(b.issues).toEqual([])
    expect(strip([...b.connectors.values()])).toEqual(strip([...a.connectors.values()]))
    expect([...b.environments.values()]).toEqual([...a.environments.values()].map(strip))
    expect((await migrateToObk(dir)).converted).toEqual([])
  })

  it('vvpost migrate --to-json faz o caminho de volta: cada .obk vira o JSON de antes, com o $schema', async () => {
    const json = copy()
    const dir = copy()
    await migrateToObk(dir)
    const volta = await migrateToJson(dir)
    expect(volta.skipped).toEqual([])
    expect(walk(dir).filter((p) => p.endsWith('.obk'))).toEqual([])
    const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v)
    for (const p of walk(json).filter((x) => projectFileKind(x))) {
      const rel = p.slice(json.length)
      expect(canon(JSON.parse(readFileSync(join(dir, rel), 'utf8'))), rel).toEqual(canon(JSON.parse(readFileSync(p, 'utf8'))))
    }
    expect((await migrateToJson(dir)).converted).toEqual([])
  })

  it('segredos de um ambiente .obk: pendentes contados, valor em texto puro redigido no mesmo formato e fora do zip', async () => {
    const dir = copy()
    toObk(dir)
    const file = 'environments/staging.env.obk'
    writeFileSync(join(dir, file), projectFileText(file, { id: 'env.staging', name: 'Staging', variables: { TOKEN: { type: 'string', value: 'valor-secreto-123456', isSecret: true }, PEND: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true } } }))
    expect((await findMissingSecrets(dir)).some((m) => m.environmentId === 'env.staging')).toBe(true)
    expect(await findUnredacted(dir)).toEqual([{ file, variables: ['TOKEN'] }])

    // No zip, a variável que parece credencial (e não foi marcada) vai como segredo pendente.
    writeFileSync(join(dir, 'environments/demo.env.obk'), projectFileText('environments/demo.env.obk', { id: 'env.demo', name: 'Demo', variables: { API_KEY: { type: 'string', value: 'chave-de-api-987654321' } } }))
    const zip = await exportArchive(dir, 'project' as never)
    const demo = readWorkspaceArchive(zip.data).entries.find((f) => f.path.endsWith('demo.env.obk'))!
    expect(demo.data.toString('utf8')).not.toContain('chave-de-api-987654321')
    expect(demo.data.toString('utf8').startsWith('openbackend 1 demo')).toBe(true)
    await rm(join(dir, 'environments/demo.env.obk'))

    await redactFiles(dir, [file])
    const text = readFileSync(join(dir, file), 'utf8')
    expect(text.startsWith('openbackend 1 staging\n')).toBe(true)
    expect(text).not.toContain('valor-secreto-123456')
  })

  it('o resumo do workspace conta os arquivos ainda em JSON, para o app oferecer a conversão', async () => {
    const dir = copy()
    const before = summarizeWorkspace(await loadWorkspace(dir)).jsonFiles
    expect(before).toBe((await migrateToObk(dir, { dryRun: true })).converted.length)
    await migrateToObk(dir)
    expect(summarizeWorkspace(await loadWorkspace(dir)).jsonFiles).toBeUndefined()
  })
})
