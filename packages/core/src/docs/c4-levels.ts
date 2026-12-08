// Sem node:*: o modelo e o desenho dos níveis 2 e 3 do C4 saem de dados já lidos (c4-code.ts lê o repositório).
import type { BackendFact } from './backend-facts'
import { same, type CodeRoute } from './code-http'
import { label } from './diagrams'
import { infraRole, type InfraResource } from './facts/infra'
import { integrationsModel } from './facts/integrations'
import { docText, type DocText } from './output-text'

/**
 * Os níveis 2 (contêineres) e 3 (componentes) do C4, montados do código como o {{> c4}} de contexto é montado do
 * catálogo: nada é escrito à mão, então o diagrama não envelhece.
 *
 *   {{> c4 containers}}          o que roda e o que guarda dados: os serviços do compose e os Dockerfiles do
 *                                 repositório (sem eles, o projeto como um contêiner só), os bancos e as filas que o
 *                                 código usa, as APIs de fora que cada um chama e a API do catálogo que cada um expõe
 *   {{> c4 components <pasta>}}  cada área da pasta (a mesma do {{> codemap}}) como um componente, com as rotas, as
 *                                 tabelas, as filas, as chamadas para fora e quem usa quem (import/using de outra área)
 */

export type ContainerKind = 'app' | 'database' | 'queue'

/** Um serviço do compose ou uma pasta com Dockerfile. */
export interface CodeContainer {
  name: string
  kind: ContainerKind
  tech?: string
  /** A pasta do código (relativa à raiz, '' é a raiz); sem ela, a imagem pronta do compose. */
  dir?: string
  /** O motor do banco ou da fila, pela imagem (postgres, rabbitmq), ou `infra:<recurso>` para o da infraestrutura. */
  engine?: string
  dependsOn: string[]
  /** A porta da API (API Gateway, API Management): a seta vai dela para a função que ela chama. */
  gateway?: true
}

export interface ComposeService {
  name: string
  image?: string
  build?: string
  dependsOn: string[]
}

/**
 * Os serviços de um compose (docker-compose.yml, compose.yaml), lidos pela indentação: `image`, `build` (texto ou
 * `context`) e `depends_on` (lista ou mapa). O resto do arquivo não interessa ao diagrama.
 */
export function parseCompose(text: string): ComposeService[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const indent = (l: string) => l.length - l.trimStart().length
  const meaningful = (l: string) => l.trim() !== '' && !l.trimStart().startsWith('#')
  const value = (s: string) => s.replace(/\s+#.*$/, '').trim().replace(/^(['"])(.*)\1$/, '$2')
  const start = lines.findIndex((l) => /^services\s*:\s*$/.test(l))
  if (start < 0) return []
  const out: ComposeService[] = []
  let serviceIndent = -1
  let current: ComposeService | undefined
  let keyIndent = -1
  let section: 'build' | 'depends' | '' = ''
  let sectionIndent = -1
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]!
    if (!meaningful(l)) continue
    const n = indent(l)
    if (n === 0) break
    const t = l.trim()
    if (serviceIndent < 0) serviceIndent = n
    if (n === serviceIndent) {
      const m = /^([\w.-]+)\s*:\s*$/.exec(t)
      current = m ? { name: m[1]!, dependsOn: [] } : undefined
      if (current) out.push(current)
      keyIndent = -1
      section = ''
      continue
    }
    if (!current || n < serviceIndent) continue
    if (keyIndent < 0) keyIndent = n
    if (n === keyIndent) {
      section = ''
      const m = /^([\w-]+)\s*:\s*(.*)$/.exec(t)
      if (!m) continue
      const v = value(m[2]!)
      if (m[1] === 'image' && v) current.image = v
      else if (m[1] === 'build') {
        if (v) current.build = v
        else section = 'build'
      } else if (m[1] === 'depends_on') {
        const inline = /^\[(.*)\]$/.exec(v)
        if (inline) current.dependsOn.push(...inline[1]!.split(',').map(value).filter(Boolean))
        else section = 'depends'
      }
      sectionIndent = -1
      continue
    }
    if (n > keyIndent && section) {
      if (sectionIndent < 0) sectionIndent = n
      if (n !== sectionIndent) continue
      if (section === 'build') {
        const m = /^context\s*:\s*(.+)$/.exec(t)
        if (m) current.build = value(m[1]!)
      } else {
        const item = /^-\s*(.+)$/.exec(t)
        const key = /^([\w.-]+)\s*:/.exec(t)
        const name = item ? value(item[1]!) : key?.[1]
        if (name) current.dependsOn.push(name)
      }
    }
  }
  return out
}

