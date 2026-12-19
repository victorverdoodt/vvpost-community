// i18n-ignore-file: MCP contract in English.
import { currentConversation } from '../mcp/conversation'
import { ToolError, type McpTool } from '../mcp/tools'
import type { RelayAgentes } from '../relay/agentes'
import type { RelayPedidos } from '../relay/pedidos'
import type { CentralWorkspace } from './session'
import { detectCentralClis, type CentralCli } from './clis'

export interface DelegationHost {
  current(): CentralWorkspace | null
  workspace(): Promise<string | null>
  detect?: () => Promise<CentralCli[]>
  paired(): Promise<RelayAgentes | null>
  queue(): Promise<RelayPedidos>
}

export function delegationTools(host: DelegationHost, identity?: () => string | undefined): McpTool[] {
  const args = identity
    ? {
        request_id: {
          type: 'integer',
          minimum: 1,
          description: 'Your claimed Central request.'
        }
      }
    : {}
  const required = identity ? ['request_id'] : []
  async function context(input: Record<string, unknown>, review = false) {
    const ws = host.current()
    if (!ws) throw new ToolError('Open the Central conversation first.')
    const [agents, local, queue] = await Promise.all([host.paired(), (host.detect ?? detectCentralClis)(), host.queue()])
    if ((await host.workspace()) !== ws.workspace || host.current() !== ws) throw new ToolError('The active project changed.')
    const self = identity?.()
    const remote = identity ? queue.get(Number(input.request_id)) : undefined
    if (
      identity &&
      (!self ||
        !agents ||
        (!review && self !== agents.controlador()) ||
        !remote ||
        remote.workspace !== ws.workspace ||
        remote.agente !== self ||
        remote.thread ||
        !['entregue', 'respondendo'].includes(remote.estado))
    ) {
      throw new ToolError('The relay controller must first claim its own Central request.')
    }
    const key = currentConversation()
    const id = remote?.conversa ?? (key?.startsWith('conversa:') ? key.slice(9) : '')
    const parent = ws.thread(id)
    if (!parent?.cli || !!parent.delegation !== review || (remote ? parent.cli !== 'relay' : parent.cli === 'relay' || !ws.running(id))) {
      throw new ToolError('Only the active orchestrator can delegate, not a delegated thread.')
    }
    if (review && remote && parent.delegation?.agent !== self) throw new ToolError('Wrong assigned agent.')
    const targets = [
      ...local.filter((c) => c.id !== parent.cli && c.id !== 'relay').map((c) => ({ id: c.id, name: c.label, cli: c.id, active: true })),
      ...(agents?.listar() ?? [])
        .filter((a) => a.id !== self)
        .map((a) => ({
          id: a.id,
          name: a.nome,
          cli: 'relay' as const,
          active: agents!.ativo(a.id)
        }))
    ]
    return { ws, parent, remote, targets }
  }
  const delegate: McpTool = {
    name: 'central_delegate',
    title: 'Delegate a Central task',
    effect: 'start',
    description:
      'Send a bounded task to another paired agent or installed CLI. Use the exact id from central_list_agents. Share only necessary context, never credentials. Results return to this thread asynchronously. No nested delegation.',
    inputSchema: {
      type: 'object',
      properties: {
        ...args,
        agent: { type: 'string' },
        task: { type: 'string', minLength: 1, maxLength: 12000 }
      },
      required: [...required, 'agent', 'task'],
      additionalProperties: false
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: true
    },
    async call(input) {
      const { ws, parent, remote, targets } = await context(input)
      const target = targets.find((x) => x.id === input.agent)
      const task = typeof input.task === 'string' ? input.task.trim() : ''
      if (!task || task.length > 12000 || !target) throw new ToolError('Invalid task or unavailable target.')
      const guard = remote ? ws.guard : undefined
      const denied = guard?.before(delegate)
      if (denied) throw new ToolError(denied.error)
      try {
        const result = await ws.delegate(parent, target.id, target.cli, task, remote, target.name)
        guard?.after(delegate, true)
        return result
      } catch (err) {
        guard?.after(delegate, false)
        throw err
      }
    }
  }
  return [
    {
      name: 'central_list_agents',
      title: 'List available Central agents',
      description:
        'List other local CLIs and paired relay agents for this conversation. Inactive relay agents may remain queued until their next poll.',
      inputSchema: {
        type: 'object',
        properties: args,
        required,
        additionalProperties: false
      },
      annotations: { readOnlyHint: true },
      async call(input) {
        return { agents: (await context(input)).targets }
      }
    },
    delegate,
    {
      name: 'central_request_review',
      title: 'Ask Central to review a proposal',
      effect: 'start',
      description:
        'Delegated tasks only. Send one proposal to the original orchestrator for an independent decision. This grants no permission. Continue safe work and report blockers.',
      inputSchema: {
        type: 'object',
        properties: { ...args, proposal: { type: 'string' } },
        required: [...required, 'proposal'],
        additionalProperties: false
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: true
      },
      async call(input) {
        const { ws, parent } = await context(input, true)
        const proposal = typeof input.proposal === 'string' ? input.proposal.trim() : ''
        if (!proposal || proposal.length > 4000) throw new ToolError('Invalid proposal.')
        return ws.requestReview(parent, proposal)
      }
    }
  ]
}
