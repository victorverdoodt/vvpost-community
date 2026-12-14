import { isAbsolute, join, relative, sep } from 'node:path'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import type { ProxyConfig } from '@vvpost/core/http/proxy'
import type { ReadinessReport } from '@vvpost/core/readiness'
import type { AppSearchResult, CodeSyncResult } from '@shared/ipc'
import { t } from './i18n'

/**
 * O que o terminal e o MCP já faziam e a interface não tinha (paridade CLI × MCP × app, decisão do Victor de 07/12: o
 * core é um só). Cada função chama o mesmo núcleo do comando, com o workspace e as configurações do app:
 * - `vvpost doctor` / `check_readiness`: a prontidão por ambiente (módulo Secrets);
 * - `vvpost search` / `search_docs`: a busca nas páginas, no catálogo e nos fatos do código (Documentação);
 * - `vvpost sync --code|--done` / `sync_code`: as páginas em dia com o diff do código (aba Backend);
 * - `vvpost docs asyncapi`: o AsyncAPI da mensageria do código (aba Backend).
 */

/** A prontidão como o `vvpost doctor --json -`, com o proxy do app e os valores secretos mascarados. */
export async function readiness(ws: LoadedWorkspace, options: { probe: boolean; proxy?: ProxyConfig }): Promise<ReadinessReport> {
  const [{ checkReadiness }, { createSecretSanitizer }] = await Promise.all([import('@vvpost/core/readiness'), import('@vvpost/core/sanitizer')])
  const report = await checkReadiness(ws, { probe: options.probe, ...(options.proxy && { proxy: options.proxy }) })
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  return JSON.parse(sanitizer.text(JSON.stringify(report))) as ReadinessReport
}

/**
 * A busca do `search_docs`: BM25 sobre seções, catálogo e fatos do código e, com a busca por sentido instalada, a fusão
 * com ela. Não espera o índice por sentido: enquanto ele monta (no processo à parte do app), sai pela palavra e diz isso.
 */
export async function searchDocs(dir: string, ws: LoadedWorkspace, flows: Parameters<typeof import('@vvpost/core/search').workspaceUnits>[2], query: string, limit = 12): Promise<AppSearchResult> {
  const search = await import('@vvpost/core/search')
  const units = await search.workspaceUnits(dir, ws, flows)
  let pending: { phase: string; done: number; total: number } | undefined
  const similarity = await import('./search/semantic')
    .then((s) => s.semanticSimilarity(process.env, dir, units, query, { wait: false, pending: (p) => (pending = p), background: () => void s.spawnIndexer(process.env, dir) }))
    .catch(() => null)
  const result = search.searchUnits(units, query, { limit, ...(similarity && { similarity }) })
  const { createSecretSanitizer } = await import('@vvpost/core/sanitizer')
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  return {
    hits: result.hits.map(({ id, kind, title, file, line, snippet, supersededBy, successorOf }) => ({
      id,
      kind,
      title,
      file,
      ...(line !== undefined && { line }),
      snippet: sanitizer.text(snippet),
      ...(supersededBy !== undefined && { supersededBy }),
      ...(successorOf && { successorOf })
    })),
    matched: result.matched,
    units: result.units,
    ...(pending && { semantic: pending })
  }
}

/** O `vvpost sync --code`: `check` só lista (--dry-run), `apply` troca nas páginas o nome que mudou no código. */
export async function syncCode(dir: string, apply: boolean, ws: LoadedWorkspace): Promise<CodeSyncResult> {
  const [{ codeGitProblem, repoRoot }, { diffSync }, { createSecretSanitizer }] = await Promise.all([import('@vvpost/core/docs/codemap'), import('@vvpost/core/docs/diff-sync'), import('@vvpost/core/sanitizer')])
  const problem = codeGitProblem(dir)
  if (problem) throw new Error(problem)
  const result = await diffSync(dir, { apply })
  // A citação vem relativa à raiz do repositório; a aba da página abre pelo caminho no projeto (page).
  const root = repoRoot(dir)
  const page = (file: string) => {
    const rel = relative(dir, join(root, file)).split(sep).join('/')
    return rel.startsWith('..') || isAbsolute(rel) ? undefined : rel
  }
  for (const p of result.pending) {
    for (const c of [...(p.cites ?? []), ...(p.beside ? [p.beside] : [])]) {
      const rel = page(c.file)
      if (rel) (c as typeof c & { page?: string }).page = rel
    }
  }
  // As linhas das páginas citadas vão para a tela: um segredo do projeto escrito numa página sai mascarado, como no terminal.
  const sanitizer = createSecretSanitizer()
  sanitizer.addWorkspace(ws)
  return JSON.parse(sanitizer.text(JSON.stringify(result))) as CodeSyncResult
}

/** O `vvpost sync --done`: a documentação está em dia; a próxima comparação parte do commit de agora. */
export async function markCodeSynced(dir: string): Promise<{ commit: string; file: string }> {
  const { markDocsSynced, DOCS_BASE_FILE } = await import('@vvpost/core/docs/diff-sync')
  const head = await markDocsSynced(dir)
  if (!head) throw new Error(t('Marcar em dia precisa de um repositório Git com ao menos um commit.'))
  return { commit: head, file: DOCS_BASE_FILE }
}
