// Sem node:*: a montagem, o lint e o editor resolvem a herança do mesmo jeito, pelo texto e por quem lê o arquivo.
import type { DriftItem } from './architecture'
import { slugBase } from './markdown'
import { figureViews, loadDocTypes, pageDocType, resolveDocType } from './doc-types'
import { blankHeader, headerList, pageHeader } from './page-header'

/**
 * Herança de páginas: uma página com `extends: <base.md>` no cabeçalho (page-header.ts) é a página-base com as seções que ela
 * reescreve. Cada seção do nível de cima da base (o menor nível de título dela) é herdada como está, a não ser que a
 * página tenha uma seção com o mesmo título ou o mesmo `{#id}`: aí vale a da página, no lugar da da base. Seção da
 * página que a base não tem fica onde a página a pôs: depois da seção anterior da página (no começo, antes da primeira
 * reescrita; sem nenhuma reescrita, no fim). O texto antes do primeiro título da página, quando
 * existe, troca o da base. A base pode estender outra (até 8 níveis); ciclo é erro.
 *
 * Seção com `{#id}` que a base não tem é a sobrescrita de algo que saiu da base: o lint `doc-extends-orphan` avisa.
 */

/** `plugin:<id>/<caminho>`: um arquivo da pasta de documentação de um plugin (contributes.docFiles). */
export const PLUGIN_REF = /^plugin:([a-z0-9]+(?:-[a-z0-9]+)*)\/(.+)$/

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

/**
 * A base que a página declara no cabeçalho (`extends: base.md`), com a linha do campo, ou null. Sem `extends:`, a
 * página-base do tipo de plugin dela (`type: manual-usuario`, doc-types.ts), na linha do `type:`.
 */
export function extendsOf(text: string): { target: string; line: number; docType?: string } | null {
  const h = pageHeader(text)
  const target = h?.fields['extends']
  if (h && target) return { target, line: h.lines['extends']! }
  const typed = h ? pageDocType(text) : null
  return typed ? { target: typed.type.base, line: typed.line, docType: `${typed.type.pluginId}/${typed.type.id}` } : null
}

/**
 * O caminho de um arquivo citado por uma página (a base do `extends:`, um include, um diagrama), relativo ao workspace:
 * `./x.md` e `../x.md` a partir do arquivo de onde o texto veio; `/x.md` no Compartilhado (a raiz de um workspace com
 * projetos), que sai com a `/` na frente; o resto, da raiz do projeto (quem lê procura no Compartilhado quando o
 * projeto não tem o arquivo). Um arquivo do Compartilhado (`/docs/x.md`) leva os relativos a ele para o Compartilhado.
 * Sair da raiz deixa `..` na frente: quem chama recusa.
 */
