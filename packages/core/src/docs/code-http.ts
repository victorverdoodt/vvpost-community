import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DriftItem } from './architecture'
import type { BackendFact } from './backend-facts'
import { readBackendFacts } from './facts/read'

/**
 * O código no grafo: as rotas HTTP que o código do repositório declara e as chamadas HTTP que ele faz para fora (os
 * fatos `route` e `call` dos extratores dos plugins oficiais, packages/extractors/src/http.ts). Com elas, o lint diz
 * onde o catálogo e o código divergiram: rota nova que ninguém documentou (`code-route-undocumented`), endpoint
 * documentado que o código não tem mais (`code-route-missing`) e chamada para fora que nenhum conector descreve
 * (`code-call-undocumented`). Sem extrator instalado para a linguagem, não há rota nem chamada: o núcleo não lê código.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'

export interface CodeRoute {
  method: HttpMethod | '*'
  /** O caminho como o código escreve, com os parâmetros trocados por {}. */
  path: string
  file: string
  line: number
}

export interface CodeHttp {
  routes: CodeRoute[]
  calls: CodeRoute[]
  files: number
}

/** Caminho comparável: parâmetros como {}, sem barra no fim, sem query, minúsculas. */
export function normalizePath(path: string): string {
  const p = path
    .split('?')[0]!
    .replace(/\$\{[^}]*\}|\{[^}]*\}|<[^>]*>|:[A-Za-z_]\w*\??/g, '{}')
    .replace(/\/{2,}/g, '/')
    .replace(/\/$/, '')
    .toLowerCase()
  return p.startsWith('/') ? p || '/' : `/${p}`
}

const asRoute = (f: BackendFact): CodeRoute => {
  const at = f.name.indexOf(' ')
  return { method: f.name.slice(0, at) as CodeRoute['method'], path: f.name.slice(at + 1), file: f.file, line: f.line }
}

/** As rotas e as chamadas HTTP do código em `root` (sem os testes e sem as pastas em skipDirs), pelos fatos dos extratores. */
export async function readCodeHttp(root: string, skipDirs: readonly string[] = []): Promise<CodeHttp> {
  const read = await readBackendFacts(root, { skipDirs, kinds: ['route', 'call'] })
  return { routes: read.facts.filter((f) => f.kind === 'route').map(asRoute), calls: read.facts.filter((f) => f.kind === 'call').map(asRoute), files: read.files }
}


export interface CatalogEndpoint {
  connectorId: string
  endpointId: string
  method: string
  /** basePath + path do endpoint, como o catálogo escreve. */
  paths: string[]
  /** O arquivo do conector, para o achado apontar. */
  file: string
  /** O requiresAuth do endpoint, quando o catálogo declara. */
  requiresAuth?: boolean
}

export const same = (a: { method: string; path: string }, b: { method: string; paths: string[] }) =>
  (a.method === '*' || a.method === b.method.toUpperCase()) && b.paths.some((p) => normalizePath(p) === a.path)

/**
 * Onde o catálogo e o código divergiram. Um conector "é deste código" quando ao menos metade dos
 * endpoints dele tem rota no código: só esses entram no `code-route-missing`, e as rotas sem
 * endpoint só são acusadas se houver ao menos um conector deste código (o catálogo que só descreve
 * APIs de terceiros não acusa as rotas da aplicação).
 */
/** Os conectores que são a API deste código: ao menos metade dos endpoints tem rota nele. */
export function ownConnectors(http: CodeHttp, catalog: readonly CatalogEndpoint[]): Set<string> {
  const byConnector = new Map<string, CatalogEndpoint[]>()
  for (const e of catalog) byConnector.set(e.connectorId, [...(byConnector.get(e.connectorId) ?? []), e])
  return new Set(
    [...byConnector.entries()].filter(([, eps]) => eps.filter((e) => http.routes.some((r) => same(r, e))).length * 2 >= eps.length && eps.length > 0).map(([id]) => id)
  )
}

