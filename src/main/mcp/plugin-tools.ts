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

const MAX_LIST = 20

/**
 * install_plugins: uma lista de plugins de uma vez (o VVBuilder e as CLIs de agente, os extratores de uma stack). A regra
 * 1 vale igual: no app, a pessoa vê a lista com as permissões num diálogo do VVPost e confirma; no vvpost-mcp avulso,
 * a resposta traz a prévia de cada um e o comando para a pessoa rodar.
 */
export const installPlugins: McpTool = {
  name: 'install_plugins',
  title: 'Instalar plugins em lista',
  description:
    'Instala plugins do catálogo em lista (id ou id@versão; ex.: vvpost-vvbuilder, vvpost-vvbuilder-codex). A pessoa confirma num diálogo do app; fora dele, volta a prévia e o comando. login: o worker usa o login desta máquina das CLIs de agente.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['plugins'],
    properties: {
      plugins: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: MAX_LIST },
      source: { type: 'string' },
      login: { type: 'boolean' }
    }
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  async call(args, ctx) {
    const off = featureDenial('plugins')
    if (off) throw new ToolError(off, { code: 'POLICY_DENIED' })
    if (ctx.readOnly) throw new ToolError('o servidor é só de leitura: instalar plugins fica com a pessoa', { code: 'POLICY_DENIED' })
    const plugins = ctx.plugins
    if (!plugins?.installList && !plugins?.previewList) throw new ToolError('o catálogo de plugins não está disponível neste servidor', { code: 'UNAVAILABLE' })
    const specs = Array.isArray(args['plugins']) ? [...new Set(args['plugins'].map((x) => String(x).trim()).filter(Boolean))] : []
    if (!specs.length || specs.length > MAX_LIST) throw new ToolError(`plugins: de 1 a ${MAX_LIST} ids`, { code: 'INVALID_ARGS' })
    const source = typeof args['source'] === 'string' && args['source'].trim() ? args['source'].trim() : undefined
    const login = args['login'] === true
    const { listItemSummary } = await import('../plugin-install-list')
    if (plugins.installList) {
      const done = await plugins.installList(specs, { ...(source && { source }), login })
      const failed = done.items.some((i) => i.status === 'failed')
      return {
        confirmed: done.confirmed,
        ...(done.allowedBy && done.allowedBy !== 'once' && { allowedBy: done.allowedBy }),
        plugins: done.items.map(listItemSummary),
        ...(done.login && { login: done.login }),
        note: failed
          ? 'Nada foi instalado: algum plugin da lista falhou na prévia (reason); corrija a lista.'
          : done.confirmed
            ? 'Instalado com a confirmação da pessoa. As CLIs de agente entram no worker na próxima subida (containers up).'
            : 'A pessoa não confirmou: nada foi instalado. Não insista sem ela pedir.'
      }
    }
    const items = await plugins.previewList!(specs, source)
    const ready = items.filter((i) => i.status === 'ready').map((i) => i.spec)
    const failed = items.some((i) => i.status === 'failed')
    return {
      installed: false,
      plugins: items.map(listItemSummary),
      ...(!failed && ready.length && { command: `vvpost plugin install ${ready.join(' ')}${source ? ` --source "${source}"` : ''}${login ? ' --login' : ''}` }),
      note: failed
        ? 'Algum plugin da lista falhou na prévia (reason): corrija antes de pedir à pessoa.'
        : ready.length
          ? 'Só a pessoa instala: mostre o comando (sem --yes, ele mostra as permissões antes; com --yes, instala) ou a aba Extensões e Plugins.'
          : 'Todos já estão instalados nessas versões.'
    }
  }
}

export const PLUGIN_TOOLS: readonly McpTool[] = [searchPlugins, installPlugins]
