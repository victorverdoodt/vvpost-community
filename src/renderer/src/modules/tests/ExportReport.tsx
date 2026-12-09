import { useState } from 'react'
import { FileDown } from 'lucide-react'
import type { RunReportExportFormat, RunReportSource } from '@shared/ipc'
import { Button, useContextMenu, useToast, type ContextMenuEntries } from '../../design-system'
import { t } from '../../i18n'

/** Os formatos de "Exportar relatório", na ordem do menu. */
export function reportFormats(): { id: RunReportExportFormat; label: string; hint: string }[] {
  return [
    { id: 'html', label: t('HTML (para ler e mandar)'), hint: '.html' },
    { id: 'pdf', label: t('PDF (o HTML impresso)'), hint: '.pdf' },
    { id: 'markdown', label: t('Markdown (resumo do CI e do PR)'), hint: '.md' },
    { id: 'junit', label: 'JUnit XML', hint: '.xml' }, // i18n-ignore: nome do formato
    { id: 'json', label: 'JSON', hint: '.json' }
  ]
}

/**
 * Exportar relatório: o mesmo relatório do vvpost run (resumo por ambiente, falhas com as
 * asserções, matriz teste × ambiente), gerado e sanitizado no main. `source` é lido só no clique.
 */
export function ExportReportButton(props: { source: () => RunReportSource | null; disabled?: boolean; size?: 'sm' | 'md' }) {
  const ctx = useContextMenu()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const exportAs = async (format: RunReportExportFormat) => {
    const source = props.source()
    if (!source) return
    setBusy(true)
    try {
      const r = await window.vvpost.exportRunReport(source, format)
      if (r.ok) toast(t('Relatório salvo em {path}', { path: r.path }), 'success', { copy: r.path })
      else if (r.reason === 'error') toast(r.message, 'danger')
    } finally {
      setBusy(false)
    }
  }

  const entries = (): ContextMenuEntries => reportFormats().map((f) => ({ id: `report-${f.id}`, label: f.label, hint: f.hint, run: () => void exportAs(f.id) }))

  return (
    <>
      <Button
        size={props.size ?? 'sm'}
        variant="ghost"
        icon={<FileDown size={13} aria-hidden />}
        disabled={props.disabled || busy}
        aria-haspopup="menu"
        title={t('Exportar relatório em HTML, PDF, Markdown, JUnit ou JSON')}
        onClick={(e) => ctx.open(e.currentTarget, t('Exportar relatório'), entries())}
      >
        {t('Exportar relatório')}
      </Button>
      {ctx.menu}
    </>
  )
}
