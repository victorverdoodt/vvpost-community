import { t } from '../i18n'
import { toolHint, type CentralEvent } from './adapters'

/**
 * A central numa CLI que fala ACP (Agent Client Protocol: Gemini CLI, OpenCode, GitHub Copilot CLI). Sem processo: o
 * runner em session.ts abre a CLI, passa cada linha da saída a `line` e escreve na entrada o que `write` recebe.
 *
 * O que ele faz: initialize (sem fs nem terminal do lado do cliente: a CLI usa as ferramentas dela), session/load para
 * continuar a sessão (quando a CLI sabe) ou session/new, os dois com o MCP do app por HTTP, o modelo pedido quando a CLI
 * o lista, e um session/prompt por mensagem. O ACP não tem prompt de sistema: as instruções da central vão no começo da
 * primeira mensagem de cada processo, para valerem também na sessão retomada com regras novas. Parar manda o
 * session/cancel e a sessão continua de pé.
 *
 * Permissões (session/request_permission): leitura, busca e as ferramentas do MCP do app passam; edição, terminal,
 * apagar e mover dependem do modo. Com a esteira a central não edita nem roda comando (isso vira frente); sem ela, edita
 * sozinha ("auto") ou pergunta à pessoa a cada ação ("ask").
 */

export type AcpPolicy = 'leitura' | 'livre' | 'perguntar'

export interface AcpOptions {
  cwd: string
  mcpName: string
  mcpUrl: string
  mcpToken?: string
  model?: string
  resume?: string
  /** O prompt de sistema da central, que vai no começo da primeira mensagem deste processo. */
  instructions: string
  policy: AcpPolicy
  write(packet: Record<string, unknown>): void
  emit(ev: CentralEvent): void
  /** A decisão da pessoa sobre uma ação (política "perguntar"); sem ela, a ação é negada. */
  askPerson?(id: string | number, input: Record<string, unknown>, reply: (allow: boolean) => void): void
}

/** O tipo de ferramenta do ACP que só lê. */
const READ_KINDS = new Set(['read', 'search', 'think', 'fetch'])
/** O que muda a pasta ou roda comando: decide a política. */
const WRITE_KINDS = new Set(['edit', 'delete', 'move', 'execute'])
const ALLOW = ['allow_once', 'allow_always']
const REJECT = ['reject_once', 'reject_always']
export const ACP_PROTOCOL_VERSION = 1

type Packet = Record<string, unknown>
const record = (v: unknown): Packet => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Packet) : {})

/** O texto de um bloco de conteúdo do ACP (ou de uma lista deles). */
export function acpText(content: unknown): string {
  if (Array.isArray(content)) return content.map(acpText).filter(Boolean).join('\n')
  const c = record(content)
  if (c['type'] === 'text') return typeof c['text'] === 'string' ? c['text'] : ''
  if (c['type'] === 'content') return acpText(c['content'])
  return ''
}

/** A pista da ferramenta para a tela: o rawInput quando há, senão o caminho do primeiro arquivo. */
function hintOf(u: Packet): string | undefined {
  const fromInput = toolHint(u['rawInput'])
  if (fromInput) return fromInput
  const loc = Array.isArray(u['locations']) ? record(u['locations'][0]) : {}
  return typeof loc['path'] === 'string' ? loc['path'].slice(0, 80) : undefined
}

/** O nome da ferramenta para a tela: o título sem o sufixo do servidor MCP que o Gemini põe ("x (vvpost MCP Server)"). */
export function acpToolName(u: Packet): string {
  const raw = String(u['title'] || u['kind'] || 'ferramenta')
  return (
    raw
      .replace(/\s*\([^)]*MCP Server\)\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 80) || 'ferramenta'
  )
}

/** A política decide um pedido de permissão: allow, reject ou ask (pergunta à pessoa). */
export function acpDecision(kind: unknown, policy: AcpPolicy): 'allow' | 'reject' | 'ask' {
  const k = typeof kind === 'string' ? kind : 'other'
  if (READ_KINDS.has(k)) return 'allow'
  if (!WRITE_KINDS.has(k)) return 'allow' // as do MCP do app (other), que a central usa sem pedir, como no Claude Code
  if (policy === 'livre') return 'allow'
  return policy === 'perguntar' ? 'ask' : 'reject'
}

