import { execFile } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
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
  connector?: { from: string; to: string }
  variables?: { from: string; to: string }[]
  /** Onde o nome ainda aparece no repositório de código (leitura: o agente troca lá). */
  inCode?: { file: string; lines: number[] }[]
  moreInCode?: number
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

    // O texto, em cada caixa em que o nome costuma aparecer: TransNorte, transnorte, TRANSNORTE, trans-norte.
    const pairs: [string, string][] = [
      ...variables.map((v): [string, string] => [v.from, v.to]),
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
      push({ op: 'replaceReferences', from: a, to: b, ...(scope && { in: scope }), optional: true }, i)
    }
    if (ctx.codeRepo) Object.assign(receipt, await findInCode(ctx.codeRepo, ctx.workspaceDir, [...seen]))
    out.receipts.push(receipt)
  }
  return out
}

/** Onde os termos aparecem nos arquivos versionados do repositório, fora da pasta do projeto do VVPost. */
async function findInCode(repo: string, workspaceDir: string, terms: string[]): Promise<Pick<RenameReceipt, 'inCode' | 'moreInCode'>> {
  const files = await promisify(execFile)('git', ['ls-files', '-z'], { cwd: repo, maxBuffer: 32 * 1024 * 1024 })
    .then((r) => r.stdout.split('\0').filter(Boolean))
    .catch(() => [] as string[])
  const project = relative(repo, workspaceDir).split(sep).join('/')
  const inProject = (f: string) => project && !project.startsWith('..') && (f === project || f.startsWith(`${project}/`))
  const re = new RegExp(terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'))
  const hits: { file: string; lines: number[] }[] = []
  for (const file of files) {
    if (inProject(file)) continue
    const path = join(repo, file)
    const size = await stat(path).then((s) => s.size).catch(() => Infinity)
    if (size > 1024 * 1024) continue
    const text = await readFile(path, 'utf8').catch(() => null)
    if (!text || text.includes('\0')) continue
    const lines = text.split('\n').flatMap((line, n) => (re.test(line) ? [n + 1] : []))
    if (lines.length) hits.push({ file, lines: lines.slice(0, 20) })
  }
  return hits.length ? { inCode: hits.slice(0, MAX_CODE_FILES), ...(hits.length > MAX_CODE_FILES && { moreInCode: hits.length - MAX_CODE_FILES }) } : {}
}
