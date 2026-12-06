import type { FactSource } from '../../core/src/docs/backend-facts'
import { C_LIKE, citeByName, CODE, scan, withoutComments } from '../../core/src/docs/facts/shared'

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
