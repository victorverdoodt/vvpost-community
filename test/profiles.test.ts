import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ExecutionProfile } from '@vvpost/schemas'
import { validateProfilesConfig } from '@vvpost/schemas'
import type { HttpRequestInput, HttpResult } from '@shared/ipc'
import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { deleteProfile, findProfile, mergeTestFilters, profileIdFromName, upsertProfile } from '@vvpost/core/scenarios/profiles'
import { main, type Io } from '../src/main/cli'
import { createMcpServer, type McpServer } from '../src/main/mcp/server'
import { checkProfile, loadProfiles } from '../src/main/profiles'
import { lintWorkspace } from '../src/main/lint'
import { profileFromScreen, profileModified, profileScope } from '../src/renderer/src/modules/tests/profile-rules'

/**
 * Perfis de execução (.vvpost/profiles.json): o mesmo perfil escolhe ambientes, testes,
 * concorrência e massa no vvpost run --profile, no MCP (profile) e na tela de Testes.
 */

// Gerado a cada execução: nenhum valor com cara de credencial fica commitado.
const SECRET = `sk-${randomBytes(6).toString('hex')}`
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const SMOKE: ExecutionProfile = { id: 'smoke-hml', name: 'Smoke em HML', environments: ['hml'], select: { tags: ['smoke'] }, concurrency: 2 }

function workspace(profiles?: ExecutionProfile[], extra: Record<string, unknown> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-perfis-'))
  dirs.push(dir)
  const env = (id: string) => ({
    id,
    name: id.toUpperCase(),
    variables: {
      BASE_URL: { type: 'string', value: `https://${id}.exemplo.com` },
      PAGE_SIZE: { type: 'string', value: '10' },
      API_KEY: { type: 'string', value: '__REQUIRED_SECRET__', isSecret: true }
    }
  })
  const files: Record<string, unknown> = {
    'connectors/crm.connector.vvpost.json': {
      id: 'crm',
      name: 'CRM',
      version: '1.0.0',
      config: { baseUrl: '{{BASE_URL}}', headers: { 'x-api-key': '{{API_KEY}}' } },
      endpoints: [
        {
          id: 'cliente',
          name: 'Cliente',
          method: 'GET',
          path: '/clientes',
          query: { size: '{{PAGE_SIZE}}' },
          scenarios: [
            { id: 'ok', name: 'Ok', tags: ['smoke'], assertions: [{ target: 'status', operator: 'equals', expected: 200 }] },
            { id: 'lento', name: 'Lento', tags: ['lento'], assertions: [{ target: 'status', operator: 'equals', expected: 200 }] }
          ]
        }
      ]
    },
    'environments/dev.env.json': env('dev'),
    'environments/hml.env.json': env('hml'),
    '.vvpost/secrets.local.json': { dev: { API_KEY: SECRET }, hml: { API_KEY: SECRET } },
    'flows/pedido.flow.vvpost.json': {
      id: 'pedido',
      name: 'Pedido',
      tags: ['e2e'],
      nodes: [{ id: 'c', name: 'Cliente', type: 'request', request: { connector: 'crm', endpoint: 'cliente' } }]
    },
    'massa/clientes.csv': 'cid\n1\n2\n',
    ...(profiles && { '.vvpost/profiles.json': { profiles } }),
    ...extra
  }
  for (const [path, data] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), typeof data === 'string' ? data : `${JSON.stringify(data, null, 2)}\n`)
  }
  return dir
}

/** Uma API que responde 200 a tudo e guarda o que recebeu. */
function fakeApi() {
  const sent: HttpRequestInput[] = []
  return {
    sent,
    cancel() {},
    async send(input: HttpRequestInput): Promise<HttpResult> {
      sent.push(input)
      const text = '{"ok":true}'
      return {
        ok: true,
        response: { status: 200, statusText: '', headers: [{ name: 'content-type', value: 'application/json' }], body: text, sizeBytes: text.length, truncated: false, timings: { ttfbMs: 1, downloadMs: 0, totalMs: 2 } }
      }
    }
  }
}

async function cli(dir: string, args: string[]) {
  let stdout = ''
  let stderr = ''
  const api = fakeApi()
  const io: Io = {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    env: { VVPOST_LOCALE: 'pt-BR', VVPOST_USER_DATA: join(dir, '..', `${dir.split(/[\\/]/).pop()}-ud`) },
    cwd: dir,
    isTTY: false,
    appDir: join(dir, 'app'),
    http: api as never
  }
  const code = await main(['--workspace', dir, ...args], io)
  return { code, stdout, stderr, sent: api.sent }
}

