import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import type { ReadinessReport } from '@shared/ipc'
import { Badge, Button, cx } from '../../design-system'
import { navigate } from '../../lib/navigate'
import { t } from '../../i18n'

type Finding = ReadinessReport['workspace'][number]

const SEVERITY: Record<Finding['severity'], { label: string; tone: 'danger' | 'warning' | 'neutral' }> = {
  blocker: { label: t('bloqueia'), tone: 'danger' },
  warning: { label: t('aviso'), tone: 'warning' },
  agent: { label: t('só a IA'), tone: 'neutral' }
}

/**
 * A prontidão do módulo Secrets (paridade com o `vvpost doctor` e o `check_readiness`): o que impede cada ambiente de
 * rodar, de uma vez, com o próximo passo de cada achado. A sondagem só abre a conexão TCP com cada origem e fecha.
 */
export function Readiness(props: { environmentId: string }) {
  const [report, setReport] = useState<ReadinessReport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const check = async (probe: boolean) => {
    setBusy(true)
    const r = await window.vvpost.checkReadiness(probe)
    setBusy(false)
    if (r.ok) {
      setReport(r.value)
      setError('')
    } else setError(r.message)
  }

  // O ambiente da tela primeiro; os outros vêm depois, para ver de uma vez qual roda.
  const environments = report ? [...report.environments].sort((a, b) => Number(b.id === props.environmentId) - Number(a.id === props.environmentId)) : []

  return (
    <section aria-label={t('Prontidão')} className="flex flex-col gap-2 border-t border-border px-4 py-3 text-xs" data-testid="readiness">
      <div className="flex items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="text-sm font-medium">{t('Prontidão')}</h3>
          <p className="text-muted">{t('O que impede cada ambiente de rodar: segredo sem valor, variável não definida, URL inválida, API sem conexão. É o vvpost doctor.')}</p>
        </div>
        <Button size="sm" icon={<ShieldCheck size={14} aria-hidden />} disabled={busy} onClick={() => void check(true)}>
          {busy ? t('Conferindo…') : t('Conferir')}
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} title={t('Sem abrir conexão com as APIs')} onClick={() => void check(false)}>
          {t('Sem sondar')}
        </Button>
      </div>
      {error && <p className="text-danger">{error}</p>}
      {report && (
        <>
          <p className={report.ready ? 'text-success' : 'text-danger'}>
            {report.ready ? t('Pronto para rodar.') : t('Com bloqueio: os cenários desses ambientes falhariam pelo ambiente, não pelo código.')}
          </p>
          {report.workspace.length > 0 && <Findings title={t('Workspace')} findings={report.workspace} />}
          {environments.map((env) => (
            <div key={env.id} className={cx('flex flex-col gap-1 rounded border p-2', env.id === props.environmentId ? 'border-accent' : 'border-border')}>
              <div className="flex items-center gap-2">
                <Badge tone={env.canExecute ? 'success' : 'danger'}>{env.canExecute ? t('roda') : t('bloqueado')}</Badge>
                <span className="font-medium">{env.id ? (env.name ?? env.id) : t('(sem ambiente)')}</span>
              </div>
              {env.probes?.map((p) => (
                <p key={p.origin} className="font-mono text-[11px]">
                  <span className={p.ok === null ? 'text-muted' : p.ok ? 'text-success' : 'text-danger'}>{p.ok === null ? '?' : p.ok ? '✓' : '✗'}</span> {p.origin}
                  {p.ms !== undefined && ` ${p.ms} ms` /* i18n-ignore */}
                  {p.error && <span className="text-muted"> ({p.error})</span>}
                </p>
              ))}
              <Findings findings={env.findings} environmentId={env.id} />
            </div>
          ))}
          <p className="text-muted">{t('Não conferido: {list}.', { list: report.unverified.join('; ') })}</p>
        </>
      )}
    </section>
  )
}

function Findings(props: { title?: string; findings: Finding[]; environmentId?: string }) {
  if (!props.findings.length) return null
  return (
    <div className="flex flex-col gap-1">
      {props.title && <h4 className="font-medium">{props.title}</h4>}
      <ul className="flex flex-col gap-1">
        {props.findings.map((f, n) => (
          <li key={`${f.code}:${n}`} className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2">
              <Badge tone={SEVERITY[f.severity].tone}>{SEVERITY[f.severity].label}</Badge>
              <span>{f.message}</span>
              {f.variable && props.environmentId && (
                <button type="button" className="inline-flex min-h-6 items-center text-accent hover:underline" onClick={() => navigate({ module: 'secrets', environmentId: props.environmentId, variable: f.variable })}>
                  {t('Abrir {name}', { name: f.variable })}
                </button>
              )}
            </span>
            {f.hint && <span className="pl-1 text-muted">{f.hint}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}
