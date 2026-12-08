import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation } from '@vvpost/core/docs'
import { factSources, factsInText } from '@vvpost/core/docs/backend-facts'
import { backendCoverage } from '@vvpost/core/docs/facts/coverage'
import { workspaceFacts } from '@vvpost/core/docs/facts/docs'
import { errorsSource } from '@vvpost/extractors/errors'
import { fileGlob, projectFactSources } from '@vvpost/core/docs/facts/project'
import { workspaceCoverage } from '@vvpost/core/docs/facts/workspace-coverage'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'
import { main, type Io } from '../src/main/cli/index'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

/** O backend do Une Vie em miniatura: o RBAC por seção, as funcionalidades e um IJob próprio que não é do Quartz. */
const ENDPOINTS = `public static class TarefasEndpoints {
  public static void MapTarefas(this WebApplication app) {
    app.MapGet("/pacientes/{id}/tarefas", Listar).ExigePaciente(Secao.Tarefas);
    app.MapPost("/pacientes/{id}/tarefas", Criar).ExigePaciente(Secao.Tarefas, editar: true);
    app.MapGet("/pacientes/{id}/anexos", Anexos).ExigePaciente(Secao.Anexos);
    if (cfg.GetValue<bool>("Funcionalidades:Atividade")) app.MapAtividade();
    var smtp = cfg["Smtp:Host"];
  }
}
public class Limpeza : BackgroundService { }
public class Lembrete : IJob { public Task Executar() => Task.CompletedTask; }
`

const APP = `class ErroApi extends Error {
  constructor(status, codigo, mensagem) { super(mensagem); this.codigo = codigo }
}
export function criar(req) {
  if (!req.body) throw new ErroApi(400, 'DADOS_INVALIDOS', 'corpo vazio')
  if (ocupado) throw new ErroApi(409, 'HORARIO_OCUPADO', 'ocupado')
  if (!achou) throw new ErroApi(404, 'CONSULTA_NAO_ENCONTRADA', 'não achei')
  // throw new ErroApi(410, 'CODIGO_COMENTADO', 'velho')
  return { erro: { codigo: 'ERRO_INTERNO' } }
}
const env = process.env.DB_HOST
`

const CONNECTOR = {
  id: 'agenda',
  name: 'Agenda',
  version: '1.0.0',
  config: { baseUrl: 'http://localhost:3000' },
  endpoints: [
    {
      id: 'criar',
      name: 'Cria a consulta',
      method: 'POST',
      path: '/consultas',
      examples: [
        { id: 'ok', name: '201', status: 201, body: { id: 1 } },
        { id: 'ocupado', name: '409 HORARIO_OCUPADO', status: 409, body: { erro: { codigo: 'HORARIO_OCUPADO' } } },
        { id: 'invalido', name: '400', status: 400, body: { erro: { codigo: 'DADOS_INVALIDOS' } } }
      ]
    }
  ]
}

