import type { FactSource } from '../../core/src/docs/backend-facts'
import { citeByName, CODE, scan } from '../../core/src/docs/facts/shared'

const ENGINES: [RegExp, string, string][] = [
  [/\bUseNpgsql\b|\bnew\s+Pool\(|require\(['"]pg['"]\)|from\s+['"]pg['"]|postgres(?:ql)?:\/\/|jdbc:postgresql|psycopg|sql\.Open\(\s*"postgres"|provider\s*=\s*"postgresql"/, 'postgres', 'PostgreSQL'],
  [/\bUseSqlServer\b|jdbc:sqlserver|mssql\+|provider\s*=\s*"sqlserver"/, 'sqlserver', 'SQL Server'],
  [/\bUseMySql\b|\bUseMySQL\b|jdbc:mysql|mysql2?['"]|provider\s*=\s*"mysql"/, 'mysql', 'MySQL'],
  [/\bUseSqlite\b|sqlite3|provider\s*=\s*"sqlite"/, 'sqlite', 'SQLite'],
  [/\bUseOracle\b|jdbc:oracle/, 'oracle', 'Oracle'],
  [/\bmongoose\.connect\(|MongoClient|mongodb(?:\+srv)?:\/\/|provider\s*=\s*"mongodb"/, 'mongodb', 'MongoDB'],
  [/\bAddStackExchangeRedisCache\b|ConnectionMultiplexer\.Connect|\bnew\s+Redis\(|createClient\(\s*\{\s*url:\s*['"]redis|redis\.Redis\(/, 'redis', 'Redis']
]

/** Os bancos que o código usa, pelo driver ou pelo provedor (`UseNpgsql`, `provider = "postgresql"`, `pg`, `psycopg`). */
export const databaseSource: FactSource = {
  id: 'database',
  kinds: ['database'],
  matches: (file) => CODE.test(file) || /\.prisma$/i.test(file),
  facts(file, text) {
    return ENGINES.flatMap(([re, name, label]) => scan(file, text, 'database', [{ re: new RegExp(re.source, 'g'), name: () => name, detail: () => label }]).slice(0, 1))
  },
  citation: (f) => citeByName('database', f.name)
}
