import { loadWorkspace } from '@vvpost/core/connectors/workspace'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { load, ToolError, type McpTool } from './tools'

/**
 * A busca da documentação e do catálogo (docs/mcp.md, "Buscar"): BM25 sobre as seções das páginas e os objetos do
 * catálogo, tudo local e sem modelo. Devolve o id, o título e uma linha de cada resultado; a seção se lê inteira com
 * get_source { kind: "page", id }. Com focus, o mapa do que está perto de alguns objetos no grafo de citações.
 */

const KINDS = ['section', 'endpoint', 'schema', 'connector', 'flow', 'fact'] as const

export const searchDocs: McpTool = {
  name: 'search_docs',
  // Toda pergunta sobre a documentação começa por ela: sem isto, a busca de ferramentas custava um turno a mais.
  alwaysLoad: true,
  title: 'Buscar na documentação e no catálogo',
  description:
    'Busca por relevância (BM25, local) nas seções das páginas, no catálogo e nos fatos do código (tabelas, jobs, config): id, título e a linha que casa. ' +
    'Seção: get_source { kind: "page", id }. Item substituído vem com supersededBy e o sucessor. focus no lugar de query: o que está ligado a esses ids.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      query: { type: 'string', minLength: 2 },
      kinds: { type: 'array', items: { enum: [...KINDS] } },
      limit: { type: 'integer', minimum: 1, maximum: 30 },
      focus: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 20 },
      budget: { type: 'integer', minimum: 200, maximum: 20000 }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
  async call(args, ctx) {
    const query = typeof args['query'] === 'string' ? args['query'] : undefined
    const focus = Array.isArray(args['focus']) ? (args['focus'] as string[]) : undefined
    if (!query && !focus) throw new ToolError('informe query (o que procurar) ou focus (os ids em volta dos quais montar o mapa)', { code: 'INVALID_ARGS' })
    const [ws, flows, search] = await Promise.all([load(ctx), loadFlows(ctx.workspaceDir), import('@vvpost/core/search')])
    const units = await search.workspaceUnits(ctx.workspaceDir, ws, flows.flows)
    if (!query) return search.mapUnits(units, focus!, Number(args['budget'] ?? 3000))
    const result = search.searchUnits(units, query, {
      limit: Number(args['limit'] ?? 8),
      ...(Array.isArray(args['kinds']) && { kinds: args['kinds'] as (typeof KINDS)[number][] })
    })
    return {
      hits: result.hits.map(({ id, kind, title, line, snippet, supersededBy, successorOf }) => ({
        id,
        title,
        // A linha da seção na página; a de um fato do código já vem no snippet, com o arquivo.
        ...(kind === 'section' && line && line > 1 && { line }),
        ...(snippet && { snippet }),
        ...(supersededBy !== undefined && { supersededBy }),
        ...(successorOf && { successorOf })
      })),
      ...(result.related.length && { related: result.related.map(({ id, title }) => ({ id, title })) }),
      matched: result.matched,
      ...(!result.hits.length && { hint: 'nada casou: tente outras palavras (o nome do campo, da rota, da tabela) ou find_references para um texto exato' })
    }
  }
}

/**
 * Monta o índice da busca em segundo plano, quando o cliente conecta: num repositório grande (o GitLab, 3 mil
 * páginas e 33 mil arquivos de código) montar leva segundos, e o agente costuma buscar logo na primeira chamada.
 * Nada sai daqui (o índice só fica na memória); um erro fica para a busca de verdade mostrar.
 */
export function warmSearch(dir: string): Promise<void> {
  return (async () => {
    const [ws, flows, search] = await Promise.all([loadWorkspace(dir), loadFlows(dir), import('@vvpost/core/search')])
    // Uma busca à toa monta também a lista invertida e o df, que a primeira busca de verdade reaproveita.
    search.searchUnits(await search.workspaceUnits(dir, ws, flows.flows), 'vvpost', { related: 0 })
  })().catch(() => {})
}