export class AcpClient {
  private next = 1
  /** Os pedidos em curso, pelo id: o que fazer com a resposta. */
  private calls = new Map<number, { method: string; done(result: Packet): void; fail(message: string): void }>()
  private session: string | null = null
  private loading = false
  private text = ''
  private ready = false
  private queued: string | null = null
  private sentInstructions = false
  private turn = false
  private cancelled = false

  constructor(private o: AcpOptions) {}

  /** Abre a sessão e manda a primeira mensagem. */
  start(text: string): void {
    this.queued = text
    this.turn = true
    this.call(
      'initialize',
      {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false
        }
      },
      (init) => this.open(init)
    )
  }

  /** Uma mensagem nova na sessão aberta (quem chama espera o turno anterior acabar: o ACP não recebe no meio). */
  prompt(text: string): void {
    this.turn = true
    this.cancelled = false
    if (!this.ready || !this.session) {
      this.queued = this.queued ? `${this.queued}\n\n${text}` : text
      return
    }
    const body = this.sentInstructions ? text : `${this.o.instructions}\n\n---\n\n${text}`
    this.sentInstructions = true
    this.call('session/prompt', { sessionId: this.session, prompt: [{ type: 'text', text: body }] }, (r) => this.ended(r))
  }

  /** Parar: o turno acaba com stopReason "cancelled" e a sessão continua. */
  cancel(): boolean {
    if (!this.session || !this.turn) return false
    this.cancelled = true
    this.o.write({
      jsonrpc: '2.0',
      method: 'session/cancel',
      params: { sessionId: this.session }
    })
    return true
  }

  /** Uma linha da saída da CLI. */
  line(line: string): void {
    const s = line.trim()
    if (!s.startsWith('{')) return
    let msg: Packet
    try {
      msg = record(JSON.parse(s))
    } catch {
      return
    }
    const method = typeof msg['method'] === 'string' ? msg['method'] : undefined
    const id = msg['id']
    if (method && (typeof id === 'number' || typeof id === 'string')) return this.request(id, method, record(msg['params']))
    if (method) return this.notification(method, record(msg['params']))
    if (typeof id !== 'number') return
    const call = this.calls.get(id)
    if (!call) return
    this.calls.delete(id)
    if (msg['error'] !== undefined) {
      const err = record(msg['error'])
      return call.fail(String(err['message'] ?? 'erro').slice(0, 500))
    }
    call.done(record(msg['result']))
  }

  private call(method: string, params: Packet, done: (r: Packet) => void, fail?: (message: string) => void): void {
    const id = this.next++
    this.calls.set(id, {
      method,
      done,
      fail: fail ?? ((m) => this.finish(`${method}: ${m}`))
    })
    this.o.write({ jsonrpc: '2.0', id, method, params })
  }

  private mcpServers(): Packet[] {
    const headers = this.o.mcpToken ? [{ name: 'Authorization', value: `Bearer ${this.o.mcpToken}` }] : []
    return [{ type: 'http', name: this.o.mcpName, url: this.o.mcpUrl, headers }]
  }

  private open(init: Packet): void {
    const caps = record(init['agentCapabilities'])
    if (record(caps['mcpCapabilities'])['http'] !== true) return this.finish(t('A CLI não aceita o MCP do app por HTTP no ACP. Atualize a CLI.'))
    const params = { cwd: this.o.cwd, mcpServers: this.mcpServers() }
    const fresh = () =>
      this.call(
        'session/new',
        params,
        (r) => this.opened(String(r['sessionId'] ?? ''), r),
        (m) => this.finish(m)
      )
    if (this.o.resume && caps['loadSession'] === true) {
      // A CLI repete a conversa antiga em avisos: fora da tela.
      this.loading = true
      this.call(
        'session/load',
        { ...params, sessionId: this.o.resume },
        (r) => {
          this.loading = false
          this.opened(this.o.resume!, r)
        },
        () => {
          this.loading = false
          fresh()
        }
      )
      return
    }
    fresh()
  }

  private opened(id: string, r: Packet): void {
    if (!id) return this.finish(t('A CLI não abriu a sessão.'))
    this.session = id
    this.o.emit({ kind: 'session', id })
    const go = () => {
      this.ready = true
      const text = this.queued
      this.queued = null
      if (text !== null) this.prompt(text)
    }
    const model = this.o.model
    if (!model) return go()
    // O seletor de modelo do ACP: a lista "models" (session/set_model) ou a opção de categoria model (configOptions).
    const models = record(r['models'])
    const listed = Array.isArray(models['availableModels']) && (models['availableModels'] as unknown[]).some((m) => record(m)['modelId'] === model)
    if (listed) return this.call('session/set_model', { sessionId: id, modelId: model }, go, go)
    const option = (Array.isArray(r['configOptions']) ? (r['configOptions'] as unknown[]) : []).map(record).find((c) => c['category'] === 'model')
    const has = option && Array.isArray(option['options']) && (option['options'] as unknown[]).some((v) => record(v)['value'] === model)
    if (option && has) return this.call('session/set_config_option', { sessionId: id, configId: option['id'], value: model }, go, go)
    go()
  }

  private ended(r: Packet): void {
    const reason = r['stopReason']
    if (reason === 'refusal') return this.finish(t('A CLI recusou o pedido.'))
    this.finish(undefined, reason === 'cancelled' || this.cancelled)
  }

  private finish(error?: string, cancelled = false): void {
    this.flush()
    if (!this.turn) return
    this.turn = false
    this.cancelled = false
    this.o.emit({ kind: 'turnEnd', ...(error && !cancelled && { error }) })
  }

  /** O texto que veio em pedaços vira uma mensagem antes da ferramenta seguinte ou no fim do turno. */
  private flush(): void {
    const text = this.text.trim()
    this.text = ''
    if (text) this.o.emit({ kind: 'text', text })
  }

  private notification(method: string, params: Packet): void {
    if (method !== 'session/update' || this.loading) return
    if (this.session && params['sessionId'] !== undefined && params['sessionId'] !== this.session) return
    const u = record(params['update'])
    const kind = u['sessionUpdate']
    if (kind === 'agent_message_chunk') this.text += acpText(u['content'])
    else if (kind === 'tool_call') {
      this.flush()
      const hint = hintOf(u)
      this.o.emit({
        kind: 'tool',
        name: acpToolName(u),
        ...(hint && { hint })
      })
    } else if (kind === 'usage_update' && typeof u['used'] === 'number' && u['used'] > 0) this.o.emit({ kind: 'context', tokens: u['used'] })
  }

  /** Um pedido da CLI ao cliente: só permissão; fs e terminal não são oferecidos. */
  private request(id: string | number, method: string, params: Packet): void {
    if (method !== 'session/request_permission') {
      this.o.write({
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `o cliente não oferece ${method}` /* i18n-ignore: protocolo */ }
      })
      return
    }
    const options = (Array.isArray(params['options']) ? (params['options'] as unknown[]) : []).map(record)
    const pick = (kinds: string[]) => kinds.map((k) => options.find((o) => o['kind'] === k)).find(Boolean)
    const reply = (allow: boolean) => {
      const chosen = pick(allow ? ALLOW : REJECT)
      this.o.write({
        jsonrpc: '2.0',
        id,
        result: {
          outcome: chosen ? { outcome: 'selected', optionId: chosen['optionId'] } : { outcome: 'cancelled' }
        }
      })
    }
    const call = record(params['toolCall'])
    const decision = acpDecision(call['kind'], this.o.policy)
    if (decision !== 'ask') return reply(decision === 'allow')
    if (!this.o.askPerson) return reply(false)
    this.o.askPerson(
      id,
      {
        tool: acpToolName(call),
        kind: call['kind'] ?? 'other',
        input: call['rawInput'] ?? null,
        locations: call['locations'] ?? []
      },
      reply
    )
  }
}
