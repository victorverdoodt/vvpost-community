import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

/**
 * O registro do que o próprio VVPost gravou nos arquivos de fluxo e de conector: o app, o MCP (no app ou no
 * `vvpost-mcp` que o agente iniciou) e o CLI deixam uma linha por arquivo gravado, com a versão do texto. Quem
 * vê um arquivo mudar no disco compara com este registro: versão que não está aqui veio de fora (um editor, um
 * script, um agente editando o .obk ou o JSON em vez de usar o MCP).
 *
 * Fica fora da pasta do projeto (nada entra no Git), num arquivo só por usuário, e só cresce por append: dois
 * processos gravando juntos não se atrapalham.
 */

/** Acima disso o registro recomeça com as linhas mais novas. */
const MAX_BYTES = 512 * 1024
const KEEP_LINES = 2000

/** Os arquivos que o registro cobre: fluxos e conectores, os que a IA não deve editar à mão. */
export const MANAGED_FILE = /\.(?:flow|connector)\.(?:vvpost\.json|obk)$/i

export const isManagedFile = (path: string): boolean => MANAGED_FILE.test(path)

/** Versão curta do texto (a mesma do `versionOf` do app e do MCP); null: o arquivo foi apagado. */
export function textVersion(text: string | null | undefined): string | null {
  return text == null ? null : createHash('sha256').update(text).digest('base64url').slice(0, 12)
}

/** O arquivo do registro. VVPOST_WRITE_LEDGER troca o caminho (testes). */
export function writeLedgerFile(base = tmpdir()): string {
  const fromEnv = process.env['VVPOST_WRITE_LEDGER']
  if (fromEnv) return fromEnv
  const user = typeof process.getuid === 'function' ? `-${process.getuid()}` : ''
  return join(base, `vvpost-mcp${user}`, 'writes.jsonl')
}

const keyOf = (path: string): string => {
  const abs = resolve(path)
  return process.platform === 'win32' ? abs.toLowerCase() : abs
}

/** Anota o que o VVPost acabou de gravar (ou apagar, com text null). Só fluxos e conectores; nunca falha. */
export function recordWrites(entries: readonly { path: string; text: string | null }[], file = writeLedgerFile()): void {
  const lines = entries.filter((e) => isManagedFile(e.path)).map((e) => `${JSON.stringify({ p: keyOf(e.path), v: textVersion(e.text) })}\n`)
  if (!lines.length) return
  try {
    mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 })
    try {
      if (statSync(file).size > MAX_BYTES) {
        const kept = readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-KEEP_LINES)
        writeFileSync(file, `${kept.join('\n')}\n`, { mode: 0o600 })
      }
    } catch {
      // ainda não existe
    }
    appendFileSync(file, lines.join(''), { mode: 0o600 })
  } catch {
    // sem pasta temporária gravável: quem lê só não reconhece a gravação como do VVPost
  }
}

/** Anota uma gravação. */
export const recordWrite = (path: string, text: string | null, file?: string): void => recordWrites([{ path, text }], file)

/** As versões que o VVPost gravou em cada arquivo (pelo caminho absoluto), da mais velha para a mais nova. */
export function writtenVersions(file = writeLedgerFile()): Map<string, (string | null)[]> {
  const out = new Map<string, (string | null)[]>()
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return out
  }
  for (const line of text.split('\n')) {
    if (!line) continue
    try {
      const { p, v } = JSON.parse(line) as { p?: unknown; v?: unknown }
      if (typeof p !== 'string' || (v !== null && typeof v !== 'string')) continue
      const list = out.get(p)
      if (list) list.push(v)
      else out.set(p, [v])
    } catch {
      // linha cortada por outro processo no meio da rotação
    }
  }
  return out
}

/** O VVPost gravou este texto neste arquivo? */
export function writtenByVvpost(path: string, text: string | null, versions = writtenVersions()): boolean {
  return versions.get(keyOf(path))?.includes(textVersion(text)) ?? false
}