const DATABASES: [RegExp, string, string][] = [
  [/postgres|postgis|timescale/i, 'postgres', 'PostgreSQL'],
  [/mysql|mariadb/i, 'mysql', 'MySQL'],
  [/mssql|sql-?server|azure-sql-edge/i, 'sqlserver', 'SQL Server'],
  [/oracle|gvenzl\/oracle/i, 'oracle', 'Oracle'],
  [/mongo/i, 'mongodb', 'MongoDB'],
  [/redis|valkey|keydb/i, 'redis', 'Redis'],
  [/elasticsearch|opensearch/i, 'search', 'Elasticsearch'],
  [/cassandra|scylla/i, 'cassandra', 'Cassandra'],
  [/clickhouse/i, 'clickhouse', 'ClickHouse']
]
const QUEUES: [RegExp, string, string][] = [
  [/rabbitmq/i, 'rabbitmq', 'RabbitMQ'],
  [/kafka|redpanda/i, 'kafka', 'Kafka'],
  [/nats/i, 'nats', 'NATS'],
  [/activemq|artemis/i, 'activemq', 'ActiveMQ'],
  [/pulsar/i, 'pulsar', 'Pulsar']
]
const TECHS: [RegExp, string][] = [
  [/dotnet|aspnet/i, '.NET'],
  [/(^|\/)(node|bun)(:|$)|deno/i, 'Node.js'],
  [/python|uvicorn|gunicorn/i, 'Python'],
  [/golang|(^|\/)go(:|$)/i, 'Go'],
  [/temurin|openjdk|maven|gradle|corretto|java/i, 'Java'],
  [/ruby|rails/i, 'Ruby'],
  [/php/i, 'PHP'],
  [/rust/i, 'Rust'],
  [/nginx|httpd|caddy/i, 'Nginx']
]

/** O motor de banco ou de fila de uma imagem (postgres:16 → PostgreSQL), ou null para uma aplicação. */
export function storeOfImage(image: string): { kind: 'database' | 'queue'; engine: string; tech: string } | null {
  const name = image.split('@')[0]!
  for (const [re, engine, tech] of DATABASES) if (re.test(name)) return { kind: 'database', engine, tech }
  for (const [re, engine, tech] of QUEUES) if (re.test(name)) return { kind: 'queue', engine, tech }
  return null
}

/** A tecnologia pelas imagens do Dockerfile (a linguagem do estágio de build ganha do servidor estático do final). */
export function techOfImages(images: readonly string[]): string | undefined {
  const found = images.map((i) => TECHS.find(([re]) => re.test(i))?.[1]).filter((t): t is string => !!t)
  return found.find((t) => t !== 'Nginx') ?? found[0]
}

/** As imagens dos FROM de um Dockerfile (sem os estágios que reusam outro estágio pelo nome). */
export function dockerfileImages(text: string): string[] {
  const stages = new Set<string>()
  const out: string[] = []
  for (const m of text.matchAll(/^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/gim)) {
    if (!stages.has(m[1]!.toLowerCase())) out.push(m[1]!)
    if (m[2]) stages.add(m[2].toLowerCase())
  }
  return out
}

