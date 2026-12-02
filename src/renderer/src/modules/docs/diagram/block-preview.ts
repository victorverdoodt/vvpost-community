// Puro (sem DOM), para os testes de unidade: o diagrama inteiro que mostra um bloco da paleta.

/**
 * Um bloco da paleta é um trecho (`  passo[Processo]`, `  Rel(a, b, "Usa")`), não um diagrama. Para a
 * miniatura, o trecho ganha a primeira linha do tipo dele e, quando cita o que não define (a
 * ligação entre `servidor` e `banco`, o serviço `in nuvem`), o mínimo para o Mermaid desenhar.
 */
export function blockPreviewSource(code: string, category = ''): string {
  const kind = blockKind(code, category)
  const body = code.replace(/^\n+|\s+$/g, '')
  if (kind === 'full') return body
  if (kind === 'architecture') return `architecture-beta\n${architectureContext(body)}${body}`
  // i18n-ignore-next-line: código Mermaid, não é texto de interface
  if (kind === 'c4') return `C4Context\n${c4Context(body)}${body}`
  if (kind === 'flowchart') {
    // Estilo aplicado a um nó que o trecho não cria.
    const classed = /^\s*class\s+([\w,]+)\s+\w+/m.exec(body)
    const extra = classed ? classed[1]!.split(',').map((id) => `  ${id}[${id}]\n`).join('') : ''
    // i18n-ignore-next-line: código Mermaid, não é texto de interface
    return `flowchart LR\n${extra}${body}`
  }
  return `${HEADERS[kind]}\n${body}`
}

const HEADERS: Record<string, string> = {
  sequence: 'sequenceDiagram',
  class: 'classDiagram',
  state: 'stateDiagram-v2',
  er: 'erDiagram'
}

const FULL = /^\s*(%%|---|flowchart\b|graph\b|sequenceDiagram|classDiagram|stateDiagram|erDiagram|C4\w+|architecture-beta|gantt|mindmap|timeline|pie\b|journey|gitGraph|quadrantChart|xychart|block-beta|sankey)/

/** Tipo do trecho: pelo grupo da paleta quando ele diz, senão pela sintaxe. */
export function blockKind(code: string, category = ''): 'full' | 'flowchart' | 'sequence' | 'c4' | 'architecture' | 'class' | 'state' | 'er' {
  if (FULL.test(code)) return 'full'
  const c = category.toLowerCase()
  if (c === 'c4') return 'c4'
  if (/sequ[eê]nc/.test(c)) return 'sequence'
  if (/arquitet|architect/.test(c)) return 'architecture'
  if (/class/.test(c)) return 'class'
  if (/estado|state/.test(c)) return 'state'
  if (/entidade|entity|\ber\b/.test(c)) return 'er'
  if (/fluxo|flow/.test(c)) return 'flowchart'
  if (/^\s*(Person|System|Container|Component|Rel|Boundary|Enterprise_Boundary|Deployment_Node)\w*\(/m.test(code)) return 'c4'
  if (/^\s*(service|group|junction)\s+\w+/m.test(code) || /\w:[LRTB]\s*-->\s*[LRTB]:\w/.test(code)) return 'architecture'
  if (/^\s*(participant|actor)\s|-->>|->>|-\)|^\s*(loop|alt|opt|Note)\s/m.test(code)) return 'sequence'
  if (/\|\|--|\}o--|\}\|--|--o\{|--\|\{/.test(code)) return 'er'
  if (/<\|--|\*--|o--|^\s*class\s+\w+\s*\{/m.test(code)) return 'class'
  if (/\[\*\]/.test(code)) return 'state'
  return 'flowchart'
}

/** Arquitetura: o grupo citado com `in` e as pontas das ligações que o trecho não cria. */
function architectureContext(body: string): string {
  const defined = new Set([...body.matchAll(/^\s*(?:service|group|junction)\s+(\w+)/gm)].map((m) => m[1]!))
  const lines: string[] = []
  for (const [, group] of body.matchAll(/\bin\s+(\w+)/g)) {
    if (!defined.has(group!)) {
      defined.add(group!)
      lines.push(`  group ${group}(cloud)[${group}]`)
    }
  }
  for (const m of body.matchAll(/(\w+):[LRTB]\s*-->\s*[LRTB]:(\w+)/g)) {
    for (const id of [m[1]!, m[2]!]) {
      if (!defined.has(id)) {
        defined.add(id)
        lines.push(`  service ${id}(server)[${id}]`)
      }
    }
  }
  return lines.map((l) => `${l}\n`).join('')
}

/** C4: as pontas de uma relação que o trecho não cria viram sistemas. */
function c4Context(body: string): string {
  const defined = new Set([...body.matchAll(/^\s*\w+\(\s*(\w+)\s*,/gm)].filter((m) => !/^\s*Rel/.test(m[0])).map((m) => m[1]!))
  const lines: string[] = []
  for (const m of body.matchAll(/^\s*(?:Bi)?Rel\w*\(\s*(\w+)\s*,\s*(\w+)/gm)) {
    for (const id of [m[1]!, m[2]!]) {
      if (!defined.has(id)) {
        defined.add(id)
        lines.push(`  System(${id}, "${id}")`)
      }
    }
  }
  return lines.map((l) => `${l}\n`).join('')
}
