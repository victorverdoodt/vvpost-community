import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, Copy, FileCode2, FileInput, RefreshCw } from 'lucide-react'
import type { BackendApplyResult, BackendContractView, BackendOverview, ContractImportResult } from '@shared/ipc'
import { Badge, Button, cx, IconButton, usePromptDialog, useToast, type Tone } from '../../design-system'
import { copyText } from '../../lib/clipboard'
import { t } from '../../i18n'

type Change = NonNullable<BackendOverview['sync']>['changes'][number]

const CHANGE_LABEL: Record<Change['change'], string> = {
  added: t('novo'),
  updated: t('atualizado'),
  renamed: t('renomeado'),
  stale: t('sumiu do código')
}
const CHANGE_TONE: Record<Change['change'], Tone> = { added: 'success', updated: 'info', renamed: 'info', stale: 'danger' }

const percent = (part: number, total: number) => (total ? Math.round((part / total) * 1000) / 10 : 100)
const where = (f: { file: string; line?: number }) => `${f.file}${f.line !== undefined ? `:${f.line}` : ''}`

/**
 * Aba Backend da Documentação (contrato do backend, etapa 6): quanto do backend as páginas citam, por tipo de fato,
 * com o que falta citar e a citação pronta para colar; e o contrato do backend (contrato.obk) com o que o código mudou
 * desde o último sync, criado ou posto em dia pelos mesmos passos do `vvpost backend init|sync`. Nada é gravado sem
 * confirmação, e o que foi escrito à mão no contrato nunca é reescrito.
 */
