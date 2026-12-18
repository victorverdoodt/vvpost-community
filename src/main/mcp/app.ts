import { createAuthEngine } from '@vvpost/core/connectors/auth'
import { createHttpDispatcher } from '@vvpost/core/http/dispatcher'
import type { CentralAgentPolicy } from './central'
import { createActivityWriter } from './activity'
import type { AgentHistory } from './agent-runs'
import { agentProfileName, type McpAgentProfile } from '@shared/mcp-tools'
import { createMcpServer } from './server'
import type { McpDatabases, McpPlugins, McpWebhooks } from './tools'
import { DEFAULT_MCP_PORT, serveHttp } from './transports'
import { pairingGate, RELAY_INSTRUCTIONS, unlockTool, type McpPairing } from './pairing'

export interface RunningAppMcp {
  url: string
  port: number
  /** O app trocou de projeto no mesmo workspace: o servidor segue, e o agente conectado não perde a sessão. */
  setWorkspaceDir(dir: string): void
  /** Uma ação que só o app chama (McpServer.watch: a vigia da esteira para a campainha). */
  watch(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown> | null>
  close(): Promise<void>
}

export interface AppMcpOptions {
  port?: number
  token?: string
  /** O servidor de webhooks do app, se ligado (pode ligar e desligar com o MCP rodando). */
  webhooks?: () => McpWebhooks | null
  /** A política Enterprise da sessão aberta liga a detecção de dados pessoais (lida a cada chamada). */
  piiPolicy?: () => boolean
  /** Política do agente do Control Plane (com a conta corporativa do app). */
  central?: CentralAgentPolicy
  /** O histórico do app: as execuções do agente entram nele marcadas como dele. */
  history?: AgentHistory
  /** Os drivers de banco do app (query_database): o mesmo gerenciador de plugins da janela. */
  databases?: McpDatabases
  /** O catálogo de plugins (search_plugins). */
  plugins?: McpPlugins
  /** Os comandos dos plugins ligados, como ferramentas <namespace>_<comando>: o mesmo gerenciador da janela. */
  pluginCommands?: import('./plugin-command-tools').McpPluginCommands
  /** Onde o enviar_arquivo guarda as partes e os arquivos recebidos (<userData>/mcp-uploads). */
  uploadsDir?: string
  /** O resultado do VVBuilder para o agente: ver, juntar e trazer (resultado-tools.ts). */
  resultados?: import('./resultado-tools').McpResultados
  /** As configurações do app que a central (ou outro agente) muda por app_settings. */
  settings?: import('./settings-tool').McpAppSettings
  /** As travas da central (central/guard.ts): valem no servidor do perfil orchestrator, o que a central usa. */
  centralGuard?: () => import('./server').McpToolGuard | null
  /**
   * O modo relay (src/main/containers/relay.ts): o mesmo servidor completo, publicado por um túnel, atrás do gate
   * (relay-gate.ts: cinco ferramentas genéricas). Sem perfis nem o token do VVPOST_MCP_TOKEN; o segredo vai no caminho
   * (/<token>/mcp), o Host do túnel é aceito, e só o pareamento aprovado libera as ações (unlock).
   */
  relay?: AppMcpRelay
  log?: (line: string) => void
}

export interface AppMcpRelay {
  pairing: McpPairing
  /** O segredo do caminho (relay/secrets.json). */
  token: string
  /** O host do túnel aberto agora (Dev Tunnels ou Cloudflare). */
  trustHost: (host: string) => boolean
  /** A fila de pedidos da central para o agente do relay (relay/pedidos.ts). */
  queue?: import('../relay/pedidos').RelayPedidos
  /** As chaves de agente (relay/agentes.ts): a aprovação entrega uma, e unlock { chave } libera sozinho. */
  agents?: import('../relay/agentes').RelayAgentes
  /** A campainha (relay/campainha.ts) está ligada: o gate ensina o gatilho e diz que o agente pode dormir. */
  bell?: () => boolean
}

/**
 * Servidor MCP ligado pela barra de status do app: o mesmo servidor do
 * `out/main/mcp.js`, no transporte HTTP/SSE, servindo o workspace aberto. Tem
 * dispatcher e auth próprios: um token que o Quick Request já guardou em cache
 * nunca passou pelo Secret Sanitizer, então não pode ser reaproveitado pela IA.
 */
export async function startAppMcp(workspaceDir: string, options: AppMcpOptions = {}): Promise<RunningAppMcp> {
  // Proxy e TLS das configurações do app, mas sem o cookie jar: a sessão do usuário não vai para a IA.
  const client = await (await import('../http-settings')).httpClientConfig()
  const http = createHttpDispatcher({}, { ...client, cookies: null })
  // O nome do último cliente que se apresentou (initialize): vai na chave que a aprovação entrega.
  let clientName: string | undefined
  const relay = options.relay
  const serverOptions = {
    workspaceDir,
    http,
    auth: createAuthEngine(),
    ...(options.webhooks && { webhooks: options.webhooks }),
    ...(options.piiPolicy && { piiPolicy: options.piiPolicy }),
    ...(options.central && { central: options.central }),
    surface: 'app' as const,
    // O mesmo arquivo do stdio: o app mostra as chamadas do agente seja qual for o transporte.
    activity: createActivityWriter(workspaceDir),
    ...(options.history && { history: options.history }),
    ...(options.databases && { databases: options.databases }),
    ...(options.plugins && { plugins: options.plugins }),
    ...(options.pluginCommands && { pluginCommands: options.pluginCommands }),
    ...(options.settings && { settings: options.settings }),
    ...(options.uploadsDir && { uploadsDir: options.uploadsDir }),
    ...(options.resultados && { resultados: options.resultados }),
    // No relay, o gate: o chat vê unlock, instrucoes, listar_acoes, esquema e executar, e o resto vai por executar.
    ...(relay && {
      extraTools: [unlockTool(relay.pairing, { ...(relay.agents && { agents: relay.agents }), clientName: () => clientName })],
      access: pairingGate(relay.pairing),
      instructionsPrefix: RELAY_INSTRUCTIONS,
      relayGate: true,
      onClient: (name: string) => {
        clientName = name
      },
      ...(relay.queue && { relayQueue: relay.queue }),
      ...(relay.bell && { relayBell: relay.bell })
    }),
    ...(options.log && { log: options.log })
  }
  const server = createMcpServer(serverOptions)
  // Um servidor por perfil de agente (?profile= na URL), criado no primeiro pedido e com a mesma pasta do padrão.
  const byProfile = new Map<McpAgentProfile, ReturnType<typeof createMcpServer>>()
  let dir = workspaceDir
  const profiles = (name: string) => {
    const profile = agentProfileName(name)
    if (!profile) return null
    let s = byProfile.get(profile)
    if (!s) {
      // A central conecta no perfil orchestrator: ali valem as travas dela (regras da pessoa, tetos, disjuntor).
      const guard = profile === 'orchestrator' ? options.centralGuard : undefined
      byProfile.set(profile, (s = createMcpServer({ ...serverOptions, workspaceDir: dir, profile, ...(guard && { guard }) })))
    }
    return s
  }
  try {
    const running = await serveHttp(server, {
      // No relay, um servidor só (o completo): os perfis são para os agentes desta máquina.
      ...(!relay && { profiles }),
      port: options.port ?? DEFAULT_MCP_PORT,
      ...(!relay && options.token && { token: options.token }),
      ...(relay && { pathToken: relay.token, trustHost: relay.trustHost }),
      ...(options.log && { log: options.log })
    })
    return {
      url: running.url,
      port: running.port,
      setWorkspaceDir: (next) => {
        dir = next
        server.setWorkspaceDir(next)
        for (const s of byProfile.values()) s.setWorkspaceDir(next)
      },
      watch: (name, args, signal) => server.watch(name, args, signal),
      close: () => running.close().then(() => http.close())
    }
  } catch (err) {
    await http.close()
    throw err
  }
}
