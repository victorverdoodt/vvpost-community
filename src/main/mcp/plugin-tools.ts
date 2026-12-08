import { searchCatalogItems } from '@vvpost/core/plugins/catalog'
import { featureDenial } from '@vvpost/core/policy/features'
import { ToolError, type McpTool } from './tools'

/**
 * O catálogo de plugins pelo agente (docs/mcp.md, "Plugins"): só busca, nunca instala. Só pessoas instalam
 * plugins (regra 1 do modelo de confiança, docs/plugins.md): a resposta traz o comando para a pessoa rodar
 * (ou a aba Extensões e Plugins), com o que o plugin pede de rede e de credenciais.
 */
export const searchPlugins: McpTool = {
  name: 'search_plugins',
  title: 'Buscar plugins no catálogo',
  description: 'Busca plugins nas fontes ligadas (protocolo, nó, exportador): resumo, fonte, permissões. Não instala: devolve o comando para a pessoa.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      query: { type: 'string' },
      source: { type: 'string' },
      limit: { type: 'integer', minimum: 1, maximum: 50 }
    }
  },
  annotations: { readOnlyHint: true, openWorldHint: true },
  async call(args, ctx) {
    const off = featureDenial('plugins')
    if (off) throw new ToolError(off, { code: 'POLICY_DENIED' })
    if (!ctx.plugins) throw new ToolError('o catálogo de plugins não está disponível neste servidor', { code: 'UNAVAILABLE' })
    const source = typeof args['source'] === 'string' ? args['source'].toLowerCase() : undefined
    const listings = (await ctx.plugins.browse()).filter((l) => !source || l.source.name.toLowerCase() === source)
    if (source && !listings.length) throw new ToolError(`a fonte "${args['source']}" não está ligada`, { code: 'NOT_FOUND', hint: 'sem source, busca em todas as fontes ligadas' })
    const found = searchCatalogItems(listings.flatMap((l) => l.plugins), typeof args['query'] === 'string' ? args['query'] : '')
    const limit = Number(args['limit'] ?? 10)
    const several = new Set(found.map((p) => p.id).filter((id, i, all) => all.indexOf(id) !== i))
    return {
      plugins: found.slice(0, limit).map((p) => ({
        id: p.id,
        name: p.name,
        summary: p.summary,
        source: p.source.name,
        ...(p.latest ? { version: p.latest } : { incompatible: p.incompatible }),
        ...(p.team && { official: true }),
        network: p.network.length ? p.network : 'nenhuma',
        ...(p.connectorCredentials && { connectorCredentials: true }),
        contributes: p.contributes,
        repository: p.repository,
        ...(p.installed && { installed: p.installed }),
        ...(p.revoked && { revoked: p.revoked }),
        ...(p.blocked && { blocked: p.blocked }),
        ...(p.latest && !p.installed && !p.blocked && { install: `vvpost plugin install ${p.id}${several.has(p.id) ? ` --source "${p.source.name}"` : ''}` })
      })),
      ...(found.length > limit && { more: found.length - limit }),
      ...(listings.some((l) => l.error) && { sourceErrors: listings.filter((l) => l.error).map((l) => `${l.source.name}: ${l.error}`) }),
      note: 'Só a pessoa instala: mostre o comando (sem --yes, ele mostra as permissões antes) ou a aba Extensões e Plugins.'
    }
  }
}

export const PLUGIN_TOOLS: readonly McpTool[] = [searchPlugins]
