import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'

/**
 * {{> value <arquivo>#<caminho> [formato]}}: um valor de um arquivo de dados do repositório (JSON) no meio do texto,
 * para o número ou a versão que a documentação repete não divergir do arquivo que manda nela: a meta do
 * `perf-budgets.json`, a versão do Node do `engines`, a major do Electron do `package.json`.
 * O arquivo é relativo à raiz do repositório (como o {{> codemap}}) e não sai dela.
 */
export const INLINE_VALUE = /\{\{>\s*value(?:\s+([^}]*?))?\s*\}\}/g

export const VALUE_USAGE = '{{> value <arquivo.json>#<caminho> [raw|major|version|number|pt]}}'

/** Os formatos do valor: como está, a major de uma faixa semver, a versão mínima de uma faixa e o número formatado. */
export const VALUE_FORMATS = ['raw', 'major', 'version', 'number', 'pt'] as const
export type ValueFormat = (typeof VALUE_FORMATS)[number]

export class ValueError extends Error {}

export interface ValueRef {
  file: string
  path: string[]
  format: ValueFormat
}

/** `perf-budgets.json#coldStartMs.max number` → arquivo, caminho e formato. */
export function parseValueRef(arg: string): ValueRef {
  const m = /^(\S+?)#(\S+)(?:\s+(\S+))?$/.exec(arg.trim())
  if (!m) throw new ValueError(`use ${VALUE_USAGE}`)
  const format = (m[3] ?? 'raw') as ValueFormat
  if (!VALUE_FORMATS.includes(format)) throw new ValueError(`formato "${m[3]}" desconhecido; use ${VALUE_FORMATS.join(', ')}`)
  // Chave com ponto ou barra (`@vvpost/core`) vai entre colchetes: dependencies["@vvpost/core"].
  const path: string[] = []
  const re = /\[\s*"([^"]+)"\s*\]|\[(\d+)\]|([^.[\]]+)/g
  for (const p of m[2]!.matchAll(re)) path.push(p[1] ?? p[2] ?? p[3]!)
  if (!path.length) throw new ValueError(`use ${VALUE_USAGE}`)
  return { file: m[1]!, path, format }
}

/** O texto do valor citado, lido do arquivo na raiz do repositório. */
export async function readValue(root: string, ref: ValueRef, cache = new Map<string, Promise<unknown>>()): Promise<string> {
  const abs = resolve(root, ref.file)
  const rel = relative(root, abs)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new ValueError(`"${ref.file}" fica fora do repositório`)
  if (!/\.json$/i.test(abs)) throw new ValueError(`"${ref.file}": o {{> value}} lê arquivos .json`)
  let data = cache.get(abs)
  if (!data) {
    data = readFile(abs, 'utf8').then(
      (text) => JSON.parse(text) as unknown,
      (err: NodeJS.ErrnoException) => {
        throw new ValueError(err.code === 'ENOENT' ? `"${rel.split(sep).join('/')}" não existe no repositório` : err.message)
      }
    )
    cache.set(abs, data)
  }
  let value: unknown
  try {
    value = await data
  } catch (err) {
    if (err instanceof SyntaxError) throw new ValueError(`"${ref.file}" não é JSON válido`)
    throw err
  }
  for (const key of ref.path) {
    if (value === null || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, key)) {
      throw new ValueError(`"${ref.file}" não tem ${ref.path.join('.')}`)
    }
    value = (value as Record<string, unknown>)[key]
  }
  if (value === null || typeof value === 'object') throw new ValueError(`${ref.file}#${ref.path.join('.')} não é texto nem número`)
  return formatValue(String(value), ref.format, `${ref.file}#${ref.path.join('.')}`)
}

function formatValue(text: string, format: ValueFormat, where: string): string {
  if (format === 'raw') return text
  if (format === 'major' || format === 'version') {
    const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(text)
    if (!m) throw new ValueError(`${where} ("${text}") não tem versão`)
    return format === 'major' ? m[1]! : m[0]
  }
  const n = Number(text)
  if (!Number.isFinite(n)) throw new ValueError(`${where} ("${text}") não é número`)
  return n.toLocaleString(format === 'pt' ? 'pt-BR' : 'en-US', { maximumFractionDigits: 6 })
}
