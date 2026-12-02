import { DOC_HIDE_PARTS, HIDE_KINDS } from '@vvpost/core/docs/directive-options'
import { t } from '../../i18n'

// Autocomplete do hide= das diretivas. Puro (sem DOM nem IPC), para os testes de unidade.

interface Completion {
  typed: string
  items: { label: string; insert: string; detail?: string }[]
}

/** O que cada parte do hide= esconde, no idioma da interface (DOC_HIDE_PARTS tem o texto do MCP). */
function hideDetail(part: string): string {
  switch (part) {
    case 'description':
      return t('Descrições do conector, do endpoint, dos cenários, dos fluxos e das variáveis')
    case 'docs':
      return t('Documentação escrita no Markdown do conector')
    case 'diagrams':
      return t('Diagramas gerados (herança, auth, sequência, mapa, C4, fluxos)')
    case 'endpoints':
      return t('Endpoints dentro do conector')
    case 'scenarios':
      return t('Requests (cenários de teste) do endpoint')
    case 'flows':
      return t('Fluxos que usam o endpoint')
    default:
      return part
  }
}

/**
 * Depois de hide=: as partes que ainda não estão na lista. null: a diretiva não aceita hide=;
 * undefined: o cursor não está depois de um hide=.
 */
export function hidePartCompletions(before: string): Completion | null | undefined {
  const hide = /^\s*\{\{>\s*([A-Za-z0-9-]+)\s.*?\bhide=([A-Za-z,-]*)$/.exec(before)
  if (!hide) return undefined
  if (!HIDE_KINDS.has(hide[1]!.toLowerCase())) return null
  const listed = hide[2]!.split(',')
  const typed = listed.pop()!
  return {
    typed,
    items: DOC_HIDE_PARTS.filter((p) => !listed.includes(p.part)).map((p) => ({ label: p.part, insert: p.part, detail: hideDetail(p.part) }))
  }
}

/** Depois do argumento (ou do tipo, nas que não levam), um trecho do catálogo aceita hide=. */
export function hideOptionCompletion(before: string): Completion | null {
  const option = /^\s*\{\{>\s*([A-Za-z0-9-]+)(?:\s+\S+)?\s+([a-z]*)$/i.exec(before)
  if (!option || !HIDE_KINDS.has(option[1]!.toLowerCase())) return null
  const detail = t('Esconde partes do trecho (descrição, diagramas...)')
  return { typed: option[2]!, items: [{ label: 'hide=', insert: 'hide=', detail }] } // i18n-ignore
}