async function tool(server: McpServer, name: string, args: Record<string, unknown>) {
  const res = (await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })) as {
    result: { isError: boolean; content: { text: string }[] }
  }
  const text = res.result.content[0]!.text
  let data: any
  try {
    data = JSON.parse(text)
  } catch {
    data = undefined
  }
  return { isError: res.result.isError, text, data }
}

describe('perfis no motor e no schema', () => {
  it('o schema recusa id repetido ou inválido e campo desconhecido', () => {
    expect(validateProfilesConfig({ profiles: [SMOKE] }).ok).toBe(true)
    const dup = validateProfilesConfig({ profiles: [SMOKE, SMOKE] })
    expect(dup.ok).toBe(false)
    expect(!dup.ok && dup.issues[0]!.message).toContain('duplicado')
    expect(validateProfilesConfig({ profiles: [{ id: 'Smoke HML', name: 'x' }] }).ok).toBe(false)
    expect(validateProfilesConfig({ profiles: [{ ...SMOKE, segredo: 'x' }] }).ok).toBe(false)
  })

  it('filtros somam (expressões valem juntas); upsert troca pelo id; ids saem do nome', () => {
    expect(mergeTestFilters({ tags: ['smoke'], expression: 'kind=flow' }, { tags: ['e2e'], skip: ['a/b'], expression: 'tag=x' })).toEqual({
      tags: ['smoke', 'e2e'],
      skip: ['a/b'],
      expression: '(kind=flow) & (tag=x)'
    })
    let config = upsertProfile(null, SMOKE)
    config = upsertProfile(config, { id: 'tudo', name: 'Tudo' })
    config = upsertProfile(config, { ...SMOKE, name: 'Smoke' })
    expect(config.profiles.map((p) => `${p.id}:${p.name}`)).toEqual(['smoke-hml:Smoke', 'tudo:Tudo'])
    expect(deleteProfile(config, 'tudo').profiles).toHaveLength(1)
    expect(() => findProfile(config, 'nada')).toThrow(/não existe .*smoke-hml, tudo/)
    expect(() => upsertProfile(config, { id: 'Com Espaço', name: 'x' })).toThrow(/id de perfil inválido/)
    expect(profileIdFromName('Smoke em Homologação', ['smoke-em-homologacao'])).toBe('smoke-em-homologacao-2')
  })
})

