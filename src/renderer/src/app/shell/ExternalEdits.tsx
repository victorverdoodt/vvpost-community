import { useEffect } from 'react'
import { useToast } from '../../design-system'
import { t } from '../../i18n'

/**
 * Aviso quando um fluxo ou conector muda no disco sem passar pelo VVPost: um editor, um script ou um agente que
 * escreveu o JSON em vez de usar o MCP. A mudança pulou a validação, a revisão de auth e de código e o histórico;
 * com problema, o arquivo fica fora do catálogo até ser corrigido, e o aviso diz o que o vvpost validate reprova.
 */
export function ExternalEdits() {
  const notify = useToast()
  useEffect(
    () =>
      window.vvpost.onExternalEdits((edits) => {
        const broken = edits.find((e) => e.problems.length)
        const first = broken ?? edits[0]
        if (!first) return
        const others = edits.length > 1 ? t(' (e mais {n})', { n: edits.length - 1 }) : ''
        if (broken) {
          notify(
            t('{file}{others} foi editado fora do VVPost e ficou inválido: {problem}. Corrija no app ou peça ao agente que refaça pelo MCP.', {
              file: broken.file,
              others,
              problem: broken.problems[0]
            }),
            'danger'
          )
        } else {
          notify(
            t('{file}{others} foi editado fora do VVPost (no editor ou por um agente sem o MCP): a mudança não passou pela validação nem pela revisão.', {
              file: first.file,
              others
            }),
            'warning'
          )
        }
      }),
    [notify]
  )
  return null
}
