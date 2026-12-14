import { execFile } from 'node:child_process'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { promisify } from 'node:util'
import { load, ToolError, type ToolContext } from './tools'

/**
 * A op de intenção `rename { from, to, in? }` do edit_project: renomear uma integração inteira numa op,
 * sem o agente compor à mão as trocas de cada caixa, o moveConnector e as variáveis. Vira ops comuns
 * do lote (replaceReferences opcionais, moveConnector, renameVariable), que o resto do lote trata
 * como se o agente as tivesse mandado.
 */

type RawOp = Record<string, unknown>

export interface RenameReceipt {
  from: string
  to: string
  connector?: { from: string; to: string; baseUrl?: string }
  variables?: { from: string; to: string }[]
  /** Onde o nome ainda aparece no repositório de código (leitura: o agente troca lá). */
  inCode?: { file: string; lines: number[] }[]
  moreInCode?: number
  /** Um comando para trocar o nome no código: sed nos arquivos de inCode e git mv nos que têm o nome no caminho. */
  codeCommand?: string
}

export interface Expanded {
  ops: RawOp[]
  /** Para cada op expandida, o índice da op que o agente mandou. */
  from: number[]
  receipts: RenameReceipt[]
}

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const upper = (s: string) => slug(s).replace(/-/g, '_').toUpperCase()
const MAX_CODE_FILES = 30

export async function expandRenames(ctx: ToolContext, given: RawOp[]): Promise<Expanded> {
  const out: Expanded = { ops: [], from: [], receipts: [] }
  const push = (op: RawOp, i: number) => {
    out.ops.push(op)
    out.from.push(i)
  }
  for (const [i, op] of given.entries()) {
    if (op['op'] !== 'rename') {
      push(op, i)
      continue
    }
    const from = op['from']
    const to = op['to']
    if (typeof from !== 'string' || typeof to !== 'string' || slug(from).length < 2 || slug(to).length < 2 || from === to) {
      throw new ToolError(`ops[${i}] (rename): mande from e to, nomes diferentes com 2 letras ou mais; nada foi gravado`, { code: 'INVALID_ARGS' })
    }
    const scope = Array.isArray(op['in']) ? op['in'] : undefined
    const ws = await load(ctx)
    const receipt: RenameReceipt = { from, to }

    // O conector com o id do nome antigo (transnorte, trans-norte) muda de id: filhos, fluxos e páginas acompanham.
    const oldIds = new Set([slug(from), slug(from).replace(/-/g, '')])
    const connectorId = [...ws.connectors.keys()].find((id) => oldIds.has(id))
    if (connectorId) {
      const newId = connectorId.includes('-') ? slug(to) : slug(to).replace(/-/g, '')
      push({ op: 'moveConnector', id: connectorId, newId }, i)
      receipt.connector = { from: connectorId, to: newId }
    }

    // Variáveis com o nome como palavra (TRANSNORTE_URL, LOJA_TRANSNORTE_KEY): a chave muda em todos os
    // ambientes, o valor de uma secreta muda de nome no cofre, e as citações {{...}} vão pelo replaceReferences.
    const word = new RegExp(`(^|_)${upper(from)}(?=_|$)`)
    const names = new Set<string>()
    for (const env of ws.environments.values()) for (const name of Object.keys(env.variables ?? {})) if (word.test(name)) names.add(name)
    const variables = [...names].map((name) => ({ from: name, to: name.replace(word, (_m, head: string) => `${head}${upper(to)}`) }))
    for (const v of variables) push({ op: 'renameVariable', from: v.from, to: v.to }, i)
    if (variables.length) receipt.variables = variables
    // Nomes com o nome como palavra que não são variável de ambiente (TRANSNORTE_URL numa tabela de página): trocados igual.
    const loose = [...(await wordsInProject(ctx.workspaceDir, word))].filter((n) => !names.has(n)).map((n): [string, string] => [n, n.replace(word, (_m, head: string) => `${head}${upper(to)}`)])

    // O texto, em cada caixa em que o nome costuma aparecer: TransNorte, transnorte, TRANSNORTE, trans-norte.
    const pairs: [string, string][] = [
      ...variables.map((v): [string, string] => [v.from, v.to]),
      ...loose,
      [from, to],
      [from.toLowerCase(), to.toLowerCase()],
      [from.toUpperCase(), to.toUpperCase()],
      [slug(from), slug(to)],
      [slug(from).replace(/-/g, ''), slug(to).replace(/-/g, '')]
    ]
    const seen = new Set<string>()
    for (const [a, b] of pairs) {
      if (seen.has(a) || a === b) continue
      seen.add(a)
      push({ op: 'replaceReferences', from: a, to: b, ...(scope && { in: scope }), ...((op['code'] === true || Array.isArray(op['code'])) && { code: op['code'] }), optional: true }, i)
    }
    if (ctx.codeRepo && op['code'] !== true && !Array.isArray(op['code'])) {
      Object.assign(receipt, await findInCode(ctx.codeRepo, ctx.workspaceDir, [...seen]))
      if (receipt.inCode?.length && !receipt.moreInCode) receipt.codeCommand = codeCommand(receipt.inCode.map((h) => h.file), pairs.filter(([a, b]) => a !== b), slug(from), slug(to))
    }
    out.receipts.push(receipt)
  }
  return out
}

