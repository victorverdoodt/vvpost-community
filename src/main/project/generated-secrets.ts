import { REQUIRED_SECRET } from '@vvpost/schemas'
import type { LoadedWorkspace } from '@vvpost/core/connectors/workspace'
import { isProtectedEnvironment } from '@vvpost/core/policy/protected'
import { generateSecret as generateValue, secretSize, type SecretFormat } from '@vvpost/core/secret-gen'
import { destinationKey, readVaultGenerated, writeGeneratedSecret } from '@vvpost/core/vault'
import { connectorReach } from './destinations'
import { t } from '../i18n'

/**
 * `vvpost secrets gen` (e o mesmo pelo vvpost_cli do MCP): o agente que precisa de uma chave que ainda não existe
 * pede ao VVPost para gerar o valor e gravar no cofre local, sem ver o valor e sem esperar a pessoa preencher.
 *
 * Só para o que o próprio projeto define. Recusa:
 * - variável que o ambiente não declara como segredo (a declaração é edição do projeto, revisável);
 * - ambiente protegido (produção): lá o valor é da pessoa;
 * - segredo que já tem valor gravado por alguém (a pessoa, o CI, o motor); um gerado só troca com `rotate`;
 * - segredo que algum conector manda para fora desta máquina: quem recebe em outro host é um terceiro (API externa,
 *   servidor compartilhado), que não conhece um valor inventado aqui. Esse é da pessoa: `vvpost secrets set`.
 *
 * O segredo gerado nasce com os destinos aprovados de agora, só os locais (ou nenhum): se um conector passar a mandá-lo
 * para outro host, o envio para até a pessoa aprovar (`vvpost secrets approve`), em vez de aprovar sozinho no primeiro
 * envio como um segredo antigo sem destino.
 */
export interface GenerateSecretRequest {
  environmentId: string
  variable: string
  format: SecretFormat
  size?: number
  rotate?: boolean
}

export interface GenerateSecretResult {
  environmentId: string
  variable: string
  format: SecretFormat
  /** Caracteres do valor gravado (o valor nunca sai). */
  length: number
  rotated: boolean
  /** Origens locais para onde o segredo já pode ir (vazio: nenhum conector o usa ainda). */
  destinations: string[]
  /** Chave assimétrica (rsa, ec, ed25519): a pública em PEM, que não é segredo e serve a quem verifica. */
  publicKey?: string
}

export class GenerateSecretError extends Error {}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0', 'host.docker.internal'])

/** Origem desta máquina: loopback, *.localhost ou o host do Docker. Texto que não vira URL não é local. */
export function isLocalOrigin(origin: string): boolean {
  let host: string
  try {
    host = new URL(origin).hostname.toLowerCase()
  } catch {
    return false
  }
  return LOOPBACK_HOSTS.has(host) || host.endsWith('.localhost') || /^127(\.\d{1,3}){3}$/.test(host)
}

/** Para onde os conectores mandariam o segredo neste ambiente, se ele tivesse valor. */
function reachOf(ws: Pick<LoadedWorkspace, 'connectors' | 'environments'>, envId: string, variable: string): { connector: string; origins: string[] }[] {
  const vault = { [envId]: { [variable]: 'x' } }
  const out: { connector: string; origins: string[] }[] = []
  for (const id of ws.connectors.keys()) {
    const reach = connectorReach(ws, vault, id, envId)
    if (reach?.secrets.includes(variable)) out.push({ connector: id, origins: reach.origins })
  }
  return out
}

export async function generateSecret(ws: Pick<LoadedWorkspace, 'dir' | 'connectors' | 'environments'>, req: GenerateSecretRequest): Promise<GenerateSecretResult> {
  const { environmentId: envId, variable, format } = req
  const env = ws.environments.get(envId)
  if (!env) throw new GenerateSecretError(t('ambiente "{id}" não existe ({available})', { id: envId, available: [...ws.environments.keys()].join(', ') || t('nenhum ambiente') }))
  const declared = env.variables[variable]
  if (!declared || !(declared.isSecret || declared.value === REQUIRED_SECRET)) {
    throw new GenerateSecretError(
      declared
        ? t('{variable} não é secreta em {env}; marque "isSecret": true e "value": "__REQUIRED_SECRET__" no ambiente antes de gravar o valor no cofre', { variable, env: envId })
        : t('{env} não declara {variable}; declare a variável com "isSecret": true no ambiente', { variable, env: envId })
    )
  }
  if (isProtectedEnvironment(env)) {
    throw new GenerateSecretError(t('{env} é um ambiente protegido (produção): o valor de {variable} vem da pessoa (vvpost secrets set)', { env: envId, variable }))
  }
  const size = secretSize(format, req.size)
  if ('error' in size) throw new GenerateSecretError(size.error)

  const key = destinationKey(envId, variable)
  const { secrets, destinations, generated } = await readVaultGenerated(ws.dir)
  const current = secrets[envId]?.[variable]
  const hasValue = current !== undefined && current !== '' && current !== REQUIRED_SECRET
  if (hasValue && !generated[key]) {
    throw new GenerateSecretError(t('{env}/{variable} já tem um valor gravado pela pessoa; o VVPost não troca (vvpost secrets rm antes, se for para gerar)', { env: envId, variable }))
  }
  if (hasValue && !req.rotate) {
    throw new GenerateSecretError(t('{env}/{variable} já foi gerado; --rotate gera outro valor', { env: envId, variable }))
  }

  const reach = reachOf(ws, envId, variable)
  const external = reach.flatMap((r) => r.origins.filter((o) => !isLocalOrigin(o)).map((o) => `${r.connector} → ${o}`))
  if (external.length) {
    throw new GenerateSecretError(
      t('{variable} vai para fora desta máquina ({where}): é credencial de quem recebe, não dá para inventar. A pessoa grava: vvpost secrets set {env} {variable}', {
        variable,
        where: external.join(', '),
        env: envId
      })
    )
  }
  // Segredo que já tinha destinos aprovados (rotação) fica com eles; o novo nasce só com os locais de agora.
  const local = [...new Set(reach.flatMap((r) => r.origins))].sort()
  const { value, publicKey } = await generateValue(format, size.size)
  await writeGeneratedSecret(ws.dir, { environmentId: envId, variable, value, format, destinations: local })
  return { environmentId: envId, variable, format, length: value.length, rotated: hasValue, destinations: destinations[key] ?? local, ...(publicKey && { publicKey }) }
}
