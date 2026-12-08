import { readdir, readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { resolveConnector } from '../../connectors/resolve'
import type { LoadedWorkspace } from '../../connectors/workspace'
import { catalogEndpoints } from '../code-http'
import { codeRoot } from '../codemap'
import { parseTranslation } from '../languages'
import { backendCoverage, type BackendCoverage } from './coverage'
import { CITABLE_KINDS, workspaceAccess, workspaceFactSources, workspaceFacts } from './docs'
import { gitFiles, readBackendFacts } from './read'
import { factSources } from '../backend-facts'
import { suggestExtractors, type ExtractorSuggestion } from './plugin-extractors'

const MAX_PAGES = 2000
const MAX_PAGE_BYTES = 1024 * 1024

/** As páginas de docs/ (sem as traduções e sem docs/export), com o texto. */
export async function docsPages(dir: string): Promise<{ file: string; text: string }[]> {
  const files: string[] = []
  const walk = async (rel: string, depth: number) => {
    if (depth > 8 || files.length >= MAX_PAGES) return
    const entries = await readdir(join(dir, rel), { withFileTypes: true }).catch(() => [])
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const path = `${rel}/${e.name}`
      if (e.isDirectory()) {
        if (path !== 'docs/export' && !e.name.startsWith('.') && e.name !== 'node_modules') await walk(path, depth + 1)
      } else if (e.isFile() && /\.md$/i.test(e.name) && !parseTranslation(path) && files.length < MAX_PAGES) files.push(path)
    }
  }
  await walk('docs', 0)
  const pages: { file: string; text: string }[] = []
  for (const file of files) {
    const info = await stat(join(dir, file)).catch(() => null)
    if (!info || info.size > MAX_PAGE_BYTES) continue
    pages.push({ file, text: await readFile(join(dir, file), 'utf8').catch(() => '') })
  }
  return pages
}

export interface WorkspaceCoverage extends BackendCoverage {
  /** Padrão ou exclusão de `facts` no vvpost.docs.json que não deu para usar. */
  issues?: string[]
  pages: number
  /** Os extratores oficiais que servem para o repositório e não estão instalados (vvpost plugin install <id>). */
  suggestions?: ExtractorSuggestion[]
}

/**
 * A cobertura do backend de um workspace (facts/coverage.ts): os fatos do código do repositório (com os padrões e as
 * exclusões do projeto, e as rotas e chamadas HTTP), contra as páginas de docs/ e o catálogo. As dependências só de
 * desenvolvimento ficam de fora.
 */
export async function workspaceCoverage(
  ws: Pick<LoadedWorkspace, 'dir' | 'connectors' | 'connectorFiles'> & { root?: string },
  options: {
    limit?: number
    kinds?: readonly string[]
    /** Os catálogos dos projetos de referência (o front que chama a API de outro repositório): a chamada que casa com um endpoint deles está citada. */
    references?: readonly Pick<LoadedWorkspace, 'connectors' | 'connectorFiles'>[]
  } = {}
): Promise<WorkspaceCoverage> {
  const root = codeRoot(ws.dir, ws.root)
  const inside = resolve(root) === resolve(ws.dir)
  const project = await workspaceFactSources(ws.dir)
  const [facts, http, pages] = await Promise.all([
    workspaceFacts(ws),
    readBackendFacts(root, { skipDirs: inside ? [] : [ws.dir], sources: project.sources, kinds: ['route', 'call'] }),
    docsPages(ws.dir)
  ])
  const wanted = (kind: string) => !options.kinds?.length || options.kinds.includes(kind)
  // O valor de uma flag num ambiente (flag-value) é da flag: conta a flag, não cada ambiente.
  const all = [...http.facts, ...facts.facts].filter((f) => !f.dev && f.kind !== 'flag-value' && f.kind !== 'rate-limit-ref' && wanted(f.kind))
  const endpoints = [ws, ...(options.references ?? [])].flatMap((w) =>
    catalogEndpoints(w.connectors, (id) => resolveConnector(id, w.connectors), (id) => w.connectorFiles.get(id))
  )
  const catalogText = [...ws.connectors.values()].map((c) => JSON.stringify(c)).join('\n')
  // A matriz do {{> access}} cita o que cada rota exige: as permissões, as políticas e os tipos do projeto (secao:X).
  const cited: string[] = []
  if (pages.some((p) => /\{\{>\s*(access|acesso)\b/i.test(p.text))) {
    for (const r of (await workspaceAccess(ws, facts)).routes) for (const q of r.requires) for (const n of q.names) cited.push(`${q.kind === 'policy' ? 'permission' : q.kind}:${n}`)
  }
  const result = backendCoverage(
    { facts: all, pages, endpoints, catalogText, kinds: [...CITABLE_KINDS, ...(facts.kinds ?? [])], sources: project.sources, cited },
    options.limit !== undefined ? { limit: options.limit } : {}
  )
  const installed = new Set(factSources().map((s) => /^plugin:([^@]+)@/.exec(s.id)?.[1]).filter((id): id is string => !!id))
  const suggestions = suggestExtractors((await gitFiles(root)) ?? [], installed)
  return { ...result, pages: pages.length, ...(project.issues.length && { issues: project.issues }), ...(suggestions.length && { suggestions }) }
}
