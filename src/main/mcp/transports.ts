import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { conversationKey, inConversation } from './conversation'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Readable, Writable } from 'node:stream'
import type { GateCaller, OAuthGate } from './oauth'
import { headerMismatch, ProtocolError, requestedVersion } from './protocol'
import { handleText, RpcError, type JsonRpcResponse, type McpServer } from './server'

/** Porta padrão do transporte HTTP/SSE (o mock de Secret Managers usa a 4460). */
export const DEFAULT_MCP_PORT = 4470
/** Mensagem maior que isto é recusada: nenhuma chamada legítima de ferramenta chega perto. */
const MAX_MESSAGE_BYTES = 4 * 1024 * 1024
const KEEPALIVE_MS = 25_000
/** RFC 9728: metadados do recurso protegido (o MCP com OAuth). */
const METADATA_PATH = '/.well-known/oauth-protected-resource'

/**
 * Transporte stdio do MCP: uma mensagem JSON-RPC por linha. stdout é só do
 * protocolo; qualquer log vai para stderr. Resolve quando a entrada fecha.
 */
export function serveStdio(server: McpServer, input: Readable, output: Writable): Promise<void> {
  return new Promise((resolve) => {
    let buffer = ''
    let pending = Promise.resolve()
    const write = (payload: unknown) => {
      if (payload !== null) output.write(`${JSON.stringify(payload)}\n`)
    }
    input.setEncoding('utf8')
    input.on('data', (chunk: string) => {
      buffer += chunk
      if (buffer.length > MAX_MESSAGE_BYTES && !buffer.includes('\n')) {
        buffer = ''
        write({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'mensagem grande demais' } })
        return
      }
      let newline
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (!line) continue
        // Cada mensagem é tratada sem bloquear as próximas (ping no meio de um lote de cenários).
        const done = handleText(server, line).then(write)
        pending = pending.then(() => done).catch(() => {})
      }
    })
    input.on('end', () => void pending.finally(resolve))
    input.on('close', () => void pending.finally(resolve))
  })
}

export interface HttpTransportOptions {
  port?: number
  /** Só endereços de loopback: o servidor dá acesso às APIs do workspace com as credenciais do usuário. */
  host?: '127.0.0.1' | '::1' | 'localhost'
  /** Exige Authorization: Bearer <token> em toda requisição. */
  token?: string
  /**
   * OAuth do VVPost Enterprise (mcp.js --oauth): o token de cada cliente é conferido no Control
   * Plane e a chamada roda com a política de quem chamou. Não combina com token.
   */
  oauth?: OAuthGate
  /**
   * O servidor de um perfil de agente (`?profile=worker` na URL do /mcp ou do /sse, MCP_AGENT_PROFILES): cada papel com
   * as ferramentas e as instruções dele no mesmo endereço. Sem `profile`, ou com um desconhecido, o servidor padrão.
   */
  profiles?: (profile: string) => McpServer | null
  session?: (id: string, create: boolean) => McpServer | undefined
  endSession?: (id: string) => void
  sessionTrace?: (line: string) => void
  /**
   * O segredo no caminho (o modo relay: /<pathToken>/mcp): sem ele no começo do caminho, 404 (nem diz que o servidor
   * existe). A conferência é em tempo constante, e o resto do caminho segue as rotas de sempre.
   */
  pathToken?: string
  /**
   * Um Host (e Origin) de fora aceito além dos locais: o do túnel do relay, enquanto ele está aberto. Recebe o nome do
   * host em minúsculas, sem a porta.
   */
  trustHost?: (host: string) => boolean
  log?: (line: string) => void
}

export interface RunningHttpTransport {
  url: string
  port: number
  close(): Promise<void>
}

/**
 * Transportes HTTP do MCP, no mesmo servidor:
 * - Streamable HTTP (2025-03-26+): POST /mcp com a mensagem, resposta em JSON. Na era moderna (2026-07-28+),
 *   os headers MCP-Protocol-Version, Mcp-Method e Mcp-Name têm de bater com o corpo, e os erros de protocolo
 *   voltam com o status HTTP da spec (400 versão ou header, 404 método).
 * - HTTP+SSE (2024-11-05): GET /sse abre o stream e anuncia /messages?sessionId=...,
 *   onde o cliente faz POST; as respostas voltam pelo stream.
 * Só escuta em loopback e recusa Host e Origin que não sejam locais (DNS rebinding).
 */