/** Os contêineres do compose e dos Dockerfiles; o Dockerfile que o compose já constrói não se repete. */
export function codeContainers(input: {
  compose: ComposeService[]
  /** A pasta (relativa à raiz) e as imagens de cada Dockerfile. */
  dockerfiles: { dir: string; images: string[] }[]
  projectName: string
  /** O que o compose constrói, normalizado para relativo à raiz. */
  composeDir?: string
}): CodeContainer[] {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/^\.\/?/, '').replace(/\/$/, '')
  const base = input.composeDir ? norm(input.composeDir) : ''
  const join = (p: string) => norm([base, norm(p)].filter(Boolean).join('/'))
  const out: CodeContainer[] = []
  const built = new Set<string>()
  for (const s of input.compose) {
    const store = s.image ? storeOfImage(s.image) : null
    if (store && s.build === undefined) {
      out.push({ name: s.name, kind: store.kind, tech: store.tech, engine: store.engine, dependsOn: s.dependsOn })
      continue
    }
    const dir = s.build !== undefined ? join(s.build) : undefined
    if (dir !== undefined) built.add(dir)
    const images = input.dockerfiles.find((d) => d.dir === dir)?.images ?? (s.image ? [s.image] : [])
    const tech = techOfImages(images)
    out.push({ name: s.name, kind: 'app', ...(tech && { tech }), ...(dir !== undefined && { dir }), dependsOn: s.dependsOn })
  }
  for (const d of input.dockerfiles) {
    if (built.has(d.dir)) continue
    const tech = techOfImages(d.images)
    out.push({ name: d.dir ? d.dir.split('/').pop()! : input.projectName, kind: 'app', ...(tech && { tech }), dir: d.dir, dependsOn: [] })
  }
  if (!out.some((c) => c.kind === 'app')) out.unshift({ name: input.projectName, kind: 'app', dir: '', dependsOn: [] })
  return out
}

/**
 * Os recursos da infraestrutura como código (Terraform, CloudFormation, SAM) como contêineres: o que roda código, a
 * porta da API, os bancos, o armazenamento e as filas, com as referências entre eles. A função do SAM fica com a pasta
 * do CodeUri. O contêiner do código sem pasta própria na infraestrutura (o projeto inteiro, ou o único Dockerfile)
 * é o mesmo que a única aplicação da infraestrutura sem pasta: os dois viram um só.
 */
