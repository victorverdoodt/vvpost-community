import { splitDirectiveOptions } from '@vvpost/core/docs/directive-options'
import { headingLine } from './markdown-format'
import { t } from '../../i18n'

// Puro (sem DOM nem IPC), para os testes de unidade: os tipos abaixo cabem no DocRef e no DirectiveContext.

/** O arquivo que o Ctrl+clique abre: um DocRef das abas do workspace. */
export type DocTarget =
  | { kind: 'markdown'; file: string; section?: string }
  | { kind: 'connector'; connectorId: string }
  | { kind: 'endpoint'; connectorId: string; endpointId: string }
  | { kind: 'scenario'; connectorId: string; endpointId: string; scenarioId: string }
  | { kind: 'diagram'; file: string }

/** O que o destino precisa saber dos conectores do catálogo. */
export interface TargetContext {
  connectors: { id: string; name: string; file?: string; asFlow?: true; endpoints: { id: string; name: string; method: string }[] }[]
}

/** Uma diretiva {{> tipo argumento}} sozinha na linha, com as colunas dela (de 1, como no Monaco). */
export interface DirectiveSpan {
  kind: string
  arg: string
  /** O texto da diretiva, de {{> até }}. */
  text: string
  startColumn: number
  endColumn: number
}

// A mesma forma que o compose aceita: até três espaços antes e nada depois do }}.
const DIRECTIVE = /^(\s{0,3})(\{\{>\s*([A-Za-z0-9-]+)(?:\s+(.*?))?\s*\}\})\s*$/

export function directiveAt(line: string): DirectiveSpan | null {
  const m = DIRECTIVE.exec(line)
  if (!m) return null
  const start = m[1]!.length + 1
  return { kind: m[3]!, arg: (m[4] ?? '').trim(), text: m[2]!, startColumn: start, endColumn: start + m[2]!.length }
}

// {{> cell ...}} vale também no meio da linha (numa célula de tabela), fora do código inline.
const INLINE_CELL = /\{\{>\s*cell(?:\s+([^}]*?))?\s*\}\}/g

/** As diretivas da linha: a que ocupa a linha toda ou cada {{> cell ...}} no meio dela. */
export function directivesIn(line: string): DirectiveSpan[] {
  const whole = directiveAt(line)
  if (whole && whole.kind !== 'cell') return [whole]
  const code = [...line.matchAll(/(`+)[\s\S]*?\1/g)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length] as const)
  const out: DirectiveSpan[] = []
  for (const m of line.matchAll(INLINE_CELL)) {
    const at = m.index ?? 0
    if (code.some(([a, b]) => at >= a && at < b)) continue
    out.push({ kind: 'cell', arg: (m[1] ?? '').trim(), text: m[0], startColumn: at + 1, endColumn: at + 1 + m[0].length })
  }
  return out
}

/** A diretiva sob a coluna (de 1, como no Monaco). */
export function directiveAtColumn(line: string, column: number): DirectiveSpan | null {
  return directivesIn(line).find((d) => column >= d.startColumn && column <= d.endColumn) ?? null
}

/**
 * O arquivo de onde vem o trecho de uma diretiva, para o Ctrl+clique abrir e editar: o Markdown
 * do include (na seção), o conector (ou o Markdown do fluxo-base que o define), o endpoint, o
 * cenário e o .mmd do diagrama. null: a diretiva é gerada do projeto inteiro e não tem um arquivo.
 */
export function directiveTarget(span: Pick<DirectiveSpan, 'kind' | 'arg'>, ctx: TargetContext): DocTarget | null {
  // O hide= (partes escondidas) não muda o arquivo de onde o trecho vem; o cell não tem opções.
  const d = span.kind === 'cell' ? span : { kind: span.kind, arg: splitDirectiveOptions(span.arg).arg }
  const parts = d.arg.split('/')
  switch (d.kind) {
    case 'include': {
      const hash = d.arg.indexOf('#')
      const file = hash < 0 ? d.arg : d.arg.slice(0, hash)
      if (!file) return null
      const section = hash < 0 ? '' : d.arg.slice(hash + 1)
      return section ? { kind: 'markdown', file, section } : { kind: 'markdown', file }
    }
    case 'connector': {
      if (!d.arg) return null
      const c = ctx.connectors.find((x) => x.id === d.arg)
      // Um conector escrito num fluxo-base (docs/flows.md, Herança) se edita no Markdown dele.
      if (c?.asFlow && c.file) return { kind: 'markdown', file: c.file }
      return { kind: 'connector', connectorId: d.arg }
    }
    case 'endpoint':
      return parts.length === 2 && parts[0] && parts[1] ? { kind: 'endpoint', connectorId: parts[0], endpointId: parts[1] } : null
    case 'request':
      return parts.length === 3 && parts.every(Boolean)
        ? { kind: 'scenario', connectorId: parts[0]!, endpointId: parts[1]!, scenarioId: parts[2]! }
        : null
    case 'diagram':
      return d.arg ? { kind: 'diagram', file: d.arg } : null
    case 'cell': {
      // A tabela de onde vem o texto; "#seção" sozinho é a página aberta (sem arquivo para abrir).
      const ref = d.arg.split(/\s+/)[0] ?? ''
      const hash = ref.indexOf('#')
      const file = hash < 0 ? ref : ref.slice(0, hash)
      if (!file || !/\.md$/i.test(file)) return null
      const section = hash < 0 ? '' : ref.slice(hash + 1)
      return section ? { kind: 'markdown', file, section } : { kind: 'markdown', file }
    }
    default:
      return null
  }
}

/** Como o destino aparece no "Ctrl+clique abre ...". */
export function targetLabel(target: DocTarget, ctx: TargetContext): string {
  const connector = (id: string) => ctx.connectors.find((c) => c.id === id)
  switch (target.kind) {
    case 'markdown':
      return target.section ? t('{file}, na seção {section}', { file: target.file, section: target.section }) : target.file
    case 'connector':
      return t('o conector {x1}', { x1: connector(target.connectorId)?.name ?? target.connectorId })
    case 'endpoint': {
      const e = connector(target.connectorId)?.endpoints.find((x) => x.id === target.endpointId)
      return t('o endpoint {x1}', { x1: e ? `${e.method} ${e.name}` : `${target.connectorId}/${target.endpointId}` })
    }
    case 'scenario':
      return t('o cenário {connectorId}/{endpointId}/{scenarioId}', { connectorId: target.connectorId, endpointId: target.endpointId, scenarioId: target.scenarioId })
    case 'diagram':
      return target.file
  }
}

/** A linha do título da seção pedida num include: pelo {#id}, pelo slug que o projeto conhece ou pelo título. */
export function sectionLine(text: string, section: string, sections: { id: string; title: string }[] = []): number | null {
  const lines = text.split('\n')
  const anchored = lines.findIndex((l) => /^\s{0,3}#{1,6}\s/.test(l) && l.includes(`{#${section}}`))
  if (anchored >= 0) return anchored + 1
  const known = sections.find((s) => s.id === section)
  return headingLine(text, known?.title ?? section)
}

