import type { Endpoint } from '@vvpost/schemas'
import { resolveConnector } from '@vvpost/core/connectors/resolve'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { inheritConnector, isBaseFlow } from '@vvpost/core/flows/run'
import { loadFlows } from '@vvpost/core/flows/workspace'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import type { ReadinessScope } from '@vvpost/core/readiness'
import { flowReviewKey, readReviewMarks } from '../project/review'
import { load, ToolError, type McpTool, type ToolContext } from './tools'

/**
 * `check_readiness` (docs/readiness.md): o que impede o projeto de rodar, por ambiente e de uma vez,
 * antes do primeiro execute_dry_run. Soma ao relatório do motor o que limita só a IA: ambiente
 * protegido, --allow-env, --read-only e conector ou fluxo esperando a revisão do usuário.
 * Com flowId ou connectorId, confere só o que aquele teste usa: o que falta em outro conector ou
 * endpoint não bloqueia o fluxo que a IA quer rodar.
 */

/** O endpoint sem os cenários: um fluxo manda a requisição do endpoint, não os cenários dele. */
const bare = (endpoint: Endpoint | undefined): Endpoint | undefined => (endpoint ? { ...endpoint, scenarios: [] } : undefined)

function findEndpoint(ws: LoadedWorkspace, connectorId: string, endpointId: string): Endpoint | undefined {
  try {
    return resolveConnector(connectorId, ws.connectors).endpoints.find((e) => e.id === endpointId)
  } catch {
    return undefined // conector que não resolve: a prontidão devolve connector-error
  }
}

/** Os conectores e as variáveis de um fluxo, com a herança (extends) aplicada como no execute_flow. */
async function flowScope(ws: LoadedWorkspace, ctx: ToolContext, flowId: string): Promise<ReadinessScope> {
  const { flows } = await loadFlows(ctx.workspaceDir)
  const found = flows.find((f) => f.flow.id === flowId)
  if (!found) throw new ToolError(`fluxo "${flowId}" não existe`, { code: 'NOT_FOUND', hint: `fluxos: ${flows.map((f) => f.flow.id).join(', ') || '(nenhum)'}` })
  const flow = inheritConnector(found.flow)
  const connectors = new Set<string>()
  const endpoints: (Endpoint | undefined)[] = []
  for (const n of flow.nodes) {
    const connector = n.type === 'request' ? n.request.connector : n.type === 'plugin' ? n.plugin.connector : undefined
    if (connector) connectors.add(connector)
    if (n.type === 'request' && n.request.connector && n.request.endpoint) endpoints.push(bare(findEndpoint(ws, n.request.connector, n.request.endpoint)))
  }
  // Rodar uma base é rodar o login dela.
  if (isBaseFlow(flow) && ws.connectors.has(flow.id)) connectors.add(flow.id)
  return {
    connectors: [...connectors],
    references: { nodes: flow.nodes, endpoints: endpoints.filter(Boolean) },
    defined: (flow.cases ?? []).flatMap((c) => Object.keys(c.vars ?? {}))
  }
}

function endpointScope(ws: LoadedWorkspace, connectorId: string, endpointId: string | undefined): ReadinessScope {
  if (!ws.connectors.has(connectorId)) {
    throw new ToolError(`conector "${connectorId}" não existe`, { code: 'NOT_FOUND', hint: `conectores: ${[...ws.connectors.keys()].join(', ') || '(nenhum)'}` })
  }
  if (endpointId === undefined) return { connectors: [connectorId] }
  const endpoint = findEndpoint(ws, connectorId, endpointId)
  if (!endpoint) throw new ToolError(`endpoint "${endpointId}" não existe em ${connectorId}`, { code: 'NOT_FOUND' })
  // Endpoint público vai sem a auth do conector, como no vvpost run e no Quick Request.
  const anonymous = endpoint.requiresAuth === false && !endpoint.plugin
  return { connectors: [connectorId], references: endpoint, ...(anonymous && { anonymous: [connectorId] }) }
}