export function withInfra(code: CodeContainer[], infra: (InfraResource & { file: string })[]): CodeContainer[] {
  const roles = infra.map((r) => ({ r, role: infraRole(r.type, r.image) })).filter((x): x is { r: InfraResource & { file: string }; role: NonNullable<ReturnType<typeof infraRole>> } => !!x.role)
  if (!roles.length) return code
  // O nome no diagrama: o id lógico, o nome do recurso no Terraform (o que vem depois do tipo) ou o do objeto do
  // Kubernetes (o que vem depois de `Deployment/`).
  const shown = new Map(roles.map(({ r }) => [r.name, r.name.includes('/') ? r.name.slice(r.name.lastIndexOf('/') + 1) : r.name.includes('.') ? r.name.slice(r.name.indexOf('.') + 1) : r.name]))
  const repeated = new Set([...shown.values()].filter((n, i, all) => all.indexOf(n) !== i))
  for (const [k, v] of shown) if (repeated.has(v)) shown.set(k, k)
  const byName = new Map(infra.map((r) => [r.name, r]))
  const through = (ref: string, depth: number): string[] =>
    shown.has(ref) ? [shown.get(ref)!] : depth > 0 ? (byName.get(ref)?.refs ?? []).flatMap((x) => through(x, depth - 1)) : []
  const out: CodeContainer[] = []
  for (const { r, role } of roles) {
    // A referência a um recurso que o diagrama não desenha (o Service do Kubernetes, o alvo de um HPA) passa por ele.
    const dependsOn = [...new Set(r.refs.flatMap((x) => through(x, 2)))].filter((n) => n !== shown.get(r.name))
    const name = shown.get(r.name)!
    if (role.role === 'app' || role.role === 'api') {
      const folder = r.file.includes('/') ? r.file.slice(0, r.file.lastIndexOf('/')) : ''
      const dir = r.codeUri ? [folder, r.codeUri.replace(/^\.\/?/, '').replace(/\/$/, '')].filter(Boolean).join('/') : undefined
      out.push({ name, kind: 'app', tech: role.tech, ...(dir !== undefined && { dir }), dependsOn, ...(role.role === 'api' && { gateway: true as const }) })
    } else {
      out.push({ name, kind: role.role === 'queue' ? 'queue' : 'database', tech: role.tech, engine: `infra:${r.name}`, dependsOn })
    }
  }
  const infraApps = out.filter((c) => c.kind === 'app' && !c.gateway)
  const loose = infraApps.filter((c) => c.dir === undefined)
  const codeApps = code.filter((c) => c.kind === 'app')
  const rest = code.filter((c) => c.kind !== 'app')
  // Uma aplicação do código e uma da infraestrutura sem pasta: são a mesma coisa (o código e onde ele roda).
  if (codeApps.length === 1 && loose.length === 1 && infraApps.length === 1) {
    const [c] = codeApps as [CodeContainer]
    const [i] = loose as [CodeContainer]
    i.dir = c.dir ?? ''
    i.tech = [c.tech, i.tech].filter(Boolean).join(' · ')
    i.dependsOn = [...new Set([...i.dependsOn, ...c.dependsOn])]
    return [...out, ...rest]
  }
  // O contêiner de reserva (o projeto, sem compose nem Dockerfile) sai quando a infraestrutura diz o que roda.
  const fallback = (c: CodeContainer) => c.dir === '' && !c.tech && !c.dependsOn.length
  return [...out, ...code.filter((c) => !(infraApps.length && c.kind === 'app' && fallback(c)))]
}

/** O contêiner de um arquivo do código: o de pasta mais longa que o contém (com um só, ele). */
export function ownerOf(file: string, apps: readonly CodeContainer[]): CodeContainer | undefined {
  const withDir = apps.filter((a) => a.dir !== undefined && (a.dir === '' || file === a.dir || file.startsWith(`${a.dir}/`)))
  return withDir.sort((a, b) => b.dir!.length - a.dir!.length)[0] ?? (apps.length === 1 ? apps[0] : undefined)
}

export interface C4CodeInput {
  projectName: string
  containers: CodeContainer[]
  routes: CodeRoute[]
  calls: CodeRoute[]
  /** Os fatos do código: database, table, queue, job e integration. */
  facts: BackendFact[]
  /** Os endpoints do catálogo com os caminhos que o código escreve (catalogEndpoints). */
  catalog: { connectorId: string; method: string; paths: string[] }[]
  connectors: { id: string; name: string; description?: string; extends?: string; baseUrl?: string }[]
  /** Os conectores que são a API deste código (ownConnectors); os da mesma família ou da mesma URL base também são. */
  own: ReadonlySet<string>
  /** Os conectores de banco (baseUrl postgres://...), com as tabelas do schema guardado. */
  databases: { id: string; name: string; engine: string; tables?: number }[]
  /** Os fluxos e os conectores que chamam, para o rótulo da relação com a API que o código não chama. */
  flows: { name: string; connectors: string[] }[]
}

const MAX_EXTERNAL = 16
const MAX_QUEUES = 8
const MAX_COMPONENTS = 40
const brief = (text: string, max = 70) => (text.length > max ? `${text.slice(0, max - 3)}...` : text)
const list = (names: string[], max = 3) => (names.length > max ? `${names.slice(0, max).join(', ')} +${names.length - max}` : names.join(', '))

interface Store {
  alias: string
  kind: 'database' | 'queue'
  name: string
  tech: string
  tables?: number
}

