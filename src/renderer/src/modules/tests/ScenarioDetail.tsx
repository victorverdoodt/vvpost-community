import { Network, Pencil, Play } from 'lucide-react'
import type { CatalogConnector, CatalogScenario, ScenarioResult } from '@shared/ipc'
import { Button, Field, InspectorSection, MethodBadge, OutcomeCell } from '../../design-system'
import { t } from '../../i18n'

type CatalogEndpoint = CatalogConnector['endpoints'][number]

/**
 * O cenário no inspector, antes ou depois de rodar: o que ele manda (endpoint e overrides), o que
 * confere (asserções) e o resultado em cada ambiente da matriz, que abre o detalhe da célula.
 */
export function ScenarioDetail(props: {
  endpoint: CatalogEndpoint
  scenario: CatalogScenario
  environments: { id: string; name: string }[]
  resultFor: (environmentId: string) => ScenarioResult | undefined
  onPickResult: (environmentId: string) => void
  canRun: boolean
  onRun: () => void
  onEdit?: () => void
  onOpenEndpoint?: () => void
  onClose: () => void
  /** A linha do tempo do Histórico (últimas execuções por ambiente). */
  timeline?: React.ReactNode
}) {
  const { endpoint, scenario } = props
  return (
    <section aria-label={t('Cenário selecionado')}>
      <InspectorSection title={scenario.name}>
        {scenario.description && <p className="mb-2 text-xs text-muted">{scenario.description}</p>}
        <div className="my-2 flex flex-wrap gap-1.5" aria-label={t('Ações do cenário')}>
          <Button size="sm" variant="ghost" icon={<Play size={13} aria-hidden />} disabled={!props.canRun} onClick={props.onRun}>
            {t('Rodar este cenário')}
          </Button>
          {props.onEdit && (
            <Button size="sm" variant="ghost" icon={<Pencil size={13} aria-hidden />} onClick={props.onEdit}>
              {t('Editar cenário')}
            </Button>
          )}
          {props.onOpenEndpoint && (
            <Button size="sm" variant="ghost" icon={<Network size={13} aria-hidden />} onClick={props.onOpenEndpoint}>
              {t('Abrir endpoint')}
            </Button>
          )}
        </div>
        <Field label="Endpoint">
          <span className="inline-flex min-w-0 items-center gap-2">
            <MethodBadge method={endpoint.method} />
            <span className="truncate font-mono" title={`${endpoint.path} · ${endpoint.name}`}>
              {endpoint.path}
            </span>
          </span>
        </Field>
        <Field label="Id">
          <span className="font-mono">{scenario.id}</span>
        </Field>
      </InspectorSection>
      <InspectorSection title="Overrides">
        <div className="font-mono text-xs text-fg">
          <Overrides scenario={scenario} wide />
        </div>
      </InspectorSection>
      <InspectorSection title={t('Asserções')} count={scenario.assertions.length}>
        {scenario.assertions.length === 0 ? (
          <p className="text-xs text-muted">{t('Sem asserções.')}</p>
        ) : (
          <ul className="flex flex-col gap-1 font-mono text-xs text-fg">
            {scenario.assertions.map((a, i) => (
              <li key={i} className="break-all">
                {describeAssertion(a)}
              </li>
            ))}
          </ul>
        )}
      </InspectorSection>
      <InspectorSection title={t('Resultados')} count={props.environments.length}>
        {props.environments.length === 0 ? (
          <p className="text-xs text-muted">{t('Marque um ambiente para rodar o cenário.')}</p>
        ) : (
          props.environments.map((env) => {
            const r = props.resultFor(env.id)
            return (
              <Field key={env.id} label={env.name}>
                {r ? (
                  <OutcomeCell
                    outcome={r.outcome}
                    text={r.status !== undefined ? `HTTP ${r.status}` : r.outcome}
                    label={t('Detalhe de {name} em {name2}', { name: scenario.name, name2: env.name })}
                    onClick={() => props.onPickResult(env.id)}
                  />
                ) : (
                  <span className="text-muted">{t('ainda não rodou')}</span>
                )}
              </Field>
            )
          })
        )}
      </InspectorSection>
      <div className="p-3">
        <Button size="sm" variant="ghost" onClick={props.onClose}>
          {t('Fechar detalhe')}
        </Button>
      </div>
      {props.timeline}
    </section>
  )
}

/** Os overrides do cenário, um por linha: path params, query, headers e corpo. */
export function Overrides({ scenario, wide }: { scenario: CatalogScenario; wide?: boolean }) {
  const o = scenario.overrides
  if (!o) return <span>{t('sem overrides')}</span>
  const parts: string[] = []
  if (o.pathParams) parts.push(...Object.entries(o.pathParams).map(([k, v]) => `{${k}} = ${v}`))
  if (o.query) parts.push(...Object.entries(o.query).map(([k, v]) => (v === null ? `−?${k}` : `?${k}=${v}`)))
  if (o.headers === null) parts.push(t('sem headers herdados'))
  else if (o.headers) parts.push(...Object.entries(o.headers).map(([k, v]) => (v === null ? `−${k}` : `${k}: ${v}`)))
  if ('body' in o) parts.push(o.body === null ? t('sem corpo') : `body ${compact(o.body, wide ? 400 : 80)}`)
  if (parts.length === 0) return <span>{t('sem overrides')}</span>
  return (
    <>
      {parts.map((p, i) => (
        <div key={i} className={wide ? 'break-all' : 'max-w-48 truncate'} title={p}>
          {p}
        </div>
      ))}
    </>
  )
}

const OPERATOR: Record<string, string> = {
  equals: '==',
  notEquals: '!=',
  lessThan: '<',
  lessThanOrEqual: '<=',
  greaterThan: '>',
  greaterThanOrEqual: '>=',
  contains: t('contém'),
  matches: '~',
  exists: 'existe',
  notExists: t('não existe'),
  matchesSchema: 'segue schema',
  matchesExample: t('segue o schema do exemplo')
}

export function describeAssertion(a: { target: string; operator: string; expected?: unknown }): string {
  const op = OPERATOR[a.operator] ?? a.operator
  if (a.operator === 'exists' || a.operator === 'notExists' || a.operator === 'matchesSchema' || a.operator === 'matchesExample')
    return `${a.target} ${op}`
  return `${a.target} ${op} ${compact(a.expected)}`
}

function compact(value: unknown, max = 80): string {
  const text = typeof value === 'string' ? JSON.stringify(value) : (JSON.stringify(value) ?? String(value))
  return text.length > max ? `${text.slice(0, max)}…` : text
}
