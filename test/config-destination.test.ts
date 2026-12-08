import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Environment } from '@vvpost/schemas'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { ConfigError } from '@vvpost/core/connectors/errors'
import { interpolate, UnresolvedVariableError } from '@vvpost/core/connectors/template'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { DatabaseDenied, prepareDatabaseCall } from '@vvpost/core/database/gate'
import { setDatabasePolicy } from '@vvpost/core/database/governance'
import { runAdapterRequest } from '@vvpost/core/flows/adapter-request'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import type { FlowPluginRunner } from '@vvpost/core/plugins/manager'
import { applyProjectOps } from '../src/main/project'

/**
 * Todo erro de configuração leva à tela onde se corrige: o motor diz onde (`fix`) e o app mostra o
 * botão (ErrorNotice › configDestination). O caso que puxou isto: a consulta ao banco recusada
 * porque o ambiente não libera escrita, sem nada para clicar.
 */

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
  setDatabasePolicy(null)
})

function workspace(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-fix-'))
  dirs.push(dir)
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

const prepare = (sql: string, environment: Environment | undefined) =>
  prepareDatabaseCall({ driver: { engine: 'postgres' }, config: { sql }, environment, scope: { values: new Map() }, tainted: new Set() })

const caught = (run: () => unknown): unknown => {
  try {
    run()
  } catch (err) {
    return err
  }
  throw new Error('não lançou')
}

describe('o motor diz onde corrigir', () => {
  it('escrita no banco sem allowWrite aponta o campo do ambiente; em produção, a proteção; pela organização, a política', () => {
    const dev: Environment = { id: 'env.dev', name: 'Dev', variables: {} }
    const denied = caught(() => prepare('delete from t', dev)) as DatabaseDenied
    expect(denied).toBeInstanceOf(DatabaseDenied)
    expect(denied.fix).toEqual({ kind: 'environment', environmentId: 'env.dev', field: 'database.allowWrite' })

    const prod: Environment = { id: 'env.prod', name: 'Produção', variables: {}, database: { allowWrite: true } }
    expect((caught(() => prepare('delete from t', prod)) as DatabaseDenied).fix).toEqual({ kind: 'environment', environmentId: 'env.prod', field: 'protected' })

    setDatabasePolicy(() => ({ allowWrite: false, source: 'política da organização' }))
    expect((caught(() => prepare('delete from t', { ...dev, database: { allowWrite: true } })) as DatabaseDenied).fix).toEqual({ kind: 'policy' })
  })

  it('a variável que falta leva o nome e o ambiente; a variável dinâmica não tem onde definir', () => {
    const err = caught(() => interpolate('{{API_KEY}}', { values: new Map(), missingSecrets: new Set(['API_KEY']), environment: 'env.dev' })) as ConfigError
    expect(err.fix).toEqual({ kind: 'variable', name: 'API_KEY', environmentId: 'env.dev', secret: true })
    expect(new UnresolvedVariableError('$nada').fix).toBeUndefined()
  })

  it('a consulta recusada chega ao app com o fix no erro', async () => {
    const dir = workspace({
      'connectors/db.connector.vvpost.json': { id: 'db.app', name: 'Banco', version: '1.0.0', config: { baseUrl: 'postgres://localhost:5432/app' } },
      'environments/hml.env.json': { id: 'env.hml', name: 'Homologação', variables: {} }
    })
    let invoked = false
    const plugins: FlowPluginRunner = {
      find: () => ({ pluginId: 'vvpost.postgres', pluginName: 'Postgres', contribution: { kind: 'adapter', name: 'postgres', fields: [{ key: 'sql', type: 'string' }], database: { engine: 'postgres' } }, network: [], connectorCredentials: false }) as never,
      invoke: async () => {
        invoked = true
        return { ok: true, data: {} } as never
      }
    } as unknown as FlowPluginRunner
    const r = await runAdapterRequest(
      { id: 'q', adapter: 'postgres', connectorId: 'db.app', environmentId: 'env.hml', config: { sql: 'update t set a = 1' } },
      { workspace: await loadWorkspace(dir), auth: createAuthEngine(), http: createHttpDispatcher(), plugins }
    )
    expect(invoked).toBe(false)
    expect(!r.ok && r.error).toMatchObject({
      code: 'POLICY_DENIED',
      message: expect.stringMatching(/não libera escrita/),
      fix: { kind: 'environment', environmentId: 'env.hml', field: 'database.allowWrite' }
    })
  })
})

describe('configurações do ambiente pelo app', () => {
  const env = { 'environments/hml.env.json': { id: 'env.hml', name: 'Homologação', variables: { A: { type: 'string', value: '1' } } } }

  it('liga a escrita e a proteção, e null tira os campos', async () => {
    const dir = workspace(env)
    const { readFileSync } = await import('node:fs')
    const read = () => JSON.parse(readFileSync(join(dir, 'environments/hml.env.json'), 'utf8')) as Environment
    const on = await applyProjectOps(dir, [{ op: 'upsertEnvironment', environment: { id: 'env.hml', name: 'Homologação', protected: false, database: { allowWrite: true, rowLimit: 50 } } }], { actor: 'app' })
    expect(on.errors).toEqual([])
    expect(read()).toMatchObject({ protected: false, database: { allowWrite: true, rowLimit: 50 }, variables: { A: { value: '1' } } })
    await applyProjectOps(dir, [{ op: 'upsertEnvironment', environment: { id: 'env.hml', name: 'Homologação', protected: null, database: null } }], { actor: 'app' })
    expect(read().protected).toBeUndefined()
    expect(read().database).toBeUndefined()
  })

  it('o agente não libera escrita nem tira a proteção', async () => {
    const dir = workspace(env)
    for (const environment of [
      { id: 'env.hml', name: 'Homologação', database: { allowWrite: true } },
      { id: 'env.hml', name: 'Homologação', protected: false }
    ]) {
      const r = await applyProjectOps(dir, [{ op: 'upsertEnvironment', environment }], { actor: 'ai' })
      expect(r.errors[0]?.message).toMatch(/a IA não muda protected nem database/)
    }
  })
})
