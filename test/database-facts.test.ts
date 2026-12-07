import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { composeDocumentation, generateDocumentation } from '@vvpost/core/docs'
import { workspaceFacts } from '@vvpost/core/docs/facts/docs'
import { readBackendFacts } from '@vvpost/core/docs/facts/read'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { lintWorkspace } from '../src/main/lint'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const SCHEMA = {
  connectorId: 'db.loja',
  engine: 'postgres',
  readAt: '2026-12-04T00:00:00.000Z',
  tables: [
    { schema: 'public', name: 'pedidos', kind: 'table', columns: [{ name: 'id', type: 'bigint', nullable: false }, { name: 'status', type: 'text', nullable: true }] },
    { schema: 'public', name: 'clientes', kind: 'table', columns: [{ name: 'id', type: 'integer', nullable: false }] },
    { schema: 'public', name: '__EFMigrationsHistory', kind: 'table', columns: [{ name: 'MigrationId', type: 'varchar(150)', nullable: false }] },
    { schema: 'relatorios', name: 'vendas_dia', kind: 'view', columns: [{ name: 'total', type: 'numeric', nullable: true }] }
  ]
}

const MODEL = `class PedidoConfig : IEntityTypeConfiguration<Pedido> {
  public void Configure(EntityTypeBuilder<Pedido> b) { b.ToTable("pedidos"); }
}
class FantasmaConfig : IEntityTypeConfiguration<Fantasma> {
  public void Configure(EntityTypeBuilder<Fantasma> b) { b.ToTable("fantasmas"); }
}
`

