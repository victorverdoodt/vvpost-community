import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { composeDocumentation, generateDocumentation } from '@vvpost/core/docs'
import { citationPattern, compareFacts, factsInText } from '@vvpost/core/docs/backend-facts'
import { readBackendFacts } from '@vvpost/core/docs/facts/read'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const facts = (file: string, text: string) => factsInText(file, text).filter((f) => !['route', 'call', 'dependency'].includes(f.kind)).map((f) => `${f.kind} ${f.name}${f.id ? ` [${f.id}]` : ''}${f.detail ? ` (${f.detail})` : ''} :${f.line}`)

const FILA = `public class ItemFilaConfig : IEntityTypeConfiguration<ItemFila>
{
    public void Configure(EntityTypeBuilder<ItemFila> b) => b.ToTable("fila");
}
public class TrabalhoEmail(IEnviador e) : ITrabalho
{
    public const string Nome = "email";
    public string Tipo => Nome;
}
public class FilaWorker(IServiceScopeFactory s) : BackgroundService
{
    var host = cfg["Smtp:Host"]; var ativa = cfg.GetValue<bool>("Funcionalidades:Ciclo"); var de = cfg["Smtp:Host"];
}`

const PERMISSOES = `public static class Permissoes
{
    public const string EquipeGerir = "equipe.gerir";
    public const string PainelVer = "painel.ver";
    public static readonly IReadOnlyList<ItemPermissao> Catalogo = [ new(EquipeGerir, "Gerir equipe"), new(PainelVer, "Ver painel") ];
}`

