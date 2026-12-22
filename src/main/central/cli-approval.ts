// i18n-ignore-file: CLI wire protocols. No permission is stored in the transcript.
import { randomUUID } from 'node:crypto'
import type { CentralEvent, CentralTurnConfig } from './adapters'

type Packet = Record<string, unknown>
type Pending = { key: string; preview: string; reply(allow: boolean): void }
function record(value: unknown): Packet {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Packet : {}
}

export class CliApprovals {
  private requests = new Map<string | number, Pending>()
  private items = new Map<string, Packet>()
  private thread = ''
  private phase = 1
  constructor(private write: (packet: Packet) => void) {}

  get current() {
    const first = this.requests.values().next().value
    return first && { key: first.key, preview: first.preview }
  }
  decide(key: string, allow: boolean) {
    for (const [id, request] of this.requests) {
      if (request.key !== key) continue
      this.requests.delete(id)
      request.reply(allow)
      return true
    }
    return false
  }
  clear() { this.requests.clear(); this.items.clear() }
  /** A decisão da pessoa sobre uma ação de uma CLI pelo ACP (acp.ts). */
  request(id: string | number, input: Packet, reply: Pending['reply']) { this.ask(id, input, reply) }
  private ask(id: string | number, input: Packet, reply: Pending['reply']) {
    if (this.requests.has(id)) return
    const preview = JSON.stringify(input, null, 2)
    if (preview.length > 64000 || this.requests.size >= 16) return reply(false)
    this.requests.set(id, { key: randomUUID(), preview, reply })
  }

  claude(line: string) {
    let msg: Packet
    try { msg = record(JSON.parse(line)) } catch { return false }
    const id = msg.request_id
    if (typeof id !== 'string') return false
    if (msg.type === 'control_cancel_request') return this.requests.delete(id)
    if (msg.type !== 'control_request') return false
    const request = record(msg.request)
    const respond = (allow: boolean) => this.write({
      type: 'control_response', response: { subtype:'success', request_id:id, response: allow
        ? {behavior:'allow', updatedInput:request.input}
        : {behavior:'deny', message:'Permission denied'} }
    })
    if (request.subtype === 'can_use_tool' && ['Edit','Write','Bash'].includes(String(request.tool_name))) {
      this.ask(id, {tool:request.tool_name, input:request.input}, respond)
    } else respond(false)
    return true
  }

  initialize() {
    this.write({id:1, method:'initialize', params:{clientInfo:{name:'vvpost',title:'VVPost',version:'1.0.0'}}})
  }
  codex(line: string, config: CentralTurnConfig, cwd: string, text: string, emit: (ev: CentralEvent) => void, end: () => void) {
    let msg: Packet
    try { msg = record(JSON.parse(line)) } catch { return }
    const params = record(msg.params)
    const item = record(params.item)
    const result = record(msg.result)
    const id = msg.id
    const finish = (error?: string) => {
      this.phase = 0
      emit({kind:'turnEnd', ...(error && {error})})
      end()
    }
    if (!this.phase) return
    if (!msg.method && id === this.phase) {
      if (msg.error) return finish(String(record(msg.error).message || 'Codex RPC error'))
      if (id === 1) {
        this.write({method:'initialized'})
        this.phase = 2
        this.write({id:2, method:config.resume ? 'thread/resume' : 'thread/start', params:{
          ...(config.resume && {threadId:config.resume}), cwd, model:config.model,
          approvalPolicy:'untrusted', approvalsReviewer:'user', sandbox:'read-only',
          config:{model_instructions_file:config.instructionsFile, mcp_servers:{vvpost:{
            url:config.mcpUrl, tool_timeout_sec:600,
            ...(config.mcpToken && {http_headers:{Authorization:'Bearer '+config.mcpToken}})
          }}}
        }})
      } else if (id === 2) {
        const thread = record(result.thread).id
        if (typeof thread !== 'string' || !thread) return finish('Missing Codex thread')
        this.thread = thread
        emit({kind:'session',id:thread})
        this.phase = 3
        this.write({id:3, method:'turn/start',params:{threadId:thread, input:[{type:'text',text}], effort:config.effort}})
      }
      return
    }
    if (msg.method === 'serverRequest/resolved') this.requests.delete(params.requestId as string | number)
    if (msg.method && (typeof id === 'number' || typeof id === 'string')) {
      const command = msg.method === 'item/commandExecution/requestApproval'
      const edit = msg.method === 'item/fileChange/requestApproval'
      if (!this.thread || params.threadId !== this.thread || !(command || edit)) {
        return this.write({id,error:{code:-32601,message:'Unsupported approval request'}})
      }
      const proposed = this.items.get(String(params.itemId))
      const reply = (allow: boolean) => this.write({id,result:{decision:allow?'accept':'decline'}})
      if (command && !params.command && !proposed?.command) return reply(false)
      if (edit && !proposed?.changes) return reply(false)
      this.ask(id, {tool:msg.method, ...params, proposed}, reply)
      return
    }
    if (!this.thread || params.threadId !== this.thread) return
    if (msg.method === 'item/started' && (item.type === 'commandExecution' || item.type === 'fileChange')) {
      this.items.set(String(item.id),item)
      emit({kind:'tool',name:String(item.type)})
    }
    if (msg.method === 'item/completed') {
      this.items.delete(String(item.id))
      if (item.type === 'agentMessage' && typeof item.text === 'string') emit({kind:'text',text:item.text})
    }
    if (msg.method === 'turn/completed') {
      const turn = record(params.turn)
      finish(turn.status === 'failed' ? String(record(turn.error).message || 'Codex error') : undefined)
    }
  }
}
