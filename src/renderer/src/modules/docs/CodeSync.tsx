import { useEffect, useState } from 'react'
import { CheckCheck, FileOutput, GitCompare, Replace } from 'lucide-react'
import type { CodeSyncResult } from '@shared/ipc'
import { Badge, Button, usePromptDialog, useToast } from '../../design-system'
import { openDoc } from '../../app/workspace/docs'
import { t } from '../../i18n'
import { Section } from './backend-section'

type Pending = CodeSyncResult['pending'][number]

const CHANGE_LABEL: Record<Pending['change'], string> = {
  added: t('novo no código'),
  removed: t('saiu do código'),
  renamed: t('renomeado'),
  changed: t('mudou no código')
}

const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const isPage = (file: string) => /\.md$/i.test(file)

/**
 * O `vvpost sync --code` na aba Backend (paridade com o terminal e o `sync_code`): o que o código mudou desde o último
 * sync concluído, as trocas mecânicas nas páginas (um nome que mudou) e o que sobrou para a pessoa escrever. Aplicar
 * troca os nomes; Marcar em dia é o `--done`, e a próxima comparação parte do commit de agora.
 */
export function CodeSyncSection(props: { version: number; onApplied: () => void }) {
  const [result, setResult] = useState<CodeSyncResult | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [runs, setRuns] = useState(0)
  const notify = useToast()
  const dialog = usePromptDialog()

  useEffect(() => {
    let live = true
    setBusy(true)
    void window.vvpost.syncCode(false).then((r) => {
      if (!live) return
      setBusy(false)
      if (r.ok) {
        setResult(r.value)
        setError('')
      } else setError(r.message)
    })
    return () => void (live = false)
  }, [runs, props.version])

  const apply = async () => {
    if (!result) return
    const ok = await dialog.confirm({
      title: t('Trocar nas páginas os nomes que mudaram no código?'),
      message: t('{n} troca(s) nas páginas e nos diagramas que citam o nome antigo. É o mesmo que vvpost sync --code.', { n: result.applied.length }),
      confirmLabel: t('Trocar')
    })
    if (!ok) return
    setBusy(true)
    const r = await window.vvpost.syncCode(true)
    setBusy(false)
    if (!r.ok) return notify(t('As páginas não foram trocadas: {message}', { message: r.message }), 'danger')
    notify(t('{n} troca(s) gravada(s) nas páginas', { n: r.value.applied.reduce((sum, a) => sum + a.files.reduce((s, f) => s + f.count, 0), 0) }), 'success')
    setResult(r.value)
    props.onApplied()
  }

  const done = async () => {
    const ok = await dialog.confirm({
      title: t('Marcar a documentação em dia com o código?'),
      message: result?.pending.length
        ? t('Ainda há {n} pendência(s). A próxima comparação parte do commit de agora e elas deixam de aparecer. É o mesmo que vvpost sync --done.', { n: result.pending.length })
        : t('A próxima comparação parte do commit de agora. É o mesmo que vvpost sync --done.'),
      confirmLabel: t('Marcar em dia')
    })
    if (!ok) return
    const r = await window.vvpost.markCodeSynced()
    if (!r.ok) return notify(r.message, 'danger')
    notify(t('Documentação em dia: a próxima comparação parte de {commit}', { commit: r.value.commit.slice(0, 7) }), 'success')
    setRuns((n) => n + 1)
  }

  return (
    <Section
      label={t('Código e páginas')}
      title={t('Código e páginas')}
      description={t('O que o código mudou desde o último sync: os nomes trocados nas páginas sem perguntar e o que sobrou para escrever (fato novo sem citação, citação de algo que saiu). É o vvpost sync --code.')}
      actions={
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" icon={<GitCompare size={14} aria-hidden />} disabled={busy} onClick={() => setRuns((n) => n + 1)}>
            {t('Conferir')}
          </Button>
          <Button size="sm" icon={<CheckCheck size={14} aria-hidden />} disabled={busy || !result} onClick={() => void done()}>
            {t('Marcar em dia')}
          </Button>
        </div>
      }
    >
      {dialog.element}
      {error && <p className="text-xs text-warning">{error}</p>}
      {!result && !error && <p className="text-muted">{t('Comparando o código com as páginas…')}</p>}
      {result && (
        <div className="flex flex-col gap-3 text-xs" data-testid="code-sync">
          <p>
            {t('Desde {base}: {files} arquivo(s) de código lido(s), {changes} fato(s) mudaram.', {
              base: result.base === EMPTY_TREE ? t('o início') : result.base.slice(0, 7),
              files: result.files,
              changes: result.changes.length
            })}
          </p>
          {result.applied.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <h4 className="font-medium">{t('Nomes a trocar nas páginas')}</h4>
                <span className="flex-1" />
                <Button size="sm" icon={<Replace size={14} aria-hidden />} disabled={busy} onClick={() => void apply()}>
                  {t('Trocar nas páginas')}
                </Button>
              </div>
              <ul className="flex flex-col gap-0.5">
                {result.applied.map((a) => (
                  <li key={`${a.kind}:${a.from}`} className="font-mono">
                    {a.kind} {a.from} → {a.to} <span className="text-muted">({a.files.map((f) => `${f.file} ×${f.count}`).join(', ')})</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!result.pending.length ? (
            <p className="text-success">{t('Nada pendente na documentação.')}</p>
          ) : (
            <ul className="flex flex-col gap-2" aria-label={t('Pendências da documentação')}>
              {result.pending.map((p, n) => (
                <PendingItem key={`${p.kind}:${p.name}:${n}`} item={p} />
              ))}
            </ul>
          )}
        </div>
      )}
    </Section>
  )
}

function PendingItem(props: { item: Pending }) {
  const p = props.item
  const lines = [...(p.cites ?? []), ...(p.beside ? [p.beside] : [])]
  return (
    <li className="flex flex-col gap-0.5 rounded border border-border p-2">
      <div className="flex items-center gap-2">
        <Badge tone={p.change === 'removed' ? 'danger' : p.change === 'added' ? 'warning' : 'info'}>{CHANGE_LABEL[p.change]}</Badge>
        <span className="font-mono">
          {p.kind} {p.from ? `${p.from} → ` : ''}
          {p.name}
        </span>
        {p.code && (
          <span className="truncate font-mono text-[10px] text-muted">
            {p.code.file}
            {p.code.line ? `:${p.code.line}` : ''}
          </span>
        )}
      </div>
      <p>{p.action}</p>
      {p.proposal && <p className="text-muted">{t('Previsto na proposta {id} ({file})', { id: p.proposal.id, file: p.proposal.file })}</p>}
      {lines.map((c) => (
        <button
          key={`${c.file}:${c.line}`}
          type="button"
          disabled={!c.page || !isPage(c.page)}
          onClick={() => c.page && openDoc({ kind: 'markdown', file: c.page })}
          className="truncate text-left font-mono text-[11px] text-muted hover:text-accent disabled:hover:text-muted"
          title={c.text}
        >
          {c.file}:{c.line} {c.text}
        </button>
      ))}
    </li>
  )
}

/** O `vvpost docs asyncapi` na aba Backend: o AsyncAPI 3.0 da mensageria lida do código, gravado onde a pessoa escolher. */
export function AsyncApiSection() {
  const [busy, setBusy] = useState(false)
  const notify = useToast()
  const exportSpec = async () => {
    setBusy(true)
    const r = await window.vvpost.backendExportAsyncApi()
    setBusy(false)
    if (!r.ok) return notify(t('O AsyncAPI não foi exportado: {message}', { message: r.message }), 'warning')
    if (r.value) notify(t('AsyncAPI gravado em {file}: {n} canal(is)', { file: r.value.file, n: r.value.channels }), 'success')
  }
  return (
    <Section
      label={t('AsyncAPI da mensageria')}
      title={t('AsyncAPI da mensageria')}
      description={t('Filas e tópicos do código, quem publica, quem consome e os campos de cada mensagem, em AsyncAPI 3.0 (YAML ou JSON). É o vvpost docs asyncapi.')}
      actions={
        <Button size="sm" icon={<FileOutput size={14} aria-hidden />} disabled={busy} onClick={() => void exportSpec()}>
          {t('Exportar AsyncAPI…')}
        </Button>
      }
    >
      {null}
    </Section>
  )
}