describe('fontes de fatos do backend', () => {
  it('operações GraphQL do SDL: Query, Mutation, Subscription e extend type, com descrições e argumentos em várias linhas', () => {
    const sdl = 'type Query {\n  """Lista os produtos."""\n  products(\n    first: Int\n    filter: ProductFilter\n  ): ProductConnection\n  me: User # quem chama\n}\ntype Mutation {\n  checkoutCreate(input: CheckoutInput!): Checkout\n}\nextend type Query { shop: Shop }\ntype Product { id: ID! }\n'
    expect(facts('saleor/graphql/schema.graphql', sdl)).toEqual([
      'operation query products (Query) :3',
      'operation query me (Query) :7',
      'operation mutation checkoutCreate (Mutation) :10',
      'operation query shop (Query) :12'
    ])
  })

  it('Django sem db_table (app_modelo, sem abstrato nem proxy) e xorm pelo RegisterModel', () => {
    const models = 'from django.db import models\nclass Pedido(models.Model):\n    total = models.IntegerField()\nclass Base(models.Model):\n    class Meta:\n        abstract = True\nclass Item(models.Model):\n    class Meta:\n        db_table = "itens"\n'
    expect(facts('saleor/order/models.py', models)).toEqual(['table itens :9', 'table order_pedido [Pedido] (Pedido) :2'])
    expect(facts('models/auth/token.go', 'func init() {\n\tdb.RegisterModel(new(AccessToken))\n}\n')).toEqual(['table access_token [AccessToken] (AccessToken) :2'])
  })

  it('.NET: tabela pela entidade, fila com o consumidor, job, configuração sem repetir e permissões com o rótulo', () => {
    expect(facts('src/Infra/Fila.cs', FILA)).toEqual([
      'table fila [ItemFila] (ItemFila) :3',
      'config Smtp:Host :12',
      'config Funcionalidades:Ciclo (bool) :12',
      'queue email [TrabalhoEmail] (consumida por TrabalhoEmail) :5',
      'job FilaWorker (BackgroundService) :10',
      'flag Ciclo (configuração Funcionalidades:Ciclo) :12'
    ])
    expect(facts('src/Equipe/Permissoes.cs', PERMISSOES)).toEqual([
      'permission equipe.gerir [Permissoes.EquipeGerir] (Gerir equipe) :3',
      'permission painel.ver [Permissoes.PainelVer] (Ver painel) :4'
    ])
  })

  it('migrations do EF com as tabelas criadas; o snapshot é o modelo atual, o Designer fica de fora', () => {
    const migration = 'public partial class Inicial : Migration\n{\n  protected override void Up(MigrationBuilder m) { m.CreateTable(name: "pacientes", columns: t => new {}); }\n}'
    expect(facts('src/Infra/Migrations/20261027_Inicial.cs', migration)).toEqual(['migration 20261027_Inicial (cria pacientes) :1'])
    expect(facts('src/Infra/Migrations/20261027_Inicial.Designer.cs', migration)).toEqual([])
    const snapshot = 'modelBuilder.Entity("Unevie.Features.Alergia", b =>\n{\n  b.ToTable("alergias", (string)null);\n});'
    expect(facts('src/Infra/Migrations/DbModelSnapshot.cs', snapshot)).toEqual(['table alergias [Alergia] (Alergia) :3'])
  })

  it('outras pilhas: Node, Python, Prisma, SQL, Kafka, BullMQ, Spring, Celery e appsettings só com as chaves', () => {
    expect(facts('src/app.ts', "const url = process.env.DATABASE_URL\nnew Worker('emails', fn)\nimport { Pool } from 'pg'")).toEqual([
      'config DATABASE_URL :1',
      'queue emails :2',
      'database postgres (PostgreSQL) :3'
    ])
    expect(facts('app/models.py', "class P(Base):\n    __tablename__ = 'pedidos'\nKEY = os.getenv('API_KEY')\n@shared_task\ndef enviar():\n  pass")).toEqual([
      'table pedidos :2',
      'config API_KEY :3',
      'job enviar (Celery) :4'
    ])
    // O ambiente recebido como parâmetro e a lista de jobs no formato do Bree.
    expect(facts('src/config.js', "export const ler = (env = process.env) => ({ url: env.AVISAJA_URL, x: env.nome, h: process.env.HORAS })\nexport const jobs = [{ nome: 'expirar-pedidos', cron: '0 * * * *', executar }]")).toEqual([
      'config HORAS :1',
      'config AVISAJA_URL :1',
      'job expirar-pedidos (0 * * * *) :2'
    ])
    // Rails: Sidekiq, ActiveJob, ENV e a tabela com outro nome.
    expect(facts('app/workers/ci/build_finished_worker.rb', "module Ci\n  class BuildFinishedWorker\n    include ApplicationWorker\n    def perform(id)\n      ENV['GITLAB_X'] || ENV.fetch('RAILS_Y', 1)\n    end\n  end\nend")).toEqual([
      'config GITLAB_X :5',
      'config RAILS_Y :5',
      'job BuildFinishedWorker (Sidekiq) :2'
    ])
    expect(facts('app/models/ci/build.rb', "class Ci::Build < ApplicationRecord\n  self.table_name = 'p_ci_builds'\nend\nclass LimparJob < ApplicationJob\nend")).toEqual(['table p_ci_builds :2', 'job LimparJob (ActiveJob) :4'])
    expect(facts('prisma/schema.prisma', 'model Pedido {\n  id Int @id\n  @@map("pedidos")\n}\n')).toEqual(['table pedidos [Pedido] (Pedido) :1'])
    expect(facts('db/migrations/001_init.sql', 'CREATE TABLE IF NOT EXISTS clientes (id int);')).toEqual(['table clientes :1', 'migration 001_init (cria clientes) :1'])
    expect(facts('src/Ouvinte.java', '@KafkaListener(topics = "pedidos")\nvoid ouvir() {}\n@Scheduled(cron = "0 0 * * *")\npublic void limpar() {}')).toEqual([
      'queue pedidos :1',
      'job limpar (0 0 * * *) :3'
    ])
    const settings = '{\n  "Smtp": { "Host": "smtp.exemplo.com", "Senha": "s3gr3d0" },\n  "Ativo": true\n}'
    const keys = facts('src/appsettings.json', settings)
    expect(keys).toEqual(['config Smtp:Host :2', 'config Smtp:Senha :2', 'config Ativo :3'])
    expect(keys.join()).not.toMatch(/s3gr3d0|smtp\.exemplo/)
  })

  it('a citação acha o nome com e sem o tipo, e a chave escrita como variável de ambiente', () => {
    expect(citationPattern({ kind: 'table', name: 'fila' }).test('a tabela `table:fila` guarda')).toBe(true)
    expect(citationPattern({ kind: 'table', name: 'fila' }).test('a tabela `fila` guarda')).toBe(true)
    expect(citationPattern({ kind: 'table', name: 'fila' }).test('a `fila_nova`')).toBe(false)
    expect(citationPattern({ kind: 'config', name: 'Smtp:Host' }).test('defina Smtp__Host')).toBe(true)
  })

  it('regressão (benchmark de backend, 4/12): a migration citada pelo arquivo, com a extensão, conta como citada', () => {
    const re = citationPattern({ kind: 'migration', name: '0003_pedidos_codigo_rastreio' })
    expect(re.test('| `0003_pedidos_codigo_rastreio.sql` | Adiciona `codigo_rastreio` |')).toBe(true)
    expect(re.test('a migration 0003_pedidos_codigo_rastreio cria')).toBe(true)
    expect(re.test('`0003_pedidos_codigo_rastreio_v2.sql`')).toBe(false)
  })

  it('a tabela renomeada pela entidade é um rename para o sync pelo diff', () => {
    const before = factsInText('src/Fila.cs', FILA)
    const after = factsInText('src/Fila.cs', FILA.replace('"fila"', '"fila_trabalhos"'))
    expect(compareFacts(before, after).filter((c) => c.kind === 'table')).toEqual([
      { kind: 'table', change: 'renamed', name: 'fila_trabalhos', from: 'fila', file: 'src/Fila.cs', line: 3 }
    ])
  })
})

