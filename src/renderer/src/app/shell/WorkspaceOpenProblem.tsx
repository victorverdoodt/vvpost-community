import { useEffect } from 'react'
import { useToast } from '../../design-system'
import { t } from '../../i18n'

/** O seletor de pasta do app (Abrir pasta, a barra do topo, o preparo da central) falhou: o motivo vai neste evento. */
export const WORKSPACE_OPEN_FAILED = 'vvpost:workspace-open-failed'

export function reportWorkspaceOpenFailed(message: string): void {
  window.dispatchEvent(new CustomEvent<string>(WORKSPACE_OPEN_FAILED, { detail: message }))
}

/**
 * Aviso quando abrir uma pasta falha. O App troca de pasta fora do ToastProvider, então manda o erro por evento; antes
 * o "Escolher a pasta" da central falhava sem dizer nada. O aviso fica até a pessoa dispensar: traz o caminho e o motivo.
 */
export function WorkspaceOpenProblem() {
  const notify = useToast()
  useEffect(() => {
    const onFailed = (e: Event) =>
      notify(t('Não deu para abrir a pasta: {message}', { message: (e as CustomEvent<string>).detail }), 'danger', { keep: true })
    window.addEventListener(WORKSPACE_OPEN_FAILED, onFailed)
    return () => window.removeEventListener(WORKSPACE_OPEN_FAILED, onFailed)
  }, [notify])
  return null
}
