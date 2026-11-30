import type { WebhookTunnelState } from '@shared/ipc'
import type { RunningWebhookServer } from './server'
import type { DevtunnelCommand, DevtunnelProvider, RunningTunnel } from './tunnel'
import { t } from '../i18n'

export interface AppTunnelDeps {
  userDataDir: () => string
  /** Pasta do workspace aberto (o túnel persistente é lembrado por ela). */
  workspaceDir: () => Promise<string | null>
  /** Liga o servidor de webhooks, se preciso, e devolve o que está rodando. */
  server: () => Promise<RunningWebhookServer>
  /** fetch do download do CLI (no app, net.fetch, com o proxy do sistema). */
  fetch?: typeof fetch
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  arch?: string
  onChange?: (state: WebhookTunnelState) => void
  /** Para testes: o devtunnel a rodar, no lugar da busca no PATH. */
  findCommand?: () => Promise<DevtunnelCommand | null>
}

/**
 * O Dev Tunnel do app: um por vez, preso ao servidor de webhooks. Nada roda o devtunnel até o
 * usuário pedir o túnel; o pedido que esbarra no CLI ausente ou no login fica guardado e segue
 * sozinho depois do download ou do login.
 */
export function createAppTunnel(deps: AppTunnelDeps) {
  const env = deps.env ?? process.env
  let state: WebhookTunnelState = { status: 'off', url: null, inspectUrl: null, persistent: false, tunnelId: null, account: null, canInstall: false }
  let running: { tunnel: RunningTunnel; unexpose: () => void } | null = null
  /** O túnel pedido e ainda não aberto (esperando o CLI ou o login). */
  let wanted: { persistent: boolean } | null = null
  let loginAbort: AbortController | null = null
  let generation = 0

  const tunnelModule = () => import('./tunnel')
  const set = (patch: Partial<WebhookTunnelState>) => {
    const { login: _, message: __, ...rest } = state
    state = { ...rest, ...patch }
    deps.onChange?.(get())
  }
  const get = (): WebhookTunnelState => ({ ...state })

  const findCli = async (): Promise<DevtunnelCommand | null> => {
    const tt = await tunnelModule()
    const cmd = deps.findCommand
      ? await deps.findCommand()
      : await tt.findDevtunnel({ env, userDataDir: deps.userDataDir(), ...(deps.platform && { platform: deps.platform }) })
    if (!cmd) {
      set({
        status: 'missingCli',
        canInstall: tt.devtunnelDownloadUrl(deps.platform, deps.arch) !== null,
        message: t('O CLI devtunnel da Microsoft não está instalado.')
      })
    }
    return cmd
  }

  const failed = (err: unknown) => set({ status: 'error', url: null, inspectUrl: null, message: (err as Error).message })

  async function start(cmd: DevtunnelCommand, persistent: boolean): Promise<void> {
    const tt = await tunnelModule()
    const mine = ++generation
    set({ status: 'starting', persistent })
    try {
      const server = await deps.server()
      const dir = persistent ? await deps.workspaceDir() : null
      if (persistent && !dir) throw new Error(t('Abra um workspace para usar o túnel persistente.'))
      const tunnelId = dir ? ((await tt.workspaceTunnelId(deps.userDataDir(), dir)) ?? undefined) : undefined
      if (tunnelId) await tt.ensurePersistentTunnel(cmd, tunnelId, server.port, env)
      const tunnel = await tt.hostTunnel(cmd, { port: server.port, env, ...(tunnelId && { tunnelId }) })
      if (mine !== generation) return void (await tunnel.close())
      running = { tunnel, unexpose: server.exposeAt(tunnel.url) }
      wanted = null
      set({ status: 'running', url: tunnel.url, inspectUrl: tunnel.inspectUrl, tunnelId: tunnel.tunnelId, persistent: tunnel.persistent })
      void tunnel.exited.then(({ code }) => {
        if (running?.tunnel !== tunnel) return
        running.unexpose()
        running = null
        set({ status: 'error', url: null, inspectUrl: null, message: t('O túnel caiu (o devtunnel saiu com código {code}). O servidor local continua ligado.', { code }) })
      })
    } catch (err) {
      if (mine !== generation) return
      if ((err as { code?: string }).code === 'DEVTUNNEL_LOGIN') {
        wanted = { persistent }
        return set({ status: 'needsLogin', account: null, message: (err as Error).message })
      }
      failed(err)
    }
  }

  async function open(persistent: boolean): Promise<void> {
    wanted = { persistent }
    set({ status: 'checking', persistent })
    try {
      const cmd = await findCli()
      if (!cmd) return
      const tt = await tunnelModule()
      const account = await tt.devtunnelAccount(cmd, env)
      if (!account.loggedIn) return set({ status: 'needsLogin', account: null })
      set({ account: account.account ?? null })
      await start(cmd, persistent)
    } catch (err) {
      failed(err)
    }
  }

  async function close(): Promise<void> {
    generation++
    wanted = null
    loginAbort?.abort()
    loginAbort = null
    const current = running
    running = null
    current?.unexpose()
    set({ status: 'off', url: null, inspectUrl: null })
    await current?.tunnel.close()
  }

  return {
    get,
    async setEnabled(input: { enabled: boolean; persistent?: boolean }): Promise<WebhookTunnelState> {
      if (!input.enabled) {
        await close()
        return get()
      }
      const persistent = input.persistent ?? state.persistent
      if (running && running.tunnel.persistent === persistent) return get()
      if (running) await close()
      await open(persistent)
      return get()
    },
    async login(provider: DevtunnelProvider): Promise<WebhookTunnelState> {
      loginAbort?.abort()
      const abort = new AbortController()
      loginAbort = abort
      try {
        const cmd = await findCli()
        if (!cmd) return get()
        const tt = await tunnelModule()
        set({ status: 'login' })
        const account = await tt.devtunnelLogin(cmd, {
          provider,
          env,
          signal: abort.signal,
          onPrompt: (login) => {
            if (loginAbort === abort) set({ status: 'login', login })
          }
        })
        if (loginAbort !== abort) return get()
        loginAbort = null
        set({ account: account.account ?? null, status: 'off' })
        if (wanted) await start(cmd, wanted.persistent)
      } catch (err) {
        if (loginAbort === abort) {
          loginAbort = null
          set({ status: 'needsLogin', message: (err as Error).message })
        }
      }
      return get()
    },
    async install(): Promise<WebhookTunnelState> {
      set({ status: 'installing' })
      try {
        const tt = await tunnelModule()
        await tt.installDevtunnel(deps.userDataDir(), {
          ...(deps.fetch && { fetch: deps.fetch }),
          ...(deps.platform && { platform: deps.platform }),
          ...(deps.arch && { arch: deps.arch })
        })
        if (wanted) await open(wanted.persistent)
        else set({ status: 'off', message: 'devtunnel instalado.' })
      } catch (err) {
        set({ status: 'missingCli', message: t('Não deu para baixar o devtunnel: {message}', { message: (err as Error).message }) })
      }
      return get()
    },
    /** O servidor de webhooks desligou: o túnel não tem para onde repassar. */
    close
  }
}

export type AppTunnel = ReturnType<typeof createAppTunnel>
