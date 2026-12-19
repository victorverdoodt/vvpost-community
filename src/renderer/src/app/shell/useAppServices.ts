import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { WORKSPACE_CHANGED } from '../../panels/useWorkspace'
import type { McpRelayState, McpRelayTunnel, McpServerState, MockServerState, ResourceUsage, SearchIndexState, SecretEngineState, WebhookServerState, WorkspaceInfo } from '@shared/ipc'
import { t } from '../../i18n'

const POLL_MS = 2000

export interface AppServices {
  usage: ResourceUsage | null
  engine: SecretEngineState | null
  mcp: McpServerState | null
  /** O modo relay do MCP (o túnel e o pareamento): só a tela do MCP mostra; a barra lê mcp.relay. */
  relay: McpRelayState | null
  webhooks: WebhookServerState | null
  search: SearchIndexState | null
  rebuildSearch: () => void
  mock: MockServerState | null
  workspace: WorkspaceInfo | null
  busy: 'engine' | 'mcp' | 'relay' | 'webhooks' | 'mock' | null
  toggleEngine: () => void
  /** Troca entre Local Mock e Cloud Proxy; ligado, o engine reinicia no outro modo. */
  setEngineMode: (mode: 'localMock' | 'enterpriseProxy') => void
  toggleMcp: () => void
  /** Ativa ou desliga o túnel do MCP. */
  toggleRelay: () => void
  /** Aprova ou recusa o pedido de acesso do chat; devolve a mensagem de erro, ou null. */
  decideRelay: (code: string, approve: boolean) => Promise<string | null>
  /** Revogar (um id ou 'all'), Trocar endereço e Ligar ao abrir: devolvem o problema, ou null. */
  configureRelayAgent: (id: string, name: string, projects: string[], controller: boolean) => Promise<string | null>
  revokeRelayAgent: (id: string) => Promise<string | null>
  rotateRelay: () => Promise<string | null>
  setRelayAutoStart: (on: boolean) => Promise<string | null>
  setRelayTunnel: (kind: McpRelayTunnel) => Promise<string | null>
  /** Cola o webhook do Slack da campainha (null tira). */
  setRelayBell: (webhook: string | null) => Promise<string | null>
  testRelayBell: () => Promise<string | null>
  setRelayBellGitHub: (repo: string) => Promise<string | null>
  toggleWebhooks: () => void
  toggleMock: () => void
  refresh: () => void
}

/**
 * Estado global do shell: memória, mock de Secret Managers, servidores MCP, de webhooks e de mock e workspace aberto.
 * Só lê o que o main já guarda; nenhum desses serviços é carregado por causa do polling.
 */