function repo(files: Record<string, string> = {}, snapshot: unknown = SCHEMA): string {
  const dir = mkdtempSync(join(tmpdir(), 'vvpost-dbfacts-'))
  dirs.push(dir)
  const all: Record<string, string> = {
    '.git/HEAD': 'ref: refs/heads/main\n',
    'vvpost/connectors/db.connector.vvpost.json': JSON.stringify({ id: 'db.loja', name: 'Banco', version: '1.0.0', config: { baseUrl: 'postgres://{{DB_HOST}}/loja' } }),
    'src/Infra/Modelo.cs': MODEL,
    ...(snapshot ? { 'vvpost/databases/db.loja.schema.json': JSON.stringify(snapshot, null, 2) } : {}),
    ...files
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

describe('o schema guardado do banco como fato citável e o lint código × banco', () => {
  it('tabelas, visões e colunas do banco viram fatos, ao lado das tabelas do código', async () => {
    const dir = repo()
    const facts = await workspaceFacts(await loadWorkspace(join(dir, 'vvpost')))
    expect(facts.byName.get('column:pedidos.status')).toMatchObject({ file: 'vvpost/databases/db.loja.schema.json', detail: 'text' })
    expect(facts.byName.get('view:relatorios.vendas_dia')).toMatchObject({ detail: 'db.loja' })
    expect(facts.byName.get('table:clientes')).toMatchObject({ detail: 'db.loja' })
    // A tabela que está nos dois fica com o arquivo do código (o primeiro).
    expect(facts.byName.get('table:pedidos')?.file).toBe('src/Infra/Modelo.cs')
  })

  it('a página cita a coluna; a coluna que não existe é erro', async () => {
    const dir = repo()
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const source = '# Pedidos\n\nO `column:pedidos.status` diz onde o pedido está; a `view:relatorios.vendas_dia` soma o dia.\n\nE `column:pedidos.nada`.\n'
    const { markdown, diagnostics } = await composeDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { projectName: 'Loja', source })
    expect(markdown).toContain('O `pedidos.status` diz onde o pedido está; a `relatorios.vendas_dia` soma o dia.')
    expect(diagnostics.map((d) => `${d.line} ${d.message}`)).toEqual([expect.stringMatching(/^5 a página cita column:pedidos\.nada, que não existe mais no código/)])
    const listed = await composeDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { projectName: 'Loja', source: '{{> facts column pedidos.}}\n' })
    // O snapshot do banco não é arquivo de código: a página diz de onde veio, sem o caminho do JSON.
    expect(listed.markdown).toContain('| `pedidos.status` | text | snapshot do banco `db.loja` |')
    expect(listed.markdown).not.toContain('schema.json')
  })

  it('a tabela que está no código e no snapshot fica com o código, mesmo com o snapshot antes na ordem dos caminhos', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vvpost-dbfacts-'))
    dirs.push(dir)
    mkdirSync(join(dir, 'databases'), { recursive: true })
    mkdirSync(join(dir, 'src/Infra'), { recursive: true })
    writeFileSync(join(dir, 'databases/db.loja.schema.json'), JSON.stringify(SCHEMA, null, 2))
    writeFileSync(join(dir, 'src/Infra/Modelo.cs'), MODEL)
    const facts = await readBackendFacts(dir)
    expect(facts.byName.get('table:pedidos')?.file).toBe('src/Infra/Modelo.cs')
    expect(facts.facts.filter((f) => f.kind === 'table' && f.name === 'pedidos')).toHaveLength(1)
    expect(facts.byName.get('table:clientes')?.file).toBe('databases/db.loja.schema.json')
  })

  it('{{> schema}} diz que é um snapshot do banco e leva a tabela ao código que a declara', async () => {
    const dir = repo()
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const flows = await loadFlows(join(dir, 'vvpost'))
    const table = await composeDocumentation(ws, flows, { projectName: 'Loja', source: '{{> schema db.loja/pedidos}}\n' })
    expect(table.diagnostics).toEqual([])
    expect(table.markdown).toMatch(/No código: `src\/Infra\/Modelo\.cs:\d+`/)
    expect(table.markdown).toContain('Snapshot do banco `db.loja`, lido em')
    expect(table.markdown).toContain('a estrutura real do banco, não o código.')
    const all = await composeDocumentation(ws, flows, { projectName: 'Loja', source: '{{> schema db.loja}}\n' })
    expect(all.markdown).toContain('| Tabela | Tipo | Colunas | Código | Descrição |')
    expect(all.markdown).toMatch(/\| `public.pedidos` \| tabela \| \d+ \| `src\/Infra\/Modelo\.cs:\d+` \|/)
    // Sem entidade no código: a célula fica vazia, nunca com o caminho do snapshot.
    expect(all.markdown).toMatch(/\| `public.clientes` \| tabela \| \d+ \| — \|/)
    expect(all.markdown).not.toContain('schema.json')
  })

  it('o lint acusa a tabela do código que o banco não tem e a do banco sem entidade (sem as tabelas de migration)', async () => {
    const dir = repo()
    const result = await lintWorkspace(join(dir, 'vvpost'))
    const found = result.findings.filter((f) => f.code.startsWith('db-table'))
    expect(found.map((f) => `${f.code} ${f.severity} ${f.file}:${f.line} ${f.label}`)).toEqual([
      'db-table-missing warn ../src/Infra/Modelo.cs:5 fantasmas',
      'db-table-unmapped info databases/db.loja.schema.json:25 clientes'
    ])
    expect(found[0]!.message).toBe('o código mapeia a tabela fantasmas, que o banco (db.loja) não tem')
  })

  it('sem schema guardado, ou sem tabela no código, o lint fica quieto', async () => {
    const none = await lintWorkspace(join(repo({}, null), 'vvpost'))
    expect(none.findings.filter((f) => f.code.startsWith('db-table'))).toEqual([])
    const noCode = await lintWorkspace(join(repo({ 'src/Infra/Modelo.cs': '// sem modelo' }), 'vvpost'))
    expect(noCode.findings.filter((f) => f.code.startsWith('db-table'))).toEqual([])
  })
  it('o modelo do EF × o banco: coluna que falta, tipo diferente e migration mais nova que o schema guardado', async () => {
    const SNAP = `[DbContext(typeof(Db))]
partial class DbModelSnapshot : ModelSnapshot
{
    protected override void BuildModel(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity("Loja.Pedido", b =>
            {
                b.Property<long>("Id")
                    .ValueGeneratedOnAdd()
                    .HasColumnType("bigint")
                    .HasColumnName("id");

                b.Property<string>("Status")
                    .HasColumnType("character varying(20)")
                    .HasColumnName("status");

                b.Property<decimal>("Total")
                    .HasColumnType("numeric(10,2)")
                    .HasColumnName("total");

                b.OwnsOne("Loja.Endereco", "Entrega", b1 =>
                    {
                        b1.Property<string>("Rua").HasColumnType("text");
                    });

                b.HasKey("Id");

                b.ToTable("pedidos");
            });

        modelBuilder.Entity("Loja.Pedido", b =>
            {
                b.HasOne("Loja.Cliente", null).WithMany();
            });
    }
}
`
    const schema = { ...SCHEMA, lastMigration: '20261101000000_Inicial' }
    const dir = repo(
      {
        'src/Infra/Migrations/DbModelSnapshot.cs': SNAP,
        'src/Infra/Migrations/20261101000000_Inicial.cs': 'public partial class Inicial : Migration { }',
        'src/Infra/Migrations/20261120000000_Total.cs': 'public partial class Total : Migration { }'
      },
      schema
    )
    const result = await lintWorkspace(join(dir, 'vvpost'))
    const found = result.findings.filter((f) => f.code === 'db-column-drift' || f.code === 'db-snapshot-stale')
    expect(found.map((f) => `${f.code} ${f.file}:${f.line} ${f.message}`)).toEqual([
      'db-column-drift ../src/Infra/Migrations/DbModelSnapshot.cs:13 a coluna pedidos.status é character varying(20) no modelo do EF e text no banco db.loja',
      'db-column-drift ../src/Infra/Migrations/DbModelSnapshot.cs:17 a coluna pedidos.total está no modelo do EF e não no banco db.loja',
      'db-snapshot-stale databases/db.loja.schema.json:1 o schema guardado de db.loja vai até a migration 20261101000000_Inicial, e o código já tem a 20261120000000_Total'
    ])
    // Em dia: a última aplicada é a mais nova do código.
    const fresh = repo({ 'src/Infra/Migrations/20261101000000_Inicial.cs': 'public partial class Inicial : Migration { }' }, schema)
    expect((await lintWorkspace(join(fresh, 'vvpost'))).findings.filter((f) => f.code === 'db-snapshot-stale')).toEqual([])
  })

  it('{{> c4}} desenha o conector de banco como o banco do sistema, com as tabelas do schema guardado', async () => {
    const dir = repo({ 'src/Program.cs': 'builder.Services.AddDbContext<Db>(o => o.UseNpgsql(cs));' })
    const ws = await loadWorkspace(join(dir, 'vvpost'))
    const { document } = await generateDocumentation(ws, await loadFlows(join(dir, 'vvpost')), { kind: 'project' }, { projectName: 'Loja' })
    expect(document.project.c4).toContain('SystemDb(db0, "Banco", "3 tabela(s)")')
    expect(document.project.c4).not.toContain('System_Ext')
    expect((document.project.c4 ?? '').match(/SystemDb\(/g)).toHaveLength(1)
  })
})
