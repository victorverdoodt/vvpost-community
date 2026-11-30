import type { RunningWebhookServer } from '../webhooks/server'
import type { RunningTunnel } from '../webhooks/tunnel'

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
  io: { stderr: (t: string) => void; env: NodeJS.ProcessEnv; isTTY: boolean; signal?: AbortSignal },
  options: CliTunnelOptions
): Promise<{ tunnel: RunningTunnel; close: () => Promise<void> }> {
  const t = await import('../webhooks/tunnel')
  const env = io.env
  const cmd = await t.findDevtunnel({ env, userDataDir: options.userDataDir })
  if (!cmd) {
    throw new Error(
      [
        'devtunnel não encontrado. Instale o CLI da Microsoft e rode de novo:',
        '  Windows: winget install Microsoft.devtunnel (ou baixe https://aka.ms/TunnelsCliDownload/win-x64 como devtunnel.exe)',
        '  macOS: brew install --cask devtunnel   Linux: curl -sL https://aka.ms/DevTunnelCliInstall | bash',
        `  ou aponte ${t.DEVTUNNEL_ENV} para o executável. O app (painel Webhooks) também baixa o CLI.`
      ].join('\n')
    )
  }
  const account = await t.devtunnelAccount(cmd, env)
  if (!account.loggedIn) {
    if (!io.isTTY) throw new Error('o devtunnel não tem login nesta máquina: rode "devtunnel user login -d" (ou -g -d, GitHub) uma vez')
    io.stderr('Dev Tunnels: entre com a conta Microsoft (para GitHub, rode "devtunnel user login -g -d" antes).\n')
    const who = await t.devtunnelLogin(cmd, {
      provider: 'microsoft',
      env,
      ...(io.signal && { signal: io.signal }),
      onPrompt: (p) => io.stderr(`  Abra ${p.url} e digite o código ${p.code}\n`)
    })
    io.stderr(`  Login feito${who.account ? ` como ${who.account}` : ''}.\n`)
  }
  let tunnelId = options.tunnelId
  if (tunnelId === 'auto') tunnelId = (await t.workspaceTunnelId(options.userDataDir, workspaceDir))!
  if (tunnelId) await t.ensurePersistentTunnel(cmd, tunnelId, server.port, env)
  const tunnel = await t.hostTunnel(cmd, { port: server.port, env, ...(tunnelId && { tunnelId }) })
  const unexpose = server.exposeAt(tunnel.url)
  io.stderr(
    `Túnel ${tunnel.persistent ? `persistente ${tunnel.tunnelId}` : 'temporário'}: ${tunnel.url} → ${server.url}` +
      `${tunnel.inspectUrl ? `\n  Tráfego no Dev Tunnels: ${tunnel.inspectUrl}` : ''}\n`
  )
  let closing = false
  void tunnel.exited.then(({ code }) => {
    unexpose()
    if (!closing) io.stderr(`vvpost: o túnel caiu (devtunnel saiu com código ${code}); o servidor local continua\n`)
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
