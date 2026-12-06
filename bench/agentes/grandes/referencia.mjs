// A referência de cada backend grande, contada pelo padrão do framework (não pelos extratores do VVPost): quantas
// rotas HTTP, operações gRPC/GraphQL e tabelas o código declara. É a régua da cobertura em cobertura.mjs.
import { execFileSync } from 'node:child_process'

const grep = (dir, re, globs) => {
  try {
    const out = execFileSync('git', ['grep', '-E', '-h', '-c', re, '--', ...globs], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 })
    return out.split('\n').filter(Boolean).reduce((n, l) => n + Number(l), 0)
  } catch {
    return 0
  }
}
const files = (dir, re, globs) => {
  try {
    return execFileSync('git', ['grep', '-E', '-l', re, '--', ...globs], { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean).length
  } catch {
    return 0
  }
}

const SPRING = '@(Get|Post|Put|Delete|Patch|Request)Mapping\\b'
const SPRING_ENTIDADE = '^@(Entity|Table)\\b'
export const REFERENCIA = {
  petclinic: (d) => ({ rotas: grep(d, SPRING, ['*.java']), tabelas: grep(d, SPRING_ENTIDADE, ['*.java']) }),
  microblog: (d) => ({ rotas: grep(d, '@[a-z_]+\\.(route|get|post|put|delete)\\(', ['*.py']), tabelas: grep(d, '^class \\w+\\((Updateable, )?(db\\.)?Model\\)', ['*.py']) }),
  gitea: (d) => ({ rotas: grep(d, '\\bm\\.(Get|Post|Put|Patch|Delete|Combo|Any)\\(', ['routers/*.go']), tabelas: grep(d, 'db\\.RegisterModel\\(', ['*.go']) }),
  saleor: (d) => ({ rotas: grep(d, '^\\s+\\w+ = (\\w+\\.)?(Field|BaseField|ConnectionField|FilterConnectionField|PermissionsField)\\(', ['saleor/graphql/*/schema.py']) + grep(d, '^\\s+\\w+ = \\w+\\.Field\\(', ['saleor/graphql/*/schema.py']) * 0, tabelas: grep(d, '^class \\w+\\(.*models\\.Model.*\\):', ['*.py']) }),
  discourse: (d) => ({ rotas: grep(d, '^\\s*(get|post|put|patch|delete|resources?)\\b', ['config/routes.rb']), tabelas: files(d, 'create_table', ['db/migrate/*.rb']) }),
  'realworld-nest': (d) => ({ rotas: grep(d, '@(Get|Post|Put|Delete|Patch)\\(', ['*.ts']), tabelas: grep(d, '^@Entity\\(', ['*.ts']) }),
  'modular-ddd': (d) => ({ rotas: grep(d, '\\[Http(Get|Post|Put|Delete|Patch)', ['*.cs']), tabelas: grep(d, '\\.ToTable\\(', ['*.cs']) }),
  medusa: (d) => ({ rotas: grep(d, '^export const (GET|POST|PUT|PATCH|DELETE)\\b', ['packages/medusa/src/api/*route.ts']), tabelas: grep(d, 'model\\.define\\(', ['packages/modules/*.ts']) }),
  'petclinic-micro': (d) => ({ rotas: grep(d, SPRING, ['*.java']), tabelas: grep(d, SPRING_ENTIDADE, ['*.java']) }),
  'online-boutique': (d) => ({ rotas: grep(d, '^\\s*rpc\\s', ['*.proto']) + grep(d, 'HandleFunc\\(', ['src/frontend/*.go']), tabelas: 0 }),
  eshop: (d) => ({ rotas: grep(d, '\\.Map(Get|Post|Put|Delete|Patch)\\(', ['*.cs']) + grep(d, '\\[Http(Get|Post|Put|Delete|Patch)', ['*.cs']), tabelas: grep(d, '\\.ToTable\\(', ['*.cs']) })
}
