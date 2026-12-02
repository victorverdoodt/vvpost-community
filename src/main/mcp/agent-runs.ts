import type { AgentRunEvent, FlowNodeResult, FlowRunEvent, FlowRunReport, HistoryOutcome, HttpRequestInput, HttpResult, McpActivityEvent, ScenarioRunReport } from '@shared/ipc'
import type { RecordedExchange } from '@vvpost/core/recorder'
import type { SecretSanitizer } from '@vvpost/core/sanitizer'
import type { PiiMasker } from '@vvpost/core/pii'
import type { AddRunOptions, NewHistoryRun } from '../history/store'
import type { HistoryBaseline } from '../history/baseline'
import { flowRun, requestRun, scenarioRun } from '../history/record'
import { t } from '../i18n'

/**
 * As execuções do agente pelo MCP aparecem no app como as que a pessoa dispara: cada uma vira uma
 * entrada do Histórico (no banco do app, no nível configurado para a origem) e eventos na atividade
 * ao vivo (activity.ts), que o Flow Studio e a tela de Testes acompanham. O que vai para a atividade
 * passa pela máscara de dados pessoais do agente e pelo Secret Sanitizer: é o que o agente viu.
 */

/** Onde a execução é gravada: o banco do app (o servidor do app usa o dele; o stdio abre o mesmo arquivo). */
export interface AgentHistory {
  save(run: NewHistoryRun, options: AddRunOptions): Promise<number | null>
  /** A referência do `baseline: "last"`: a última execução da mesma seleção. */
  baseline?(selection: string): Promise<HistoryBaseline | null>
}

/** O que as ferramentas de execução avisam enquanto rodam. */
export interface AgentRunSink {
  flowStarted(run: { runId: string; flowId: string; environmentId: string; caseId?: string }): void
  flowEvent(flowId: string, event: FlowRunEvent): void
  flowFinished(report: FlowRunReport, environmentId: string, caseId?: string, profileId?: string): Promise<void>
  /** batch: o lote avulso do execute_dry_run (requests, massa), que não é a matriz de cenários do conector. */
  scenariosStarted(run: { runId: string; connectorId: string; environmentIds: string[]; scenarioKeys: string[]; batch?: boolean }): void
  scenariosFinished(report: ScenarioRunReport, run?: { batch?: boolean; title?: string; profileId?: string }): Promise<void>
  requestFinished(input: HttpRequestInput, result: HttpResult | undefined, run: { connectorId: string; endpointId: string; environmentId: string; outcome: HistoryOutcome }): Promise<void>
  /** A referência do `baseline: "last"` no Histórico; null sem histórico ou sem execução anterior. */
  baseline(selection: string): Promise<HistoryBaseline | null>
}

/** Saída de nó, log ou corpo acima disso vai cortado para a tela (o histórico guarda pelo limite dele). */
export const UI_VALUE_CHARS = 16_000

const cutText = (text: string) => (text.length > UI_VALUE_CHARS ? `${text.slice(0, UI_VALUE_CHARS)}…` : text)

function cutNode(node: FlowNodeResult): FlowNodeResult {
  let out = node
  if (node.output !== undefined) {
    const json = typeof node.output.data === 'string' ? node.output.data : JSON.stringify(node.output.data ?? null)
    if (json.length > UI_VALUE_CHARS) out = { ...out, output: { ...node.output, data: cutText(json) } }
  }
  if (node.logs !== undefined && node.logs.length > UI_VALUE_CHARS) out = { ...out, logs: cutText(node.logs) }
  return out
}

/** Os relatórios como a tela os recebe: sem segredo, sem dado pessoal marcado e sem saída gigante. */
export function forUi(event: AgentRunEvent, sanitizer: SecretSanitizer, pii: PiiMasker): AgentRunEvent {
  const masked = sanitizer.sanitize(pii.sanitize(event))
  if (masked.type === 'flowEnd') return { ...masked, report: { ...masked.report, results: masked.report.results.map(cutNode) } }
  if (masked.type === 'flowNode' && 'result' in masked.event) return { ...masked, event: { ...masked.event, result: cutNode(masked.event.result) } }
  if (masked.type === 'scenarios') {
    return {
      ...masked,
      report: { ...masked.report, results: masked.report.results.map((r) => (r.bodyPreview !== undefined ? { ...r, bodyPreview: cutText(r.bodyPreview) } : r)) }
    }
  }
  return masked
}

