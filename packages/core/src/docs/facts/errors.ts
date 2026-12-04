import { join, relative, sep } from 'node:path'
import type { LoadedWorkspace } from '../../connectors/workspace'
import type { DriftItem } from '../architecture'
import type { FactSource } from '../backend-facts'
import { C_LIKE, citeByName, CODE, scan, withoutComments } from './shared'

/** Um código de erro próprio: maiúsculas com sublinhado (`HORARIO_OCUPADO`, `E_AUTH_01`). */
const CODE_NAME = `[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+`

/**
 * Códigos de erro que a API devolve: o código passado a uma classe de erro (`new ErroApi(409, 'HORARIO_OCUPADO', ...)`,
 * `raise ApiError("PEDIDO_INVALIDO")`), o campo de código num objeto de erro (`{ codigo: 'ERRO_INTERNO' }`,
 * `error_code = "X"`) e o `type` de um ProblemDetails do ASP.NET (`Results.Problem(type: "...")`,
 * `new ProblemDetails { Type = "..." }`). O nome é o código, que a documentação e os exemplos do catálogo repetem.
 */
export const errorsSource: FactSource = {
  id: 'errors',
  kinds: ['error'],
  matches: (file) => CODE.test(file),
  facts(file, text) {
    if (!/[A-Z]_[A-Z0-9]|Problem/.test(text)) return []
    const body = C_LIKE.test(file) ? withoutComments(text) : text
    const seen = new Set<string>()
    return scan(file, body, 'error', [
      // A classe de erro com o código entre os argumentos (até 200 caracteres, sem atravessar o fim da instrução).
      {
        re: new RegExp(`\\b(?:new|raise|throw)\\s+(?:[\\w.]+\\.)?(\\w*(?:Error|Erro|Exception|Excecao|Problem|Falha)\\w*)\\s*\\([^;\\n]{0,200}?['"](${CODE_NAME})['"]`, 'g'),
        name: (m) => m[2],
        detail: (m) => m[1]
      },
      { re: new RegExp(`\\b(?:code|codigo|código|errorCode|error_code|codigoErro|codigo_erro)['"]?\\s*[:=]\\s*['"](${CODE_NAME})['"]`, 'g'), name: (m) => m[1] },
      { re: /\bResults\.Problem\([^;]{0,400}?\btype:\s*"([^"]+)"/g, name: (m) => m[1], detail: () => 'ProblemDetails', when: ['Results.Problem'] },
      { re: /\bnew\s+(?:Validation)?ProblemDetails\s*(?:\(\s*\))?\s*\{[^}]{0,400}?\bType\s*=\s*"([^"]+)"/g, name: (m) => m[1], detail: () => 'ProblemDetails', when: ['ProblemDetails'] }
    ]).filter((f) => !seen.has(f.name) && seen.add(f.name))
  },
  renameable: ['error'],
  citation: (f) => citeByName('error', f.name)
}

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
  return errors
    .filter((f) => !wordIn(text, f.name))
    .map((f) => ({
      code: 'code-error-uncataloged' as const,
      message: `o código devolve o erro ${f.name}, que nenhum exemplo de resposta do catálogo nem página cita`,
      hint: `Registre a resposta de erro com o código no endpoint que a devolve (edit_project com o exemplo, ou sync_openapi se a spec vem do código), ou cite \`error:${f.name}\` na página que explica o erro.`,
      file: fromWs(f.file),
      line: f.line,
      label: f.name
    }))
}