function repo(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-cobertura-'))
  dirs.push(dir)
  const all: Record<string, string> = { '.git/HEAD': 'ref: refs/heads/main\n', ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

const DOCS_CONFIG = {
  facts: {
    patterns: [
      { kind: 'secao', regex: '\\.ExigePaciente\\(Secao\\.(\\w+)(, editar: true)?', detail: 'seção do paciente', files: 'src/**/*.cs' },
      { kind: 'flag', regex: '"Funcionalidades:(?<flag>\\w+)"', name: 'flag' }
    ],
    exclude: [{ kind: 'job', name: 'Lembrete' }]
  }
}

describe('fontes de fatos declaradas no vvpost.docs.json', () => {
  it('padrão do projeto vira fato citável e a exclusão tira o falso', async () => {
    const dir = repo({
      'src/Features/Tarefas/TarefasEndpoints.cs': ENDPOINTS.replace('public class Lembrete : IJob {', 'public class Lembrete : IJob { IJobExecutionContext ctx;'),
      'vvpost/vvpost.docs.json': JSON.stringify(DOCS_CONFIG),
      'vvpost/docs/projeto.md': '# Une Vie\n\nA tarefa exige `secao:Tarefas`; a atividade liga com `flag:Atividade`.\n\n{{> facts secao}}\n'
    })
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const facts = await workspaceFacts(ws)
    // flag virou tipo do VVPost (feature flags, lacuna 7): o padrão do projeto com o mesmo tipo soma fatos a ele e não é tipo novo.
    expect(facts.kinds).toEqual(['secao'])
    expect(facts.byName.get('secao:Tarefas')).toMatchObject({ file: 'src/Features/Tarefas/TarefasEndpoints.cs', line: 3, detail: 'seção do paciente' })
    expect(facts.byName.has('secao:Anexos')).toBe(true)
    expect(facts.byName.has('flag:Atividade')).toBe(true)
    expect(facts.byName.has('job:Limpeza')).toBe(true)
    // Sem a exclusão, a classe com IJobExecutionContext seria job do Quartz.
    expect(facts.byName.has('job:Lembrete')).toBe(false)

    const source = '# Une Vie\n\nA tarefa exige `secao:Tarefas`; a atividade liga com `flag:Atividade`.\n\n{{> facts secao}}\n'
    const composed = await composeDocumentation(ws, await loadFlows(ws.dir), { projectName: 'Une Vie', source })
    expect(composed.diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(composed.markdown).toContain('A tarefa exige `Tarefas`; a atividade liga com `Atividade`.')
    expect(composed.markdown).toMatch(/\| `Anexos` \| seção do paciente \|/)
  })

  it('a citação de um tipo do projeto que sumiu do código é erro do lint, como a dos embutidos', async () => {
    const dir = repo({
      'src/Features/Tarefas/TarefasEndpoints.cs': ENDPOINTS,
      'vvpost/vvpost.docs.json': JSON.stringify(DOCS_CONFIG),
      'vvpost/docs/projeto.md': '# Une Vie\n\nA ficha exige `secao:Prontuario`.\n'
    })
    const result = await lintWorkspace(join(dir, 'vvpost'))
    expect(result.findings.filter((f) => f.code === 'doc-fact-missing').map((f) => f.message)).toEqual([expect.stringContaining('secao:Prontuario')])
  })

  it('expressão inválida vira aviso e o resto vale; sem configuração, as fontes de sempre', () => {
    const base = factSources()
    expect(projectFactSources(undefined, base).sources).toEqual(base)
    const r = projectFactSources({ patterns: [{ kind: 'flag', regex: '(' }, { kind: 'ok', regex: 'Feature\\("(\\w+)"\\)' }], exclude: [{ name: '[' }] }, base)
    expect(r.issues).toEqual([expect.stringMatching(/^facts\.patterns\[0\]: expressão inválida/), expect.stringMatching(/^facts\.exclude\[0\]: expressão inválida/)])
    expect(r.kinds).toEqual(['ok'])
    expect(factsInText('a.ts', 'Feature("Beta"); Feature("Beta")', r.sources).filter((f) => f.kind === 'ok')).toEqual([{ kind: 'ok', name: 'Beta', file: 'a.ts', line: 1 }])
  })

  it('a exclusão vale também para o extrator de plugin (extract), que roda fora do núcleo', async () => {
    const plugin = {
      id: 'plugin:x@1:node',
      kinds: ['table'],
      matches: () => true,
      facts: () => [],
      extract: async () => [
        { kind: 'table', name: 'pedidos', file: 'src/db.ts', line: 1 },
        { kind: 'table', name: 'x', file: 'packages/extractors/src/tables.ts', line: 5 }
      ]
    }
    const r = projectFactSources({ exclude: [{ files: 'packages/extractors/**' }] }, [plugin])
    const out = await r.sources[0]!.extract!([], undefined)
    expect(out.map((f) => f.name)).toEqual(['pedidos'])
  })

  it('glob de arquivo: sem barra vale o nome em qualquer pasta', () => {
    expect(fileGlob('*.cs').test('src/a/B.cs')).toBe(true)
    expect(fileGlob('src/**/*.cs').test('src/B.cs')).toBe(true)
    expect(fileGlob('src/**/*.cs').test('test/B.cs')).toBe(false)
    expect(fileGlob('src/{a,b}/*.ts').test('src/b/x.ts')).toBe(true)
  })
})

describe('códigos de erro do código contra o catálogo', () => {
  it('o código da classe de erro e o campo de código viram fatos; o comentado não', () => {
    const facts = errorsSource.facts('src/app.js', APP)
    expect(facts.map((f) => f.name)).toEqual(['DADOS_INVALIDOS', 'HORARIO_OCUPADO', 'CONSULTA_NAO_ENCONTRADA', 'ERRO_INTERNO'])
    expect(facts[0]).toMatchObject({ line: 5, detail: 'ErroApi' })
    // A variável de ambiente em maiúsculas não é código de erro.
    expect(facts.some((f) => f.name === 'DB_HOST')).toBe(false)
    const dotnet = errorsSource.facts('A.cs', 'return Results.Problem("x", statusCode: 409, type: "https://unevie/erros/versao");\nvar p = new ProblemDetails { Title = "t", Type = "urn:erro:cota" };')
    expect(dotnet.map((f) => f.name)).toEqual(['https://unevie/erros/versao', 'urn:erro:cota'])
  })

  it('code-error-uncataloged acusa o código que nenhum exemplo de resposta nem página cita', async () => {
    const dir = repo({
      'src/app.js': APP,
      'api/connectors/agenda.connector.vvpost.json': JSON.stringify(CONNECTOR),
      'api/docs/projeto.md': '# Agenda\n\nErro interno devolve `ERRO_INTERNO`.\n'
    })
    const result = await lintWorkspace(join(dir, 'api'))
    const found = result.findings.filter((f) => f.code === 'code-error-uncataloged')
    expect(found.map((f) => f.message)).toEqual([expect.stringContaining('CONSULTA_NAO_ENCONTRADA')])
    expect(found[0]).toMatchObject({ severity: 'warn' })
  })

  it('sem exemplo de resposta de erro no catálogo, não acusa', async () => {
    const dir = repo({
      'src/app.js': APP,
      'api/connectors/agenda.connector.vvpost.json': JSON.stringify({ ...CONNECTOR, endpoints: [{ ...CONNECTOR.endpoints[0], examples: [CONNECTOR.endpoints[0]!.examples[0]] }] }),
      'api/docs/projeto.md': '# Agenda\n'
    })
    const result = await lintWorkspace(join(dir, 'api'))
    expect(result.findings.filter((f) => f.code === 'code-error-uncataloged')).toEqual([])
  })
})

describe('cobertura do backend pela documentação', () => {
  it('citado, mencionado e ausente por tipo', () => {
    const fact = (kind: string, name: string, extra: object = {}) => ({ kind, name, file: 'src/x.cs', line: 1, ...extra })
    const result = backendCoverage({
      facts: [
        fact('table', 'pedidos'),
        fact('table', 'clientes'),
        fact('table', 'itens'),
        fact('column', 'itens.preco', { detail: 'db.loja' }),
        fact('config', 'Smtp:Host'),
        fact('config', 'Funcionalidades:Ciclo'),
        fact('config', 'Funcionalidades:Fit'),
        fact('job', 'Limpeza'),
        fact('route', 'POST /consultas'),
        fact('route', 'GET /consultas/{}'),
        fact('error', 'HORARIO_OCUPADO'),
        fact('database', 'postgres'),
        fact('queue', 'pedidos-criados')
      ],
      pages: [
        { file: 'docs/a.md', text: '---\ntipo: adr\nafeta: [queue:pedidos-criados]\n---\n# A\n\nA tabela `table:pedidos` e a `clientes` sem citação.\n\n{{> facts config Funcionalidades}}\n\n{{> schema db.loja/itens}}\n' },
        { file: 'docs/b.md', text: '# B\n\nA consulta `GET /consultas/{id}` aparece no texto.\n\n{{> c4 conteineres}}\n' }
      ],
      endpoints: [{ connectorId: 'agenda', endpointId: 'criar', method: 'POST', paths: ['/consultas'], file: 'c.json' }],
      catalogText: JSON.stringify(CONNECTOR)
    })
    const kind = (k: string) => result.kinds.find((x) => x.kind === k)!
    // A tabela do código entra pelo {{> schema}} do único banco citado.
    expect(kind('table')).toMatchObject({ total: 3, cited: 2, mentioned: 1, missing: 0 })
    expect(kind('table').uncovered.map((u) => `${u.state}:${u.name}`)).toEqual(['mentioned:clientes'])
    expect(kind('column')).toMatchObject({ cited: 1 })
    expect(kind('config')).toMatchObject({ total: 3, cited: 2, missing: 1 })
    expect(kind('route')).toMatchObject({ total: 2, cited: 1, mentioned: 1 })
    expect(kind('error')).toMatchObject({ cited: 1 })
    expect(kind('database')).toMatchObject({ cited: 1 })
    expect(kind('queue')).toMatchObject({ cited: 1 })
    expect(kind('job')).toMatchObject({ missing: 1 })
    expect(result.total).toEqual({ total: 13, cited: 9, mentioned: 2, missing: 2 })
  })

  it('no workspace, com as rotas, os padrões do projeto e o vvpost docs coverage', async () => {
    const dir = repo({
      'src/Features/Tarefas/TarefasEndpoints.cs': ENDPOINTS,
      'src/app.js': APP,
      'package.json': JSON.stringify({ dependencies: { express: '^5.0.0' }, devDependencies: { vitest: '^3.0.0' } }),
      'vvpost/vvpost.docs.json': JSON.stringify(DOCS_CONFIG),
      'vvpost/connectors/agenda.connector.vvpost.json': JSON.stringify({ ...CONNECTOR, endpoints: [...CONNECTOR.endpoints, { id: 'tarefas', name: 'Tarefas', method: 'GET', path: '/pacientes/{id}/tarefas' }] }),
      'vvpost/docs/projeto.md': '# Une Vie\n\nA ficha exige `secao:Tarefas`. O pacote express serve a API.\n'
    })
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const coverage = await workspaceCoverage(ws)
    const kind = (k: string) => coverage.kinds.find((x) => x.kind === k)
    expect(kind('secao')).toMatchObject({ total: 2, cited: 1, missing: 1 })
    expect(kind('route')).toMatchObject({ total: 3, cited: 1 })
    expect(kind('dependency')).toMatchObject({ total: 1, mentioned: 1 })
    expect(kind('job')).toMatchObject({ total: 1 })
    expect(kind('error')).toMatchObject({ total: 4, cited: 2 })

    let out = ''
    const io = { cwd: dir, env: { VVPOST_LOCALE: 'pt-BR' }, stdout: (s: string) => (out += s), stderr: () => {}, isTTY: false } as unknown as Io
    expect(await main(['docs', 'coverage', '--workspace', join(dir, 'vvpost'), '--kind', 'secao'], io)).toBe(0)
    expect(out).toMatch(/secao\s+2\s+1 \(50,0%\)\s+0\s+1/)
    expect(out).toContain('ausente  Anexos  src/Features/Tarefas/TarefasEndpoints.cs:5')
    out = ''
    expect(await main(['docs', 'coverage', '--workspace', join(dir, 'vvpost'), '--min', '90', '--json', '-'], io)).toBe(1)
    expect(JSON.parse(out).total.total).toBeGreaterThan(5)
  })

  it('a chamada do front que casa com o catálogo de um projeto de referência está citada', async () => {
    const dir = repo({
      'src/tela.tsx': "await ok(api.POST('/consultas', { body }))\nawait ok(api.GET('/agenda/livres'))\n",
      'api/agenda.json': JSON.stringify({
        openapi: '3.0.3',
        info: { title: 'Agenda', version: '1.0.0' },
        servers: [{ url: 'http://localhost:3000' }],
        paths: { '/consultas': { post: { operationId: 'criar', responses: { '201': { description: 'ok' } } } } }
      }),
      'vvpost/docs/telas.md': '# Telas\n',
      'vvpost/agenda/vvpost.project.json': JSON.stringify({ id: 'agenda', name: 'Agenda', reference: { openapi: '../../api/agenda.json' } })
    })
    let out = ''
    const io = { cwd: dir, env: { VVPOST_LOCALE: 'pt-BR' }, stdout: (s: string) => (out += s), stderr: () => {}, isTTY: false } as unknown as Io
    expect(await main(['docs', 'coverage', '--workspace', join(dir, 'vvpost'), '--kind', 'call', '--json', '-'], io)).toBe(0)
    const call = JSON.parse(out).kinds.find((k: { kind: string }) => k.kind === 'call')
    expect(call).toMatchObject({ total: 2, cited: 1, missing: 1 })
    expect(call.uncovered[0].name).toBe('GET /agenda/livres')
  })
})