function repo(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-facts-'))
  dirs.push(dir)
  const all: Record<string, string> = {
    '.git/HEAD': 'ref: refs/heads/main\n',
    'vvpost/connectors/api.connector.vvpost.json': JSON.stringify({
      id: 'loja.api', name: 'API', version: '1.0.0', config: { baseUrl: 'https://api.exemplo.com' },
      endpoints: [{ id: 'listar', name: 'listar', method: 'GET', path: '/x' }]
    }),
    'src/Infra/Fila.cs': FILA,
    'src/Equipe/Permissoes.cs': PERMISSOES,
    'src/Program.cs': 'builder.Services.AddDbContext<Db>(o => o.UseNpgsql(cs));',
    'tests/FilaTests.cs': 'b.ToTable("so_no_teste");',
    ...files
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

describe('fatos do backend na documentação', () => {
  it('lê o repositório sem os testes e sem o workspace', async () => {
    const dir = repo({ 'vvpost/docs/x.ts': 'process.env.DO_WORKSPACE' })
    const r = await readBackendFacts(dir, { skipDirs: [join(dir, 'vvpost')] })
    const names = r.facts.map((f) => `${f.kind}:${f.name}`)
    expect(names).toContain('table:fila')
    expect(names).not.toContain('table:so_no_teste')
    expect(names).not.toContain('config:DO_WORKSPACE')
  })

  it('a citação sai só com o nome; a que sumiu do código é erro, com a sugestão', async () => {
    const dir = repo()
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const source = '# Fila\n\nA `table:fila` guarda o trabalho; `queue:email` manda e-mail.\n\nA chave `config:Smtp:Hots` liga o SMTP.\n\nCódigo normal: `x:y`.\n'
    const { markdown, diagnostics } = await composeDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { projectName: 'Loja', source })
    expect(markdown).toContain('A `fila` guarda o trabalho; `email` manda e-mail.')
    expect(markdown).toContain('A chave `Smtp:Hots` liga o SMTP.')
    expect(markdown).toContain('`x:y`')
    expect(diagnostics.map((d) => `${d.severity} ${d.line} ${d.message}`)).toEqual([
      'error 5 a página cita config:Smtp:Hots, que não existe mais no código. Troque pela citação certa (config:Smtp:Host) ou tire a citação.'
    ])
  })

  it('{{> facts <tipo> [prefixo]}} monta a tabela do código', async () => {
    const dir = repo()
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const source = '# Permissões\n\n{{> facts permission}}\n\n{{> facts config Funcionalidades}}\n\n{{> facts nada}}\n'
    const { markdown, diagnostics } = await composeDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { projectName: 'Loja', source })
    expect(markdown).toContain('| `equipe.gerir` | Gerir equipe | `src/Equipe/Permissoes.cs:3` |')
    expect(markdown).toContain('| `Funcionalidades:Ciclo` | bool | `src/Infra/Fila.cs:12` |')
    expect(markdown).not.toContain('Smtp:Host')
    expect(diagnostics.map((d) => d.message)).toEqual([expect.stringMatching(/^facts não conhece "nada"/)])
  })

  it('{{> c4}} desenha o banco com as tabelas e as filas do código', async () => {
    const dir = repo()
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const { document } = await generateDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { kind: 'project' }, { projectName: 'Loja' })
    expect(document.project.c4).toContain('SystemDb(db0, "PostgreSQL", "1 tabela(s)")')
    expect(document.project.c4).toContain('SystemQueue(q0, "email", "consumida por TrabalhoEmail")')
    expect(document.project.c4).toContain('Rel(projeto, q0, "Enfileira e consome")')
  })

  it('o lint acusa a citação que sumiu (erro) e o nome copiado à mão, com a citação no hint', async () => {
    const dir = repo({ 'vvpost/docs/fila.md': '# Fila\n\nA `table:pedidos` some; a permissão `equipe.gerir` está escrita à mão.\n' })
    const result = await lintWorkspace(join(dir, 'vvpost'))
    const found = result.findings.filter((f) => f.code.startsWith('doc-fact'))
    expect(found.map((f) => `${f.code} ${f.severity} ${f.line} ${f.label}`)).toEqual(['doc-fact-missing error 3 table:pedidos', 'doc-fact-copied info 3 equipe.gerir'])
    expect(found[1]!.hint).toContain('`permission:equipe.gerir`')
  })
})

