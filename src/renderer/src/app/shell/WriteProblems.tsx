import { useEffect } from 'react'
import { useToast } from '../../design-system'
import { t } from '../../i18n'

/**
 * Aviso depois de uma gravação do app que deixou o projeto com um problema que o `vvpost validate`
 * do CI reprova (diretiva quebrada no documento do projeto, corpo padrão fora do bodySchema): o
 * mesmo que o MCP devolve ao agente. Só o que a gravação causou.
 */
export function WriteProblems() {
  const notify = useToast()
  useEffect(
    () =>
      window.vvpost.onWriteProblems((problems) => {
        const more = problems.length > 1 ? t(' (e mais {n})', { n: problems.length - 1 }) : ''
        notify(t('Esta mudança deixou um problema que o vvpost validate reprova: {x1}{more}', { x1: problems[0], more }), 'warning')
      }),
    [notify]
  )
  return null
}