export function codeDrift(http: CodeHttp, catalog: readonly CatalogEndpoint[]): DriftItem[] {
  const items: DriftItem[] = []
  const own = ownConnectors(http, catalog)
  if (!own.size) return items
  for (const r of http.routes) {
    if (catalog.some((e) => same(r, e))) continue
    items.push({
      code: 'code-route-undocumented',
      message: `o código declara ${r.method} ${r.path}, que nenhum endpoint do catálogo descreve`,
      hint: `Documente a rota: edit_project upsertEndpoint no conector ${[...own][0]} (ou sync_openapi, se o conector segue uma spec gerada pelo código).`,
      file: r.file,
      line: r.line,
      label: `${r.method} ${r.path}`
    })
  }
  for (const e of catalog) {
    if (!own.has(e.connectorId) || http.routes.some((r) => same(r, e))) continue
    items.push({
      code: 'code-route-missing',
      message: `o endpoint ${e.connectorId}/${e.endpointId} (${e.method.toUpperCase()} ${e.paths[0]}) não tem rota no código`,
      hint: 'Se a rota saiu do código, tire o endpoint (edit_project deleteEndpoint) ou marque obsoleto; se mudou de caminho, corrija o path.',
      file: e.file,
      label: `${e.connectorId}/${e.endpointId}`,
      connectorId: e.connectorId
    })
  }
  const providers = catalog.filter((e) => !own.has(e.connectorId))
  for (const c of http.calls) {
    if (http.routes.some((r) => r.path === c.path)) continue
    if (providers.some((e) => same(c, e)) || catalog.some((e) => same(c, e))) continue
    items.push({
      code: 'code-call-undocumented',
      message: `o código chama ${c.method} ${c.path}, que nenhum conector descreve`,
      hint: 'Uma integração nova pede um conector (edit_project upsertConnector) com o endpoint que o código chama.',
      file: c.file,
      line: c.line,
      label: `${c.method} ${c.path}`
    })
  }
  return items
}

/** Os endpoints do catálogo com os caminhos que o código escreve (o da URL base, o basePath e o do endpoint). */
export function catalogEndpoints(
  connectors: ReadonlyMap<string, { id: string; endpoints?: readonly { id: string; method: string; path: string; requiresAuth?: boolean }[] }>,
  resolve: (id: string) => { baseUrl?: string; basePath?: string },
  fileOf: (id: string) => string | undefined
): CatalogEndpoint[] {
  return [...connectors.values()].flatMap((c) => {
    let base = ''
    try {
      const r = resolve(c.id)
      const url = /^[a-z]+:\/\/[^/]+(\/[^?#]*)?/i.exec(r.baseUrl ?? '')?.[1] ?? ''
      base = `${url.replace(/\/$/, '')}${(r.basePath ?? '').replace(/\/$/, '')}`
    } catch {
      // Herança quebrada: o validate acusa; aqui vale o caminho do endpoint.
    }
    return (c.endpoints ?? []).map((e) => ({ connectorId: c.id, endpointId: e.id, method: e.method, paths: [e.path, `${base}${e.path}`], file: fileOf(c.id) ?? '', ...(e.requiresAuth !== undefined && { requiresAuth: e.requiresAuth }) }))
  })
}

const CREDENTIAL_ENV = /(KEY|TOKEN|SECRET|PASSWORD|SENHA)$/
const ENV_NAME = /^[A-Z][A-Z0-9_]*$/

export interface DependencyEnv {
  connectorId: string
  /** A variável de ambiente de onde o código lê o endereço da dependência. */
  url: string
  /** As variáveis de credencial lidas no mesmo arquivo (o mock não confere, mas o código pode exigir). */
  credentials: string[]
}

/**
 * De onde o código lê o endereço de cada dependência: a variável de ambiente lida numa linha que
 * traz o host da baseUrl do conector, ou com o nome da variável da baseUrl ({{TRANSNORTE_URL}}), ou
 * <CONECTOR>_URL. Serve para subir a API apontando as dependências para o mock.
 */
export async function dependencyEnv(root: string, skipDirs: readonly string[], deps: readonly { connectorId: string; baseUrl?: string }[]): Promise<DependencyEnv[]> {
  // As variáveis que o código lê são os fatos `config` dos extratores (só o nome, em maiúsculas): a linha de cada uma
  // diz se ela traz o host da dependência.
  const read = await readBackendFacts(root, { skipDirs, kinds: ['config'] })
  const byFile = new Map<string, BackendFact[]>()
  for (const f of read.facts) if (ENV_NAME.test(f.name) && !/\.(json|properties|ya?ml|example)$/i.test(f.file)) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f])
  const found = new Map<string, DependencyEnv>()
  const hostOf = (u?: string) => {
    try {
      return u && !u.includes('{{') ? new URL(u).host : undefined
    } catch {
      return undefined
    }
  }
  for (const [file, facts] of [...byFile].sort(([a], [b]) => a.localeCompare(b))) {
    const lines = (await readFile(join(root, file), 'utf8').catch(() => '')).split('\n')
    const reads = facts.map((f) => ({ name: f.name, line: lines[f.line - 1] ?? '' }))
    for (const d of deps) {
      if (found.has(d.connectorId)) continue
      const host = hostOf(d.baseUrl)
      const templateVar = /^\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}/.exec(d.baseUrl ?? '')?.[1]
      const conventional = `${d.connectorId.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_URL`
      const hit = reads.find((r) => (host && r.line.includes(host)) || r.name === templateVar || r.name === conventional)
      if (hit) found.set(d.connectorId, { connectorId: d.connectorId, url: hit.name, credentials: [...new Set(reads.map((r) => r.name).filter((n) => n !== hit.name && CREDENTIAL_ENV.test(n)))] })
    }
  }
  return [...found.values()]
}
