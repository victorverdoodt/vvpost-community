import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { resolveConnector } from '../connectors/resolve'
import type { LoadedWorkspace } from '../connectors/workspace'
import type { FlowCatalog } from '../types'
import { flowConnectors } from './architecture'
import { connectorDatabases } from './build'
import { codeContainers, c4Components, withInfra, c4Containers, dockerfileImages, importsOf, parseCompose, type C4CodeInput, type ComponentArea, type ComposeService } from './c4-levels'
import { catalogEndpoints, ownConnectors, readCodeHttp } from './code-http'
import { readCodeMap, repoRoot } from './codemap'
import { workspaceFacts } from './facts/docs'
import { infraResources, type InfraResource } from './facts/infra'
import { docText } from './output-text'

/** O nível pedido no {{> c4 ...}}: contexto (o padrão), contêineres ou componentes de uma pasta. */
export type C4Level = { level: 'context' } | { level: 'containers' } | { level: 'components'; folder: string }

const CONTEXT = /^(contexto|context|sistema|system)$/i
const CONTAINERS = /^(cont[eê]ineres|cont[eê]iner|containers?)$/i
const COMPONENTS = /^(componentes?|components?)$/i

/** O nível do argumento do {{> c4}}, ou null quando não é um nível conhecido. */
export function parseC4Level(arg: string): C4Level | null {
  const [word = '', ...rest] = arg.trim().split(/\s+/)
  if (!word || CONTEXT.test(word)) return rest.length ? null : { level: 'context' }
  if (CONTAINERS.test(word)) return rest.length ? null : { level: 'containers' }
  if (COMPONENTS.test(word) && rest.length === 1) return { level: 'components', folder: rest[0]! }
  return null
}

const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml']
const SKIP = new Set(['bin', 'obj', 'node_modules', 'dist', 'build', 'out', 'gen', 'generated', '__pycache__', 'coverage', 'vendor', 'target', 'test', 'tests', 'e2e'])
const MAX_AREA_BYTES = 2 * 1024 * 1024

/** Os Dockerfiles do repositório (até 4 pastas de fundo, sem o workspace) com as imagens de cada um. */
async function dockerfiles(root: string, skip: string): Promise<{ dir: string; images: string[] }[]> {
  const out: { dir: string; images: string[] }[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    const entries = (await readdir(dir, { withFileTypes: true }).catch(() => [])).sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      const p = join(dir, e.name)
      if (e.isFile() && e.name === 'Dockerfile') {
        out.push({ dir: relative(root, dir).split(sep).join('/'), images: dockerfileImages(await readFile(p, 'utf8').catch(() => '')) })
      } else if (e.isDirectory() && depth < 4 && !e.name.startsWith('.') && !SKIP.has(e.name) && resolve(p) !== skip) await walk(p, depth + 1)
    }
  }
  await walk(root, 0)
  return out
}

async function composeServices(root: string): Promise<ComposeService[]> {
  for (const f of COMPOSE_FILES) {
    const text = await readFile(join(root, f), 'utf8').catch(() => null)
    if (text !== null) return parseCompose(text)
  }
  return []
}

/** Os recursos da infraestrutura como código, relidos dos arquivos que têm fato `infra` (com as referências e o CodeUri). */
async function infraOf(root: string, facts: readonly { kind: string; file: string }[]): Promise<(InfraResource & { file: string })[]> {
  const files = [...new Set(facts.filter((f) => f.kind === 'infra').map((f) => f.file))].sort()
  const out: (InfraResource & { file: string })[] = []
  for (const file of files) for (const r of infraResources(file, await readFile(join(root, file), 'utf8').catch(() => ''))) out.push({ ...r, file })
  return out
}

/** O que os diagramas dos níveis 2 e 3 leem do workspace e do código do repositório. */
async function codeInput(ws: LoadedWorkspace, flows: FlowCatalog, projectName: string): Promise<C4CodeInput & { root: string }> {
  const root = repoRoot(ws.root ?? ws.dir)
  const inside = resolve(root) === resolve(ws.dir)
  const [compose, docker, http, facts, databases] = await Promise.all([
    composeServices(root),
    dockerfiles(root, resolve(ws.dir)),
    inside ? Promise.resolve({ routes: [], calls: [], files: 0 }) : readCodeHttp(root, [ws.dir]),
    workspaceFacts(ws).catch(() => ({ facts: [] })),
    connectorDatabases(ws)
  ])
  const own = [...ws.connectors.values()].filter((c) => !ws.shared?.has(c.id))
  const catalog = catalogEndpoints(new Map(own.map((c) => [c.id, c])), (id) => resolveConnector(id, ws.connectors), (id) => ws.connectorFiles.get(id))
  return {
    root,
    projectName,
    containers: withInfra(codeContainers({ compose, dockerfiles: docker, projectName }), await infraOf(root, facts.facts)),
    routes: http.routes,
    calls: http.calls,
    facts: facts.facts.filter((f) => ['database', 'table', 'queue', 'job', 'integration'].includes(f.kind)),
    catalog,
    connectors: own.map((c) => {
      let baseUrl: string | undefined
      try {
        baseUrl = resolveConnector(c.id, ws.connectors).baseUrl
      } catch {
        // Herança quebrada: o validate acusa; aqui o conector fica sem URL base.
      }
      return { id: c.id, name: c.name, ...(c.description && { description: c.description }), ...(c.extends && { extends: c.extends }), ...(baseUrl && { baseUrl }) }
    }),
    own: ownConnectors(http, catalog),
    databases,
    flows: flows.flows.map(({ flow }) => ({ name: flow.name, connectors: [...flowConnectors(flow)] }))
  }
}

/** As áreas da pasta com os imports dos arquivos de cada uma. */
async function componentAreas(root: string, folder: string): Promise<ComponentArea[]> {
  const areas = await readCodeMap(root, folder)
  return Promise.all(
    areas.map(async (a) => {
      const imports: string[][] = []
      let bytes = 0
      for (const f of a.files) {
        const path = join(root, folder, a.area, f)
        const size = await stat(path).then((s) => s.size).catch(() => Infinity)
        if (bytes + size > MAX_AREA_BYTES) continue
        bytes += size
        imports.push(...importsOf(await readFile(path, 'utf8').catch(() => '')))
      }
      return { ...a, imports }
    })
  )
}

/** O Mermaid do nível 2 ou 3 do C4, montado do código do repositório e do catálogo. */
export async function c4LevelDiagram(ws: LoadedWorkspace, flows: FlowCatalog, level: Exclude<C4Level, { level: 'context' }>, projectName: string, lang?: string): Promise<string> {
  const input = await codeInput(ws, flows, projectName)
  const T = docText(lang)
  if (level.level === 'containers') return c4Containers(input, T)
  return c4Components({ ...input, folder: level.folder, areas: await componentAreas(input.root, level.folder) }, T)
}