describe('fatos falsos do .NET', () => {
  it('a interface IJob própria não é Quartz, o prefixo e o nome de claim não são permissão, a chave comentada não é lida', () => {
    const job = `public interface IJob { Task Rodar(); }\npublic class Limpeza : IJob { public Task Rodar() => Task.CompletedTask; }`
    expect(facts('src/Jobs/Limpeza.cs', job)).toEqual([])
    const quartz = `public class Lembrete : IJob { public Task Execute(IJobExecutionContext c) => Task.CompletedTask; }`
    expect(facts('src/Jobs/Lembrete.cs', quartz)).toEqual(['job Lembrete (Quartz) :1'])
    const perms = `public static class Permissoes\n{\n    public const string Prefixo = "equipe.";\n    public const string Base = "app:";\n    public const string EquipeGerir = "equipe.gerir";\n}\npublic static class PoliticaClaims\n{\n    public const string Papel = "papel";\n}`
    expect(facts('src/Auth/Permissoes.cs', perms)).toEqual(['permission equipe.gerir [Permissoes.EquipeGerir] :5'])
    const cfg = `// var velho = cfg["Antigo:Host"];\nvar url = "http://x"; var host = cfg["Smtp:Host"]; /* cfg["Outro:Velho"] */\n/*\n cfg["Bloco:Velho"]\n*/ var p = cfg["Smtp:Porta"];`
    expect(facts('src/Config.cs', cfg)).toEqual(['config Smtp:Host :2', 'config Smtp:Porta :5'])
  })
})
