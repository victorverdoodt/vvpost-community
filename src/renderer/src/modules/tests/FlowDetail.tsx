import { Play, Workflow } from 'lucide-react'
import type { FlowCase, FlowRunReport } from '@shared/ipc'
import { Badge, Button, ErrorNotice, Field, InspectorSection, OutcomeCell, cx, failureKind, FAILURE_SHORT, formatMs } from '../../design-system'
import { describeAssertion } from './ScenarioDetail'
import { failingNode, flowChecks, flowOutcome, rowName, type TestFlow } from './flows'
import { HintList } from './Hints'
import { rowDependsOn } from '@vvpost/core/flows/dependencies'
import { t } from '../../i18n'

/** Marca de fluxo na lista e na matriz, no lugar do método de um endpoint: vários nós, roda inteiro. */
export function FlowBadge(props: { className?: string }) {
  return (
    <Badge tone="info" mono title={t('Fluxo: vários nós, roda inteiro e confere as asserções dele')} className={cx('justify-center', props.className)}>
      <Workflow size={11} aria-hidden /> {t('FLUXO')}
    </Badge>
  )
}

/** O que o fluxo (ou o caso) confere, uma linha por asserção, polling ou erro esperado. */
export function FlowChecks({ flow, flowCase, wide }: { flow: TestFlow['flow']; flowCase?: FlowCase; wide?: boolean }) {
  const checks = flowChecks(flow, flowCase)
  if (checks.length === 0) return <span>{t('sem asserções: passa se todos os nós rodarem')}</span>
  return (
    <>
      {checks.map((c, i) => {
        const code = flowCase?.expectError?.code
        const text =
          c.kind === 'expectError'
            ? `${c.node}: espera erro${code ? ` ${code}` : ''}`
            : `${c.kind === 'poll' ? t('{node}: polling até ', { node: c.node }) : c.kind === 'case' ? t('caso: ') : ''}${describeAssertion(c.condition)}`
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
  if (outcome === 'failed') return node?.name ?? (report.case?.failures.length ? t('asserção') : t('falhou'))
  return FAILURE_SHORT[report.error ? 'config' : failureKind(report.skipped?.code ?? node?.error?.code)]
}

export function flowCellTitle(report: FlowRunReport): string {
  if (report.error) return t('Fluxo não rodou: {error}', { error: report.error })
  if (report.outcome === 'canceled') return t('Cancelado')
  if (report.skipped) return `${report.skipped.code}: ${report.skipped.message}`
  const node = failingNode(report)
  if (!node && report.case?.failures.length) return t('Caso {name}: {x2}', { name: report.case.name, x2: report.case.failures.join('; ') })
  const hint = finalHint(report)?.hints[0]
  const tip = hint ? ` · ${hint.title}` : ''
  if (!node) return t('Passou: {length} nós em {ms}{tip}', { length: report.results.length, ms: formatMs(report.durationMs), tip })
  return `${node.name}: ${node.error?.code ?? t('erro')}${node.error?.message ? `: ${node.error.message}` : ''}${tip}`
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
  /** A linha do tempo do Histórico (últimas execuções por ambiente). */
  timeline?: React.ReactNode
}) {
  const { flow, file, case: flowCase } = props.flow
  const picked = props.picked
  const pickedEnv = picked && props.environments.find((e) => e.id === picked.environmentId)
  const after = rowDependsOn({ flow, ...(flowCase && { case: flowCase }) })
  return (
    <section aria-label={t('Fluxo selecionado')}>
      <InspectorSection title={rowName(props.flow)}>
        {flow.description && <p className="mb-2 text-xs text-muted">{flow.description}</p>}
        {flowCase?.description && <p className="mb-2 text-xs text-muted">{flowCase.description}</p>}
        <div className="my-2 flex flex-wrap gap-1.5" aria-label={t('Ações do fluxo')}>
          <Button size="sm" variant="ghost" icon={<Play size={13} aria-hidden />} disabled={!props.canRun} onClick={props.onRun}>
            {flowCase ? t('Rodar este caso') : t('Rodar este fluxo')}
          </Button>
          <Button size="sm" variant="ghost" icon={<Workflow size={13} aria-hidden />} onClick={props.onOpen}>
            {t('Abrir no Flow Studio')}
          </Button>
        </div>
        <Field label={t('Arquivo')}>
          <span className="truncate font-mono" title={file}>
            {file}
          </span>
        </Field>
        <Field label={t('Nós')}>
          <span>{flow.nodes.length}</span>
        </Field>
        {after.length > 0 && (
          <Field label={t('Roda depois de')}>
            <span className="truncate font-mono" title={after.join(', ')}>
              {after.join(', ')}
            </span>
          </Field>
        )}
      </InspectorSection>
      {flowCase && Object.keys(flowCase.vars ?? {}).length > 0 && (
        <InspectorSection title={t('Variáveis do caso')} count={Object.keys(flowCase.vars ?? {}).length}>
          {Object.entries(flowCase.vars ?? {}).map(([k, v]) => (
            <Field key={k} label={k}>
              <span className="truncate font-mono" title={typeof v === 'string' ? v : JSON.stringify(v)}>
                {typeof v === 'string' ? v : JSON.stringify(v)}
              </span>
            </Field>
          ))}
        </InspectorSection>
      )}
      <InspectorSection title={t('Confere')}>
        <div className="font-mono text-xs text-fg">
          <FlowChecks flow={flow} {...(flowCase && { flowCase })} wide />
        </div>
      </InspectorSection>
      <InspectorSection title={t('Resultados')} count={props.environments.length}>
        {props.environments.length === 0 ? (
          <p className="text-xs text-muted">{t('Marque um ambiente para rodar o fluxo.')}</p>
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
                    label={t('Detalhe de {x1} em {name}', { x1: rowName(props.flow), name: env.name })}
                    active={picked?.environmentId === env.id}
                    onClick={() => props.onPickResult(env.id)}
                  />
                ) : (
                  <span className="text-muted">{r?.outcome === 'canceled' ? t('cancelado') : t('ainda não rodou')}</span>
                )}
              </Field>
            )
          })
        )}
      </InspectorSection>
      {picked && (
        <section aria-label={t('Detalhe do fluxo')}>
          <FlowRun report={picked.report} environment={pickedEnv?.name ?? ''} environmentId={picked.environmentId} />
        </section>
      )}
      <div className="p-3">
        <Button size="sm" variant="ghost" onClick={props.onClose}>
          {t('Fechar detalhe')}
        </Button>
      </div>
      {props.timeline}
    </section>
  )
}