/** Os arquivos de texto versionados do repositório, fora da pasta do projeto do VVPost (e de .claude e .vvpost), com o texto. */
export async function* codeTexts(repo: string, workspaceDir: string): AsyncGenerator<{ file: string; text: string }> {
  const files = await promisify(execFile)('git', ['ls-files', '-z'], { cwd: repo, maxBuffer: 32 * 1024 * 1024 })
    .then((r) => r.stdout.split('\0').filter(Boolean))
    .catch(() => [] as string[])
  const project = relative(repo, workspaceDir).split(sep).join('/')
  const inProject = (f: string) => project && !project.startsWith('..') && (f === project || f.startsWith(`${project}/`))
  for (const file of files) {
    if (inProject(file) || /^\.(claude|vvpost)\//.test(file) || file.includes('/.vvpost/')) continue
    const path = join(repo, file)
    const size = await stat(path).then((s) => s.size).catch(() => Infinity)
    if (size > 1024 * 1024) continue
    const text = await readFile(path, 'utf8').catch(() => null)
    if (!text || text.includes('\0')) continue
    yield { file, text }
  }
}

/** Onde os termos aparecem nos arquivos versionados do repositório, fora da pasta do projeto do VVPost. */
export async function findInCode(repo: string, workspaceDir: string, terms: string[], flags = ''): Promise<Pick<RenameReceipt, 'inCode' | 'moreInCode'>> {
  const re = new RegExp(terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), flags)
  const hits: { file: string; lines: number[] }[] = []
  for await (const { file, text } of codeTexts(repo, workspaceDir)) {
    const lines = text.split('\n').flatMap((line, n) => (re.test(line) ? [n + 1] : []))
    if (lines.length) hits.push({ file, lines: lines.slice(0, 20) })
  }
  return hits.length ? { inCode: hits.slice(0, MAX_CODE_FILES), ...(hits.length > MAX_CODE_FILES && { moreInCode: hits.length - MAX_CODE_FILES }) } : {}
}

/**
 * A troca de um termo também no código (replaceReferences { code: true }): cada arquivo versionado do
 * repositório com o termo como palavra recebe o texto novo em `files` (caminho relativo à raiz), partindo
 * do que uma troca anterior do mesmo lote já deixou. Devolve quantas vezes trocou. Nada é gravado aqui.
 */
export async function replaceInCode(repo: string, workspaceDir: string, re: RegExp, to: string, files: Map<string, { before: string; after: string }>, only?: string[]): Promise<number> {
  let count = 0
  const seen = new Set<string>()
  // only: arquivos ou pastas do repositório (a troca fica fora de onde o termo é de outra API, como um parâmetro de terceiro).
  const prefixes = only?.map((p) => p.replace(/^\.\//, '').replace(/\/+$/, ''))
  const inScope = (file: string) => !prefixes || prefixes.some((p) => p === '' || p === '.' || file === p || file.startsWith(`${p}/`))
  const apply = (file: string, before: string, text: string) => {
    if (!inScope(file)) return
    const n = text.match(re)?.length ?? 0
    if (!n) return
    count += n
    files.set(file, { before, after: text.replace(re, () => to) })
  }
  for await (const { file, text } of codeTexts(repo, workspaceDir)) {
    seen.add(file)
    const prior = files.get(file)
    apply(file, prior?.before ?? text, prior?.after ?? text)
  }
  for (const [file, prior] of files) if (!seen.has(file)) apply(file, prior.before, prior.after)
  return count
}

/** Palavras em MAIÚSCULAS com o nome (TRANSNORTE_URL) nas páginas e no catálogo do projeto, fora de .vvpost. */
async function wordsInProject(dir: string, word: RegExp): Promise<Set<string>> {
  const found = new Set<string>()
  const walk = async (d: string, depth: number): Promise<void> => {
    if (depth > 6) return
    for (const e of await readdir(d, { withFileTypes: true }).catch(() => [])) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue
      const p = join(d, e.name)
      if (e.isDirectory()) await walk(p, depth + 1)
      else if (/\.(md|json)$/.test(e.name)) {
        const text = await readFile(p, 'utf8').catch(() => '')
        for (const m of text.matchAll(/\b[A-Z][A-Z0-9_]*\b/g)) if (m[0].includes('_') && word.test(m[0])) found.add(m[0])
      }
    }
  }
  await walk(dir, 0)
  return found
}

const BACKUP = '.vvpost-bak'
const shellQuote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`
const sedEscape = (s: string) => s.replace(/[\\/&.*[\]^$]/g, '\\$&')

/**
 * Um comando só, com caminhos relativos à raiz do repositório (sem cd, glob nem variável): o sed e o git mv.
 * `-i` com o sufixo colado é o único jeito que o sed do GNU e o do macOS (BSD) leem igual: o `sed -i -e` do GNU
 * no macOS toma o `-e` como sufixo e falha. As cópias com o sufixo saem logo depois.
 */
function codeCommand(files: string[], pairs: [string, string][], fromSlug: string, toSlug: string): string {
  const longest = [...new Map(pairs).entries()].sort((a, b) => b[0].length - a[0].length)
  const sed = `sed -i${BACKUP} ${longest.map(([a, b]) => `-e ${shellQuote(`s/${sedEscape(a)}/${sedEscape(b)}/g`)}`).join(' ')} ${files.map(shellQuote).join(' ')}`
  const cleanup = `rm -f ${files.map((f) => shellQuote(f + BACKUP)).join(' ')}`
  const flat = fromSlug.replace(/-/g, '')
  const moves = files
    .filter((f) => f.toLowerCase().includes(flat) || f.toLowerCase().includes(fromSlug))
    .map((f) => `git mv ${shellQuote(f)} ${shellQuote(f.replace(new RegExp(`${flat}|${fromSlug}`, 'gi'), (m) => (m.includes('-') ? toSlug : toSlug.replace(/-/g, ''))))}`)
  return [sed, cleanup, ...moves].join(' && ')
}