/** Os bancos e as filas: do compose, dos conectores de banco e dos fatos do código; um por motor. */
function stores(input: C4CodeInput, T: DocText) {
  const byEngine = new Map<string, Store & { owners: Set<CodeContainer> }>()
  const apps = input.containers.filter((c) => c.kind === 'app')
  const add = (kind: 'database' | 'queue', engine: string, name: string | undefined, tech: string, owner?: CodeContainer) => {
    let s = byEngine.get(engine)
    if (!s) {
      s = { alias: `${kind === 'database' ? 'd' : 'q'}${byEngine.size}`, kind, name: name ?? tech, tech, owners: new Set() }
      byEngine.set(engine, s)
    } else if (name && s.name === s.tech) s.name = name
    if (owner) s.owners.add(owner)
    return s
  }
  for (const c of input.containers.filter((x) => x.kind !== 'app')) {
    const s = add(c.kind as 'database' | 'queue', c.engine ?? c.name, c.name, c.tech ?? c.name)
    for (const a of apps) if (a.dependsOn.includes(c.name) || c.dependsOn.includes(a.name)) s.owners.add(a)
  }
  for (const f of input.facts.filter((x) => x.kind === 'database')) add('database', f.name, undefined, f.detail ?? f.name, ownerOf(f.file, apps))
  for (const d of input.databases) {
    const s = add('database', d.engine, d.name, d.engine)
    if (d.tables) s.tables = d.tables
    if (!s.owners.size && apps.length === 1) s.owners.add(apps[0]!)
  }
  // As tabelas do código: com um banco relacional só, são dele.
  const relational = [...byEngine.entries()].filter(([e, s]) => s.kind === 'database' && !['redis', 'search'].includes(e))
  const tables = input.facts.filter((f) => f.kind === 'table').length
  if (relational.length === 1 && tables && !relational[0]![1].tables) relational[0]![1].tables = tables
  // Filas: com um broker no compose, as filas do código são dele; sem broker, uma fila por nome.
  const queues = input.facts.filter((f) => f.kind === 'queue')
  const broker = [...byEngine.values()].find((s) => s.kind === 'queue')
  const named: (Store & { owners: Set<CodeContainer> })[] = []
  for (const q of queues) {
    const owner = ownerOf(q.file, apps)
    if (broker) {
      if (owner) broker.owners.add(owner)
      continue
    }
    if (named.some((n) => n.name === q.name)) continue
    named.push({ alias: `q${byEngine.size + named.length}`, kind: 'queue', name: q.name, tech: q.detail ? brief(q.detail, 40) : T('fila'), owners: new Set(owner ? [owner] : []) })
  }
  return [...byEngine.values(), ...named.slice(0, MAX_QUEUES)]
}

/** O conector do topo da família (o conector-base de quem herda, subindo a cadeia). */
function rootOf(id: string, byId: ReadonlyMap<string, { extends?: string }>): string {
  const seen = new Set<string>()
  let current = id
  while (!seen.has(current)) {
    seen.add(current)
    const up = byId.get(current)?.extends
    if (!up || !byId.has(up)) break
    current = up
  }
  return current
}

/**
 * Os conectores que descrevem a API do próprio código: os que têm rota no código (ownConnectors) e os da mesma família
 * ou com a mesma URL base deles (a API dividida em um conector por área, em que nem toda rota casa pelo caminho).
 */
export function ownApi(input: Pick<C4CodeInput, 'connectors' | 'own'>): Set<string> {
  const byId = new Map(input.connectors.map((c) => [c.id, c]))
  const roots = new Set([...input.own].map((id) => rootOf(id, byId)))
  const bases = new Set([...input.own].map((id) => byId.get(id)?.baseUrl).filter((b): b is string => !!b))
  return new Set(input.connectors.filter((c) => input.own.has(c.id) || roots.has(rootOf(c.id, byId)) || (c.baseUrl && bases.has(c.baseUrl))).map((c) => c.id))
}