export interface AgentRunOptions {
  call: string
  tool: string
  surface: 'app' | 'stdio'
  sanitizer: SecretSanitizer
  pii: PiiMasker
  /** A atividade ao vivo; ausente: só o histórico. */
  activity?: (event: McpActivityEvent) => void
  history?: AgentHistory
  /** As requisições que o dispatcher gravou para um runId (o gravador do servidor). */
  take: (prefix: string) => RecordedExchange[]
}

/** O sink de uma chamada de ferramenta. Falha do histórico ou do disco nunca derruba a execução. */
export function createAgentRunSink(o: AgentRunOptions): AgentRunSink {
  const agent = { tool: o.tool, surface: o.surface }
  const emit = (run: AgentRunEvent) => {
    if (!o.activity) return
    try {
      o.activity({ call: o.call, phase: 'run', at: new Date().toISOString(), tool: o.tool, surface: o.surface, run: forUi(run, o.sanitizer, o.pii) })
    } catch {
      // a tela só não acompanha esta execução
    }
  }
  /** Monta a entrada e grava; um relatório estranho ou o disco cheio deixam só a execução sem histórico. */
  const save = async (entry: () => NewHistoryRun): Promise<number | null> => {
    if (!o.history) return null
    try {
      return await o.history.save({ ...entry(), agent }, { sanitizer: o.sanitizer, pii: o.pii })
    } catch {
      return null
    }
  }
  return {
    flowStarted: (run) => emit({ type: 'flowStart', ...run }),
    flowEvent: (flowId, event) => emit({ type: 'flowNode', flowId, event }),
    async flowFinished(report, environmentId, caseId, profileId) {
      const recorded = o.take(report.runId)
      const title = caseId !== undefined ? `${t('Fluxo {flowId}', { flowId: report.flowId })} (${report.case?.name ?? caseId})` : undefined
      const historyId = await save(() => flowRun(report, recorded, environmentId, title, profileId ? { profileId } : undefined))
      emit({ type: 'flowEnd', flowId: report.flowId, environmentId, ...(caseId !== undefined && { caseId }), report, historyId })
    },
    scenariosStarted: (run) => emit({ type: 'scenariosStart', ...run }),
    async scenariosFinished(report, run) {
      const recorded = o.take(report.runId)
      const historyId = await save(() => scenarioRun(report, recorded, run?.title, { ...(run?.profileId && { profileId: run.profileId }), ...(run?.batch && { batch: true }) }))
      emit({ type: 'scenarios', report, historyId, ...(run?.batch && { batch: true }) })
    },
    async requestFinished(input, result, run) {
      const recorded = o.take(input.id)[0]
      const sent = result ?? recorded?.result
      const historyId = sent ? await save(() => requestRun(input, sent, recorded)) : null
      emit({ type: 'request', ...run, historyId })
    },
    async baseline(selection) {
      try {
        return (await o.history?.baseline?.(selection)) ?? null
      } catch {
        return null
      }
    }
  }
}

/**
 * O histórico do `vvpost-mcp` por stdio: o mesmo banco do app (e do `vvpost run --history`), aberto a
 * cada execução, como o CLI faz. `VVPOST_HISTORY_DB` troca o arquivo; `VVPOST_MCP_HISTORY=0` desliga.
 */
export function historyFile(path: string): AgentHistory {
  return {
    async save(run, options) {
      const [{ mkdir }, { dirname }, { openHistoryStore }] = await Promise.all([import('node:fs/promises'), import('node:path'), import('../history/store')])
      await mkdir(dirname(path), { recursive: true })
      const store = await openHistoryStore(path)
      try {
        return await store.addRun(run, options)
      } finally {
        await store.close()
      }
    },
    async baseline(selection) {
      const [{ existsSync }, { openHistoryStore }, { historyBaseline }] = await Promise.all([import('node:fs'), import('../history/store'), import('../history/baseline')])
      if (!existsSync(path)) return null
      const store = await openHistoryStore(path)
      try {
        return await historyBaseline(store, selection)
      } finally {
        await store.close()
      }
    }
  }
}
