import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { enclosingProjectDir } from '@vvpost/core/projects'
import { setSharedConnectors, type SharedConnector } from '@vvpost/core/connectors/shared'
import { readCatalogFile } from '../cli/catalog'
import { sharedConnectors, type AgentSession, type FeaturePolicySession } from '../enterprise/control-plane'
import { safeOpen } from '../enterprise/identity'
import { applyFeaturePolicy, openFeaturePolicy } from '../enterprise/features'
import { readOrganization } from '../enterprise/organization'
import { loadEnterpriseModule, type OrganizationRef } from '../secret-engine/backend'
import { centralAgentPolicy, openAgentSession, unavailableSession, type CentralAgentPolicy } from './central'

export interface AgentPolicy {
  session: AgentSession | null
  central: CentralAgentPolicy | null
  features: FeaturePolicySession | null
  /** A organização que o workspace declara (.vvpost/organization.json), para o MCP com OAuth. */
  declared: OrganizationRef | null
  close(): Promise<void>
}

/**
 * O que vale para o agente antes de qualquer ferramenta, igual no servidor MCP (mcp.js) e no `vvpost call`:
 * os conectores compartilhados (--catalog e o catálogo central), a política do agente do Control Plane
 * (módulo Enterprise, com o login corporativo) e os recursos que a organização desligou. Um caminho só, para
 * o terminal não virar uma porta com menos travas que o MCP.
 */
export async function openAgentPolicy(
  workspaceDir: string,
  options: { catalog?: readonly string[]; log: (line: string) => void; cwd?: string; /** false: sem a sessão do agente do processo (o MCP com OAuth abre uma por chamador). */ agent?: boolean }
): Promise<AgentPolicy> {
  const fromFiles: SharedConnector[] = []
  for (const path of options.catalog ?? []) fromFiles.push(...(await readCatalogFile(resolve(options.cwd ?? process.cwd(), path))))
  setSharedConnectors(async () => [...fromFiles, ...(await sharedConnectors().catch(() => []))])
  // A organização que o workspace declara (.vvpost/organization.json): o projeto vence a raiz.
  const declared = await readOrganization([...new Set([workspaceDir, enclosingProjectDir(workspaceDir) === workspaceDir ? dirname(workspaceDir) : workspaceDir])])
  let session: AgentSession | null = null
  if (options.agent !== false) {
    try {
      session = await openAgentSession({ surface: 'stdio', openExternal: safeOpen(openInBrowser(options.log)) }, loadEnterpriseModule, declared)
    } catch (err) {
      session = unavailableSession(`módulo Enterprise: ${(err as Error).message}`)
    }
  }
  const central = session ? centralAgentPolicy(session, options.log) : null
  // Recursos desligados pela organização (o próprio MCP, webhooks, nó Python...): segue o login acima.
  const features = await openFeaturePolicy({ surface: 'stdio' }, loadEnterpriseModule, declared)
  applyFeaturePolicy(features)
  await features?.ready()
  return {
    session,
    central,
    features,
    declared,
    close: async () => {
      await Promise.all([session?.close(), features?.close()])
    }
  }
}

/** O login corporativo do stdio: a URL vai para o log (o cliente de IA mostra) e o navegador padrão abre. */
function openInBrowser(log: (line: string) => void): (url: string) => Promise<void> {
  return async (url) => {
    log(`login corporativo do VVPost Enterprise: ${url}`)
    const [cmd, args] =
      // rundll32 no Windows: o cmd /c start interpretaria os & da query.
      process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]]
    try {
      spawn(cmd, args as string[], { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref()
    } catch {
      // sem navegador: a URL ficou no log
    }
  }
}