export function extendsPath(target: string, from: string): string {
  const t = target.replaceAll('\\', '/')
  const relative = t.startsWith('./') || t.startsWith('../')
  // `plugin:<id>/x.md` é da pasta de documentação de um plugin (contributes.docFiles); os relativos a um arquivo de
  // plugin ficam no plugin. Sair da pasta dele deixa `..` na frente, como sair do workspace.
  if (t.startsWith('plugin:')) return t
  const plugin = PLUGIN_REF.exec(from)
  if (plugin && relative) {
    const out = plugin[2]!.split('/').slice(0, -1)
    for (const part of t.split('/')) {
      if (!part || part === '.') continue
      if (part !== '..') out.push(part)
      else if (out.length) out.pop()
      else return `../${t}`
    }
    return `plugin:${plugin[1]}/${out.join('/')}`
  }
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
  if (!stack.length) await loadDocTypes(text)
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
 * O contrato de um modelo: as seções que a base exige (`requires: Visão geral, #seguranca` no cabeçalho dela ou de uma
 * base acima) e que a página herdou como estão, sem reescrever, ou que nem existem. Cada item é o título da seção ou
 * `#id`. A seção exigida que ficou com o texto da base que exige (ou de uma base acima dela) é o achado
 * `doc-template-unfilled`; a reescrita numa base no meio da cadeia, abaixo da que exige, cumpre.
 */
export function unfilledSections(
  merged: Pick<MergedPage, 'sections'>,
  required: readonly { item: string; base: string; above: readonly string[] }[]
): { item: string; base: string; missing: boolean; title?: string }[] {
  const out: { item: string; base: string; missing: boolean; title?: string }[] = []
  const seen = new Set<string>()
  for (const r of required) {
    const anchored = r.item.startsWith('#')
    const want = anchored ? r.item.slice(1).toLowerCase() : slugBase(r.item.replace(ANCHOR, '').trim())
    if (!want || seen.has(want)) continue
    seen.add(want)
    const s = merged.sections.find((x) => (anchored ? x.key === want : x.key === want || slugBase(x.title) === want))
    if (!s) out.push({ item: r.item, base: r.base, missing: true })
    else if (s.origin === 'inherited' && r.above.includes(s.file)) out.push({ item: r.item, base: r.base, missing: false, title: s.title })
  }
  return out
}

/** O que cada base da cadeia exige no cabeçalho (`requires:`), da mais próxima à mais distante. */
async function requiredOf(bases: readonly string[], read: ExtendsRead): Promise<{ item: string; base: string; above: string[] }[]> {
  const out: { item: string; base: string; above: string[] }[] = []
  for (const [i, b] of bases.entries()) {
    let text: string
    try {
      const got = await read(b)
      text = typeof got === 'string' ? got : got.text
    } catch {
      continue
    }
    for (const item of headerList(pageHeader(text)?.fields['requires'])) out.push({ item, base: b, above: bases.slice(i) })
  }
  return out
}

/**
 * Herança de páginas ({{> extends base.md}}): a seção com `{#id}` que sobrescreve uma seção que a base não tem mais
 * (doc-extends-orphan), a base que não dá para ler ou que fecha um ciclo (doc-extends-broken), e a seção que a base exige e a página não
 * reescreveu (doc-template-unfilled). Do tipo de documento vindo de plugin (doc-types.ts): o tipo que nenhum plugin
 * ligado traz ou que dois trazem (doc-type-unknown) e as figuras que o tipo pede e a página não tem (doc-type-figures).
 */
export async function extendsDrift(pages: readonly { file: string; text: string }[], read: ExtendsRead): Promise<DriftItem[]> {
  const items: DriftItem[] = []
  for (const page of pages) {
    await loadDocTypes(page.text)
    const header = pageHeader(page.text)
    const typeValue = header?.fields['type']?.trim()
    if (header && typeValue) {
      // O tipo que nenhum plugin ligado traz (`<plugin>/<id>`) ou que dois trazem (`<id>`).
      const { ambiguous } = resolveDocType(typeValue)
      const line = header.lines['type']!
      if (ambiguous)
        items.push({ code: 'doc-type-unknown', message: `os plugins ${ambiguous.join(' e ')} trazem o tipo "${typeValue}"`, hint: `Escreva type: <plugin>/${typeValue} (${ambiguous.map((p) => `${p}/${typeValue}`).join(' ou ')}).`, file: page.file, line, label: typeValue })
      else if (/^[a-z0-9-]+\/[a-z0-9-]+$/i.test(typeValue) && !resolveDocType(typeValue).type)
        items.push({ code: 'doc-type-unknown', message: `nenhum plugin ligado traz o tipo "${typeValue}"`, hint: 'Instale e ligue o plugin do tipo (Extensões e Plugins) ou acerte o nome; vvpost docs types lista os tipos.', file: page.file, line, label: typeValue })
    }
    const ext = extendsOf(page.text)
    if (!ext) continue
    try {
      const merged = await mergeExtends(page.text, page.file, read)
      const typed = pageDocType(page.text)
      for (const [view, min] of Object.entries(typed?.type.figures?.min ?? {})) {
        const has = figureViews(merged.text).get(view) ?? 0
        if (has >= min) continue
        items.push({
          code: 'doc-type-figures',
          message: `o tipo ${typed!.type.title} pede ${min} figura${min > 1 ? 's' : ''} com vista=${view}, e a página tem ${has}`,
          hint: `Ponha {{> figura vista=${view}}} na seção em que a figura explica o texto.`,
          file: page.file,
          line: typed!.line,
          label: view
        })
      }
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
      for (const u of unfilledSections(merged, await requiredOf(merged.bases, read))) {
        items.push({
          code: 'doc-template-unfilled',
          message: u.missing
            ? `${u.base} exige a seção "${u.item}", que a página não tem`
            : `${u.base} exige que a página reescreva a seção "${u.title}", que ficou com o texto da base`,
          hint: u.missing
            ? `Escreva a seção "${u.item.replace(/^#/, '')}" nesta página (pelo título ou {#id}).`
            : `Escreva a seção "${u.title}" nesta página, com o mesmo título ou {#id}; o texto da base é o modelo do que ela pede.`,
          file: page.file,
          line: ext.line,
          label: u.title ?? u.item
        })
      }
    } catch (err) {
      if (!(err instanceof ExtendsError)) throw err
      if (ext.docType) {
        items.push({ code: 'doc-extends-broken', message: `a página-base do tipo ${ext.docType}: ${err.message}`, hint: 'A base vem do plugin do tipo: confira se ele está ligado e atualizado, ou escreva extends: com outra base.', file: page.file, line: ext.line, label: ext.target })
        continue
      }
      items.push({ code: 'doc-extends-broken', message: err.message, hint: 'Acerte o extends: do cabeçalho: da raiz do projeto (o que ele não tem vem do Compartilhado), ./ a partir da página ou / para o Compartilhado.', file: page.file, line: ext.line, label: ext.target })
    }
  }
  return items
}