describe('vvpost run --profile', () => {
  const ran = (out: string) => {
    const report = JSON.parse(out)
    return [
      ...report.scenarios.flatMap((s: { results: { endpointId: string; scenarioId: string; environmentId: string }[] }) => s.results.map((r) => `${r.environmentId}:${r.endpointId}/${r.scenarioId}`)),
      ...report.flows.map((f: { environmentId: string; report: { flowId: string } }) => `${f.environmentId}:${f.report.flowId}`)
    ]
  }

  it('aplica ambientes e filtro; as opções da linha de comando somam (filtros) ou trocam (ambiente)', async () => {
    const dir = workspace([SMOKE, { id: 'tudo-dev', name: 'Tudo em dev', environments: ['dev'], select: { excludeTags: ['lento'] }, reports: { junit: 'out/junit.xml' } }])
    const smoke = await cli(dir, ['run', '--profile', 'smoke-hml', '--json', '-'])
    expect(smoke.stderr).toBe('')
    expect(ran(smoke.stdout)).toEqual(['hml:cliente/ok'])
    expect(ran((await cli(dir, ['run', '--profile', 'smoke-hml', '--env', 'dev', '--tag', 'e2e', '--json', '-'])).stdout)).toEqual(['dev:cliente/ok', 'dev:pedido'])
    const tudo = await cli(dir, ['run', '--profile', 'tudo-dev', '--json', '-'])
    expect(ran(tudo.stdout)).toEqual(['dev:cliente/ok', 'dev:pedido'])
    // Os relatórios do perfil são gravados como o --junit faria.
    expect(existsSync(join(dir, 'out/junit.xml'))).toBe(true)
  })

  it('massa relativa ao projeto, vars não secretas; perfil inexistente, segredo em vars ou --profile fora do run é erro de uso', async () => {
    const dir = workspace([
      { id: 'massa', name: 'Massa', environments: ['dev'], select: { scenarios: ['cliente/ok'] }, data: 'massa/clientes.csv', vars: { PAGE_SIZE: '50' } },
      { id: 'vaza', name: 'Vaza', environments: ['dev'], vars: { API_KEY: 'x' } }
    ])
    const massa = await cli(dir, ['run', '--profile', 'massa', '--json', '-'])
    expect(JSON.parse(massa.stdout).scenarios[0].results.map((r: { iteration: number }) => r.iteration)).toEqual([1, 2])
    // Duas iterações do cenário e o fluxo (sem --connector nem --flow, os fluxos entram), todos com a vars do perfil.
    expect(massa.sent.map((r) => r.url)).toEqual(Array(3).fill('https://dev.exemplo.com/clientes?size=50'))

    const missing = await cli(dir, ['run', '--profile', 'nada'])
    expect(missing.code).toBe(2)
    expect(missing.stderr).toContain('perfil "nada" não existe em .vvpost/profiles.json (massa, vaza)')
    const leak = await cli(dir, ['run', '--profile', 'vaza'])
    expect(leak.code).toBe(2)
    expect(leak.stderr).toContain('vars não aceita variável secreta (API_KEY)')
    expect((await cli(dir, ['validate', '--profile', 'massa'])).code).toBe(2)
  })

  it('list --profiles conta os testes; validate acusa o que não existe mais', async () => {
    const dir = workspace([SMOKE, { id: 'velho', name: 'Velho', environments: ['qa'], select: { flows: ['removido'] } }, { id: 'vazio', name: 'Vazio', select: { tags: ['ninguem'] } }])
    const listed = JSON.parse((await cli(dir, ['list', '--profiles', '--json', '-'])).stdout)
    expect(listed.profiles.find((p: { id: string }) => p.id === 'smoke-hml')).toMatchObject({ tests: { scenarios: 1, flows: 0, excluded: 0 }, errors: [], warnings: [] })
    expect(listed.profiles.find((p: { id: string }) => p.id === 'velho').errors).toEqual(['ambiente "qa" não existe', 'fluxo "removido" não existe'])
    expect(listed.profiles.find((p: { id: string }) => p.id === 'vazio').warnings).toEqual(['a tag ninguem não marca nenhum teste', expect.stringContaining('o perfil não escolhe nenhum teste')])
    const text = await cli(dir, ['list', '--profiles'])
    expect(text.stdout).toContain('smoke-hml  Smoke em HML')
    expect(text.stdout).toContain('por ambiente: 1 cenário, 0 fluxos')

    const validate = await cli(dir, ['validate'])
    expect(validate.code).toBe(2)
    expect(validate.stderr).toContain('.vvpost/profiles.json: perfil "velho": ambiente "qa" não existe')
    expect(validate.stderr).toContain('aviso: .vvpost/profiles.json: perfil "vazio": a tag ninguem não marca nenhum teste')
  })

  it('o lint acusa perfil velho e perfil que não escolhe nada', async () => {
    const dir = workspace([{ id: 'velho', name: 'Velho', select: { skip: ['cliente/sumiu'] } }, { id: 'vazio', name: 'Vazio', select: { flows: ['pedido'], filter: 'tag=smoke' } }])
    const { findings } = await lintWorkspace(dir, { noHistory: true })
    const mine = findings.filter((f) => f.code.startsWith('profile-')).map((f) => `${f.code} ${f.file}`)
    expect(mine).toEqual(['profile-stale-reference .vvpost/profiles.json', 'profile-selects-nothing .vvpost/profiles.json'])
  })
})

