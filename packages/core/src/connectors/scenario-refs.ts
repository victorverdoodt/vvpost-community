import type { Connector, Environment } from '@vvpost/schemas'
import { accessCheckScenario, ACCESS_CHECK_ID } from '../scenarios/access'
import { t } from '../i18n'

export interface ScenarioRefIssue {
  connectorId: string
  endpointId: string
  message: string
}

const VARIABLE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g

/**
 * Referências entre cenários que o `vvpost run` só descobriria rodando: um `dependsOn` que não acha
 * o endpoint ou o cenário no mesmo conector, e um `{{nome}}` que é o nome de uma `capture` do conector
 * (lida com `{{$capture.nome}}`) e não é variável de nenhum ambiente. O agente que monta os cenários
 * sem poder rodá-los vê o erro na escrita, e não só no CI.
 */
export function scenarioRefIssues(connectors: Iterable<Connector>, environments: Iterable<Environment>): ScenarioRefIssue[] {
  const envVars = new Set<string>()
  for (const env of environments) for (const name of Object.keys(env.variables ?? {})) envVars.add(name)
  const out: ScenarioRefIssue[] = []
  for (const connector of connectors) {
    const endpoints = connector.endpoints ?? []
    const scenarios = new Map<string, Set<string>>()
    const captures = new Set<string>()
    for (const e of endpoints) {
      const ids = new Set((e.scenarios ?? []).map((s) => s.id))
      if (accessCheckScenario(e)) ids.add(ACCESS_CHECK_ID)
      scenarios.set(e.id, ids)
      for (const s of e.scenarios ?? []) for (const name of Object.keys(s.capture ?? {})) captures.add(name)
    }
    for (const e of endpoints) {
      for (const s of e.scenarios ?? []) {
        const at = `${e.id}/${s.id}`
        for (const dep of s.dependsOn ?? []) {
          const [endpointId, scenarioId] = dep.split('/') as [string, string]
          const ids = scenarios.get(endpointId)
          if (!ids) {
            out.push({ connectorId: connector.id, endpointId: e.id, message: t('cenário {at}: dependsOn "{dep}" cita o endpoint "{endpointId}", que não existe em "{connectorId}" (é <endpoint>/<cenário> do mesmo conector)', { at, dep, endpointId, connectorId: connector.id }) })
          } else if (!ids.has(scenarioId)) {
            out.push({ connectorId: connector.id, endpointId: e.id, message: t('cenário {at}: dependsOn "{dep}" cita o cenário "{scenarioId}", que não existe no endpoint "{endpointId}"', { at, dep, scenarioId, endpointId }) })
          }
        }
        if (!captures.size) continue
        const text = JSON.stringify([s.overrides ?? {}, s.assertions ?? []])
        const named = new Set([...text.matchAll(VARIABLE)].map((m) => m[1]!))
        for (const name of named) {
          if (captures.has(name) && !envVars.has(name)) {
            out.push({ connectorId: connector.id, endpointId: e.id, message: t('cenário {at}: {variable} não é variável de nenhum ambiente; o valor capturado se lê com {capture}', { at, variable: `{{${name}}}`, capture: `{{$capture.${name}}}` }) })
          }
        }
      }
    }
  }
  return out
}
