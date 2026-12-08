import { join, relative, sep } from 'node:path'
import type { LoadedWorkspace } from '../../connectors/workspace'
import type { DriftItem } from '../architecture'

function wordIn(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) if (!/\w/.test(text[at - 1] ?? ' ') && !/\w/.test(text[at + word.length] ?? ' ')) return true
  return false
}

/**
 * Os códigos de erro que o código devolve (`error:X`, facts/errors.ts) contra o catálogo: o que nenhum exemplo de
 * resposta, descrição ou página cita (code-error-uncataloged). Só com um catálogo que descreve este código (algum
 * endpoint com exemplo de resposta de erro), senão toda API sem catálogo acusaria todos.
 */
export function errorCodesDrift(ws: Pick<LoadedWorkspace, 'dir' | 'connectors' | 'shared'>, pages: readonly { file: string; text: string }[], facts: { facts: readonly { kind: string; name: string; file: string; line: number }[]; root: string }): DriftItem[] {
  const errors = facts.facts.filter((f) => f.kind === 'error')
  if (!errors.length) return []
  const own = [...ws.connectors.values()].filter((c) => !ws.shared?.has(c.id))
  if (!own.some((c) => (c.endpoints ?? []).some((e) => (e.examples ?? []).some((x) => (x.status ?? 200) >= 400)))) return []
  const text = [...own.map((c) => JSON.stringify(c)), ...pages.map((p) => p.text)].join('\n')
  const fromWs = (file: string) => relative(ws.dir, join(facts.root, file)).split(sep).join('/')
  // A página com {{> facts error [prefixo]}} lista os códigos do código: cita cada um (como no sync pelo diff).
  const listed = pages.flatMap((p) => [...p.text.matchAll(/\{\{>\s*facts\s+error(?:\s+([^\s}]+))?\s*\}\}/g)].map((m) => m[1] ?? ''))
  return errors
    .filter((f) => !wordIn(text, f.name) && !listed.some((prefix) => f.name.startsWith(prefix)))
    .map((f) => ({
      code: 'code-error-uncataloged' as const,
      message: `o código devolve o erro ${f.name}, que nenhum exemplo de resposta do catálogo nem página cita`,
      hint: `Registre a resposta de erro com o código no endpoint que a devolve (edit_project com o exemplo, ou sync_openapi se a spec vem do código), ou cite \`error:${f.name}\` na página que explica o erro.`,
      file: fromWs(f.file),
      line: f.line,
      label: f.name
    }))
}
