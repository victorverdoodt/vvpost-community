import { FEATURE_IDS, setFeaturePolicy, type FeaturePolicy } from '@vvpost/core/policy/features'
import { setDatabaseCredentials, setDatabaseObserver, setDatabasePolicy, type DatabasePolicy } from '@vvpost/core/database/governance'
import { setPluginObserver, setPluginPolicy, type PluginPolicy } from '@vvpost/core/policy/plugins'
import { setTlsPolicy, type TlsPolicy } from '@vvpost/core/policy/tls'
import type { FeaturePolicySession, FeaturePolicyState } from './control-plane'
import { EnterpriseModuleMissingError, loadEnterpriseModule, type EnterpriseSecretsModule, type OrganizationRef } from '../secret-engine/backend'
import { t } from '../i18n'

/**
 * Recursos desligados pela organização (docs/control-plane.md, "Recursos desligados"): a sessão
 * do módulo Enterprise diz o que a política central desligou, e o core recusa o recurso no app,
 * no CLI e no MCP (assertFeature em @vvpost/core/policy/features). Como a política do agente,
 * com o workspace declarando a organização não há "sem política": ou ela vale, ou todos os
 * recursos da lista ficam desligados até ela chegar.
 */

/** O que o core aplica para um estado da sessão; null quando só a variável de ambiente vale. */
export function featurePolicyOf(state: FeaturePolicyState): FeaturePolicy | null {
  if (state.status === 'none') return null
  if (state.status === 'unavailable') return { disabled: FEATURE_IDS, source: t('política da organização, indisponível ({reason})', { reason: state.reason }) }
  const when = state.cached ? t(', cópia de {x1}', { x1: state.fetchedAt.slice(0, 16).replace('T', ' ') }) : ''
  return { disabled: state.disabled, source: t('política da organização ({source}{when})', { source: state.source, when }) }
}

/**
 * A política dos bancos (database/governance.ts) para um estado da sessão. Sem política lida, o
 * recurso databases já fica desligado por featurePolicyOf, então aqui não há o que somar.
 */
export function databasePolicyOf(state: FeaturePolicyState): DatabasePolicy | null {
  if (state.status !== 'active' || !state.database) return null
  return { ...state.database, source: featurePolicyOf(state)!.source }
}

/**
 * A política de plugins (policy/plugins.ts) para um estado da sessão. Sem política lida, o recurso plugins já fica
 * desligado por featurePolicyOf.
 */
export function pluginPolicyOf(state: FeaturePolicyState): PluginPolicy | null {
  if (state.status !== 'active' || !state.plugins) return null
  return { ...state.plugins, source: featurePolicyOf(state)!.source }
}

/**
 * A exigência de TLS pós-quântico da organização (policy/tls.ts). Sem política lida não há o que
 * exigir: a organização indisponível já desliga os recursos, e a rede segue a configuração local.
 */
export function tlsPolicyOf(state: FeaturePolicyState): TlsPolicy | null {
  if (state.status !== 'active' || !state.network?.requirePostQuantumTls) return null
  return { requirePostQuantum: true, source: featurePolicyOf(state)!.source }
}

/** Liga (ou desliga, com null) a sessão ao core. */
export function applyFeaturePolicy(session: FeaturePolicySession | null): void {
  setFeaturePolicy(session ? () => featurePolicyOf(session.state()) : null)
  setDatabasePolicy(session ? () => databasePolicyOf(session.state()) : null)
  setPluginPolicy(session ? () => pluginPolicyOf(session.state()) : null)
  setTlsPolicy(session ? () => tlsPolicyOf(session.state()) : null)
}

/** Trilha das consultas a banco e credencial dinâmica do módulo; sem módulo, a trilha não sai e a credencial recusa. */
function wireDatabases(surface: 'app' | 'cli' | 'stdio', mod: EnterpriseSecretsModule | null): void {
  setDatabaseCredentials(mod?.databaseCredentials ?? null)
  const cp = mod?.controlPlane
  // Trilha das instalações, atualizações e remoções de plugins (id, versão, commit, hash, fonte; nada do conteúdo).
  setPluginObserver(
    cp
      ? (event) => {
          void Promise.resolve()
            .then(() => cp.activity({ at: new Date().toISOString(), kind: 'plugin', surface, ...event }))
            .catch((err: Error) => console.error('Control Plane recusou um evento de atividade:', err.message))
        }
      : null
  )
  setDatabaseObserver(
    cp
      ? (event) => {
          void Promise.resolve()
            .then(() => cp.activity({ at: new Date().toISOString(), kind: 'databaseQuery', surface, ...event }))
            .catch((err: Error) => console.error('Control Plane recusou um evento de atividade:', err.message))
        }
      : null
  )
}

/**
 * Sessão de recursos do módulo Enterprise, se houver; null sem módulo e sem organização
 * declarada (o build Community fica só com VVPOST_DISABLE_FEATURES).
 */
export async function openFeaturePolicy(
  context: { surface: 'app' | 'cli' | 'stdio' },
  load: () => Promise<EnterpriseSecretsModule> = loadEnterpriseModule,
  declared: OrganizationRef | null = null
): Promise<FeaturePolicySession | null> {
  const host = declared && new URL(declared.controlPlane).host
  let mod: EnterpriseSecretsModule
  try {
    mod = await load()
  } catch (err) {
    wireDatabases(context.surface, null)
    if (!(err instanceof EnterpriseModuleMissingError)) return unavailableFeatures(t('módulo Enterprise: {message}', { message: (err as Error).message }))
    return host ? unavailableFeatures(t('o workspace exige a política da organização ({host}) e o módulo VVPost Enterprise não está instalado', { host })) : null
  }
  if (declared) {
    if (!mod.organization) return unavailableFeatures(t('o workspace declara a organização ({host}), mas o módulo VVPost Enterprise instalado é anterior à configuração pelo Control Plane; atualize-o', { host }))
    mod.organization.use(declared)
  }
  wireDatabases(context.surface, mod)
  const ext = mod.controlPlane?.features
  if (!ext) {
    // Módulo anterior aos recursos desligados: com a organização declarada, fica restrito, como o agente.
    return host ? unavailableFeatures(t('o módulo VVPost Enterprise instalado é anterior aos recursos desligados pela organização ({host}); atualize-o', { host })) : null
  }
  try {
    return (await ext.open(context)) ?? (host ? unavailableFeatures(t('o workspace exige a política da organização ({host}), que o módulo Enterprise não abriu', { host })) : null)
  } catch (err) {
    return unavailableFeatures(t('módulo Enterprise: {message}', { message: (err as Error).message }))
  }
}

/** Sem política possível: todos os recursos da lista desligados, com o motivo. */
export function unavailableFeatures(reason: string): FeaturePolicySession {
  const state = { status: 'unavailable', reason } as const
  return { state: () => state, ready: async () => state, close: async () => {} }
}
