// Sem node:*: a montagem, o lint e o editor resolvem a herança do mesmo jeito, pelo texto e por quem lê o arquivo.
import type { DriftItem } from './architecture'
import { slugBase } from './markdown'
import { blankHeader, pageHeader } from './page-header'

/**
 * Herança de páginas: uma página com `herda: <base.md>` no cabeçalho (page-header.ts) é a página-base com as seções que ela
 * reescreve. Cada seção do nível de cima da base (o menor nível de título dela) é herdada como está, a não ser que a
 * página tenha uma seção com o mesmo título ou o mesmo `{#id}`: aí vale a da página, no lugar da da base. Seção da
 * página que a base não tem fica onde a página a pôs: depois da seção anterior da página (no começo, antes da primeira
 * reescrita; sem nenhuma reescrita, no fim). O texto antes do primeiro título da página, quando
 * existe, troca o da base. A base pode estender outra (até 8 níveis); ciclo é erro.
 *
 * Seção com `{#id}` que a base não tem é a sobrescrita de algo que saiu da base: o lint `doc-extends-orphan` avisa.
 */

const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/
const ANCHOR = /\s*\{#([A-Za-z0-9_][A-Za-z0-9_.-]*)\}\s*$/
const MAX_DEPTH = 8

export type SectionOrigin = 'inherited' | 'overridden' | 'own'

export interface PageSection {
  title: string
  /** O `{#id}` do título ou o slug dele. */
  key: string
  origin: SectionOrigin
  /** O arquivo de onde o texto da seção veio. */
  file: string
  /** A linha do título nesse arquivo (a partir de 1). */
  line: number
}

export interface MergedPage {
  /** O texto da página com a herança resolvida (sem a linha do extends). */
  text: string
  /** De onde veio cada linha de `text`. */
  lines: { file: string; line: number }[]
  /** As seções do nível de cima, com a origem. Vazio numa página sem extends. */
  sections: PageSection[]
  /** As bases, da mais próxima à mais distante. */
  bases: string[]
  /** Seções com `{#id}` que sobrescrevem algo que a base não tem mais. */
  orphans: { title: string; key: string; file: string; line: number; base: string }[]
}

export class ExtendsError extends Error {}

/** A base que a página declara no cabeçalho (`herda: base.md`), com a linha do campo, ou null. */
export function extendsOf(text: string): { target: string; line: number } | null {
  const h = pageHeader(text)
  const target = h?.fields['extends']
  return h && target ? { target, line: h.lines['extends']! } : null
}

/**
 * O caminho de um arquivo citado por uma página (a base do `herda:`, um include, um diagrama), relativo ao workspace:
 * `./x.md` e `../x.md` a partir do arquivo de onde o texto veio; `/x.md` no Compartilhado (a raiz de um workspace com
 * projetos), que sai com a `/` na frente; o resto, da raiz do projeto (quem lê procura no Compartilhado quando o
 * projeto não tem o arquivo). Um arquivo do Compartilhado (`/docs/x.md`) leva os relativos a ele para o Compartilhado.
 * Sair da raiz deixa `..` na frente: quem chama recusa.
 */
export function extendsPath(target: string, from: string): string {
  const t = target.replaceAll('\\', '/')
  const relative = t.startsWith('./') || t.startsWith('../')
  const shared = t.startsWith('/') || (relative && from.startsWith('/'))
  const joined = relative ? `${from.replace(/^\//, '').split('/').slice(0, -1).join('/')}/${t}` : t.replace(/^\/+/, '')
  const out: string[] = []
  for (const part of joined.split('/')) {
    if (!part || part === '.') continue
    if (part === '..' && out.length && out[out.length - 1] !== '..') out.pop()
    else out.push(part)
  }
  return `${shared && out[0] !== '..' ? '/' : ''}${out.join('/')}`
}

/** O arquivo é do Compartilhado (o caminho começa com `/`). */
export const isSharedPath = (rel: string): boolean => rel.startsWith('/')

/**
 * O que o `read` da herança devolve: o texto, ou o texto e o arquivo de onde ele veio quando é outro (a base que o
 * projeto não tem e veio do Compartilhado, com a `/` na frente).
 */
export type ExtendsRead = (rel: string) => Promise<string | { text: string; file: string }>

interface Block {
  title?: string
  key?: string
  /** O título tem `{#id}` escrito. */
  anchored?: boolean
  level?: number
  lines: { text: string; file: string; line: number }[]
}

/** O texto em blocos: o que vem antes do primeiro título de nível `level` e cada seção desse nível. */
function blocks(lines: { text: string; file: string; line: number }[], level: number): Block[] {
  const out: Block[] = [{ lines: [] }]
  let fence: string | null = null
  const slugs = new Map<string, number>()
  for (const l of lines) {
    const f = FENCE.exec(l.text)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
    } else if (f) fence = f[1]!
    else {
      const h = HEADING.exec(l.text)
      if (h && h[1]!.length <= level) {
        const id = ANCHOR.exec(h[2]!)?.[1]
        const title = h[2]!.replace(ANCHOR, '').trim()
        const base = slugBase(title)
        const n = slugs.get(base) ?? 0
        slugs.set(base, n + 1)
        out.push({ title, key: (id ?? (n ? `${base}-${n}` : base)).toLowerCase(), anchored: !!id, level: h[1]!.length, lines: [l] })
        continue
      }
    }
    out.at(-1)!.lines.push(l)
  }
  return out
}