const checkReadiness: McpTool = {
  name: 'check_readiness',
  title: 'Conferir se o projeto consegue rodar, antes de testar',
  description:
    'Bloqueios de uma vez, por ambiente: segredo sem valor, variável não definida, URL inválida, API sem conexão TCP e o que limita só a IA (ambiente protegido, revisão). ' +
    'Chame antes do primeiro disparo e quando falhar sem motivo. flowId ou connectorId/endpointId: só o que o teste usa.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      environmentIds: { type: 'array', items: { type: 'string' }, description: 'Só estes ambientes. Padrão: todos.' },
      flowId: { type: 'string' },
      connectorId: { type: 'string' },
      endpointId: { type: 'string' },
      probe: { type: 'boolean', description: 'false: sem conexão.' }
    }
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  async call(args, ctx) {
    const ws = await load(ctx)
    const environmentIds = Array.isArray(args['environmentIds']) ? (args['environmentIds'] as string[]) : undefined
    for (const id of environmentIds ?? []) {
      if (!ws.environments.has(id)) throw new ToolError(`ambiente "${id}" não existe no workspace`, { code: 'NOT_FOUND', hint: `ambientes: ${[...ws.environments.keys()].join(', ') || '(nenhum)'}` })
    }
    const flowId = typeof args['flowId'] === 'string' ? args['flowId'] : undefined
    const connectorId = typeof args['connectorId'] === 'string' ? args['connectorId'] : undefined
    const endpointId = typeof args['endpointId'] === 'string' ? args['endpointId'] : undefined
    if (flowId && connectorId) throw new ToolError('passe flowId ou connectorId, não os dois')
    if (endpointId && !connectorId) throw new ToolError('endpointId precisa do connectorId')
    const only = flowId ? await flowScope(ws, ctx, flowId) : connectorId ? endpointScope(ws, connectorId, endpointId) : undefined
    const { checkReadiness: check } = await import('@vvpost/core/readiness')
    const report = await check(ws, {
      ...(environmentIds && { environmentIds }),
      ...(only && { only }),
      probe: args['probe'] !== false,
      proxy: { mode: 'env' }
    })

    // O que só a IA não pode: o usuário, no app ou no CLI, roda normalmente.
    const marks = await readReviewMarks(ctx.workspaceDir)
    // Com escopo, só a revisão do que o teste usa: o fluxo e os conectores dele.
    const inScope = (key: string) => !only || key === (flowId && flowReviewKey(flowId)) || only.connectors.includes(key)
    for (const key of Object.keys(marks).sort().filter(inScope)) {
      const flow = key.startsWith('flow:') ? key.slice('flow:'.length) : undefined
      report.workspace.push({
        code: 'review-pending',
        severity: 'agent',
        ...(flow ? {} : { connector: key }),
        message: flow
          ? `o fluxo ${flow} tem código ainda não revisado: a IA só roda com plan: true`
          : `${key} teve auth, destino ou credenciais alterados pela IA e não foi revisado: a IA só roda com plan: true`,
        hint: ctx.centralReview ? 'quem aprova é o console do Control Plane' : 'o usuário revisa no app (salvar o conector no Catálogo) ou com vvpost-mcp --approve-review'
      })
    }
    if (ctx.readOnly) report.workspace.push({ code: 'read-only', severity: 'agent', message: 'o servidor MCP está em modo somente leitura: a IA só monta as requisições (plan)' })
    const environments = report.environments.map((env) => {
      const e = ws.environments.get(env.id)
      if (e && (isProtectedEnvironment(e) || ctx.protectedEnvironments?.has(e.id))) {
        env.findings.push({ code: 'protected', severity: 'agent', message: `"${env.id}" é ambiente protegido (produção): a IA só monta e valida`, hint: 'o disparo é do usuário, no app' })
      } else if (ctx.allowEnvironments && !ctx.allowEnvironments.has(env.id)) {
        env.findings.push({ code: 'not-allowed', severity: 'agent', message: `o servidor MCP não deixa a IA disparar em ${env.id ? `"${env.id}"` : '(sem ambiente)'} (--allow-env)` })
      }
      const agentCanExecute = env.canExecute && !ctx.readOnly && !env.findings.some((f) => f.severity === 'agent')
      return { ...env, agentCanExecute }
    })
    const blockers = [...report.workspace, ...report.environments.flatMap((e) => e.findings)].filter((f) => f.severity === 'blocker').length
    return ctx.sanitizer.sanitize({
      ...report,
      environments,
      hint: report.ready
        ? flowId
          ? `pronto: rode o fluxo com execute_flow { flowId: "${flowId}" }`
          : 'pronto: rode os cenários com execute_dry_run'
        : only
          ? `${blockers} bloqueio(s) no que este teste usa: resolva o hint de cada um antes de rodar`
          : `${blockers} bloqueio(s) no workspace inteiro: um teste só é impedido pelo que ele usa; confira com flowId ou connectorId/endpointId antes de desistir de rodar`
    })
  }
}

export const READINESS_TOOLS: readonly McpTool[] = [checkReadiness]
