import { readFile, realpath, stat } from 'node:fs/promises'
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

/** O dado no caminho de um JSON do repositório (o arquivo é lido uma vez por montagem). */
async function readJsonAt(root: string, file: string, path: readonly string[], cache: Map<string, Promise<unknown>>, what: string): Promise<unknown> {
  const abs = resolve(root, file)
  const rel = relative(root, abs)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) throw new ValueError(`"${file}" fica fora do repositório`)
  if (!/\.json$/i.test(abs)) throw new ValueError(`"${file}": o {{> ${what}}} lê arquivos .json`)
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
    if (err instanceof SyntaxError) throw new ValueError(`"${file}" não é JSON válido`)
    throw err
  }
  for (const key of path) {
    if (value === null || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, key)) {
      throw new ValueError(`"${file}" não tem ${path.join('.')}`)
    }
    value = (value as Record<string, unknown>)[key]
  }
  return value
}

/** O texto do valor citado, lido do arquivo na raiz do repositório. */
export async function readValue(root: string, ref: ValueRef, cache = new Map<string, Promise<unknown>>()): Promise<string> {
  const value = await readJsonAt(root, ref.file, ref.path, cache, 'value')
  if (value === null || typeof value === 'object') throw new ValueError(`${ref.file}#${ref.path.join('.')} não é texto nem número`)
  return formatValue(String(value), ref.format, `${ref.file}#${ref.path.join('.')}`)
}

/**
 * O dado de `<arquivo.json>#<caminho>` (ou o arquivo inteiro, sem #) como está no JSON: o `data=` do {{> widget}}, que o
 * bloco vivo recebe em vvpost.data.
 */
export async function readJsonData(root: string, arg: string, cache = new Map<string, Promise<unknown>>()): Promise<unknown> {
  const m = /^(\S+?)(?:#(\S+))?$/.exec(arg.trim())
  if (!m) throw new ValueError('use data=<arquivo.json>#<caminho>')
  const path: string[] = []
  for (const p of (m[2] ?? '').matchAll(/\[\s*"([^"]+)"\s*\]|\[(\d+)\]|([^.[\]]+)/g)) path.push(p[1] ?? p[2] ?? p[3]!)
  return readJsonAt(root, m[1]!, path, cache, 'widget')
}

/**
 * Os bytes de um arquivo do repositório (o asset= do {{> widget}}): dentro da raiz pelo caminho real (link para fora
 * não vale), até `max` bytes.
 */
export async function readAssetFile(root: string, file: string, max: number): Promise<Buffer> {
  const base = await realpath(root).catch(() => resolve(root))
  const outside = (abs: string) => {
    const rel = relative(base, abs)
    return !rel || rel.startsWith('..') || isAbsolute(rel)
  }
  if (outside(resolve(base, file))) throw new ValueError(`"${file}" fica fora do repositório`)
  const abs = await realpath(resolve(base, file)).catch((err: NodeJS.ErrnoException) => {
    throw new ValueError(err.code === 'ENOENT' ? `"${file}" não existe no repositório` : err.message)
  })
  if (outside(abs)) throw new ValueError(`"${file}" aponta para fora do repositório`)
  const info = await stat(abs)
  if (!info.isFile()) throw new ValueError(`"${file}" não é um arquivo`)
  if (info.size > max) throw new ValueError(`"${file}" passa de ${Math.round(max / 1024 / 1024)} MB (asset= é para a malha leve, não o modelo inteiro)`)
  return readFile(abs)
}

export const TABLE_USAGE = '{{> table <arquivo.json>#<caminho>}}'

/**
 * {{> table <arquivo>#<caminho>}}: a tabela de um JSON do repositório, para a tabela que a documentação repete sair do
 * arquivo que o script grava (os números do benchmark): uma lista de listas (a primeira é o cabeçalho) ou uma lista de
 * objetos (as chaves são o cabeçalho). Cada célula entra como texto, com a barra escapada.
 */
export async function readTable(root: string, arg: string, cache = new Map<string, Promise<unknown>>()): Promise<string> {
  const m = /^(\S+?)(?:#(\S+))?$/.exec(arg.trim())
  if (!m) throw new ValueError(`use ${TABLE_USAGE}`)
  const path: string[] = []
  for (const p of (m[2] ?? '').matchAll(/\[\s*"([^"]+)"\s*\]|\[(\d+)\]|([^.[\]]+)/g)) path.push(p[1] ?? p[2] ?? p[3]!)
  const where = `${m[1]}${path.length ? `#${path.join('.')}` : ''}`
  const value = await readJsonAt(root, m[1]!, path, cache, 'table')
  if (!Array.isArray(value) || !value.length) throw new ValueError(`${where} não é uma lista com linhas`)
  let rows: unknown[][]
  if (value.every((r) => Array.isArray(r))) rows = value as unknown[][]
  else if (value.every((r) => r !== null && typeof r === 'object' && !Array.isArray(r))) {
    const keys = [...new Set(value.flatMap((r) => Object.keys(r as object)))]
    rows = [keys, ...value.map((r) => keys.map((k) => (r as Record<string, unknown>)[k]))]
  } else throw new ValueError(`${where}: as linhas são listas (a primeira é o cabeçalho) ou objetos`)
  const [head, ...body] = rows as [unknown[], ...unknown[][]]
  const cell = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|')
  const line = (r: unknown[]) => `| ${head.map((_, i) => cell(r[i])).join(' | ')} |`
  return [line(head), `| ${head.map(() => '---').join(' | ')} |`, ...body.map(line)].join('\n')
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
