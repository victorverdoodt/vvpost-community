import { Play, Workflow } from 'lucide-react'
import type { FlowCase, FlowRunReport } from '@shared/ipc'
import { Badge, Button, ErrorNotice, Field, InspectorSection, OutcomeCell, cx, failureKind, FAILURE_SHORT, formatMs } from '../../design-system'
import { describeAssertion } from './ScenarioDetail'
import { failingNode, flowChecks, flowOutcome, rowName, type TestFlow } from './flows'
import type { Hint } from '@vvpost/schemas'
import { ConfiguredHints, HintList } from './Hints'

/** Marca de fluxo na lista e na matriz, no lugar do método de um endpoint: vários nós, roda inteiro. */
export function FlowBadge(props: { className?: string }) {
  return (
    <Badge tone="info" mono title="Fluxo: vários nós, roda inteiro e confere as asserções dele" className={cx('justify-center', props.className)}>
      <Workflow size={11} aria-hidden /> FLUXO
    </Badge>
  )
}

/** O que o fluxo (ou o caso) confere, uma linha por asserção, polling ou erro esperado. */
export function FlowChecks({ flow, flowCase, wide }: { flow: TestFlow['flow']; flowCase?: FlowCase; wide?: boolean }) {
  const checks = flowChecks(flow, flowCase)
  if (checks.length === 0) return <span>sem asserções: passa se todos os nós rodarem</span>
  return (
    <>
      {checks.map((c, i) => {
        const code = flowCase?.expectError?.code
        const text =
          c.kind === 'expectError'
            ? `${c.node}: espera erro${code ? ` ${code}` : ''}`
            : `${c.kind === 'poll' ? `${c.node}: polling até ` : c.kind === 'case' ? 'caso: ' : ''}${describeAssertion(c.condition)}`
        return (
          <div key={i} className={wide ? 'break-all' : 'max-w-56 truncate'} title={text}>
            {text}
          </div>
        )
      })}
    </>
  )
}

/** Texto curto da célula: a duração quando passa, o nó que falhou ou o tipo do erro. */
export function flowCellText(report: FlowRunReport): string {
  const outcome = flowOutcome(report)
  if (outcome === 'passed') return formatMs(report.durationMs)
  const node = failingNode(report)
  if (outcome === 'failed') return node?.name ?? (report.case?.failures.length ? 'asserção' : 'falhou')
  return FAILURE_SHORT[report.error ? 'config' : failureKind(node?.error?.code)]
}

export function flowCellTitle(report: FlowRunReport): string {
  if (report.error) return `Fluxo não rodou: ${report.error}`
  if (report.outcome === 'canceled') return 'Cancelado'
  const node = failingNode(report)
  if (!node && report.case?.failures.length) return `Caso ${report.case.name}: ${report.case.failures.join('; ')}`
  const hint = report.results.flatMap((r) => r.hints ?? [])[0]
  const tip = hint ? ` · dica: ${hint.title}` : ''
  if (!node) return `Passou: ${report.results.length} nós em ${formatMs(report.durationMs)}${tip}`
  return `${node.name}: ${node.error?.code ?? 'erro'}${node.error?.message ? `: ${node.error.message}` : ''}${tip}`
}

/**
 * O fluxo no inspector: o que ele confere, os nós e o resultado em cada ambiente da matriz; com
 * um resultado escolhido, o nó que falhou em destaque e cada nó com status, requisição e tentativas.
 */
export function FlowDetail(props: {
  flow: TestFlow
  environments: { id: string; name: string }[]
  resultFor: (environmentId: string) => FlowRunReport | undefined
  picked?: { environmentId: string; report: FlowRunReport }
  onPickResult: (environmentId: string) => void
  canRun: boolean
  onRun: () => void
  onOpen: () => void
  onClose: () => void
  /** As dicas de um endpoint do catálogo, para mostrar as dos nós de requisição do fluxo. */
  endpointHints?: (connectorId: string, endpointId: string) => readonly Hint[] | undefined
}) {
  const { flow, file, case: flowCase } = props.flow
  const configured = configuredFlowHints(flow, props.endpointHints)
  const picked = props.picked
  const pickedEnv = picked && props.environments.find((e) => e.id === picked.environmentId)
  return (
    <section aria-label="Fluxo selecionado">
      <InspectorSection title={rowName(props.flow)}>
        {flow.description && <p className="mb-2 text-xs text-muted">{flow.description}</p>}
        {flowCase?.description && <p className="mb-2 text-xs text-muted">{flowCase.description}</p>}
        <div className="my-2 flex flex-wrap gap-1.5" aria-label="Ações do fluxo">
          <Button size="sm" variant="ghost" icon={<Play size={13} aria-hidden />} disabled={!props.canRun} onClick={props.onRun}>
            {flowCase ? 'Rodar este caso' : 'Rodar este fluxo'}
          </Button>
          <Button size="sm" variant="ghost" icon={<Workflow size={13} aria-hidden />} onClick={props.onOpen}>
            Abrir no Flow Studio
          </Button>
        </div>
        <Field label="Arquivo">
          <span className="truncate font-mono" title={file}>
            {file}
          </span>
        </Field>
        <Field label="Nós">
          <span>{flow.nodes.length}</span>
        </Field>
      </InspectorSection>
      {flowCase && Object.keys(flowCase.vars ?? {}).length > 0 && (
        <InspectorSection title="Variáveis do caso" count={Object.keys(flowCase.vars ?? {}).length}>
          {Object.entries(flowCase.vars ?? {}).map(([k, v]) => (
            <Field key={k} label={k}>
              <span className="truncate font-mono" title={typeof v === 'string' ? v : JSON.stringify(v)}>
                {typeof v === 'string' ? v : JSON.stringify(v)}
              </span>
            </Field>
          ))}
        </InspectorSection>
      )}
      <InspectorSection title="Confere">
        <div className="font-mono text-xs text-fg">
          <FlowChecks flow={flow} {...(flowCase && { flowCase })} wide />
        </div>
      </InspectorSection>
      <ConfiguredHints hints={configured} {...(picked && { matched: picked.report.results.flatMap((r) => r.hints ?? []) })} />
      <InspectorSection title="Resultados" count={props.environments.length}>
        {props.environments.length === 0 ? (
          <p className="text-xs text-muted">Marque um ambiente para rodar o fluxo.</p>
        ) : (
          props.environments.map((env) => {
            const r = props.resultFor(env.id)
            const outcome = r && flowOutcome(r)
            return (
              <Field key={env.id} label={env.name}>
                {r && outcome ? (
                  <OutcomeCell
                    outcome={outcome}
                    text={flowCellText(r)}
                    label={`Detalhe de ${rowName(props.flow)} em ${env.name}`}
                    active={picked?.environmentId === env.id}
                    onClick={() => props.onPickResult(env.id)}
                  />
                ) : (
                  <span className="text-muted">{r?.outcome === 'canceled' ? 'cancelado' : 'ainda não rodou'}</span>
                )}
              </Field>
            )
          })
        )}
      </InspectorSection>
      {picked && (
        <section aria-label="Detalhe do fluxo">
          <FlowRun report={picked.report} environment={pickedEnv?.name ?? ''} environmentId={picked.environmentId} />
        </section>
      )}
      <div className="p-3">
        <Button size="sm" variant="ghost" onClick={props.onClose}>
          Fechar detalhe
        </Button>
      </div>
    </section>
  )
}

