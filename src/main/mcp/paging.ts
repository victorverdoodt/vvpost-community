/**
 * As páginas de uma conta do execute_dry_run: com aggregate, uma resposta paginada (offset ou page, com total ou
 * limite na resposta) é seguida até o fim pelo VVPost, e a conta soma todas. Sem isto, o agente pede página por
 * página e soma de cabeça, um turno a mais por página (medido no benchmark do microblog).
 */

/** Páginas além da primeira, no máximo, numa conta. */
export const MAX_PAGES = 50

type Json = Record<string, unknown>
const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : undefined)

const TOTAL = ['total', 'totalCount', 'total_count', 'totalItems', 'total_items', 'totalElements', 'total_elements', 'totalResults', 'total_results']
const TOTAL_PAGES = ['totalPages', 'total_pages', 'pages', 'pageCount', 'page_count', 'last_page', 'lastPage']
const LIMIT = ['limit', 'per_page', 'perPage', 'pageSize', 'page_size', 'size']

/** O que a resposta diz da paginação: no corpo ou num objeto dele (pagination, meta, page, _meta). */
function info(body: unknown): { total?: number; totalPages?: number; limit?: number; offset?: number; page?: number } {
  if (!isObject(body)) return {}
  const places = [body, body['pagination'], body['meta'], isObject(body['meta']) ? body['meta']['pagination'] : undefined, body['page'], body['_meta'], body['paging']].filter(isObject)
  const first = (keys: string[]) => {
    for (const p of places) for (const k of keys) if (num(p[k]) !== undefined) return num(p[k])
    return undefined
  }
  return {
    total: first(TOTAL),
    totalPages: first(TOTAL_PAGES),
    limit: first(LIMIT),
    offset: first(['offset', 'skip', 'start']),
    page: first(['page', 'current_page', 'currentPage'])
  }
}

/**
 * A query da próxima página, ou undefined quando acabou ou a resposta não se mostra paginada. `rows` são as linhas
 * desta página e `read` as lidas até aqui; `accepts` diz os parâmetros de query que o endpoint aceita.
 */
export function nextPageQuery(body: unknown, rows: number, read: number, query: Record<string, string | null>, accepts: (name: string) => boolean): Record<string, string> | undefined {
  if (rows <= 0) return undefined
  const p = info(body)
  const limit = p.limit ?? num(query['limit'])
  // Sem total, só com o limite da página: a última vem com menos linhas.
  if (p.total === undefined && p.totalPages === undefined && (limit === undefined || rows < limit)) return undefined
  for (const name of ['offset', 'skip', 'start']) {
    if (!accepts(name)) continue
    const next = (num(query[name]) ?? p.offset ?? 0) + rows
    return p.total !== undefined && next >= p.total ? undefined : { [name]: String(next) }
  }
  for (const name of ['page', 'pagina']) {
    if (!accepts(name)) continue
    const at = num(query[name]) ?? p.page ?? 1
    if ((p.totalPages !== undefined && at >= p.totalPages) || (p.total !== undefined && read >= p.total)) return undefined
    return { [name]: String(at + 1) }
  }
  return undefined
}