export async function serveHttp(defaultServer: McpServer, options: HttpTransportOptions = {}): Promise<RunningHttpTransport> {
  const server = defaultServer
  const host = options.host ?? '127.0.0.1'
  const log = options.log ?? (() => {})
  const sessions = new Map<string, ServerResponse>()
  /** Com OAuth, de quem é cada stream SSE: o POST em /messages tem de vir do mesmo token. */
  const owners = new Map<string, string>()
  if (options.token && options.oauth) throw new Error('token e OAuth não combinam: com OAuth, cada cliente traz o próprio token')

  const http: Server = createServer((req, res) => {
    void route(req, res).catch((err: Error) => {
      log(`erro no transporte HTTP: ${server.sanitizer.text(err.message)}`)
      if (!res.headersSent) send(res, 500, { error: 'erro interno' })
      else res.end()
    })
  })

  const trusted = options.trustHost ?? (() => false)
  /** O começo dos caminhos anunciados (o endpoint do SSE): com o segredo no caminho, ele vai junto. */
  const prefix = options.pathToken ? `/${options.pathToken}` : ''

  async function route(req: IncomingMessage, res: ServerResponse) {
    if (!allowedHost(req.headers.host, trusted) || !allowedOrigin(req.headers.origin, trusted)) {
      return send(res, 403, { error: 'origem não permitida' })
    }
    if (options.token && !checkToken(req.headers.authorization, options.token)) {
      res.setHeader('WWW-Authenticate', 'Bearer')
      return send(res, 401, { error: 'token ausente ou inválido' })
    }
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (options.pathToken) {
      const rest = stripPathToken(url.pathname, options.pathToken)
      if (rest === null) return send(res, 404, { error: 'não encontrado' })
      url.pathname = rest
    }
    const gate = options.oauth
    if (!gate) return handle(req, res, url, null)
    // RFC 9728: o cliente MCP descobre aqui o IdP e o escopo, sem token.
    const base = `http://${req.headers.host}`
    if (req.method === 'GET' && (url.pathname === METADATA_PATH || url.pathname === `${METADATA_PATH}/mcp` || url.pathname === `${METADATA_PATH}/sse`)) {
      return send(res, 200, gate.metadata(`${base}${url.pathname.endsWith('/sse') ? '/sse' : '/mcp'}`))
    }
    const auth = await gate.authenticate(req.headers.authorization)
    if (!auth.ok) {
      const challenge = [`resource_metadata="${base}${METADATA_PATH}"`]
      if (req.headers.authorization) challenge.push(`error="${auth.error}"`, `error_description="${auth.description.replace(/["\\]/g, "'")}"`)
      if (auth.status !== 503) res.setHeader('WWW-Authenticate', `Bearer ${challenge.join(', ')}`)
      else res.setHeader('Retry-After', '30')
      return send(res, auth.status, { error: auth.error, error_description: auth.description })
    }
    return gate.run(auth.caller, () => handle(req, res, url, auth.caller))
  }

  // A conversa da chamada (conversation.ts) acompanha o atendimento: as liberações "nesta conversa" a leem.
  function handle(req: IncomingMessage, res: ServerResponse, url: URL, caller: GateCaller | null) {
    return inConversation(conversationKey(url, req.headers), () => handleIn(req, res, url, caller))
  }

  async function handleIn(req: IncomingMessage, res: ServerResponse, url: URL, caller: GateCaller | null) {
    const profile = url.searchParams.get('profile')
    let server = (profile && options.profiles?.(profile)) || defaultServer

    // Each compatibility URL is a separate bearer capability inside the authenticated tunnel.
    // Never select the last initialized agent by IP, User-Agent, or a missing header.
    const privateId = options.pathToken && options.session
      ? /^\/agent\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/mcp$/.exec(url.pathname)?.[1]
      : undefined
    const slot = privateId && 'agent:' + createHash('sha256').update(privateId).digest('hex')
    if (url.pathname === '/mcp' || slot) {
      if (req.method === 'POST') {
        const body = await readBody(req)
        if (body === null) return send(res, 413, { error: 'mensagem grande demais' })
        const controller = new AbortController()
        res.on('close', () => !res.writableFinished && controller.abort())
        let message: unknown
        try {
          message = JSON.parse(body)
        } catch {
          return send(res, 200, await handleText(server, body))
        }
        const mismatch = headerMismatch(req.headers, message)
        if (mismatch) {
          const id = (message as { id?: JsonRpcResponse['id'] }).id ?? null
          return send(res, 400, { jsonrpc: '2.0', id, error: { code: ProtocolError.HeaderMismatch, message: mismatch } })
        }
        if (options.session) {
          const method = (message as {method?: string} | null)?.method
          const init = method === 'initialize'
          const header = req.headers['mcp-session-id']
          if (options.sessionTrace) {
            res.once('finish', () => options.sessionTrace?.(
              'MCP ' + (init ? 'initialize' : 'POST') + ' · HTTP ' + res.statusCode +
              ' · Mcp-Session-Id in=' + (header !== undefined) + ' out=' + res.hasHeader('Mcp-Session-Id') +
              ' · mode=' + (slot ? 'agent' : 'standard')))
          }
          if (slot && header !== undefined) return send(res, 400, {error:'Unexpected session header on a private connector.'})
          const sid = slot || (init ? randomUUID() : header)
          if (typeof sid !== 'string') {
            // Discovery can be stateless. No tool is ever run on the shared server.
            if (method === 'notifications/initialized') return void res.writeHead(202).end()
            if (method === 'ping' || method === 'tools/list') {
              const discovery = await defaultServer.handle(message, controller.signal)
              if (!discovery) return void res.writeHead(202).end()
              return send(res, 200, discovery)
            }
            const error = 'Missing Mcp-Session-Id. In VVPost MCP, copy a private agent URL and reconnect this client.'
            if (method === 'tools/call') return send(res, 200, {jsonrpc:'2.0', id:(message as {id?: unknown}).id ?? null, result:{isError:true,content:[{type:'text',text:error}]}})
            return send(res, 400, { error })
          }
          if (!slot && !/^[0-9a-f-]{36}$/.test(sid)) return send(res, 404, { error: 'Unknown session.' })
          const selected = options.session(sid, init)
          if (!selected) return send(res, init ? 503 : 404, { error: 'Sessão indisponível. Inicialize novamente.' })
          if (init && !slot) {
            res.setHeader('Mcp-Session-Id', sid)
            res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id')
          }
          server = selected
        }
        const reply = slot
          ? await inConversation(slot, () => server.handle(message, controller.signal))
          : await server.handle(message, controller.signal)
        if (reply === null) {
          res.writeHead(202).end()
          return
        }
        return send(res, modernStatus(message, reply), reply)
      }
      if (req.method === 'DELETE') {
        const sid = slot || req.headers['mcp-session-id']
        if (typeof sid === 'string' && (slot || /^[0-9a-f-]{36}$/.test(sid))) options.endSession?.(sid)
        return void res.writeHead(200).end()
      }
      res.setHeader('Allow', 'POST, DELETE')
      return send(res, 405, { error: 'use POST' })
    }

    if (url.pathname === '/sse' && req.method === 'GET') {
      const id = randomUUID()
      if (options.session && !options.session(id, true)) return send(res, 503, { error: 'Sem sessão disponível.' })
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      })
      res.write(`event: endpoint\ndata: ${prefix}/messages?sessionId=${id}${profile ? `&profile=${encodeURIComponent(profile)}` : ''}\n\n`)
      sessions.set(id, res)
      if (caller) owners.set(id, caller.key)
      const keepalive = setInterval(() => res.write(': keepalive\n\n'), KEEPALIVE_MS)
      req.on('close', () => {
        clearInterval(keepalive)
        options.endSession?.(id)
        sessions.delete(id)
        owners.delete(id)
      })
      return
    }

    if (url.pathname === '/messages' && req.method === 'POST') {
      const stream = sessions.get(url.searchParams.get('sessionId') ?? '')
      if (!stream) return send(res, 404, { error: 'sessão SSE não encontrada; abra GET /sse de novo' })
      const owner = owners.get(url.searchParams.get('sessionId') ?? '')
      if (owner !== undefined && owner !== caller?.key) return send(res, 403, { error: 'a sessão SSE é de outro token' })
      if (options.session) {
        const selected = options.session(url.searchParams.get('sessionId') ?? '', false)
        if (!selected) return send(res, 404, { error: 'Sessão encerrada.' })
        server = selected
      }
      const body = await readBody(req)
      if (body === null) return send(res, 413, { error: 'mensagem grande demais' })
      res.writeHead(202).end()
      const reply = await handleText(server, body)
      if (reply !== null && !stream.writableEnded) stream.write(`event: message\ndata: ${JSON.stringify(reply)}\n\n`)
      return
    }

    if (url.pathname === '/' && req.method === 'GET') {
      return send(res, 200, { name: 'vvpost', transports: { streamableHttp: `${prefix}/mcp`, sse: `${prefix}/sse` }, ...(caller && { oauth: METADATA_PATH }) })
    }
    send(res, 404, { error: 'não encontrado' })
  }

  await new Promise<void>((resolve, reject) => {
    http.once('error', reject)
    http.listen(options.port ?? DEFAULT_MCP_PORT, host, () => {
      http.off('error', reject)
      resolve()
    })
  })
  const { port } = http.address() as AddressInfo
  const shown = host === '::1' ? '[::1]' : host
  return {
    url: `http://${shown}:${port}`,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        for (const stream of sessions.values()) stream.end()
        sessions.clear()
        owners.clear()
        http.close(() => resolve())
        http.closeAllConnections()
      })
  }
}

