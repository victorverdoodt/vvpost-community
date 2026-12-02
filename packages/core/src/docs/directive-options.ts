// Opções das diretivas {{> ...}} do documento: hoje só o hide=, que esconde partes do trecho
// gerado. Puro (sem Node): o editor usa no autocomplete e no Ctrl+clique.

/** Partes que o hide= esconde de um trecho gerado do catálogo, com o que cada uma tira. */
export const DOC_HIDE_PARTS: readonly { part: string; description: string }[] = [
  { part: 'description', description: 'Descrições: do conector, do endpoint, dos cenários, dos fluxos e das variáveis' },
  { part: 'docs', description: 'Documentação escrita no conector ({#endpointId} e visão geral)' },
  { part: 'diagrams', description: 'Diagramas gerados (herança, auth, sequência, mapa, C4, fluxos)' },
  { part: 'endpoints', description: 'Endpoints dentro do conector (a tabela e as seções)' },
  { part: 'scenarios', description: 'Requests (cenários de teste) do endpoint' },
  { part: 'flows', description: 'Fluxos que usam o endpoint' }
]

/** Diretivas que aceitam hide=: as que montam um trecho do catálogo. */
export const HIDE_KINDS: ReadonlySet<string> = new Set([
  'summary',
  'map',
  'c4',
  'environments',
  'variables',
  'flows',
  'reference',
  'issues',
  'connector',
  'endpoint',
  'request'
])

const HIDE = /(^|\s+)hide=("[^"]*"|\S*)/gi

export interface DirectiveOptions {
  /** O argumento sem as opções. */
  arg: string
  /** Partes a esconder, sem repetição, na ordem escrita. */
  hide: string[]
  /** Partes que não existem. */
  unknown: string[]
  /** O texto tinha hide= (mesmo vazio). */
  given: boolean
}

/**
 * Separa as opções do argumento de uma diretiva: `pagamentos/criar hide=description,scenarios`
 * dá o argumento `pagamentos/criar` e as partes. hide= pode repetir e vir em qualquer posição.
 */
export function splitDirectiveOptions(raw: string): DirectiveOptions {
  const hide: string[] = []
  const unknown: string[] = []
  const known = new Set(DOC_HIDE_PARTS.map((p) => p.part))
  let given = false
  const arg = raw
    .replace(HIDE, (_all, _space: string, value: string) => {
      given = true
      for (const piece of value.replace(/^"|"$/g, '').split(',')) {
        const part = piece.trim().toLowerCase()
        if (!part) continue
        if (!known.has(part)) unknown.push(piece.trim())
        else if (!hide.includes(part)) hide.push(part)
      }
      return ''
    })
    .trim()
  return { arg, hide, unknown, given }
}
