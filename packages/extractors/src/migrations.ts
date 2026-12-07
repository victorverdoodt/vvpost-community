import type { BackendFact, FactSource } from '../../core/src/docs/backend-facts'
import { baseName, EF_GENERATED, kindCitation, lineOf, MIGRATION_EXTENSIONS, MIGRATIONS_DIR } from '../../core/src/docs/facts/shared'

const MIGRATION_FILE = new RegExp(`\\.(${MIGRATION_EXTENSIONS.join('|')})$`, 'i')

/**
 * Migrations: um fato por arquivo de migration (EF Core, Alembic, Knex, Rails, Flyway, golang-migrate), com as
 * tabelas que ela cria no detalhe. O nome é o do arquivo (`20261027141841_Inicial`), que não muda.
 */
export const migrationsSource: FactSource = {
  id: 'migrations',
  kinds: ['migration'],
  matches: (file) => MIGRATIONS_DIR.test(file) && MIGRATION_FILE.test(file) && !EF_GENERATED.test(file) && !/(^|\/)(__init__|index|env)\.\w+$/.test(file),
  facts(file, text): BackendFact[] {
    // No EF, só a classe que herda de Migration (o Designer e o snapshot ficam de fora no matches).
    if (file.endsWith('.cs') && !/:\s*Migration\b/.test(text)) return []
    const created = [
      ...text.matchAll(/\bCreateTable\(\s*(?:name:\s*)?"([^"]+)"/g),
      ...text.matchAll(/\bcreate_table\(\s*['"]([\w.]+)['"]/g),
      ...text.matchAll(/\bcreateTable\(\s*['"]([\w.]+)['"]/g),
      ...text.matchAll(/\bcreate_table\s+[:"']([\w.]+)/g),
      ...text.matchAll(/\bCREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?[`"[]?([\w.]+)/gi)
    ].map((m) => m[1]!)
    const at = /:\s*Migration\b|def\s+upgrade|exports\.up|\bup\s*\(|def\s+change|CREATE\s/i.exec(text)
    return [
      {
        kind: 'migration',
        name: baseName(file),
        file,
        line: at ? lineOf(text, at.index) : 1,
        ...(created.length && { detail: `cria ${[...new Set(created)].join(', ')}` })
      }
    ]
  },
  // A página cita a migration pelo arquivo (`0003_x.sql`) tanto quanto pelo nome.
  citation: (f) => kindCitation(f)
}