/**
 * A dica do resultado do fluxo: a do último nó que terminou com dica (o status final do polling,
 * por exemplo). Uma só, para a doc falar do resultado e não de cada passo.
 */
export function finalHint(report: FlowRunReport): { node: string; hints: NonNullable<FlowRunReport['results'][number]['hints']> } | undefined {
  const last = [...report.results].reverse().find((r) => r.hints?.length)
  return last && { node: last.name, hints: last.hints! }
}

const STATUS: Record<string, { text: string; className: string }> = {
  success: { text: 'ok', className: 'text-success' },
  error: { text: t('erro'), className: 'text-danger' },
  skipped: { text: t('pulado'), className: 'text-muted' }
}

function FlowRun(props: { report: FlowRunReport; environment: string; environmentId: string }) {
  const { report } = props
  const outcome = flowOutcome(report)
  const node = failingNode(report)
  const resultHint = finalHint(report)
  return (
    <InspectorSection title={t('Execução em {environment}', { environment: props.environment })} count={report.results.length}>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={outcome === 'passed' ? 'success' : outcome === 'failed' ? 'danger' : 'warning'}>
          {outcome === 'passed' ? t('Passou') : outcome === 'failed' ? t('Falhou') : report.outcome === 'canceled' ? t('Cancelado') : t('Erro')}
        </Badge>
        <span className="text-muted">{formatMs(report.durationMs)}</span>
      </div>
      {report.error ? (
        <ErrorNotice compact title={t('O fluxo não rodou')} code="CONFIG_ERROR" message={report.error} environmentId={props.environmentId} />
      ) : report.skipped ? (
        <ErrorNotice compact title={t('O fluxo não rodou')} code={report.skipped.code} message={report.skipped.message} environmentId={props.environmentId} />
      ) : !node && report.case?.failures.length ? (
        <ErrorNotice
          compact
          title={t('O caso {name} não passou', { name: report.case.name })}
          code="ASSERTION_FAILED"
          message={report.case.failures.join('\n')}
          location={`caso ${report.case.name} · ${props.environment}`}
          environmentId={props.environmentId}
        />
      ) : (
        node?.error && (
          <ErrorNotice
            compact
            title={t('Falhou no nó {name}', { name: node.name })}
            code={node.error.code}
            message={node.error.message}
            location={t('nó {node} · {environment}', { node: node.name, environment: props.environment })}
            environmentId={props.environmentId}
          />
        )
      )}
      {resultHint && (
        <div className="mt-2" aria-label={t('Resultado na documentação')}>
          <div className="mb-1 text-xs text-muted">{t('Resultado de {node} na doc', { node: resultHint.node })}</div>
          <HintList hints={resultHint.hints} />
        </div>
      )}
      <ol className="mt-2 flex flex-col gap-1 text-xs" aria-label={t('Nós do fluxo')}>
        {report.results.map((r) => {
          const expected = r.status === 'error' && r.name === report.case?.expectedError
          const s = expected ? { text: t('esperado'), className: 'text-success' } : (STATUS[r.status] ?? STATUS.skipped!)
          return (
            <li key={r.nodeId} className="flex min-w-0 flex-col gap-0.5 rounded border border-border-subtle px-2 py-1">
              <span className="flex items-center gap-2">
                <span className={cx('w-12 font-mono', s.className)}>{s.text}</span>
                <span className="min-w-0 truncate text-fg">{r.name}</span>
              </span>
              <span className="font-mono text-muted">
                {r.output?.status !== undefined && t('HTTP {status} · ', { status: r.output.status })}
                {r.attempts !== undefined && `${r.attempts} ${r.attempts === 1 ? t('tentativa') : t('tentativas')} · `}
                {formatMs(r.durationMs)}
              </span>
              {r.request && (
                <span className="truncate font-mono text-muted" title={r.request.url}>
                  {r.request.method} {r.request.url}
                </span>
              )}
              {r.reason && <span className="text-muted">{r.reason}</span>}
            </li>
          )
        })}
      </ol>
    </InspectorSection>
  )
}
