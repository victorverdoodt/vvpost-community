import type { RunningWebhookServer } from '../webhooks/server'
import type { RunningTunnel } from '../webhooks/tunnel'
import { t } from '../i18n'

export interface CliTunnelOptions {
  /** Persistente: o id, ou "auto" para o do workspace (o mesmo do app). Sem ele, temporário. */
  tunnelId?: string
  userDataDir: string
}

/**
 * `vvpost webhooks --tunnel`: abre um Dev Tunnel para o servidor local e escreve a URL pública.
 * Sem login no devtunnel, faz o login por código no terminal (num pipe ou no CI, explica e falha:
 * ali ninguém vai digitar o código).
 */
export async function openCliTunnel(
  server: RunningWebhookServer,
  workspaceDir: string,
  io: { stderr: (text: string) => void; env: NodeJS.ProcessEnv; isTTY: boolean; signal?: AbortSignal },
  options: CliTunnelOptions
): Promise<{ tunnel: RunningTunnel; close: () => Promise<void> }> {
  const dt = await import('../webhooks/tunnel')
  const env = io.env
  const cmd = await dt.findDevtunnel({ env, userDataDir: options.userDataDir })
  if (!cmd) {
    throw new Error(
      [
        t('devtunnel não encontrado. Instale o CLI da Microsoft e rode de novo:'),
        `  ${t('Windows: winget install Microsoft.devtunnel (ou baixe https://aka.ms/TunnelsCliDownload/win-x64 como devtunnel.exe)')}`,
        '  macOS: brew install --cask devtunnel   Linux: curl -sL https://aka.ms/DevTunnelCliInstall | bash',
        `  ${t('ou aponte {env} para o executável. O app (painel Webhooks) também baixa o CLI.', { env: dt.DEVTUNNEL_ENV })}`
      ].join('\n')
    )
  }
  const account = await dt.devtunnelAccount(cmd, env)
  if (!account.loggedIn) {
    if (!io.isTTY) throw new Error(t('o devtunnel não tem login nesta máquina: rode "devtunnel user login -d" (ou -g -d, GitHub) uma vez'))
    io.stderr(`${t('Dev Tunnels: entre com a conta Microsoft (para GitHub, rode "devtunnel user login -g -d" antes).')}\n`)
    const who = await dt.devtunnelLogin(cmd, {
      provider: 'microsoft',
      env,
      ...(io.signal && { signal: io.signal }),
      onPrompt: (p) => io.stderr(`  ${t('Abra {url} e digite o código {code}', { url: p.url, code: p.code })}\n`)
    })
    io.stderr(`  ${who.account ? t('Login feito como {account}.', { account: who.account }) : t('Login feito.')}\n`)
  }
  let tunnelId = options.tunnelId
  if (tunnelId === 'auto') tunnelId = (await dt.workspaceTunnelId(options.userDataDir, workspaceDir))!
  if (tunnelId) await dt.ensurePersistentTunnel(cmd, tunnelId, server.port, env)
  const tunnel = await dt.hostTunnel(cmd, { port: server.port, env, ...(tunnelId && { tunnelId }) })
  const unexpose = server.exposeAt(tunnel.url)
  io.stderr(
    `${tunnel.persistent ? t('Túnel persistente {id}', { id: tunnel.tunnelId }) : t('Túnel temporário')}: ${tunnel.url} → ${server.url}` +
      `${tunnel.inspectUrl ? `\n  ${t('Tráfego no Dev Tunnels: {url}', { url: tunnel.inspectUrl })}` : ''}\n`
  )
  let closing = false
  void tunnel.exited.then(({ code }) => {
    unexpose()
    if (!closing) io.stderr(`vvpost: ${t('o túnel caiu (devtunnel saiu com código {code}); o servidor local continua', { code })}\n`)
  })
  return {
    tunnel,
    close: async () => {
      closing = true
      unexpose()
      await tunnel.close()
    }
  }
}