/** As dicas do fluxo e as dos endpoints que os nós de requisição chamam, sem repetir a mesma seção. */
export function configuredFlowHints(
  flow: TestFlow['flow'],
  endpointHints?: (connectorId: string, endpointId: string) => readonly Hint[] | undefined
): (Hint & { from?: string })[] {
  const out: (Hint & { from?: string })[] = [...(flow.hints ?? []).map((h) => ({ ...h, from: 'fluxo' }))]
  for (const n of flow.nodes) {
    if (n.type !== 'request' || !n.request.connector || !n.request.endpoint) continue
    for (const h of endpointHints?.(n.request.connector, n.request.endpoint) ?? []) {
      if (!out.some((o) => o.doc === h.doc && o.title === h.title)) out.push({ ...h, from: `nó ${n.name}` })
    }
  }
  return out
}

const STATUS: Record<string, { text: string; className: string }> = {
  success: { text: 'ok', className: 'text-success' },
  error: { text: 'erro', className: 'text-danger' },
  skipped: { text: 'pulado', className: 'text-muted' }
}

function FlowRun(props: { report: FlowRunReport; environment: string; environmentId: string }) {
  const { report } = props
  const outcome = flowOutcome(report)
  const node = failingNode(report)
  return (
    <InspectorSection title={`Execução em ${props.environment}`} count={report.results.length}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={outcome === 'passed' ? 'success' : outcome === 'failed' ? 'danger' : 'warning'}>
          {outcome === 'passed' ? 'Passou' : outcome === 'failed' ? 'Falhou' : report.outcome === 'canceled' ? 'Cancelado' : 'Erro'}
        </Badge>
        <span className="text-muted">{formatMs(report.durationMs)}</span>
      </div>
      {report.error ? (
        <ErrorNotice compact title="O fluxo não rodou" code="CONFIG_ERROR" message={report.error} environmentId={props.environmentId} />
      ) : !node && report.case?.failures.length ? (
        <ErrorNotice
          compact
          title={`O caso ${report.case.name} não passou`}
          code="ASSERTION_FAILED"
          message={report.case.failures.join('\n')}
          location={`caso ${report.case.name} · ${props.environment}`}
          environmentId={props.environmentId}
        />
      ) : (
        node?.error && (
          <ErrorNotice
            compact
            title={`Falhou no nó ${node.name}`}
            code={node.error.code}
            message={node.error.message}
            location={`nó ${node.name} · ${props.environment}`}
            environmentId={props.environmentId}
          />
        )
      )}
      <ol className="mt-2 flex flex-col gap-1 text-xs" aria-label="Nós do fluxo">
        {report.results.map((r) => {
          const expected = r.status === 'error' && r.name === report.case?.expectedError
          const s = expected ? { text: 'esperado', className: 'text-success' } : (STATUS[r.status] ?? STATUS.skipped!)
          return (
            <li key={r.nodeId} className="flex min-w-0 flex-col gap-0.5 rounded border border-border-subtle px-2 py-1">
              <span className="flex items-center gap-2">
                <span className={cx('w-12 font-mono', s.className)}>{s.text}</span>
                <span className="min-w-0 truncate text-fg">{r.name}</span>
              </span>
              <span className="font-mono text-muted">
                {r.output?.status !== undefined && `HTTP ${r.output.status} · `}
                {r.attempts !== undefined && `${r.attempts} ${r.attempts === 1 ? 'tentativa' : 'tentativas'} · `}
                {formatMs(r.durationMs)}
              </span>
              {r.request && (
                <span className="truncate font-mono text-muted" title={r.request.url}>
                  {r.request.method} {r.request.url}
                </span>
              )}
              {r.reason && <span className="text-muted">{r.reason}</span>}
              <HintList hints={r.hints} className="mt-1" />
            </li>
          )
        })}
      </ol>
    </InspectorSection>
  )
}