describe('profile no MCP', () => {
  it('execute_dry_run e execute_flow usam o perfil; get_api_catalog lista; edit_project grava sem segredo', async () => {
    const dir = workspace([SMOKE, { id: 'dois', name: 'Dois ambientes', environments: ['dev', 'hml'], vars: { PAGE_SIZE: '99' } }])
    const http = fakeApi()
    const server = createMcpServer({ workspaceDir: dir, http, auth: createAuthEngine() })

    const plan = await tool(server, 'execute_dry_run', { connectorId: 'crm', profile: 'smoke-hml', plan: true })
    expect(plan.isError, plan.text).toBe(false)
    expect(plan.data.requests.map((r: { environmentId: string; scenarioId: string }) => `${r.environmentId}:${r.scenarioId}`)).toEqual(['hml:ok'])

    const run = await tool(server, 'execute_dry_run', { connectorId: 'crm', profile: 'dois', scenarioIds: ['ok'] })
    expect(run.isError, run.text).toBe(false)
    expect(http.sent.map((r) => r.url)).toEqual(['https://dev.exemplo.com/clientes?size=99', 'https://hml.exemplo.com/clientes?size=99'])
    expect(run.text).not.toContain(SECRET)

    const missing = await tool(server, 'execute_dry_run', { connectorId: 'crm', profile: 'nada' })
    expect(missing.isError).toBe(true)
    expect(missing.text).toContain('smoke-hml, dois')

    const flow = await tool(server, 'execute_flow', { flowId: 'pedido', profile: 'dois', plan: true })
    expect(flow.isError).toBe(true)
    expect(flow.text).toContain('passe environmentId')
    expect((await tool(server, 'execute_flow', { flowId: 'pedido', profile: 'dois', environmentId: 'dev', plan: true })).isError).toBe(false)

    const catalog = await tool(server, 'get_api_catalog', { view: 'summary' })
    expect(catalog.data.profiles).toEqual([
      { id: 'smoke-hml', name: 'Smoke em HML', environments: ['hml'], tests: { scenarios: 1, flows: 0, excluded: 0 } },
      { id: 'dois', name: 'Dois ambientes', environments: ['dev', 'hml'], tests: { scenarios: 2, flows: 1, excluded: 0 } }
    ])

    const saved = await tool(server, 'edit_project', { ops: [{ op: 'upsertProfile', profile: { id: 'e2e', name: 'E2E', select: { tags: ['e2e'] } } }, { op: 'deleteProfile', id: 'dois' }] })
    expect(saved.isError, saved.text).toBe(false)
    expect(((await loadProfiles(dir))?.profiles ?? []).map((p) => p.id)).toEqual(['smoke-hml', 'e2e'])
    expect(readFileSync(join(dir, '.vvpost/profiles.json'), 'utf8')).toContain('"$schema": "https://vvpost.dev/schemas/v1/profiles.json"')

    const secret = await tool(server, 'edit_project', { ops: [{ op: 'upsertProfile', profile: { id: 'x', name: 'X', vars: { API_KEY: 'abc' } } }] })
    expect(secret.text).toContain('vars não aceita variável secreta (API_KEY)')
    expect(((await loadProfiles(dir))?.profiles ?? []).map((p) => p.id)).toEqual(['smoke-hml', 'e2e'])
  })
})

describe('perfil na tela de Testes', () => {
  it('o escopo filtra a matriz como o run; a tela alterada vira o perfil salvo', async () => {
    const dir = workspace()
    const ws = await loadWorkspace(dir)
    const flows = await loadFlows(dir)
    const scope = profileScope({ ...SMOKE, select: { tags: ['smoke', 'e2e'], excludeTags: ['lento'] } })!
    expect(scope.scenario('crm', 'cliente', { id: 'ok', name: 'Ok', tags: ['smoke'] })).toBe(true)
    expect(scope.scenario('crm', 'cliente', { id: 'lento', name: 'Lento', tags: ['lento', 'smoke'] })).toBe(false)
    expect(scope.flow({ flow: flows.flows[0]!.flow })).toBe(true)
    expect(profileScope({ id: 'f', name: 'F', select: { flows: ['pedido'] } })!.scenario('crm', 'cliente', { id: 'ok', name: 'Ok' })).toBe(false)

    const screen = { environments: ['hml'], allEnvironments: ['dev', 'hml'], tag: '', concurrency: 2, data: null }
    expect(profileModified(SMOKE, screen)).toBe(false)
    expect(profileModified(SMOKE, { ...screen, environments: ['dev', 'hml'] })).toBe(true)
    const saved = profileFromScreen(SMOKE, SMOKE.id, SMOKE.name, { ...screen, environments: ['dev', 'hml'], tag: 'e2e', concurrency: 6, data: { name: 'c.csv', path: 'massa/clientes.csv', columns: [], rows: [] } })
    expect(saved).toEqual({ id: 'smoke-hml', name: 'Smoke em HML', environments: ['dev', 'hml'], select: { tags: ['smoke'], filter: 'tag=e2e' }, concurrency: 6, data: 'massa/clientes.csv' })
    // O perfil salvo da tela passa na conferência do motor.
    expect(checkProfile(saved, ws, flows).errors).toEqual([])
  })
})