export function useAppServices(): AppServices {
  const [usage, setUsage] = useState<ResourceUsage | null>(null)
  const [engine, setEngine] = useState<SecretEngineState | null>(null)
  const [mcp, setMcp] = useState<McpServerState | null>(null)
  const [relay, setRelay] = useState<McpRelayState | null>(null)
  const [webhooks, setWebhooks] = useState<WebhookServerState | null>(null)
  const [search, setSearch] = useState<SearchIndexState | null>(null)
  const [mock, setMock] = useState<MockServerState | null>(null)
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null)
  const [busy, setBusy] = useState<'engine' | 'mcp' | 'relay' | 'webhooks' | 'mock' | null>(null)

  const refresh = useCallback(() => {
    void window.vvpost.getResourceUsage().then(setUsage)
    void window.vvpost.getSecretEngine().then(setEngine)
    void window.vvpost.getMcpServer().then(setMcp)
    void window.vvpost.getMcpRelay().then(setRelay)
    void window.vvpost.getWebhookServer().then(setWebhooks)
    void window.vvpost.getSearchIndex().then(setSearch)
    void window.vvpost.getMockServer().then(setMock)
    void window.vvpost.getWorkspaceInfo().then(setWorkspace)
  }, [])

  useEffect(() => {
    const poll = () => {
      // Sem polling com a janela oculta: não gastar CPU em segundo plano.
      if (!document.hidden) refresh()
    }
    // A primeira leitura ignora document.hidden: a janela nasce oculta até o ready-to-show, e
    // esperar o próximo ciclo deixava "Abrir workspace" na barra por até 2 s.
    refresh()
    const timer = setInterval(poll, POLL_MS)
    window.addEventListener('focus', poll)
    document.addEventListener('visibilitychange', poll)
    window.addEventListener(WORKSPACE_CHANGED, poll)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', poll)
      document.removeEventListener('visibilitychange', poll)
      window.removeEventListener(WORKSPACE_CHANGED, poll)
    }
  }, [refresh])

  const toggleEngine = useCallback(() => {
    setBusy('engine')
    void window.vvpost
      .setSecretEngine(engine?.status !== 'running')
      .then(setEngine)
      .finally(() => setBusy(null))
  }, [engine])

  const setEngineMode = useCallback((mode: 'localMock' | 'enterpriseProxy') => {
    setBusy('engine')
    void window.vvpost
      .setSecretEngineMode(mode)
      .then(setEngine)
      .finally(() => setBusy(null))
  }, [])

  const toggleMcp = useCallback(() => {
    setBusy('mcp')
    void window.vvpost
      .setMcpServer(mcp?.status !== 'running')
      .then(setMcp)
      .finally(() => setBusy(null))
  }, [mcp])

  const toggleRelay = useCallback(() => {
    setBusy('relay')
    const on = relay?.status === 'running' || relay?.status === 'ready'
    void window.vvpost
      .setMcpRelay(!on)
      .then((state) => {
        setRelay(state)
        void window.vvpost.getMcpServer().then(setMcp)
      })
      .finally(() => setBusy(null))
  }, [relay])

  const decideRelay = useCallback(async (code: string, approve: boolean) => {
    const r = await window.vvpost.decideMcpRelay(code, approve)
    if (r.ok) setRelay(r.value)
    else void window.vvpost.getMcpRelay().then(setRelay)
    return r.ok ? null : r.message
  }, [])

  const relayResult = useCallback(async (call: Promise<{ ok: true; value: McpRelayState } | { ok: false; message: string }>) => {
    const r = await call
    if (r.ok) setRelay(r.value)
    else void window.vvpost.getMcpRelay().then(setRelay)
    return r.ok ? null : r.message
  }, [])
  const configureRelayAgent = useCallback((id: string, name: string, projects: string[], controller: boolean) =>
    relayResult(window.vvpost.configureMcpRelayAgent(id, name, projects, controller)), [relayResult])
  const revokeRelayAgent = useCallback((id: string) => relayResult(window.vvpost.revokeMcpRelayAgent(id)), [relayResult])
  const rotateRelay = useCallback(() => relayResult(window.vvpost.rotateMcpRelay()), [relayResult])
  const setRelayAutoStart = useCallback((on: boolean) => relayResult(window.vvpost.setMcpRelayAutoStart(on)), [relayResult])
  const setRelayTunnel = useCallback((kind: McpRelayTunnel) => relayResult(window.vvpost.setMcpRelayTunnel(kind)), [relayResult])
  const setRelayBell = useCallback((webhook: string | null) => relayResult(window.vvpost.setMcpRelayBell(webhook)), [relayResult])
  const testRelayBell = useCallback(() => relayResult(window.vvpost.testMcpRelayBell()), [relayResult])
  const setRelayBellGitHub = useCallback((repo: string) => relayResult(window.vvpost.setMcpRelayBellGitHub(repo)), [relayResult])

  const toggleWebhooks = useCallback(() => {
    setBusy('webhooks')
    void window.vvpost
      .setWebhookServer(webhooks?.status !== 'running')
      .then(setWebhooks)
      .finally(() => setBusy(null))
  }, [webhooks])

  const rebuildSearch = useCallback(() => void window.vvpost.rebuildSearchIndex().then(setSearch), [])

  const toggleMock = useCallback(() => {
    setBusy('mock')
    void window.vvpost
      .setMockServer(mock?.status !== 'running')
      .then(setMock)
      .finally(() => setBusy(null))
  }, [mock])

  return { usage, engine, mcp, relay, webhooks, search, rebuildSearch, mock, workspace, busy, toggleEngine, setEngineMode, toggleMcp, toggleRelay, decideRelay, configureRelayAgent, revokeRelayAgent, rotateRelay, setRelayAutoStart, setRelayTunnel, setRelayBell, testRelayBell, setRelayBellGitHub, toggleWebhooks, toggleMock, refresh }
}

/** O mesmo estado do shell para os módulos (uma fonte de verdade: nada de polling próprio). */
export const AppServicesContext = createContext<AppServices | null>(null)

export function useServices(): AppServices {
  const services = useContext(AppServicesContext)
  if (!services) throw new Error(t('useServices fora do AppShell'))
  return services
}