export default function BackendView(props: { version?: number }) {
  const [overview, setOverview] = useState<BackendOverview | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [runs, setRuns] = useState(0)
  const notify = useToast()
  const dialog = usePromptDialog()

  useEffect(() => {
    let live = true
    setLoading(true)
    void window.vvpost.backendOverview().then((r) => {
      if (!live) return
      setLoading(false)
      if (r.ok) {
        setOverview(r.value)
        setError('')
      } else setError(r.message)
    })
    return () => void (live = false)
  }, [runs, props.version])

  const copy = useCallback((text: string) => void copyText(text, t('Citação')).then((m) => notify(m, 'success')), [notify])

  const apply = async (action: 'init' | 'sync' | 'migrate') => {
    const ask =
      action === 'init'
        ? {
            title: t('Criar o contrato do backend com o código?'),
            message: t('Grava o contrato.obk com os fatos que o código tem hoje (origin=extracted), para escrever resumos, donos e ligações em cima. É o mesmo que vvpost backend init.')
          }
        : action === 'sync'
          ? {
              title: t('Pôr o contrato em dia com o código?'),
              message: t('Atualiza os objetos extraídos, acrescenta os novos e renomeia o que mudou de nome. O que foi escrito à mão (declared, resumo, descrição, ligações) fica como está, e o que sumiu do código só é apontado. É o mesmo que vvpost backend sync.')
            }
          : {
              title: t('Importar o vvpost.backend.json para .obk?'),
              message: t('Converte o contrato de antes para contrato.obk sem perda (a ida e volta é conferida antes de apagar o JSON). É o mesmo que vvpost backend migrate.')
            }
    if (!(await dialog.confirm({ ...ask, confirmLabel: action === 'init' ? t('Criar o contrato') : action === 'sync' ? t('Sincronizar') : t('Importar') }))) return
    setBusy(true)
    try {
      const r = await window.vvpost.backendApply(action)
      if (!r.ok) return notify(t('O contrato não foi gravado: {message}', { message: r.message }), 'danger')
      notify(applied(r.value), 'success')
      for (const w of r.value.warnings) notify(w, 'warning')
      setRuns((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  // A AsyncAPI no contrato: a pessoa escolhe a spec, e o resumo diz o que entrou, o que ficou e o que o código já mostra.
  const importAsyncApi = async () => {
    setBusy(true)
    try {
      const r = await window.vvpost.backendImportAsyncApi()
      if (!r.ok) return notify(t('A AsyncAPI não foi importada: {message}', { message: r.message }), 'danger')
      if (!r.value) return
      notify(imported(r.value), r.value.changes.some((c) => c.change === 'added' || c.change === 'updated') ? 'success' : 'info')
      for (const w of r.value.warnings) notify(w, 'warning')
      setRuns((n) => n + 1)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="h-full overflow-auto" data-testid="backend-view">
      {dialog.element}
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-6 py-5 text-sm">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold">{t('Backend do projeto')}</h2>
          <span className="flex-1" />
          <IconButton label={t('Ler o backend de novo')} onClick={() => setRuns((n) => n + 1)} disabled={loading || busy}>
            <RefreshCw size={14} aria-hidden className={cx(loading && 'animate-spin')} />
          </IconButton>
        </div>
        {error && <p className="text-danger">{error}</p>}
        {!overview && !error && <p className="text-muted">{t('Lendo o código e as páginas…')}</p>}
        {overview && (
          <>
            <CoverageSection coverage={overview.coverage} onCopy={copy} />
            <ContractSection contract={overview.contract} sync={overview.sync} busy={busy} onApply={(a) => void apply(a)} onImport={() => void importAsyncApi()} />
          </>
        )}
      </div>
    </div>
  )
}

function applied(r: BackendApplyResult): string {
  if (r.action === 'init') return t('contrato.obk gravado com {n} objetos do código', { n: r.objects ?? 0 })
  if (r.action === 'migrate') return t('Contrato importado: {files}', { files: r.migrated?.join(', ') || '—' })
  const written = r.changes.filter((c) => c.change !== 'stale').length
  return written ? t('Contrato em dia: {n} mudança(s) gravada(s)', { n: written }) : t('O contrato já estava em dia com o código')
}

function imported(r: ContractImportResult): string {
  const count = (c: ContractImportResult['changes'][number]['change']) => r.changes.filter((x) => x.change === c).length
  return t('AsyncAPI {title}: {added} novo(s), {updated} atualizado(s), {kept} mantido(s) como estavam, {code} já no código', {
    title: r.title,
    added: count('added'),
    updated: count('updated'),
    kept: count('kept'),
    code: count('in-code')
  })
}

function Section(props: { title: string; description: string; actions?: ReactNode; children: ReactNode; label: string }) {
  return (
    <section aria-label={props.label} className="flex flex-col gap-3">
      <div className="flex items-start gap-3 border-b border-border pb-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="font-medium">{props.title}</h3>
          <p className="text-xs text-muted">{props.description}</p>
        </div>
        {props.actions}
      </div>
      {props.children}
    </section>
  )
}

function CoverageSection(props: { coverage: BackendOverview['coverage']; onCopy: (text: string) => void }) {
  const { coverage } = props
  const [open, setOpen] = useState<string | null>(null)
  const sum = coverage.total
  return (
    <Section
      label={t('Cobertura do backend')}
      title={t('Cobertura pela documentação')}
      description={t('Por tipo de fato do código, quanto as páginas de docs/ e o catálogo citam (conferido pelo lint), só mencionam ou não falam. É o vvpost docs coverage.')}
    >
      {coverage.issues?.map((issue, n) => (
        <p key={`i${n}`} className="text-xs text-warning">
          vvpost.docs.json: {issue}
        </p>
      ))}
      {coverage.suggestions?.map((s) => (
        <p key={s.id} className="flex flex-wrap items-center gap-2 text-xs text-warning">
          <span>{t('O extrator oficial para {title} lê mais do código ({because}):', { title: s.title, because: s.because })}</span>
          <code className="font-mono">{s.command}</code>
          <IconButton label={t('Copiar o comando')} onClick={() => props.onCopy(s.command)}>
            <Copy size={12} aria-hidden />
          </IconButton>
        </p>
      ))}
      {!coverage.kinds.length ? (
        <p className="text-muted">{t('Nenhum fato do código para citar: sem extrator instalado para a stack, sem padrões em facts no vvpost.docs.json, ou o código fora da pasta do projeto (code.root).')}</p>
      ) : (
        <>
          <p data-testid="backend-coverage-total">
            {t('{cited} de {total} fatos citados ({pct}%) em {pages} página(s); {mentioned} só mencionados, {missing} ausentes.', {
              cited: sum.cited,
              total: sum.total,
              pct: percent(sum.cited, sum.total),
              pages: coverage.pages,
              mentioned: sum.mentioned,
              missing: sum.missing
            })}
          </p>
          <table className="w-full text-xs">
            <thead className="text-left text-muted">
              <tr>
                <th className="py-1 font-medium">{t('Tipo')}</th>
                <th className="py-1 text-right font-medium">{t('Fatos')}</th>
                <th className="py-1 text-right font-medium">{t('Citados')}</th>
                <th className="py-1 text-right font-medium">{t('Mencionados')}</th>
                <th className="py-1 text-right font-medium">{t('Ausentes')}</th>
                <th className="w-40 py-1" />
              </tr>
            </thead>
            <tbody>
              {coverage.kinds.map((k) => {
                const expanded = open === k.kind
                const Chevron = expanded ? ChevronDown : ChevronRight
                return (
                  <Fragment key={k.kind}>
                    <tr className="border-t border-border">
                      <td className="py-1">
                        <button
                          type="button"
                          aria-expanded={expanded}
                          disabled={!k.uncovered.length}
                          onClick={() => setOpen(expanded ? null : k.kind)}
                          className="flex items-center gap-1 font-mono hover:text-accent disabled:hover:text-fg"
                        >
                          <Chevron size={12} aria-hidden className={cx(!k.uncovered.length && 'invisible')} />
                          {k.kind}
                        </button>
                      </td>
                      <td className="py-1 text-right tabular-nums">{k.total}</td>
                      <td className="py-1 text-right tabular-nums">{k.cited}</td>
                      <td className="py-1 text-right tabular-nums">{k.mentioned}</td>
                      <td className="py-1 text-right tabular-nums">{k.missing}</td>
                      <td className="py-1 pl-3">
                        <Bar cited={k.cited} mentioned={k.mentioned} total={k.total} />
                      </td>
                    </tr>
                    {expanded && (
                      <tr>
                        <td colSpan={6} className="pb-2 pl-5">
                          <ul className="flex flex-col gap-0.5" aria-label={t('Fatos de {kind} sem citação', { kind: k.kind })}>
                            {k.uncovered.map((f, n) => (
                              <li key={`${f.name}:${n}`} className="flex items-center gap-2">
                                <Badge tone={f.state === 'missing' ? 'danger' : 'warning'}>{f.state === 'missing' ? t('ausente') : t('mencionado')}</Badge>
                                <span className="truncate font-mono">{f.name}</span>
                                <span className="truncate font-mono text-[10px] text-muted">{where(f)}</span>
                                <span className="flex-1" />
                                <IconButton label={t('Copiar a citação de {name}', { name: f.name })} onClick={() => props.onCopy(`\`${k.kind}:${f.name}\``)}>
                                  <Copy size={12} aria-hidden />
                                </IconButton>
                              </li>
                            ))}
                            {k.cited + k.uncovered.length < k.total && (
                              <li className="text-muted">{t('e mais {n}: vvpost docs coverage --kind {kind} mostra todos', { n: k.total - k.cited - k.uncovered.length, kind: k.kind })}</li>
                            )}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </>
      )}
    </Section>
  )
}

function Bar(props: { cited: number; mentioned: number; total: number }) {
  const c = percent(props.cited, props.total)
  const m = percent(props.mentioned, props.total)
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded bg-border" title={t('{c}% citados, {m}% mencionados', { c, m })} aria-hidden>
      <div className="h-full bg-success" style={{ width: `${c}%` }} />
      <div className="h-full bg-warning" style={{ width: `${m}%` }} />
    </div>
  )
}

function ContractSection(props: {
  contract: BackendContractView | null
  sync: BackendOverview['sync']
  busy: boolean
  onApply: (action: 'init' | 'sync' | 'migrate') => void
  onImport: () => void
}) {
  const { contract, sync } = props
  const [open, setOpen] = useState<string | null>(null)
  const pending = sync?.changes.filter((c) => c.change !== 'stale') ?? []
  const stale = sync?.changes.filter((c) => c.change === 'stale') ?? []
  const description = t('O que o código não diz (a agenda do console da nuvem, a fila de outro time, o resumo e o dono), no contrato.obk. O contrato e o código se fundem: a citação, as tabelas e o C4 leem os dois.')

  if (!contract)
    return (
      <Section label={t('Contrato do backend')} title={t('Contrato do backend')} description={description}>
        <div className="flex flex-col items-start gap-2 rounded border border-dashed border-border p-4">
          <p>{t('O projeto não tem contrato do backend.')}</p>
          <p className="text-xs text-muted">{t('Comece com o que o código tem hoje e escreva por cima: o sync depois só atualiza o que veio do código.')}</p>
          <Button size="sm" icon={<FileCode2 size={14} aria-hidden />} disabled={props.busy} onClick={() => props.onApply('init')}>
            {t('Criar o contrato com o código')}
          </Button>
          <ImportButton busy={props.busy} onImport={props.onImport} />
        </div>
      </Section>
    )

  return (
    <Section
      label={t('Contrato do backend')}
      title={t('Contrato do backend')}
      description={description}
      actions={
        <div className="flex shrink-0 gap-2">
          <ImportButton busy={props.busy} onImport={props.onImport} />
          {contract.files.length > 0 && (
            <Button size="sm" icon={<RefreshCw size={14} aria-hidden />} disabled={props.busy || !pending.length} onClick={() => props.onApply('sync')}>
              {t('Sincronizar com o código')}
            </Button>
          )}
        </div>
      }
    >
      {contract.legacy.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-warning">
          <span>{t('{files}: o formato de antes, que o VVPost não lê mais.', { files: contract.legacy.join(', ') })}</span>
          <Button size="sm" disabled={props.busy} onClick={() => props.onApply('migrate')}>
            {t('Importar para .obk')}
          </Button>
        </div>
      )}
      {contract.issues.map((i) => (
        <p key={i.file} className="text-xs text-danger">
          {i.file}: {i.message}
        </p>
      ))}
      {contract.files.length > 0 && (
        <p className="text-xs text-muted">
          {t('Arquivos: {files}', { files: contract.files.join(', ') })}
        </p>
      )}
      {sync?.error && <p className="text-xs text-danger">{sync.error}</p>}
      {sync?.warnings.filter((w) => !w.startsWith('vvpost backend')).map((w, n) => (
        <p key={`w${n}`} className="text-xs text-warning">
          {w}
        </p>
      ))}
      {sync && !sync.error && (
        <div className="flex flex-col gap-1" data-testid="backend-sync">
          {!sync.changes.length ? (
            <p className="text-success">{t('O contrato está em dia com o código.')}</p>
          ) : (
            <>
              <p>
                {pending.length
                  ? t('O código mudou desde o último sync: {n} objeto(s) para pôr em dia.', { n: pending.length })
                  : t('Nada para atualizar do código.')}
                {stale.length > 0 && ` ${t('{n} sumiu(ram) do código: tire do contrato, renomeie ou troque para origin=declared se existe fora do código.', { n: stale.length })}`}
              </p>
              <ul className="flex flex-col gap-0.5 text-xs" aria-label={t('Mudanças do código no contrato')}>
                {sync.changes.map((c, n) => (
                  <li key={`${c.kind}:${c.name}:${n}`} className="flex items-center gap-2">
                    <Badge tone={CHANGE_TONE[c.change]}>{CHANGE_LABEL[c.change]}</Badge>
                    <span className="font-mono">
                      {c.kind}:{c.name}
                    </span>
                    {c.from && <span className="text-muted">{t('era {name}', { name: c.from })}</span>}
                    {c.file && <span className="font-mono text-[10px] text-muted">{c.file}</span>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {contract.kinds.length > 0 && (
        <table className="w-full text-xs">
          <thead className="text-left text-muted">
            <tr>
              <th className="py-1 font-medium">{t('Tipo')}</th>
              <th className="py-1 text-right font-medium">{t('Objetos')}</th>
              <th className="py-1 text-right font-medium">{t('Do código')}</th>
              <th className="py-1 text-right font-medium">{t('Escritos à mão')}</th>
              <th className="py-1 text-right font-medium">{t('Ignorados')}</th>
            </tr>
          </thead>
          <tbody>
            {contract.kinds.map((k) => {
              const expanded = open === k.kind
              const Chevron = expanded ? ChevronDown : ChevronRight
              return (
                <Fragment key={k.kind}>
                  <tr className="border-t border-border">
                    <td className="py-1">
                      <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : k.kind)} className="flex items-center gap-1 font-mono hover:text-accent">
                        <Chevron size={12} aria-hidden />
                        {k.kind}
                      </button>
                    </td>
                    <td className="py-1 text-right tabular-nums">{k.total}</td>
                    <td className="py-1 text-right tabular-nums">{k.extracted}</td>
                    <td className="py-1 text-right tabular-nums">{k.declared}</td>
                    <td className="py-1 text-right tabular-nums">{k.ignored}</td>
                  </tr>
                  {expanded && (
                    <tr>
                      <td colSpan={5} className="pb-2 pl-5">
                        <ul className="flex flex-col gap-0.5" aria-label={t('Objetos de {kind} no contrato', { kind: k.kind })}>
                          {k.objects.map((o) => (
                            <li key={`${o.file}:${o.name}`} className="flex items-center gap-2">
                              <Badge tone={o.ignore ? 'neutral' : o.origin === 'extracted' ? 'info' : 'accent'}>
                                {o.ignore ? t('ignorado') : o.origin === 'extracted' ? t('do código') : o.asyncapi ? t('da AsyncAPI') : t('escrito à mão')}
                              </Badge>
                              <span className="font-mono">{o.name}</span>
                              {o.summary && <span className="truncate text-muted">{o.summary}</span>}
                              <span className="flex-1" />
                              {o.source && <span className="truncate font-mono text-[10px] text-muted">{where(o.source)}</span>}
                            </li>
                          ))}
                          {k.objects.length < k.total && <li className="text-muted">{t('e mais {n} no contrato', { n: k.total - k.objects.length })}</li>}
                        </ul>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}
    </Section>
  )
}

function ImportButton(props: { busy: boolean; onImport: () => void }) {
  return (
    <Button
      size="sm"
      icon={<FileInput size={14} aria-hidden />}
      disabled={props.busy}
      title={t('Os canais, as mensagens e os payloads de uma spec AsyncAPI no contrato, como objetos escritos à mão (vvpost backend import)')}
      onClick={props.onImport}
    >
      {t('Importar AsyncAPI…')}
    </Button>
  )
}