/** Na era moderna, o erro de versão vai com 400 e o de método com 404, para o cliente reconhecer o servidor moderno. */
function modernStatus(message: unknown, reply: JsonRpcResponse | JsonRpcResponse[]): number {
  if (Array.isArray(reply) || !reply.error || Array.isArray(message)) return 200
  const code = reply.error.code
  if (code === ProtocolError.UnsupportedProtocolVersion) return 400
  if (requestedVersion((message as { params?: unknown }).params) === undefined) return 200
  return code === RpcError.MethodNotFound ? 404 : 200
}

function send(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload))
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let tooBig = false
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_MESSAGE_BYTES) tooBig = true
      else chunks.push(chunk)
    })
    req.on('end', () => resolve(tooBig ? null : Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

const LOCAL_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

function hostnameOf(value: string): string {
  return value.startsWith('[') ? value.slice(0, value.indexOf(']') + 1) : value.split(':')[0]!
}

/** Um Host local, ou o do túnel que o servidor aceita agora (trustHost). */
function allowedHost(host: string | undefined, trusted: (host: string) => boolean): boolean {
  if (!host) return false
  const name = hostnameOf(host.toLowerCase())
  return LOCAL_HOSTNAMES.has(name) || (!name.startsWith('[') && trusted(name))
}

/** Clientes MCP não mandam Origin; um navegador sempre manda. Só páginas locais (ou do túnel aceito) passam. */
function allowedOrigin(origin: string | undefined, trusted: (host: string) => boolean): boolean {
  if (origin === undefined) return true
  try {
    const url = new URL(origin)
    const name = url.hostname.toLowerCase()
    return LOCAL_HOSTNAMES.has(name) || LOCAL_HOSTNAMES.has(`[${name}]`) || (url.protocol === 'https:' && trusted(name))
  } catch {
    return false
  }
}

/**
 * O caminho sem o segredo do começo (/<token>/mcp vira /mcp), ou null quando o primeiro trecho não é o segredo. Os dois
 * lados passam pelo SHA-256 antes do timingSafeEqual: o tamanho do que veio não muda o tempo da conferência.
 */
export function stripPathToken(pathname: string, token: string): string | null {
  if (!pathname.startsWith('/')) return null
  const slash = pathname.indexOf('/', 1)
  const first = slash === -1 ? pathname.slice(1) : pathname.slice(1, slash)
  const rest = slash === -1 ? '' : pathname.slice(slash)
  const given = createHash('sha256').update(first).digest()
  const expected = createHash('sha256').update(token).digest()
  if (!timingSafeEqual(given, expected)) return null
  return rest || '/'
}

function checkToken(header: string | undefined, token: string): boolean {
  const given = Buffer.from(/^Bearer\s+(.+)$/i.exec(header ?? '')?.[1] ?? '')
  const expected = Buffer.from(token)
  return given.length === expected.length && timingSafeEqual(given, expected)
}