/** O menor nível de título fora dos blocos de código. */
function topLevel(lines: readonly { text: string }[]): number {
  let fence: string | null = null
  let min = 7
  for (const l of lines) {
    const f = FENCE.exec(l.text)
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null
      continue
    }
    if (f) {
      fence = f[1]!
      continue
    }
    const h = HEADING.exec(l.text)
    if (h) min = Math.min(min, h[1]!.length)
  }
  return min
}

const hasText = (b: Block) => b.lines.some((l) => l.text.trim())

/**
 * A página com a herança resolvida. `read` devolve o texto de um arquivo do workspace (relativo à raiz). Sem extends,
 * o texto volta como está, com `sections` vazio.
 */
export async function mergeExtends(text: string, file: string, read: ExtendsRead, stack: string[] = []): Promise<MergedPage> {
  // O cabeçalho é da página (o objeto), não do texto: não sai nem é herdado.
  const raw = blankHeader(text.replace(/\r\n?/g, '\n')).split('\n')
  const own = raw.map((t, i) => ({ text: t, file, line: i + 1 }))
  const ext = extendsOf(text)
  if (!ext) return { text: raw.join('\n'), lines: own.map(({ file, line }) => ({ file, line })), sections: [], bases: [], orphans: [] }
  let basePath = extendsPath(ext.target, file)
  if (!/\.md$/i.test(basePath)) throw new ExtendsError(`extends aceita só arquivos .md ("${ext.target}")`)
  if (basePath.startsWith('../') || basePath === '..') throw new ExtendsError(`"${ext.target}" fica fora do workspace`)
  const circular = (path: string) => path === file || stack.includes(path)
  if (circular(basePath)) throw new ExtendsError(`herança circular: ${[...stack, file, basePath].join(' → ')}`)
  if (stack.length >= MAX_DEPTH) throw new ExtendsError(`mais de ${MAX_DEPTH} níveis de extends`)
  let baseText: string
  try {
    const got = await read(basePath)
    if (typeof got === 'string') baseText = got
    else {
      baseText = got.text
      basePath = got.file
    }
  } catch (err) {
    throw new ExtendsError(`não deu para ler a base "${basePath}": ${(err as Error).message}`)
  }
  if (circular(basePath)) throw new ExtendsError(`herança circular: ${[...stack, file, basePath].join(' → ')}`)
  const base = await mergeExtends(baseText, basePath, read, [...stack, file])
  const baseLines = base.text.split('\n').map((t, i) => ({ text: t, ...base.lines[i]! }))
  const childLines = own
  const level = Math.min(topLevel(baseLines), topLevel(childLines))
  const [basePre, ...baseSecs] = blocks(baseLines, level)
  const [childPre, ...childSecs] = blocks(childLines, level)
  const byKey = new Map<string, Block>()
  const byTitle = new Map<string, Block>()
  for (const s of childSecs) {
    if (!byKey.has(s.key!)) byKey.set(s.key!, s)
    if (!byTitle.has(slugBase(s.title!))) byTitle.set(slugBase(s.title!), s)
  }
  const used = new Set<Block>()
  const match = new Map<Block, Block>()
  for (const b of baseSecs) {
    const mine = byKey.get(b.key!) ?? byTitle.get(slugBase(b.title!))
    if (mine && !used.has(mine)) {
      used.add(mine)
      match.set(b, mine)
    }
  }
  // A seção só da página fica onde a página a pôs: depois da seção anterior dela (reescrita ou também só dela) ou,
  // no começo da página, antes da primeira reescrita. Sem nenhuma reescrita, no fim.
  const after = new Map<Block, Block[]>()
  const before = new Map<Block, Block[]>()
  let previous: Block | null = null
  let leading: Block[] = []
  for (const s of childSecs) {
    if (used.has(s)) {
      if (leading.length) before.set(s, leading)
      leading = []
      previous = s
    } else if (previous) after.set(previous, [...(after.get(previous) ?? []), s])
    else leading.push(s)
  }
  const out: { text: string; file: string; line: number }[] = [...(hasText(childPre!) ? childPre!.lines : basePre!.lines)]
  const sections: PageSection[] = []
  const orphans: MergedPage['orphans'] = []
  const ownSections = (list: readonly Block[] | undefined) => {
    for (const s of list ?? []) {
      out.push(...s.lines)
      sections.push({ title: s.title!, key: s.key!, origin: 'own', file, line: s.lines[0]!.line })
      if (s.anchored) orphans.push({ title: s.title!, key: s.key!, file, line: s.lines[0]!.line, base: basePath })
    }
  }
  const baseOrigin = new Map(base.sections.map((s) => [s.key, s]))
  for (const b of baseSecs) {
    const mine = match.get(b)
    if (mine) {
      ownSections(before.get(mine))
      out.push(...mine.lines)
      sections.push({ title: mine.title!, key: b.key!, origin: 'overridden', file, line: mine.lines[0]!.line })
      ownSections(after.get(mine))
    } else {
      out.push(...b.lines)
      const from = baseOrigin.get(b.key!)
      sections.push({ title: b.title!, key: b.key!, origin: 'inherited', file: from && from.origin !== 'inherited' ? from.file : (from?.file ?? basePath), line: b.lines[0]!.line })
    }
  }
  ownSections(leading)
  return {
    text: out.map((l) => l.text).join('\n'),
    lines: out.map(({ file, line }) => ({ file, line })),
    sections,
    bases: [basePath, ...base.bases],
    orphans
  }
}