/** Nível 2: os contêineres do sistema, os bancos e as filas, e as APIs de fora que cada contêiner chama. */
export function c4Containers(input: C4CodeInput, T: DocText = docText()): string {
  const lines = ['C4Container', `  title ${label(T('Contêineres de {name}', { name: input.projectName }))}`]
  const apps = input.containers.filter((c) => c.kind === 'app')
  const alias = new Map(apps.map((a, i) => [a, `k${i}`]))
  const names = new Map(input.connectors.map((c) => [c.id, c]))
  const dbIds = new Set(input.databases.map((d) => d.id))
  const own = ownApi(input)
  const all = stores(input, T)
  lines.push(`  System_Boundary(sistema, "${label(input.projectName)}") {`)
  for (const a of apps) {
    const routes = input.routes.filter((r) => ownerOf(r.file, apps) === a)
    // A API que o contêiner expõe, pela família: "Loja" em vez dos 16 conectores de área dela.
    const matched = [...input.own].filter((id) => input.catalog.some((e) => e.connectorId === id && routes.some((r) => same(r, e))))
    const exposes = [...new Set(matched.map((id) => rootOf(id, names)))]
    const jobs = input.facts.filter((f) => f.kind === 'job' && ownerOf(f.file, apps) === a).length
    const parts = [
      exposes.length ? T('Expõe {api}', { api: list(exposes.map((id) => names.get(id)?.name ?? id)) }) : '',
      routes.length ? T('{n} rota(s)', { n: routes.length }) : '',
      jobs ? T('{n} tarefa(s) em segundo plano', { n: jobs }) : ''
    ].filter(Boolean)
    lines.push(`    Container(${alias.get(a)}, "${label(a.name)}", "${label(a.tech ?? '')}", "${label(parts.join('; '))}")`)
  }
  for (const s of all) {
    const fn = s.kind === 'database' ? 'ContainerDb' : 'ContainerQueue'
    lines.push(`    ${fn}(${s.alias}, "${label(s.name)}", "${label(s.tech)}", "${label(s.tables ? T('{n} tabela(s)', { n: s.tables }) : '')}")`)
  }
  lines.push('  }')
  // As APIs de fora: as que o código chama, de quem chama; as outras do catálogo, do contêiner único.
  const external = input.connectors.filter((c) => !own.has(c.id) && !dbIds.has(c.id) && input.catalog.some((e) => e.connectorId === c.id))
  const rels: string[] = []
  const drawn: typeof external = []
  for (const c of external) {
    const callers = new Set(input.calls.filter((call) => input.catalog.some((e) => e.connectorId === c.id && same(call, e))).map((call) => ownerOf(call.file, apps)).filter((a): a is CodeContainer => !!a))
    if (!callers.size && apps.length === 1) callers.add(apps[0]!)
    if (!callers.size || drawn.length >= MAX_EXTERNAL) continue
    drawn.push(c)
    const by = input.flows.filter((f) => f.connectors.includes(c.id)).map((f) => f.name)
    for (const a of callers) rels.push(`  Rel(${alias.get(a)}, x${drawn.length - 1}, "${label(by.length ? brief(by.join(', '), 60) : T('Chama'))}", "HTTPS")`)
  }
  drawn.forEach((c, i) => lines.push(`  System_Ext(x${i}, "${label(c.name)}", "${label(c.description ? brief(c.description) : '')}")`))
  // As integrações do código (cliente tipado, SDK) que nenhum conector desenhado descreve: S3, SMTP, push, IA.
  const shown = new Set(drawn.map((c) => c.id))
  const integrations = integrationsModel(input.facts, input.connectors).filter((i) => !i.connector || !shown.has(i.connector))
  const sdk = new Set(['HttpClient', 'Refit', 'Feign', 'axios', 'httpx'])
  integrations.slice(0, Math.max(0, MAX_EXTERNAL - drawn.length)).forEach((i, n) => {
    const caller = ownerOf(i.file, apps)
    if (!caller) return
    lines.push(`  System_Ext(i${n}, "${label(sdk.has(i.tech) ? i.name : i.tech)}", "${label(brief(i.bases.join(', ')))}")`)
    rels.push(`  Rel(${alias.get(caller)}, i${n}, "${label(T('Usa'))}", "${label(sdk.has(i.tech) ? i.tech : i.name)}")`)
  })
  for (const a of apps) {
    for (const d of a.dependsOn) {
      const other = apps.find((x) => x.name === d)
      if (!other) continue
      // A função que cita a porta da API é chamada por ela; a porta que cita a função, também.
      if (other.gateway && !a.gateway) rels.push(`  Rel(${alias.get(other)}, ${alias.get(a)}, "${label(T('Encaminha'))}", "HTTPS")`)
      else if (a.gateway) rels.push(`  Rel(${alias.get(a)}, ${alias.get(other)}, "${label(T('Encaminha'))}", "HTTPS")`)
      else rels.push(`  Rel(${alias.get(a)}, ${alias.get(other)}, "${label(T('Usa'))}")`)
    }
  }
  for (const s of all) {
    for (const a of s.owners) rels.push(`  Rel(${alias.get(a)}, ${s.alias}, "${label(s.kind === 'database' ? T('Lê e grava') : T('Enfileira e consome'))}")`)
  }
  return [...lines, ...rels].join('\n')
}

