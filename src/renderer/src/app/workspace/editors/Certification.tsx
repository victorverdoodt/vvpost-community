import { useCallback, useEffect, useState } from 'react'
import { BadgeCheck, RotateCcw } from 'lucide-react'
import type { CertificationView } from '@shared/ipc'
import { Badge, Button, useToast } from '../../../design-system'
import { useDiskChange } from '../../../lib/disk-changes'
import { t } from '../../../i18n'

/**
 * O selo de certificação de uma página, endpoint ou cenário (vvpost.certified.json): a pessoa diz que revisou e que está
 * certo. Rascunho mostra Certificar; certificado mostra quem e quando, com Tirar; mudou depois mostra o aviso e
 * Certificar de novo. Com mudança não salva, certificar espera o Salvar (a certificação é do que está no disco).
 */
export function CertificationControl(props: { refId: string; dirty?: boolean; version?: unknown }) {
  const notify = useToast()
  const [view, setView] = useState<CertificationView | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    void window.vvpost.certification(props.refId).then((r) => setView(r.ok ? r.value : null))
  }, [props.refId])
  useEffect(load, [load, props.version])
  // Qualquer arquivo do projeto pode mudar o item (o .obk do endpoint, a página, o vvpost.certified.json pelo Git).
  useDiskChange(() => true, load)

  const act = (remove: boolean) => {
    setBusy(true)
    void window.vvpost.certify({ ref: props.refId, remove }).then((r) => {
      setBusy(false)
      if (!r.ok) return notify(t('Não foi possível certificar: {message}', { message: r.message }), 'danger')
      setView(r.value)
      notify(remove ? t('{ref} voltou a ser rascunho', { ref: props.refId }) : t('{ref} certificado', { ref: props.refId }), 'success')
    })
  }

  if (!view) return null
  const who = { by: view.by ?? '', at: view.at ?? '' }
  const waitSave = props.dirty ? t('Salve antes: a certificação vale para o que está no disco') : undefined
  if (view.state === 'certified') {
    return (
      <span className="flex items-center gap-1">
        <Badge tone="success" title={t('Uma pessoa revisou e disse que está certo. Se mudar, o lint avisa (doc-certified-changed).')}>
          <BadgeCheck size={12} aria-hidden />
          {t('Certificado por {by} em {at}', who)}
        </Badge>
        <Button size="sm" variant="ghost" disabled={busy} title={t('Tira a certificação: o item volta a ser rascunho')} onClick={() => act(true)}>
          {t('Tirar')}
        </Button>
      </span>
    )
  }
  if (view.state === 'changed') {
    return (
      <span className="flex items-center gap-1">
        <Badge tone="warning" title={t('O item mudou depois da certificação. Revise a mudança (Git) e certifique de novo.')}>
          {t('Mudou depois da certificação de {by} em {at}', who)}
        </Badge>
        <Button size="sm" icon={<RotateCcw size={14} aria-hidden />} disabled={busy || props.dirty} title={waitSave ?? t('Revisou a mudança: certifica como está agora')} onClick={() => act(false)}>
          {t('Certificar de novo')}
        </Button>
      </span>
    )
  }
  return (
    <Button
      size="sm"
      icon={<BadgeCheck size={14} aria-hidden />}
      disabled={busy || props.dirty}
      title={waitSave ?? t('Diz que você revisou e que está certo (vvpost.certified.json, no Git). Se mudar depois, o lint avisa.')}
      onClick={() => act(false)}
    >
      {t('Certificar')}
    </Button>
  )
}