/**
 * Herança de páginas ({{> extends base.md}}): a seção com `{#id}` que sobrescreve uma seção que a base não tem mais
 * (doc-extends-orphan), e a base que não dá para ler ou que fecha um ciclo.
 */
export async function extendsDrift(pages: readonly { file: string; text: string }[], read: ExtendsRead): Promise<DriftItem[]> {
  const items: DriftItem[] = []
  for (const page of pages) {
    const ext = extendsOf(page.text)
    if (!ext) continue
    try {
      const merged = await mergeExtends(page.text, page.file, read)
      for (const o of merged.orphans) {
        items.push({
          code: 'doc-extends-orphan',
          message: `a seção "${o.title}" ({#${o.key}}) sobrescreve uma seção que ${o.base} não tem mais; ela entra como seção só desta página`,
          hint: `Ache a seção nova da base e use o título ou o {#id} dela, ou tire o {#${o.key}} se a seção é só desta página.`,
          file: o.file,
          line: o.line,
          label: o.title
        })
      }
    } catch (err) {
      if (!(err instanceof ExtendsError)) throw err
      items.push({ code: 'doc-extends-orphan', message: err.message, hint: 'Acerte o herda: do cabeçalho: da raiz do projeto (o que ele não tem vem do Compartilhado), ./ a partir da página ou / para o Compartilhado.', file: page.file, line: ext.line, label: ext.target })
    }
  }
  return items
}