/** Uma área da pasta dos componentes, com o texto dos arquivos dela (para os imports). */
export interface ComponentArea {
  area: string
  files: string[]
  /** Os nomes que os arquivos da área importam (o caminho do import ou o namespace do using), em pedaços. */
  imports: string[][]
}

/** Os pedaços de cada import/using/require do texto: `../Contas/x` → [.., Contas, x]; `Unevie.Features.Contas` → [Unevie, Features, Contas]. */
export function importsOf(text: string): string[][] {
  const out: string[][] = []
  const re = /^\s*using\s+(?:static\s+)?([\w.]+)\s*;|\bfrom\s+['"]([^'"]+)['"]|\brequire\(\s*['"]([^'"]+)['"]\s*\)|^\s*import\s+['"]([^'"]+)['"]|^\s*import\s+(?:static\s+)?([\w.]+)(?:\.\*)?\s*;|^\s*from\s+([\w.]+)\s+import\b|^\s*import\s+([\w.]+)\s*$/gm
  for (const m of text.matchAll(re)) {
    const spec = m.slice(1).find(Boolean)
    if (spec) out.push(spec.split(/[/.]/).filter(Boolean))
  }
  return out
}

/** Nível 3: as áreas de uma pasta como componentes do contêiner que a contém. */
export function c4Components(input: C4CodeInput & { folder: string; areas: ComponentArea[] }, T: DocText = docText()): string {
  const apps = input.containers.filter((c) => c.kind === 'app')
  const folder = input.folder.replace(/\\/g, '/').replace(/^\.\/?/, '').replace(/\/$/, '')
  const container = ownerOf(`${folder}/x`, apps)
  const name = container?.name ?? input.projectName
  const lines = ['C4Component', `  title ${label(T('Componentes de {name} ({folder})', { name, folder }))}`]
  const shown = input.areas.slice(0, MAX_COMPONENTS)
  const alias = new Map(shown.map((a, i) => [a.area, `a${i}`]))
  const inArea = (file: string, area: string) => file.startsWith(`${folder}/${area}/`)
  const all = stores(input, T)
  const dbs = all.filter((s) => s.kind === 'database')
  const usedStores = new Map<Store, Set<string>>()
  const external = new Map<string, Set<string>>()
  const rels: string[] = []
  const own = ownApi(input)
  // A área que quase todas usam (contas, permissões) é transversal: diz isso na descrição em vez de uma seta de cada.
  const users = new Map<string, Set<string>>()
  for (const a of shown) {
    for (const parts of a.imports) {
      for (const other of shown) if (other.area !== a.area && parts.includes(other.area)) users.set(other.area, new Set([...(users.get(other.area) ?? []), a.area]))
    }
  }
  const transversal = new Set(shown.length >= 6 ? [...users.entries()].filter(([, u]) => u.size * 3 >= (shown.length - 1) * 2).map(([a]) => a) : [])
  lines.push(`  Container_Boundary(c, "${label(name)}") {`)
  for (const a of shown) {
    const routes = input.routes.filter((r) => inArea(r.file, a.area)).length
    const facts = input.facts.filter((f) => inArea(f.file, a.area))
    const tables = [...new Set(facts.filter((f) => f.kind === 'table').map((f) => f.name))]
    const jobs = facts.filter((f) => f.kind === 'job').length
    const parts = [
      T('{n} arquivo(s)', { n: a.files.length }),
      routes ? T('{n} rota(s)', { n: routes }) : '',
      tables.length ? T('tabelas: {names}', { names: list(tables) }) : '',
      jobs ? T('{n} tarefa(s) em segundo plano', { n: jobs }) : '',
      transversal.has(a.area) ? T('usada por {n} áreas', { n: users.get(a.area)!.size }) : ''
    ].filter(Boolean)
    lines.push(`    Component(${alias.get(a.area)}, "${label(a.area)}", "${label(container?.tech ?? '')}", "${label(parts.join('; '))}")`)
    const db = dbs.length === 1 ? dbs[0] : dbs.find((d) => facts.some((f) => f.kind === 'database' && d.tech === f.detail))
    if (db && (tables.length || facts.some((f) => f.kind === 'database'))) usedStores.set(db, new Set([...(usedStores.get(db) ?? []), a.area]))
    for (const q of facts.filter((f) => f.kind === 'queue')) {
      const s = all.find((x) => x.kind === 'queue' && (x.name === q.name || all.filter((y) => y.kind === 'queue').length === 1))
      if (s) usedStores.set(s, new Set([...(usedStores.get(s) ?? []), a.area]))
    }
    for (const call of input.calls.filter((c) => inArea(c.file, a.area))) {
      const e = input.catalog.find((x) => !own.has(x.connectorId) && same(call, x))
      if (e) external.set(e.connectorId, new Set([...(external.get(e.connectorId) ?? []), a.area]))
    }
    const uses = new Set<string>()
    for (const parts of a.imports) {
      for (const other of shown) if (other.area !== a.area && !transversal.has(other.area) && parts.includes(other.area)) uses.add(other.area)
    }
    for (const u of [...uses].sort()) rels.push(`  Rel(${alias.get(a.area)}, ${alias.get(u)}, "${label(T('Usa'))}")`)
  }
  if (input.areas.length > shown.length) lines.push(`    Component(amais, "${label(T('+{n} áreas', { n: input.areas.length - shown.length }))}", "", "")`)
  lines.push('  }')
  for (const [s, areas] of usedStores) {
    const fn = s.kind === 'database' ? 'ContainerDb' : 'ContainerQueue'
    lines.push(`  ${fn}(${s.alias}, "${label(s.name)}", "${label(s.tech)}", "${label(s.tables ? T('{n} tabela(s)', { n: s.tables }) : '')}")`)
    for (const a of areas) rels.push(`  Rel(${alias.get(a)}, ${s.alias}, "${label(s.kind === 'database' ? T('Lê e grava') : T('Enfileira e consome'))}")`)
  }
  const names = new Map(input.connectors.map((c) => [c.id, c]))
  ;[...external.entries()].slice(0, MAX_EXTERNAL).forEach(([id, areas], i) => {
    lines.push(`  System_Ext(x${i}, "${label(names.get(id)?.name ?? id)}", "")`)
    for (const a of areas) rels.push(`  Rel(${alias.get(a)}, x${i}, "${label(T('Chama'))}", "HTTPS")`)
  })
  return [...lines, ...rels].join('\n')
}
