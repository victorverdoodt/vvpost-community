import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { citeByName, CODE, EF_GENERATED, MIGRATIONS_DIR, scan } from '../../core/src/docs/facts/shared'

/**
 * Tabelas que o modelo do código declara: EF Core (`ToTable("x")`, `[Table("x")]`), JPA (`@Table(name = "x")`),
 * TypeORM (`@Entity('x')`), SQLAlchemy e Django (`__tablename__`, `db_table`), Sequelize (`tableName`), Prisma
 * (`model X` e `@@map`), Rails (`create_table` no schema.rb, `self.table_name`) e SQL (`CREATE TABLE`). No EF, o snapshot do modelo
 * (`*ModelSnapshot.cs`) é o estado atual do banco e pega as tabelas que o código nomeia por um método próprio; as
 * migrations não contam, porque a tabela que saiu do modelo deixa de ser fato.
 */
export const tablesSource: FactSource = {
  id: 'orm-tables',
  kinds: ['table'],
  matches: (file) =>
    /ModelSnapshot\.cs$/i.test(file) || (CODE.test(file) && !EF_GENERATED.test(file) && !(file.endsWith('.cs') && MIGRATIONS_DIR.test(file))) || /\.(prisma|sql)$/i.test(file),
  facts(file, text) {
    if (file.endsWith('.prisma')) return prisma(file, text)
    const implicit = file.endsWith('.py') ? djangoModels(file, text) : file.endsWith('.go') ? xormModels(file, text) : []
    const entityBefore = (index: number) => {
      const before = text.slice(Math.max(0, index - 12000), index)
      const all = [...before.matchAll(/EntityTypeBuilder<(\w+)>|IEntityTypeConfiguration<(\w+)>|Entity<(\w+)(?:<[^>]*>)?>\(|Entity\(\s*"(?:[\w.]+\.)?(\w+)"/g)]
      const last = all.at(-1)
      return last ? (last[1] ?? last[2] ?? last[3] ?? last[4]) : undefined
    }
    const classAfter = (index: number) => /class\s+(\w+)/.exec(text.slice(index, index + 600))?.[1]
    // A entidade não muda quando a tabela troca de nome: é o id estável do fato.
    const found = scan(file, text, 'table', [
      { re: /\bToTable\(\s*"([^"]+)"/g, name: (m) => m[1], detail: (m) => entityBefore(m.index) },
      { re: /\[Table\(\s*"([^"]+)"/g, name: (m) => m[1], detail: (m) => classAfter(m.index) },
      { re: /@Table\(\s*(?:name\s*=\s*)?"([^"]+)"/g, name: (m) => m[1], detail: (m) => classAfter(m.index) },
      { re: /@Entity\(\s*(?:\{\s*name\s*:\s*)?['"]([^'"]+)['"]/g, name: (m) => m[1], detail: (m) => classAfter(m.index) },
      { re: /__tablename__\s*=\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
      { re: /\bdb_table\s*=\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
      { re: /\bself\.table_name\s*=\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
      { re: /\btableName\s*:\s*['"]([^'"]+)['"]/g, name: (m) => m[1] },
      { re: /\bcreate_table\s+[:"']([\w.]+)["']?/g, name: (m) => m[1] },
      { re: /\bcreateTable\(\s*['"]([\w.]+)['"]/g, name: (m) => m[1] },
      { re: /\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?([\w.]+)[`"\]]?/gi, name: (m) => m[1] }
    ])
    // Uma entidade com duas tabelas no mesmo arquivo não identifica nenhuma: fica sem id.
    const count = new Map<string, number>()
    for (const f of found) if (f.detail) count.set(f.detail, (count.get(f.detail) ?? 0) + 1)
    return [...found.map((f) => (f.detail && count.get(f.detail) === 1 ? { ...f, id: f.detail } : f)), ...implicit]
  },
  renameable: ['table'],
  citation: (f) => citeByName('table', f.name)
}

function prisma(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  for (const m of text.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const mapped = /@@map\(\s*"([^"]+)"/.exec(m[2]!)?.[1]
    const line = text.slice(0, m.index ?? 0).split('\n').length
    out.push({ kind: 'table', id: m[1]!, name: mapped ?? m[1]!, file, line, detail: m[1]! })
  }
  return out
}

const lineOf = (text: string, index: number) => text.slice(0, index).split('\n').length
const snake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').toLowerCase()

/**
 * Django sem db_table: `class Pedido(models.Model)` no app `loja` (a pasta do models.py ou do pacote models/) é a
 * tabela `loja_pedido`. Modelo abstrato e proxy não têm tabela própria; com db_table, o padrão de cima já pegou.
 */
function djangoModels(file: string, text: string): BackendFact[] {
  const at = /(?:^|\/)([\w]+)\/models(?:\.py$|\/)/.exec(file)
  if (!at || !/\bmodels\.Model\b/.test(text)) return []
  const out: BackendFact[] = []
  const classes = [...text.matchAll(/^class\s+(\w+)\(([^)]*)\):/gm)]
  classes.forEach((m, i) => {
    if (!/\bmodels\.Model\b/.test(m[2]!)) return
    const body = text.slice((m.index ?? 0) + m[0].length, classes[i + 1]?.index ?? text.length)
    if (/\b(abstract|proxy)\s*=\s*True|\bdb_table\s*=/.test(body)) return
    out.push({ kind: 'table', id: m[1]!, name: `${at[1]}_${m[1]!.toLowerCase()}`, file, line: lineOf(text, m.index ?? 0), detail: m[1]! })
  })
  return out
}

/** xorm (Gitea e afins): `db.RegisterModel(new(AccessToken))` é a tabela `access_token`, o nome em snake_case. */
function xormModels(file: string, text: string): BackendFact[] {
  const out: BackendFact[] = []
  for (const m of text.matchAll(/\bRegisterModel\(\s*new\((\w+)\)/g))
    out.push({ kind: 'table', id: m[1]!, name: snake(m[1]!), file, line: lineOf(text, m.index ?? 0), detail: m[1]! })
  return out
}
